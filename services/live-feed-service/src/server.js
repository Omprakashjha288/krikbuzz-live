'use strict';

const { createLogger, db, redis, RabbitMQClient, constants } = require('@krikbuzz/shared');
const { createLiveFeedServer } = require('./app');

const logger = createLogger('live-feed-service');
const PORT = Number(process.env.LIVE_FEED_SERVICE_PORT || process.env.PORT) || 3004;

async function start() {
  await db.connectMongo(process.env.MONGODB_URI, logger);
  const redisPub = redis.createRedisClient(process.env.REDIS_URL, logger, 'live-feed-pub');
  const redisSub = redis.createRedisClient(process.env.REDIS_URL, logger, 'live-feed-sub');
  const rabbitmq = new RabbitMQClient(process.env.RABBITMQ_URL, logger);

  const liveFeed = createLiveFeedServer({
    logger,
    redisPub,
    redisSub,
    rabbitmq,
    instanceId: process.env.INSTANCE_ID || `live-feed-${process.env.HOSTNAME || process.pid}`,
  });

  rabbitmq
    .connect()
    .then(() =>
      rabbitmq.consume(constants.QUEUES.LIVE_FEED, async (event) => {
        await liveFeed.publishBroadcast(event);
      })
    )
    .catch((err) => logger.warn('Live Feed RabbitMQ consumer failed to start', { error: err.message }));

  liveFeed.server.listen(PORT, () => {
    logger.info(`Live Feed Service listening on port ${PORT} (WebSocket at /ws)`);
  });

  const shutdown = async () => {
    logger.info('Shutting down Live Feed Service...');
    await liveFeed.close();
    await rabbitmq.close();
    redisPub.disconnect();
    redisSub.disconnect();
    process.exit(0);
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

start().catch((err) => {
  logger.error('Fatal Live Feed Service startup error', { error: err.message });
  process.exit(1);
});

