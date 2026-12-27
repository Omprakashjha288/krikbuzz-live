'use strict';

const mongoose = require('mongoose');
const { MODERATION_STATUS } = require('../constants');

const chatSchema = new mongoose.Schema(
  {
    matchId: { type: String, required: true, index: true },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    userName: { type: String, required: true },
    userRole: { type: String, default: 'fan' },
    message: { type: String, required: true, trim: true, maxlength: 500 },
    moderationStatus: {
      type: String,
      enum: Object.values(MODERATION_STATUS),
      default: MODERATION_STATUS.APPROVED,
      index: true,
    },
    moderationReason: { type: String, default: '' },
    moderatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    timestamp: { type: Date, default: Date.now, index: true },
  },
  { timestamps: true }
);

chatSchema.index({ matchId: 1, timestamp: -1 });

module.exports = mongoose.models.Chat || mongoose.model('Chat', chatSchema);

