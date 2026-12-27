'use strict';

const mongoose = require('mongoose');
const { PREDICTION_BUCKETS } = require('../constants');

const predictionSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    userName: { type: String, required: true },
    matchId: { type: String, required: true, index: true },
    inningsNumber: { type: Number, required: true },
    overNumber: { type: Number, required: true },
    bucket: { type: String, enum: PREDICTION_BUCKETS, required: true },
    status: { type: String, enum: ['pending', 'scored', 'void'], default: 'pending', index: true },
    actualRuns: { type: Number, default: null },
    actualBucket: { type: String, default: null },
    pointsAwarded: { type: Number, default: 0 },
    outcome: { type: String, enum: ['exact', 'adjacent', 'wrong', null], default: null },
    scoredAt: { type: Date, default: null },
  },
  { timestamps: true }
);

// Required unique index: one prediction per user per match per innings per over
predictionSchema.index(
  { userId: 1, matchId: 1, inningsNumber: 1, overNumber: 1 },
  { unique: true }
);
predictionSchema.index({ matchId: 1, inningsNumber: 1, overNumber: 1, status: 1 });

module.exports = mongoose.models.Prediction || mongoose.model('Prediction', predictionSchema);

