'use strict';

const { createLogger, db, redis } = require('@krikbuzz/shared');
const { createCricketDataApp } = require('./app');

const logger = createLogger('cricket-data-service');
const PORT = Number(process.env.CRICKET_DATA_SERVICE_PORT || process.env.PORT) || 3003;

async function start() {
  await db.connectMongo(process.env.MONGODB_URI, logger);
  const redisClient = redis.createRedisClient(process.env.REDIS_URL, logger, 'cricket-data');

  const { app, syncMatchesToDb, adapter } = createCricketDataApp({ logger, redisClient });

  const pollIntervalMs = Number(process.env.CRICKET_POLL_INTERVAL_MS) || 30000;
  let pollTimer = null;

  if (adapter.isConfigured()) {
    syncMatchesToDb().catch((err) => logger.warn('Initial provider sync failed', { error: err.message }));
    pollTimer = setInterval(() => {
      syncMatchesToDb().catch((err) => logger.warn('Scheduled provider sync failed', { error: err.message }));
    }, pollIntervalMs);
  } else {
    logger.warn('CRICKET_API_KEY is not set; provider polling is disabled. Demo simulator handles live updates.');
  }

  const server = app.listen(PORT, () => {
    logger.info(`Cricket Data Service listening on port ${PORT}`);
  });

  const shutdown = () => {
    if (pollTimer) clearInterval(pollTimer);
    redisClient.disconnect();
    server.close(() => process.exit(0));
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

start().catch((err) => {
  logger.error('Fatal Cricket Data Service startup error', { error: err.message });
  process.exit(1);
});

