'use strict';

const mongoose = require('mongoose');

const scoreSnapshotSchema = new mongoose.Schema(
  {
    matchId: { type: String, required: true, index: true },
    sequenceNumber: { type: Number, required: true, default: 0 },
    inningsNumber: { type: Number, required: true, default: 1 },
    battingTeam: { type: String, required: true },
    runs: { type: Number, required: true },
    wickets: { type: Number, required: true },
    legalBalls: { type: Number, default: 0 },
    overs: { type: String, required: true },
    runRate: { type: Number, default: 0 },
    statusText: { type: String, default: '' },
    source: { type: String, enum: ['simulator', 'provider'], default: 'simulator' },
    capturedAt: { type: Date, default: Date.now, index: true },
  },
  { timestamps: true }
);

scoreSnapshotSchema.index({ matchId: 1, sequenceNumber: -1 });

module.exports = mongoose.models.ScoreSnapshot || mongoose.model('ScoreSnapshot', scoreSnapshotSchema);

