'use strict';

const { v4: uuidv4 } = require('uuid');
const { EVENT_TYPES } = require('../constants');

/**
 * Create a standardized domain event envelope for RabbitMQ and Outbox persistence.
 */
function createEvent(type, payload, metadata = {}) {
  if (!Object.values(EVENT_TYPES).includes(type)) {
    throw new Error(`Unknown event type: ${type}`);
  }
  return {
    eventId: metadata.eventId || uuidv4(),
    type,
    occurredAt: new Date().toISOString(),
    source: metadata.source || 'unknown-service',
    correlationId: metadata.correlationId || uuidv4(),
    version: 1,
    payload,
  };
}

/**
 * Validate minimal event envelope shape before processing.
 */
function isValidEvent(event) {
  return Boolean(
    event &&
      typeof event.eventId === 'string' &&
      event.eventId.length > 0 &&
      typeof event.type === 'string' &&
      event.payload &&
      typeof event.payload === 'object'
  );
}

module.exports = {
  createEvent,
  isValidEvent,
};

