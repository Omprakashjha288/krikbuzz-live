'use strict';

const { createLogger, db, redis, RabbitMQClient } = require('@krikbuzz/shared');
const { createChatApp } = require('./app');

const logger = createLogger('chat-service');
const PORT = Number(process.env.CHAT_SERVICE_PORT || process.env.PORT) || 3006;

async function start() {
  await db.connectMongo(process.env.MONGODB_URI, logger);
  const redisClient = redis.createRedisClient(process.env.REDIS_URL, logger, 'chat');
  const rabbitmq = new RabbitMQClient(process.env.RABBITMQ_URL, logger);
  await rabbitmq.connect().catch((err) => {
    logger.warn('Chat Service RabbitMQ unavailable at startup', { error: err.message });
  });

  const app = createChatApp({ logger, redisClient, rabbitmq });
  const server = app.listen(PORT, () => {
    logger.info(`Chat Service listening on port ${PORT}`);
  });

  const shutdown = async () => {
    await rabbitmq.close();
    redisClient.disconnect();
    server.close(() => process.exit(0));
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

start().catch((err) => {
  logger.error('Fatal Chat Service startup error', { error: err.message });
  process.exit(1);
});

