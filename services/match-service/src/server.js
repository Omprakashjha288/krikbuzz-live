'use strict';

const { createLogger, db } = require('@krikbuzz/shared');
const { createMatchApp } = require('./app');

const logger = createLogger('match-service');
const PORT = Number(process.env.MATCH_SERVICE_PORT || process.env.PORT) || 3002;

async function start() {
  await db.connectMongo(process.env.MONGODB_URI, logger);
  const app = createMatchApp({ logger });
  const server = app.listen(PORT, () => {
    logger.info(`Match Service listening on port ${PORT}`);
  });

  const shutdown = () => {
    logger.info('Shutting down Match Service...');
    server.close(() => process.exit(0));
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

start().catch((err) => {
  logger.error('Fatal Match Service startup error', { error: err.message });
  process.exit(1);
});

