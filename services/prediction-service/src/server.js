'use strict';

const { createLogger, db, RabbitMQClient, constants } = require('@krikbuzz/shared');
const { createPredictionApp } = require('./app');

const logger = createLogger('prediction-service');
const PORT = Number(process.env.PREDICTION_SERVICE_PORT || process.env.PORT) || 3005;

async function start() {
  await db.connectMongo(process.env.MONGODB_URI, logger);
  const rabbitmq = new RabbitMQClient(process.env.RABBITMQ_URL, logger);
  const { app, handleEvent } = createPredictionApp({ logger, rabbitmq });

  rabbitmq
    .connect()
    .then(() => rabbitmq.consume(constants.QUEUES.PREDICTIONS, handleEvent))
    .catch((err) => logger.warn('Prediction RabbitMQ consumer failed to start', { error: err.message }));

  const server = app.listen(PORT, () => {
    logger.info(`Prediction Service listening on port ${PORT}`);
  });

  const shutdown = async () => {
    await rabbitmq.close();
    server.close(() => process.exit(0));
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

start().catch((err) => {
  logger.error('Fatal Prediction Service startup error', { error: err.message });
  process.exit(1);
});

