'use strict';

const mongoose = require('mongoose');

/**
 * Idempotent consumer ledger. Prevents duplicate processing of redelivered RabbitMQ events.
 */
const processedEventSchema = new mongoose.Schema(
  {
    eventId: { type: String, required: true },
    consumer: { type: String, required: true },
    eventType: { type: String, default: '' },
    processedAt: { type: Date, default: Date.now },
  },
  { timestamps: true }
);

processedEventSchema.index({ eventId: 1, consumer: 1 }, { unique: true });

module.exports = mongoose.models.ProcessedEvent || mongoose.model('ProcessedEvent', processedEventSchema);

