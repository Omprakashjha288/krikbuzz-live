'use strict';

const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const {
  createLogger,
  createMetricsRegistry,
  errors,
  auth,
  constants,
  db,
  models,
} = require('@krikbuzz/shared');
const { claimEventProcessing } = require('@krikbuzz/shared/utilities/outbox');

const { asyncHandler, AppError } = errors;

function createNotificationApp(deps = {}) {
  const logger = deps.logger || createLogger('notification-service');
  const metrics = deps.metrics || createMetricsRegistry('notification-service');
  const Notification = deps.Notification || models.Notification;
  const rabbitmq = deps.rabbitmq || null;
  const claimEvent = deps.claimEvent || claimEventProcessing;
  const healthCheck = deps.healthCheck || (() => db.getMongoHealth());

  async function handleEvent(event) {
    const shouldProcess = await claimEvent(event, 'notification-service');
    if (!shouldProcess) return;

    if (event.type === constants.EVENT_TYPES.MATCH_STARTED) {
      await Notification.create({
        matchId: event.payload.matchId,
        type: 'match_started',
        title: 'Match Started',
        message: `${event.payload.title || event.payload.matchId} is now live!`,
        metadata: event.payload,
      });
    } else if (event.type === constants.EVENT_TYPES.MATCH_COMPLETED) {
      await Notification.create({
        matchId: event.payload.matchId,
        type: 'match_completed',
        title: 'Match Completed',
        message: event.payload.resultText || 'Match has finished.',
        metadata: event.payload,
      });
    } else if (event.type === constants.EVENT_TYPES.WICKET_FALLEN) {
      const ball = event.payload.ball || {};
      await Notification.create({
        matchId: event.payload.matchId,
        type: 'wicket_fallen',
        title: 'WICKET!',
        message: ball.description || `${ball.dismissedPlayer || 'Batter'} is out!`,
        metadata: { sequenceNumber: ball.sequenceNumber, overNotation: ball.overNotation },
      });
    } else if (event.type === constants.EVENT_TYPES.PREDICTION_SCORED) {
      await Notification.create({
        userId: event.payload.userId,
        matchId: event.payload.matchId,
        type: 'prediction_scored',
        title: event.payload.points > 0 ? `+${event.payload.points} Prediction Points!` : 'Prediction Scored',
        message: `Over ${event.payload.overNumber}: actual ${event.payload.actualRuns} runs (${event.payload.actualBucket}). You earned ${event.payload.points} pts.`,
        metadata: event.payload,
      });
    }
  }

  const app = express();
  app.use(helmet());
  app.use(cors());
  app.use(express.json());
  app.use(errors.requestIdMiddleware);
  app.use(metrics.metricsMiddleware);

  app.get('/health', (_req, res) => {
    res.json({
      service: 'notification-service',
      status: 'up',
      dependencies: {
        mongodb: healthCheck(),
        rabbitmq: rabbitmq ? rabbitmq.getHealth() : { status: 'not_configured' },
      },
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/metrics', metrics.metricsEndpoint);

  app.get(
    '/api/notifications',
    auth.authenticate,
    asyncHandler(async (req, res) => {
      const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 20));
      const notifications = await Notification.find({
        $or: [{ userId: req.user.id }, { userId: null }],
      })
        .sort({ createdAt: -1 })
        .limit(limit)
        .lean();
      res.json({ success: true, data: { notifications } });
    })
  );

  app.patch(
    '/api/notifications/:id/read',
    auth.authenticate,
    asyncHandler(async (req, res) => {
      const updated = await Notification.findOneAndUpdate(
        { _id: req.params.id, $or: [{ userId: req.user.id }, { userId: null }] },
        { $set: { read: true } },
        { new: true }
      ).lean();
      if (!updated) throw new AppError('Notification not found.', 404, 'NOT_FOUND');
      res.json({ success: true, data: { notification: updated } });
    })
  );

  app.use(errors.createErrorHandler(logger));
  return { app, handleEvent };
}

module.exports = { createNotificationApp };

