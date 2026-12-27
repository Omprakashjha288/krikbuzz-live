'use strict';

const mongoose = require('mongoose');
const { EXTRAS_TYPE } = require('../constants');

const ballSchema = new mongoose.Schema(
  {
    matchId: { type: String, required: true, index: true },
    sequenceNumber: { type: Number, required: true },
    inningsNumber: { type: Number, required: true },
    overNumber: { type: Number, required: true },
    ballInOver: { type: Number, required: true },
    overNotation: { type: String, required: true },
    battingTeam: { type: String, required: true },
    bowlingTeam: { type: String, required: true },
    batterId: { type: String, default: '' },
    batterName: { type: String, required: true },
    nonStrikerName: { type: String, default: '' },
    bowlerId: { type: String, default: '' },
    bowlerName: { type: String, required: true },
    batterRuns: { type: Number, default: 0 },
    extraRuns: { type: Number, default: 0 },
    totalRuns: { type: Number, required: true },
    extrasType: { type: String, enum: Object.values(EXTRAS_TYPE), default: EXTRAS_TYPE.NONE },
    isLegal: { type: Boolean, default: true },
    isFour: { type: Boolean, default: false },
    isSix: { type: Boolean, default: false },
    isWicket: { type: Boolean, default: false },
    dismissalType: { type: String, default: null },
    dismissedPlayer: { type: String, default: null },
    label: { type: String, required: true },
    description: { type: String, default: '' },
    scoreAfterBall: {
      runs: { type: Number, required: true },
      wickets: { type: Number, required: true },
      legalBalls: { type: Number, required: true },
      overs: { type: String, required: true },
      runRate: { type: Number, required: true },
    },
    source: { type: String, enum: ['simulator', 'provider'], default: 'simulator' },
    timestamp: { type: Date, default: Date.now },
  },
  { timestamps: true }
);

// Required unique index: strictly one ball per (matchId, sequenceNumber)
ballSchema.index({ matchId: 1, sequenceNumber: 1 }, { unique: true });
ballSchema.index({ matchId: 1, inningsNumber: 1, overNumber: 1 });

module.exports = mongoose.models.Ball || mongoose.model('Ball', ballSchema);

