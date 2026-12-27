'use strict';

const mongoose = require('mongoose');

/**
 * Transactional Outbox record. Written in the same MongoDB transaction as domain state
 * so an event is never lost even if RabbitMQ is temporarily unreachable.
 */
const outboxEventSchema = new mongoose.Schema(
  {
    eventId: { type: String, required: true, unique: true, index: true },
    type: { type: String, required: true, index: true },
    routingKey: { type: String, required: true },
    payload: { type: mongoose.Schema.Types.Mixed, required: true },
    status: { type: String, enum: ['pending', 'published', 'failed'], default: 'pending', index: true },
    attempts: { type: Number, default: 0 },
    lastError: { type: String, default: null },
    publishedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

outboxEventSchema.index({ status: 1, createdAt: 1 });

module.exports = mongoose.models.OutboxEvent || mongoose.model('OutboxEvent', outboxEventSchema);

