'use strict';

const mongoose = require('mongoose');

const playerSchema = new mongoose.Schema(
  {
    playerId: { type: String, required: true, unique: true, index: true },
    name: { type: String, required: true, trim: true },
    teamShortName: { type: String, required: true, index: true },
    role: { type: String, enum: ['batter', 'bowler', 'all_rounder', 'wicket_keeper'], default: 'all_rounder' },
    battingStyle: { type: String, default: 'Right-hand bat' },
    bowlingStyle: { type: String, default: 'Right-arm medium' },
    matchesPlayed: { type: Number, default: 0 },
    totalRuns: { type: Number, default: 0 },
    totalWickets: { type: Number, default: 0 },
  },
  { timestamps: true }
);

module.exports = mongoose.models.Player || mongoose.model('Player', playerSchema);

