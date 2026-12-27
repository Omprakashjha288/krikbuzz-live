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
  constants,
  db,
  models,
} = require('@krikbuzz/shared');

const { AppError, asyncHandler } = errors;

function createMatchApp(deps = {}) {
  const logger = deps.logger || createLogger('match-service');
  const metrics = deps.metrics || createMetricsRegistry('match-service');
  const Match = deps.Match || models.Match;
  const Ball = deps.Ball || models.Ball;
  const InningsStats = deps.InningsStats || models.InningsStats;
  const ScoreSnapshot = deps.ScoreSnapshot || models.ScoreSnapshot;
  const Commentary = deps.Commentary || models.Commentary;

  const app = express();
  app.use(helmet());
  app.use(cors());
  app.use(express.json({ limit: '1mb' }));
  app.use(errors.requestIdMiddleware);
  app.use(metrics.metricsMiddleware);

  async function timedQuery(operation, collection, fn) {
    const start = process.hrtime.bigint();
    try {
      return await fn();
    } finally {
      const sec = Number(process.hrtime.bigint() - start) / 1e9;
      metrics.mongoQueryDuration.observe({ operation, collection }, sec);
    }
  }

  app.get('/health', (_req, res) => {
    const mongo = deps.healthCheck ? deps.healthCheck() : db.getMongoHealth();
    const ok = mongo.status === 'up';
    res.status(ok ? 200 : 503).json({
      service: 'match-service',
      status: ok ? 'up' : 'degraded',
      dependencies: { mongodb: mongo },
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/metrics', metrics.metricsEndpoint);

  // List matches with filtering & search
  app.get(
    '/api/matches',
    asyncHandler(async (req, res) => {
      const filter = {};
      if (req.query.status && Object.values(constants.MATCH_STATUS).includes(req.query.status)) {
        filter.status = req.query.status;
      }
      if (req.query.source && Object.values(constants.MATCH_SOURCE).includes(req.query.source)) {
        filter.source = req.query.source;
      }
      if (req.query.featured === 'true') {
        filter.featured = true;
      }
      const search = validators.sanitizeString(req.query.search || '', 100);
      if (search) {
        filter.$or = [
          { title: { $regex: search, $options: 'i' } },
          { series: { $regex: search, $options: 'i' } },
          { venue: { $regex: search, $options: 'i' } },
          { 'teams.teamA.name': { $regex: search, $options: 'i' } },
          { 'teams.teamB.name': { $regex: search, $options: 'i' } },
        ];
      }

      const page = Math.max(1, Number(req.query.page) || 1);
      const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 30));
      const skip = (page - 1) * limit;

      const [matches, total] = await timedQuery('find', 'matches', () =>
        Promise.all([
          Match.find(filter)
            .sort({ featured: -1, status: 1, lastUpdatedAt: -1 })
            .skip(skip)
            .limit(limit)
            .lean(),
          Match.countDocuments(filter),
        ])
      );

      res.json({
        success: true,
        data: { matches, total, page, limit },
      });
    })
  );

  // Single match details
  app.get(
    '/api/matches/:matchId',
    asyncHandler(async (req, res) => {
      const match = await timedQuery('findOne', 'matches', () =>
        Match.findOne({ matchId: req.params.matchId }).lean()
      );
      if (!match) {
        throw new AppError('Match not found.', 404, 'MATCH_NOT_FOUND');
      }
      res.json({ success: true, data: { match } });
    })
  );

  // Full scorecard
  app.get(
    '/api/matches/:matchId/scorecard',
    asyncHandler(async (req, res) => {
      const match = await Match.findOne({ matchId: req.params.matchId }).lean();
      if (!match) {
        throw new AppError('Match not found.', 404, 'MATCH_NOT_FOUND');
      }
      const innings = await timedQuery('find', 'innings_stats', () =>
        InningsStats.find({ matchId: req.params.matchId }).sort({ inningsNumber: 1 }).lean()
      );
      res.json({
        success: true,
        data: {
          matchId: match.matchId,
          title: match.title,
          status: match.status,
          source: match.source,
          ballByBallAvailable: match.ballByBallAvailable,
          isStale: match.isStale,
          lastUpdatedAt: match.lastUpdatedAt,
          innings,
        },
      });
    })
  );

  // Ball-by-ball events (supports ?since=<seq> for replay in strictly ascending order)
  app.get(
    '/api/matches/:matchId/balls',
    asyncHandler(async (req, res) => {
      const matchId = req.params.matchId;
      const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 60));
      const filter = { matchId };

      if (req.query.innings) {
        filter.inningsNumber = Number(req.query.innings);
      }

      const hasSince = req.query.since !== undefined && req.query.since !== '';
      const since = hasSince ? Number(req.query.since) : 0;
      const sortOrder = hasSince ? 1 : -1;

      if (hasSince && Number.isFinite(since)) {
        filter.sequenceNumber = { $gt: since };
      }

      const balls = await timedQuery('find', 'balls', () =>
        Ball.find(filter).sort({ sequenceNumber: sortOrder }).limit(limit).lean()
      );

      // Attach any existing commentary by ballSequence
      const seqs = balls.map((b) => b.sequenceNumber);
      const commentaries = seqs.length
        ? await Commentary.find({ matchId, ballSequence: { $in: seqs } }).lean()
        : [];
      const commentaryMap = new Map(commentaries.map((c) => [c.ballSequence, c]));

      const enriched = balls.map((ball) => ({
        ...ball,
        commentary: commentaryMap.get(ball.sequenceNumber) || null,
      }));

      res.json({
        success: true,
        data: {
          matchId,
          balls: enriched,
          count: enriched.length,
        },
      });
    })
  );

  // Score snapshots
  app.get(
    '/api/matches/:matchId/snapshots',
    asyncHandler(async (req, res) => {
      const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 30));
      const snapshots = await ScoreSnapshot.find({ matchId: req.params.matchId })
        .sort({ capturedAt: -1 })
        .limit(limit)
        .lean();
      res.json({ success: true, data: { snapshots } });
    })
  );

  // Commentary feed
  app.get(
    '/api/matches/:matchId/commentary',
    asyncHandler(async (req, res) => {
      const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 40));
      const commentary = await Commentary.find({ matchId: req.params.matchId })
        .sort({ ballSequence: -1 })
        .limit(limit)
        .lean();
      res.json({ success: true, data: { commentary } });
    })
  );

  // Admin/Internal: create or upsert match
  app.post(
    '/api/matches',
    auth.requireAdminOrInternal,
    asyncHandler(async (req, res) => {
      const body = req.body || {};
      if (!body.matchId || !body.title || !body.teams?.teamA?.name || !body.teams?.teamB?.name) {
        throw new AppError('matchId, title, and teams (teamA, teamB) are required.', 400, 'VALIDATION_ERROR');
      }

      const match = await Match.findOneAndUpdate(
        { matchId: body.matchId },
        { $set: { ...body, lastUpdatedAt: new Date() } },
        { upsert: true, new: true, setDefaultsOnInsert: true }
      ).lean();

      logger.info('Match created/upserted', { matchId: match.matchId });
      res.status(201).json({ success: true, data: { match } });
    })
  );

  // Admin/Internal: update match
  app.patch(
    '/api/matches/:matchId',
    auth.requireAdminOrInternal,
    asyncHandler(async (req, res) => {
      const allowedFields = [
        'title',
        'series',
        'venue',
        'status',
        'statusText',
        'featured',
        'resultText',
        'winner',
        'isStale',
      ];
      const updates = {};
      for (const field of allowedFields) {
        if (req.body && req.body[field] !== undefined) {
          updates[field] = req.body[field];
        }
      }
      updates.lastUpdatedAt = new Date();

      const match = await Match.findOneAndUpdate(
        { matchId: req.params.matchId },
        { $set: updates },
        { new: true }
      ).lean();

      if (!match) {
        throw new AppError('Match not found.', 404, 'MATCH_NOT_FOUND');
      }
      res.json({ success: true, data: { match } });
    })
  );

  // Admin: delete match
  app.delete(
    '/api/matches/:matchId',
    auth.authenticate,
    auth.authorizeRoles(constants.ROLES.ADMIN),
    asyncHandler(async (req, res) => {
      const deleted = await Match.findOneAndDelete({ matchId: req.params.matchId }).lean();
      if (!deleted) {
        throw new AppError('Match not found.', 404, 'MATCH_NOT_FOUND');
      }
      res.json({ success: true, data: { deletedMatchId: req.params.matchId } });
    })
  );

  app.use(errors.createErrorHandler(logger));
  return app;
}

module.exports = { createMatchApp };

