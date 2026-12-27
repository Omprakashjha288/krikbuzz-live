'use strict';

const amqp = require('amqplib');
const { EXCHANGES, QUEUES } = require('../constants');
const { isValidEvent } = require('../events');

class RabbitMQClient {
  constructor(url, logger) {
    this.url = url || process.env.RABBITMQ_URL || 'amqp://localhost:5672';
    this.logger = logger;
    this.connection = null;
    this.channel = null;
    this.isConnecting = false;
    this.connected = false;
  }

  async connect(maxRetries = 15, retryDelayMs = 3000) {
    if (this.connected && this.channel) return this.channel;
    if (this.isConnecting) return null;
    this.isConnecting = true;

    try {
      for (let attempt = 1; attempt <= maxRetries; attempt++) {
        try {
          this.connection = await amqp.connect(this.url);
          this.connection.on('close', () => {
            this.connected = false;
            if (this.logger) this.logger.warn('RabbitMQ connection closed');
          });
          this.connection.on('error', (err) => {
            this.connected = false;
            if (this.logger) this.logger.error('RabbitMQ connection error', { error: err.message });
          });

          this.channel = await this.connection.createConfirmChannel();
          await this.setupTopology(this.channel);
          this.connected = true;
          if (this.logger) this.logger.info('Connected to RabbitMQ and verified topology');
          return this.channel;
        } catch (err) {
          if (this.logger) {
            this.logger.warn('RabbitMQ connect attempt failed', {
              attempt,
              maxRetries,
              error: err.message,
            });
          }
          if (attempt === maxRetries) throw err;
          await new Promise((r) => setTimeout(r, retryDelayMs));
        }
      }
    } finally {
      this.isConnecting = false;
    }
    return this.channel;
  }

  async setupTopology(ch) {
    await ch.assertExchange(EXCHANGES.EVENTS, 'topic', { durable: true });
    await ch.assertExchange(EXCHANGES.DLX, 'direct', { durable: true });
    await ch.assertExchange(EXCHANGES.RETRY, 'direct', { durable: true });

    await ch.assertQueue(QUEUES.DLQ, { durable: true });
    await ch.bindQueue(QUEUES.DLQ, EXCHANGES.DLX, 'dead');

    const bindings = [
      { queue: QUEUES.LIVE_FEED, keys: ['ball.*', 'score.*', 'match.*', 'wicket.*', 'commentary.generated', 'chat.created', 'chat.moderated', 'prediction.scored'] },
      { queue: QUEUES.MATCH_UPDATES, keys: ['match.*', 'score.*', 'ball.created', 'wicket.fallen'] },
      { queue: QUEUES.PREDICTIONS, keys: ['ball.created', 'match.completed'] },
      { queue: QUEUES.AI_COMMENTARY, keys: ['commentary.requested', 'wicket.fallen'] },
      { queue: QUEUES.NOTIFICATIONS, keys: ['match.started', 'match.completed', 'wicket.fallen', 'prediction.scored'] },
    ];

    for (const { queue, keys } of bindings) {
      await ch.assertQueue(queue, {
        durable: true,
        arguments: {
          'x-dead-letter-exchange': EXCHANGES.DLX,
          'x-dead-letter-routing-key': 'dead',
        },
      });
      for (const key of keys) {
        await ch.bindQueue(queue, EXCHANGES.EVENTS, key);
      }

      // Retry queue with 5s TTL routing back to the main exchange
      const retryQueue = `${queue}.retry`;
      await ch.assertQueue(retryQueue, {
        durable: true,
        arguments: {
          'x-message-ttl': 5000,
          'x-dead-letter-exchange': EXCHANGES.EVENTS,
        },
      });
      await ch.bindQueue(retryQueue, EXCHANGES.RETRY, queue);
    }
  }

  async publish(event, routingKey = null) {
    if (!this.channel || !this.connected) {
      throw new Error('RabbitMQ channel is not connected');
    }
    const key = routingKey || event.type;
    const payload = Buffer.from(JSON.stringify(event));
    return new Promise((resolve, reject) => {
      this.channel.publish(
        EXCHANGES.EVENTS,
        key,
        payload,
        {
          persistent: true,
          contentType: 'application/json',
          messageId: event.eventId,
          timestamp: Date.now(),
          headers: { 'x-retry-count': 0 },
        },
        (err) => {
          if (err) return reject(err);
          return resolve(true);
        }
      );
    });
  }

  async consume(queue, handler, options = {}) {
    if (!this.channel || !this.connected) {
      throw new Error('RabbitMQ channel is not connected');
    }
    const maxRetries = options.maxRetries ?? 3;
    const prefetch = options.prefetch ?? 10;
    await this.channel.prefetch(prefetch);

    await this.channel.consume(
      queue,
      async (msg) => {
        if (!msg) return;
        let event;
        try {
          event = JSON.parse(msg.content.toString());
          if (!isValidEvent(event)) {
            throw new Error('Invalid event envelope');
          }
          await handler(event, msg);
          this.channel.ack(msg);
        } catch (err) {
          const retryCount = Number((msg.properties.headers && msg.properties.headers['x-retry-count']) || 0);
          if (this.logger) {
            this.logger.error('Failed to process RabbitMQ message', {
              queue,
              eventId: event?.eventId,
              type: event?.type,
              retryCount,
              error: err.message,
            });
          }

          if (retryCount < maxRetries) {
            this.channel.publish(EXCHANGES.RETRY, queue, msg.content, {
              persistent: true,
              contentType: 'application/json',
              messageId: msg.properties.messageId,
              headers: {
                ...(msg.properties.headers || {}),
                'x-retry-count': retryCount + 1,
                'x-last-error': err.message,
              },
            });
            this.channel.ack(msg);
          } else {
            // Send to DLQ via negative acknowledgement without requeue
            this.channel.nack(msg, false, false);
          }
        }
      },
      { noAck: false }
    );
  }

  async getQueueDepths() {
    if (!this.channel || !this.connected) return {};
    const depths = {};
    for (const queue of Object.values(QUEUES)) {
      try {
        const info = await this.channel.checkQueue(queue);
        depths[queue] = info.messageCount;
      } catch {
        depths[queue] = -1;
      }
    }
    return depths;
  }

  getHealth() {
    return { status: this.connected ? 'up' : 'down' };
  }

  async close() {
    try {
      if (this.channel) await this.channel.close();
      if (this.connection) await this.connection.close();
    } catch {
      // ignore close errors
    } finally {
      this.connected = false;
    }
  }
}

module.exports = { RabbitMQClient };

