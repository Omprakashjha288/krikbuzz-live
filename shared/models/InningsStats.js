'use strict';

const mongoose = require('mongoose');

const battingEntrySchema = new mongoose.Schema(
  {
    playerId: { type: String, default: '' },
    name: { type: String, required: true },
    runs: { type: Number, default: 0 },
    balls: { type: Number, default: 0 },
    fours: { type: Number, default: 0 },
    sixes: { type: Number, default: 0 },
    strikeRate: { type: Number, default: 0 },
    isOut: { type: Boolean, default: false },
    dismissalText: { type: String, default: 'not out' },
  },
  { _id: false }
);

const bowlingEntrySchema = new mongoose.Schema(
  {
    playerId: { type: String, default: '' },
    name: { type: String, required: true },
    legalBalls: { type: Number, default: 0 },
    overs: { type: String, default: '0.0' },
    maidens: { type: Number, default: 0 },
    runsConceded: { type: Number, default: 0 },
    wickets: { type: Number, default: 0 },
    wides: { type: Number, default: 0 },
    noBalls: { type: Number, default: 0 },
    economy: { type: Number, default: 0 },
  },
  { _id: false }
);

const fallOfWicketSchema = new mongoose.Schema(
  {
    wicketNumber: { type: Number, required: true },
    runs: { type: Number, required: true },
    overs: { type: String, required: true },
    batterName: { type: String, required: true },
    dismissalType: { type: String, default: 'caught' },
  },
  { _id: false }
);

const partnershipSchema = new mongoose.Schema(
  {
    wicketNumber: { type: Number, required: true },
    batter1: { type: String, required: true },
    batter2: { type: String, required: true },
    runs: { type: Number, default: 0 },
    balls: { type: Number, default: 0 },
  },
  { _id: false }
);

const inningsStatsSchema = new mongoose.Schema(
  {
    matchId: { type: String, required: true, index: true },
    inningsNumber: { type: Number, required: true },
    battingTeam: { type: String, required: true },
    bowlingTeam: { type: String, required: true },
    runs: { type: Number, default: 0 },
    wickets: { type: Number, default: 0 },
    legalBalls: { type: Number, default: 0 },
    overs: { type: String, default: '0.0' },
    runRate: { type: Number, default: 0 },
    extras: {
      wides: { type: Number, default: 0 },
      noBalls: { type: Number, default: 0 },
      byes: { type: Number, default: 0 },
      legByes: { type: Number, default: 0 },
      total: { type: Number, default: 0 },
    },
    batting: { type: [battingEntrySchema], default: [] },
    bowling: { type: [bowlingEntrySchema], default: [] },
    fallOfWickets: { type: [fallOfWicketSchema], default: [] },
    partnerships: { type: [partnershipSchema], default: [] },
    overRuns: { type: Map, of: Number, default: {} },
    isCompleted: { type: Boolean, default: false },
  },
  { timestamps: true }
);

inningsStatsSchema.index({ matchId: 1, inningsNumber: 1 }, { unique: true });

module.exports = mongoose.models.InningsStats || mongoose.model('InningsStats', inningsStatsSchema);

