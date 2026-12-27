'use strict';

const { createLogger, db } = require('@krikbuzz/shared');
const { createAuthApp } = require('./app');
const { defaultUserRepository } = require('./repository');

const logger = createLogger('auth-service');
const PORT = Number(process.env.AUTH_SERVICE_PORT || process.env.PORT) || 3001;

async function start() {
  await db.connectMongo(process.env.MONGODB_URI, logger);
  await defaultUserRepository.ensureAdminSeed(logger);

  const app = createAuthApp({ logger, userRepo: defaultUserRepository });
  const server = app.listen(PORT, () => {
    logger.info(`Auth Service listening on port ${PORT}`);
  });

  const shutdown = () => {
    logger.info('Shutting down Auth Service...');
    server.close(() => process.exit(0));
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

start().catch((err) => {
  logger.error('Fatal Auth Service startup error', { error: err.message, stack: err.stack });
  process.exit(1);
});

