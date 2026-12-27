'use strict';

const OutboxEvent = require('../models/OutboxEvent');
const ProcessedEvent = require('../models/ProcessedEvent');

/**
 * Enqueue a domain event inside an optional Mongoose transaction session.
 */
async function enqueueOutboxEvent(event, session = null) {
  const doc = {
    eventId: event.eventId,
    type: event.type,
    routingKey: event.type,
    payload: event,
    status: 'pending',
  };
  if (session) {
    await OutboxEvent.create([doc], { session });
  } else {
    await OutboxEvent.create(doc);
  }
  return event;
}

/**
 * Idempotent event guard. Returns true if this event should be processed,
 * false if it was already processed by the given consumer.
 */
async function claimEventProcessing(event, consumerName) {
  try {
    await ProcessedEvent.create({
      eventId: event.eventId,
      consumer: consumerName,
      eventType: event.type || '',
    });
    return true;
  } catch (err) {
    if (err && err.code === 11000) {
      return false;
    }
    throw err;
  }
}

/**
 * Background relay that polls pending OutboxEvent documents and publishes them to RabbitMQ.
 */
function createOutboxRelay({ rabbitmq, logger, intervalMs = 500, batchSize = 50 }) {
  let timer = null;
  let running = false;

  async function flushOnce() {
    if (running || !rabbitmq || !rabbitmq.connected) return 0;
    running = true;
    let published = 0;
    try {
      const pending = await OutboxEvent.find({ status: 'pending' })
        .sort({ createdAt: 1 })
        .limit(batchSize)
        .lean();

      for (const record of pending) {
        try {
          await rabbitmq.publish(record.payload, record.routingKey);
          await OutboxEvent.updateOne(
            { _id: record._id },
            { $set: { status: 'published', publishedAt: new Date() }, $inc: { attempts: 1 } }
          );
          published += 1;
        } catch (err) {
          const attempts = (record.attempts || 0) + 1;
          await OutboxEvent.updateOne(
            { _id: record._id },
            {
              $set: {
                status: attempts >= 10 ? 'failed' : 'pending',
                lastError: err.message,
              },
              $inc: { attempts: 1 },
            }
          );
          if (logger) {
            logger.warn('Outbox publish failed', {
              eventId: record.eventId,
              attempts,
              error: err.message,
            });
          }
        }
      }
    } catch (err) {
      if (logger) logger.error('Outbox relay cycle failed', { error: err.message });
    } finally {
      running = false;
    }
    return published;
  }

  function start() {
    if (timer) return;
    timer = setInterval(() => {
      flushOnce().catch(() => {});
    }, intervalMs);
    if (timer.unref) timer.unref();
  }

  function stop() {
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
  }

  return { start, stop, flushOnce };
}

module.exports = {
  enqueueOutboxEvent,
  claimEventProcessing,
  createOutboxRelay,
};

