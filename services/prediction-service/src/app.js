'use strict';

const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const {
  createLogger,
  createMetricsRegistry,
  errors,
  auth,
  validators,
  cricketMath,
  constants,
  events,
  db,
  models,
} = require('@krikbuzz/shared');
const { claimEventProcessing, enqueueOutboxEvent } = require('@krikbuzz/shared/utilities/outbox');

const { AppError, asyncHandler } = errors;

function isOverLocked(match, inningsNumber, overNumber) {
  if (!match) return true;
  if (match.status === constants.MATCH_STATUS.COMPLETED || match.status === constants.MATCH_STATUS.ABANDONED) {
    return true;
  }
  const currentInnings = Number(match.currentInnings) || 1;
  if (inningsNumber < currentInnings) return true;
  if (inningsNumber > currentInnings) return false;

  const legalBalls = Number(match.currentScore?.legalBalls) || 0;
  // Over N starts when (N - 1) * 6 legal balls have been bowled -> lock predictions at or after over start
  const overStartLegalBall = (overNumber - 1) * 6;
  return legalBalls > overStartLegalBall;
}

function createPredictionApp(deps = {}) {
  const logger = deps.logger || createLogger('prediction-service');
  const metrics = deps.metrics || createMetricsRegistry('prediction-service');
  const Match = deps.Match || models.Match;
  const Prediction = deps.Prediction || models.Prediction;
  const User = deps.User || models.User;
  const rabbitmq = deps.rabbitmq || null;
  const claimEvent = deps.claimEvent || claimEventProcessing;
  const healthCheck = deps.healthCheck || (() => db.getMongoHealth());

  /**
   * Score all pending predictions for a completed over.
   */
  async function scoreOver(matchId, inningsNumber, overNumber, actualRuns) {
    const pending = await Prediction.find({
      matchId,
      inningsNumber,
      overNumber,
      status: 'pending',
    });

    let scoredCount = 0;
    for (const pred of pending) {
      const result = cricketMath.scorePrediction(pred.bucket, actualRuns);
      pred.status = 'scored';
      pred.actualRuns = actualRuns;
      pred.actualBucket = result.actualBucket;
      pred.pointsAwarded = result.points;
      pred.outcome = result.outcome;
      pred.scoredAt = new Date();
      await pred.save();

      await User.findByIdAndUpdate(pred.userId, {
        $inc: { points: result.points, predictionsCount: 1 },
      });

      const evt = events.createEvent(
        constants.EVENT_TYPES.PREDICTION_SCORED,
        {
          matchId,
          predictionId: String(pred._id),
          userId: String(pred.userId),
          userName: pred.userName,
          inningsNumber,
          overNumber,
          predictedBucket: pred.bucket,
          actualRuns,
          actualBucket: result.actualBucket,
          points: result.points,
          outcome: result.outcome,
        },
        { source: 'prediction-service' }
      );

      if (rabbitmq && rabbitmq.connected) {
        await rabbitmq.publish(evt).catch(() => enqueueOutboxEvent(evt));
      }
      scoredCount += 1;
    }

    if (scoredCount > 0) {
      logger.info('Scored over predictions', { matchId, inningsNumber, overNumber, actualRuns, scoredCount });
    }
    return scoredCount;
  }

  async function handleEvent(event) {
    if (event.type !== constants.EVENT_TYPES.BALL_CREATED) return;
    const completedOver = event.payload?.completedOver;
    if (!completedOver) return;

    const shouldProcess = await claimEvent(event, 'prediction-service');
    if (!shouldProcess) return;

    await scoreOver(
      completedOver.matchId,
      completedOver.inningsNumber,
      completedOver.overNumber,
      completedOver.actualRuns
    );
  }

  const app = express();
  app.use(helmet());
  app.use(cors());
  app.use(express.json());
  app.use(errors.requestIdMiddleware);
  app.use(metrics.metricsMiddleware);

  app.get('/health', (_req, res) => {
    res.json({
      service: 'prediction-service',
      status: 'up',
      dependencies: {
        mongodb: healthCheck(),
        rabbitmq: rabbitmq ? rabbitmq.getHealth() : { status: 'not_configured' },
      },
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/metrics', metrics.metricsEndpoint);

  // Submit a prediction (authenticated, server-side lock enforced)
  app.post(
    '/api/predictions',
    auth.authenticate,
    asyncHandler(async (req, res) => {
      const { valid, errors: validationErrors, data } = validators.validatePredictionInput(req.body);
      if (!valid) {
        throw new AppError('Validation failed.', 400, 'VALIDATION_ERROR', validationErrors);
      }

      const match = await Match.findOne({ matchId: data.matchId }).lean();
      if (!match) {
        throw new AppError('Match not found.', 404, 'MATCH_NOT_FOUND');
      }

      if (isOverLocked(match, data.inningsNumber, data.overNumber)) {
        throw new AppError(
          `Predictions for innings ${data.inningsNumber}, over ${data.overNumber} are locked.`,
          409,
          'PREDICTION_LOCKED'
        );
      }

      const existing = await Prediction.findOne({
        userId: req.user.id,
        matchId: data.matchId,
        inningsNumber: data.inningsNumber,
        overNumber: data.overNumber,
      }).lean();
      if (existing) {
        throw new AppError('You have already submitted a prediction for this over.', 409, 'DUPLICATE_PREDICTION');
      }

      const prediction = await Prediction.create({
        userId: req.user.id,
        userName: req.user.name,
        matchId: data.matchId,
        inningsNumber: data.inningsNumber,
        overNumber: data.overNumber,
        bucket: data.bucket,
        status: 'pending',
      });

      res.status(201).json({ success: true, data: { prediction } });
    })
  );

  // Current user's predictions
  app.get(
    '/api/predictions/my',
    auth.authenticate,
    asyncHandler(async (req, res) => {
      const filter = { userId: req.user.id };
      if (req.query.matchId) filter.matchId = String(req.query.matchId);
      const predictions = await Prediction.find(filter).sort({ createdAt: -1 }).limit(100).lean();
      res.json({ success: true, data: { predictions } });
    })
  );

  // Aggregated bucket distribution for a match over
  app.get(
    '/api/predictions/match/:matchId',
    asyncHandler(async (req, res) => {
      const matchId = req.params.matchId;
      const match = await Match.findOne({ matchId }).lean();
      const currentInnings = Number(req.query.innings || match?.currentInnings || 1);
      const legalBalls = Number(match?.currentScore?.legalBalls || 0);
      const nextOver = Number(req.query.over || cricketMath.getCurrentOverNumber(legalBalls) + (legalBalls % 6 === 0 && legalBalls > 0 ? 0 : 1));

      const preds = await Prediction.find({
        matchId,
        inningsNumber: currentInnings,
        overNumber: nextOver,
      }).lean();

      const counts = { '0-5': 0, '6-10': 0, '11+': 0 };
      for (const p of preds) {
        if (counts[p.bucket] !== undefined) counts[p.bucket] += 1;
      }

      res.json({
        success: true,
        data: {
          matchId,
          inningsNumber: currentInnings,
          targetOver: nextOver,
          locked: match ? isOverLocked(match, currentInnings, nextOver) : false,
          totalPredictions: preds.length,
          buckets: counts,
        },
      });
    })
  );

  // Global leaderboard
  app.get(
    '/api/predictions/leaderboard',
    asyncHandler(async (req, res) => {
      const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 25));
      const users = await User.find({ isActive: true })
        .sort({ points: -1, predictionsCount: -1, createdAt: 1 })
        .limit(limit)
        .select('name points predictionsCount role createdAt')
        .lean();

      const leaderboard = users.map((u, idx) => ({
        rank: idx + 1,
        userId: String(u._id),
        name: u.name,
        points: u.points || 0,
        predictionsCount: u.predictionsCount || 0,
      }));

      res.json({ success: true, data: { leaderboard } });
    })
  );

  app.use(errors.createErrorHandler(logger));
  return { app, scoreOver, handleEvent, isOverLocked };
}

module.exports = { createPredictionApp, isOverLocked };

