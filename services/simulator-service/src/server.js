'use strict';

const { createLogger, db, RabbitMQClient } = require('@krikbuzz/shared');
const { createSimulatorService } = require('./app');

const logger = createLogger('simulator-service');
const PORT = Number(process.env.SIMULATOR_SERVICE_PORT || process.env.PORT) || 3008;

async function start() {
  await db.connectMongo(process.env.MONGODB_URI, logger);
  const rabbitmq = new RabbitMQClient(process.env.RABBITMQ_URL, logger);
  await rabbitmq.connect().catch((err) => {
    logger.warn('RabbitMQ unavailable at startup; outbox will relay when connected', { error: err.message });
  });

  const { app, startLoop, stopLoop, outboxRelay } = createSimulatorService({ logger, rabbitmq });
  const server = app.listen(PORT, () => {
    logger.info(`Simulator Service listening on port ${PORT}`);
    if (process.env.SIMULATOR_AUTO_START !== 'false') {
      startLoop();
    }
  });

  const shutdown = async () => {
    stopLoop();
    if (outboxRelay) outboxRelay.stop();
    await rabbitmq.close();
    server.close(() => process.exit(0));
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

start().catch((err) => {
  logger.error('Fatal Simulator Service startup error', { error: err.message });
  process.exit(1);
});

