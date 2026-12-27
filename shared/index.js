'use strict';

const constants = require('./constants');
const events = require('./events');
const validators = require('./validators');
const cricketMath = require('./utilities/cricketMath');
const { createLogger } = require('./utilities/logger');
const { createMetricsRegistry } = require('./utilities/metrics');
const errors = require('./utilities/errors');
const auth = require('./utilities/auth');
const db = require('./utilities/db');
const redis = require('./utilities/redis');
const { RabbitMQClient } = require('./utilities/rabbitmq');
const { createOutboxRelay } = require('./utilities/outbox');

const models = {
  User: require('./models/User'),
  Match: require('./models/Match'),
  Player: require('./models/Player'),
  Ball: require('./models/Ball'),
  ScoreSnapshot: require('./models/ScoreSnapshot'),
  Prediction: require('./models/Prediction'),
  Chat: require('./models/Chat'),
  Commentary: require('./models/Commentary'),
  InningsStats: require('./models/InningsStats'),
  Notification: require('./models/Notification'),
  OutboxEvent: require('./models/OutboxEvent'),
  ProcessedEvent: require('./models/ProcessedEvent'),
};

module.exports = {
  constants,
  events,
  validators,
  cricketMath,
  createLogger,
  createMetricsRegistry,
  errors,
  auth,
  db,
  redis,
  RabbitMQClient,
  createOutboxRelay,
  models,
};

