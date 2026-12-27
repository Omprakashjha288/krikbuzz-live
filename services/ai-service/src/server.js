'use strict';

const { createLogger, db, RabbitMQClient, constants } = require('@krikbuzz/shared');
const { createAiApp } = require('./app');

const logger = createLogger('ai-service');
const PORT = Number(process.env.AI_SERVICE_PORT || process.env.PORT) || 3007;

async function start() {
  await db.connectMongo(process.env.MONGODB_URI, logger);
  const rabbitmq = new RabbitMQClient(process.env.RABBITMQ_URL, logger);
  const { app, handleEvent } = createAiApp({ logger, rabbitmq });

  rabbitmq
    .connect()
    .then(() => rabbitmq.consume(constants.QUEUES.AI_COMMENTARY, handleEvent, { prefetch: 5 }))
    .catch((err) => logger.warn('AI RabbitMQ consumer failed to start', { error: err.message }));

  const server = app.listen(PORT, () => {
    logger.info(`AI Service listening on port ${PORT}`);
  });

  const shutdown = async () => {
    await rabbitmq.close();
    server.close(() => process.exit(0));
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

start().catch((err) => {
  logger.error('Fatal AI Service startup error', { error: err.message });
  process.exit(1);
});

