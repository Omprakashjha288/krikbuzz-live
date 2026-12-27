'use strict';

const { createLogger, db, RabbitMQClient, constants } = require('@krikbuzz/shared');
const { createNotificationApp } = require('./app');

const logger = createLogger('notification-service');
const PORT = Number(process.env.NOTIFICATION_SERVICE_PORT || process.env.PORT) || 3009;

async function start() {
  await db.connectMongo(process.env.MONGODB_URI, logger);
  const rabbitmq = new RabbitMQClient(process.env.RABBITMQ_URL, logger);
  const { app, handleEvent } = createNotificationApp({ logger, rabbitmq });

  rabbitmq
    .connect()
    .then(() => rabbitmq.consume(constants.QUEUES.NOTIFICATIONS, handleEvent))
    .catch((err) => logger.warn('Notification RabbitMQ consumer failed to start', { error: err.message }));

  const server = app.listen(PORT, () => {
    logger.info(`Notification Service listening on port ${PORT}`);
  });

  const shutdown = async () => {
    await rabbitmq.close();
    server.close(() => process.exit(0));
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

start().catch((err) => {
  logger.error('Fatal Notification Service startup error', { error: err.message });
  process.exit(1);
});

