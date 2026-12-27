'use strict';

const mongoose = require('mongoose');

const commentarySchema = new mongoose.Schema(
  {
    matchId: { type: String, required: true, index: true },
    ballSequence: { type: Number, required: true },
    inningsNumber: { type: Number, required: true },
    overNotation: { type: String, required: true },
    text: { type: String, required: true },
    tone: { type: String, default: 'neutral' },
    provider: { type: String, enum: ['gemini', 'template-fallback', 'provider'], default: 'gemini' },
    generatedAt: { type: Date, default: Date.now },
  },
  { timestamps: true }
);

// Required unique index: one commentary entry per match per ball sequence
commentarySchema.index({ matchId: 1, ballSequence: 1 }, { unique: true });

module.exports = mongoose.models.Commentary || mongoose.model('Commentary', commentarySchema);

