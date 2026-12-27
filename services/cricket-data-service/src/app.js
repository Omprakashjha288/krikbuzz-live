'use strict';

const crypto = require('crypto');
const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const {
  createLogger,
  createMetricsRegistry,
  errors,
  auth,
  db,
  models,
} = require('@krikbuzz/shared');
const { createCricketAdapter } = require('./adapters/adapterFactory');

const { asyncHandler, AppError } = errors;

function computeMatchSignature(match) {
  return crypto
    .createHash('sha256')
    .update(
      JSON.stringify({
        matchId: match.matchId,
        status: match.status,
        statusText: match.statusText,
        runs: match.currentScore?.runs,
        wickets: match.currentScore?.wickets,
        overs: match.currentScore?.overs,
      })
    )
    .digest('hex');
}

function createCricketDataApp(deps = {}) {
  const logger = deps.logger || createLogger('cricket-data-service');
  const metrics = deps.metrics || createMetricsRegistry('cricket-data-service');
  const adapter = deps.adapter || createCricketAdapter({ logger, metrics });
  const redisClient = deps.redisClient || null;
  const Match = deps.Match || models.Match;
  const ScoreSnapshot = deps.ScoreSnapshot || models.ScoreSnapshot;
  const cacheTtlSec = Number(process.env.CRICKET_CACHE_TTL_SECONDS) || 25;
  const healthCheck = deps.healthCheck || (() => db.getMongoHealth());

  const state = {
    lastSuccessAt: null,
    lastErrorAt: null,
    lastErrorMessage: null,
    failureCount: 0,
    syncCount: 0,
    lastSignatures: new Map(),
  };

  async function getCachedOrFetch(cacheKey, fetcher) {
    if (redisClient) {
      try {
        const cached = await redisClient.get(cacheKey);
        if (cached) {
          return { ...JSON.parse(cached), fromCache: true };
        }
      } catch (err) {
        logger.warn('Redis read failed for cricket cache', { error: err.message });
      }
    }

    try {
      const data = await fetcher();
      state.lastSuccessAt = new Date().toISOString();
      const result = {
        items: data,
        provider: adapter.providerName,
        lastUpdatedAt: state.lastSuccessAt,
        isStale: false,
        fromCache: false,
      };
      if (redisClient) {
        await redisClient.set(cacheKey, JSON.stringify(result), 'EX', cacheTtlSec).catch(() => {});
      }
      return result;
    } catch (err) {
      state.lastErrorAt = new Date().toISOString();
      state.lastErrorMessage = err.message;
      state.failureCount += 1;
      throw err;
    }
  }

  async function syncMatchesToDb() {
    if (!adapter.isConfigured()) {
      return {
        synced: 0,
        skipped: true,
        reason: 'CRICKET_API_KEY or CRICKET_API_BASE_URL is not configured.',
      };
    }

    const [live, recent, upcoming] = await Promise.all([
      adapter.getLiveMatches().catch(() => []),
      adapter.getRecentMatches().catch(() => []),
      adapter.getUpcomingMatches().catch(() => []),
    ]);
    const all = [...live, ...recent, ...upcoming];
    let updatedCount = 0;

    for (const m of all) {
      const sig = computeMatchSignature(m);
      if (state.lastSignatures.get(m.matchId) === sig) continue; // Deduplicate unchanged snapshots

      await Match.findOneAndUpdate(
        { matchId: m.matchId },
        { $set: { ...m, lastUpdatedAt: new Date() } },
        { upsert: true, new: true, setDefaultsOnInsert: true }
      );

      if (m.status === 'live' && m.currentScore) {
        await ScoreSnapshot.create({
          matchId: m.matchId,
          sequenceNumber: 0,
          inningsNumber: m.currentInnings || 1,
          battingTeam: m.currentScore.battingTeam || m.teams.teamA.name,
          runs: m.currentScore.runs || 0,
          wickets: m.currentScore.wickets || 0,
          legalBalls: m.currentScore.legalBalls || 0,
          overs: m.currentScore.overs || '0.0',
          runRate: m.currentScore.runRate || 0,
          statusText: m.statusText,
          source: 'provider',
        });
      }

      state.lastSignatures.set(m.matchId, sig);
      updatedCount += 1;
    }

    state.lastSuccessAt = new Date().toISOString();
    state.syncCount += 1;
    return { synced: updatedCount, totalFetched: all.length, provider: adapter.providerName };
  }

  const app = express();
  app.use(helmet());
  app.use(cors());
  app.use(express.json());
  app.use(errors.requestIdMiddleware);
  app.use(metrics.metricsMiddleware);

  app.get('/health', (_req, res) => {
    res.json({
      service: 'cricket-data-service',
      status: 'up',
      provider: {
        name: adapter.providerName,
        configured: adapter.isConfigured(),
        lastSuccessAt: state.lastSuccessAt,
        lastErrorAt: state.lastErrorAt,
        failureCount: state.failureCount,
      },
      dependencies: { mongodb: healthCheck() },
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/metrics', metrics.metricsEndpoint);

  app.get('/api/cricket-data/status', (_req, res) => {
    const staleThresholdMs = (Number(process.env.CRICKET_POLL_INTERVAL_MS) || 30000) * 3;
    const isStale = state.lastSuccessAt
      ? Date.now() - new Date(state.lastSuccessAt).getTime() > staleThresholdMs
      : true;

    res.json({
      success: true,
      data: {
        provider: adapter.providerName,
        configured: adapter.isConfigured(),
        lastSuccessAt: state.lastSuccessAt,
        lastErrorAt: state.lastErrorAt,
        lastErrorMessage: state.lastErrorMessage,
        failureCount: state.failureCount,
        syncCount: state.syncCount,
        isStale,
        notice: adapter.isConfigured()
          ? 'Real cricket data provider configured.'
          : 'No third-party CRICKET_API_KEY configured. Real matches unavailable until key is added to .env; demo simulator remains active.',
      },
    });
  });

  app.get(
    '/api/cricket-data/live',
    asyncHandler(async (_req, res) => {
      if (!adapter.isConfigured()) {
        return res.json({
          success: true,
          data: {
            items: [],
            configured: false,
            provider: adapter.providerName,
            message: 'Third-party cricket API key is not configured.',
          },
        });
      }
      const result = await getCachedOrFetch('cricket:live', () => adapter.getLiveMatches());
      res.json({ success: true, data: result });
    })
  );

  app.get(
    '/api/cricket-data/recent',
    asyncHandler(async (_req, res) => {
      if (!adapter.isConfigured()) {
        return res.json({
          success: true,
          data: { items: [], configured: false, provider: adapter.providerName },
        });
      }
      const result = await getCachedOrFetch('cricket:recent', () => adapter.getRecentMatches());
      res.json({ success: true, data: result });
    })
  );

  app.get(
    '/api/cricket-data/upcoming',
    asyncHandler(async (_req, res) => {
      if (!adapter.isConfigured()) {
        return res.json({
          success: true,
          data: { items: [], configured: false, provider: adapter.providerName },
        });
      }
      const result = await getCachedOrFetch('cricket:upcoming', () => adapter.getUpcomingMatches());
      res.json({ success: true, data: result });
    })
  );

  app.get(
    '/api/cricket-data/matches/:externalId/scorecard',
    asyncHandler(async (req, res) => {
      if (!adapter.isConfigured()) {
        throw new AppError('Cricket data provider API key is not configured.', 503, 'PROVIDER_NOT_CONFIGURED');
      }
      const scorecard = await adapter.getScorecard(req.params.externalId);
      res.json({ success: true, data: scorecard });
    })
  );

  app.post(
    '/api/cricket-data/sync',
    auth.requireAdminOrInternal,
    asyncHandler(async (_req, res) => {
      const result = await syncMatchesToDb();
      res.json({ success: true, data: result });
    })
  );

  app.use(errors.createErrorHandler(logger));
  return { app, syncMatchesToDb, state, adapter };
}

module.exports = { createCricketDataApp, computeMatchSignature };

