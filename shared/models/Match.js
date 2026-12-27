'use strict';

const mongoose = require('mongoose');
const { MATCH_STATUS, MATCH_SOURCE } = require('../constants');

const teamSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    shortName: { type: String, required: true, trim: true, maxlength: 10 },
    logoUrl: { type: String, default: '' },
    color: { type: String, default: '#0f766e' },
  },
  { _id: false }
);

const matchSchema = new mongoose.Schema(
  {
    matchId: { type: String, required: true, unique: true, index: true },
    externalId: { type: String, default: null, index: true },
    source: { type: String, enum: Object.values(MATCH_SOURCE), default: MATCH_SOURCE.SIMULATOR, index: true },
    title: { type: String, required: true, trim: true },
    series: { type: String, default: 'Krikbuzz Premier League' },
    format: { type: String, enum: ['T20', 'ODI', 'TEST', 'T10', 'OTHER'], default: 'T20' },
    venue: { type: String, default: 'Wankhede Stadium, Mumbai' },
    status: { type: String, enum: Object.values(MATCH_STATUS), default: MATCH_STATUS.UPCOMING, index: true },
    statusText: { type: String, default: 'Scheduled' },
    teams: {
      teamA: { type: teamSchema, required: true },
      teamB: { type: teamSchema, required: true },
    },
    oversLimit: { type: Number, default: 20 },
    currentInnings: { type: Number, default: 1 },
    currentScore: {
      battingTeam: { type: String, default: '' },
      bowlingTeam: { type: String, default: '' },
      runs: { type: Number, default: 0 },
      wickets: { type: Number, default: 0 },
      legalBalls: { type: Number, default: 0 },
      overs: { type: String, default: '0.0' },
      runRate: { type: Number, default: 0 },
      requiredRunRate: { type: Number, default: null },
      target: { type: Number, default: null },
      striker: { type: mongoose.Schema.Types.Mixed, default: null },
      nonStriker: { type: mongoose.Schema.Types.Mixed, default: null },
      bowler: { type: mongoose.Schema.Types.Mixed, default: null },
      recentBalls: { type: [String], default: [] },
    },
    inningsSummary: { type: [mongoose.Schema.Types.Mixed], default: [] },
    lastSequence: { type: Number, default: 0 },
    ballByBallAvailable: { type: Boolean, default: true },
    providerName: { type: String, default: 'simulator' },
    providerLastSuccessAt: { type: Date, default: null },
    isStale: { type: Boolean, default: false },
    resultText: { type: String, default: '' },
    winner: { type: String, default: null },
    featured: { type: Boolean, default: false },
    scheduledAt: { type: Date, default: Date.now },
    startedAt: { type: Date, default: null },
    completedAt: { type: Date, default: null },
    lastUpdatedAt: { type: Date, default: Date.now },
  },
  { timestamps: true }
);

matchSchema.index({ status: 1, featured: -1, lastUpdatedAt: -1 });
matchSchema.index({ title: 'text', series: 'text', venue: 'text' });

module.exports = mongoose.models.Match || mongoose.model('Match', matchSchema);

