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
  events,
  db,
  models,
  createOutboxRelay,
} = require('@krikbuzz/shared');
const { enqueueOutboxEvent } = require('@krikbuzz/shared/utilities/outbox');
const { CricketEngine } = require('./engine/CricketEngine');

const { asyncHandler, AppError } = errors;

function createSimulatorService(deps = {}) {
  const logger = deps.logger || createLogger('simulator-service');
  const metrics = deps.metrics || createMetricsRegistry('simulator-service');
  const rabbitmq = deps.rabbitmq || null;
  const intervalMs = Number(process.env.SIMULATOR_BALL_INTERVAL_MS) || 3000;
  const oversLimit = Number(process.env.SIMULATOR_MATCH_OVERS) || 20;

  const engine = deps.engine || new CricketEngine({ matchId: 'demo-live-001', oversLimit });
  const Match = deps.Match || models.Match;
  const Ball = deps.Ball || models.Ball;
  const InningsStats = deps.InningsStats || models.InningsStats;
  const ScoreSnapshot = deps.ScoreSnapshot || models.ScoreSnapshot;
  const runTransaction = deps.withTransaction || db.withTransaction;
  const enqueueEvent = deps.enqueueEvent || enqueueOutboxEvent;
  const healthCheck = deps.healthCheck || (() => db.getMongoHealth());
  const useOutboxRelay = deps.enableOutboxRelay !== false && Boolean(rabbitmq);

  let timer = null;
  let running = false;
  let isTicking = false;
  let tickCount = 0;
  let missedDeadlines = 0;
  let lastLatencyMs = 0;
  let lastTickAt = null;
  let currentIntervalMs = intervalMs;
  const outboxRelay = useOutboxRelay ? createOutboxRelay({ rabbitmq, logger, intervalMs: 350 }) : null;

  async function persistAndEmit(result) {
    const { ball, matchSnapshot, inningsSnapshot, completedOver, isMatchComplete } = result;

    const ballEvent = events.createEvent(
      constants.EVENT_TYPES.BALL_CREATED,
      { ...ball, completedOver },
      { source: 'simulator-service' }
    );
    const scoreEvent = events.createEvent(
      constants.EVENT_TYPES.SCORE_UPDATED,
      {
        matchId: matchSnapshot.matchId,
        sequenceNumber: ball.sequenceNumber,
        currentScore: matchSnapshot.currentScore,
        inningsSummary: matchSnapshot.inningsSummary,
        statusText: matchSnapshot.statusText,
        status: matchSnapshot.status,
      },
      { source: 'simulator-service' }
    );
    const commentaryEvent = events.createEvent(
      constants.EVENT_TYPES.COMMENTARY_REQUESTED,
      { ball, matchContext: { title: matchSnapshot.title, target: matchSnapshot.currentScore.target, statusText: matchSnapshot.statusText } },
      { source: 'simulator-service' }
    );

    const outboxEvents = [ballEvent, scoreEvent, commentaryEvent];
    if (ball.isWicket) {
      outboxEvents.push(
        events.createEvent(constants.EVENT_TYPES.WICKET_FALLEN, { matchId: ball.matchId, ball }, { source: 'simulator-service' })
      );
    }
    if (isMatchComplete) {
      outboxEvents.push(
        events.createEvent(
          constants.EVENT_TYPES.MATCH_COMPLETED,
          { matchId: matchSnapshot.matchId, winner: matchSnapshot.winner, resultText: matchSnapshot.resultText },
          { source: 'simulator-service' }
        )
      );
    }

    // Persist atomically via MongoDB transaction + transactional outbox
    await runTransaction(async (session) => {
      const opts = session ? { session } : {};
      await Ball.create([ball], opts);
      await Match.findOneAndUpdate(
        { matchId: matchSnapshot.matchId },
        { $set: matchSnapshot },
        { upsert: true, new: true, setDefaultsOnInsert: true, ...opts }
      );
      await InningsStats.findOneAndUpdate(
        { matchId: inningsSnapshot.matchId, inningsNumber: inningsSnapshot.inningsNumber },
        { $set: inningsSnapshot },
        { upsert: true, new: true, setDefaultsOnInsert: true, ...opts }
      );
      await ScoreSnapshot.create(
        [
          {
            matchId: matchSnapshot.matchId,
            sequenceNumber: ball.sequenceNumber,
            inningsNumber: ball.inningsNumber,
            battingTeam: ball.battingTeam,
            runs: ball.scoreAfterBall.runs,
            wickets: ball.scoreAfterBall.wickets,
            legalBalls: ball.scoreAfterBall.legalBalls,
            overs: ball.scoreAfterBall.overs,
            runRate: ball.scoreAfterBall.runRate,
            statusText: matchSnapshot.statusText,
            source: 'simulator',
          },
        ],
        opts
      );

      for (const evt of outboxEvents) {
        await enqueueEvent(evt, session);
      }
    });

    // Trigger immediate outbox flush so live updates reach WebSocket quickly
    if (outboxRelay) {
      outboxRelay.flushOnce().catch(() => {});
    }
  }

  async function runTick() {
    // Non-overlapping lock guarantees sequential delivery order per match
    if (isTicking) {
      missedDeadlines += 1;
      logger.warn('Simulator tick skipped: previous delivery still processing', { missedDeadlines });
      return;
    }

    isTicking = true;
    const start = Date.now();
    try {
      if (engine.status === constants.MATCH_STATUS.COMPLETED) {
        logger.info('Demo match completed; auto-restarting fresh match in next cycle');
        engine.reset();
        await Ball.deleteMany({ matchId: engine.matchId });
        await InningsStats.deleteMany({ matchId: engine.matchId });
        await ScoreSnapshot.deleteMany({ matchId: engine.matchId });
        const startEvent = events.createEvent(
          constants.EVENT_TYPES.MATCH_STARTED,
          { matchId: engine.matchId, title: `${engine.teamA.name} vs ${engine.teamB.name}` },
          { source: 'simulator-service' }
        );
        await enqueueEvent(startEvent);
      }

      const result = engine.nextBall();
      if (result) {
        await persistAndEmit(result);
        tickCount += 1;
      }

      lastLatencyMs = Date.now() - start;
      lastTickAt = new Date().toISOString();
      metrics.simulatorDeliveryLatency.observe(lastLatencyMs / 1000);

      if (lastLatencyMs > currentIntervalMs) {
        missedDeadlines += 1;
        logger.warn('Simulator missed delivery deadline', {
          lastLatencyMs,
          targetIntervalMs: currentIntervalMs,
          missedDeadlines,
        });
      }
    } catch (err) {
      logger.error('Simulator tick failed', { error: err.message });
    } finally {
      isTicking = false;
    }
  }

  function startLoop() {
    if (running) return false;
    running = true;
    if (outboxRelay) outboxRelay.start();
    runTick();
    timer = setInterval(runTick, currentIntervalMs);
    logger.info('Simulator started', { intervalMs: currentIntervalMs, matchId: engine.matchId });
    return true;
  }

  function stopLoop() {
    if (!running) return false;
    running = false;
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
    logger.info('Simulator stopped');
    return true;
  }

  async function resetMatch() {
    const wasRunning = running;
    stopLoop();
    engine.reset();
    await Ball.deleteMany({ matchId: engine.matchId });
    await InningsStats.deleteMany({ matchId: engine.matchId });
    await ScoreSnapshot.deleteMany({ matchId: engine.matchId });
    const snapshot = engine.buildMatchSnapshot(engine.getCurrentInnings());
    await Match.findOneAndUpdate(
      { matchId: engine.matchId },
      { $set: snapshot },
      { upsert: true, new: true }
    );
    if (wasRunning) startLoop();
    return snapshot;
  }

  const app = express();
  app.use(helmet());
  app.use(cors());
  app.use(express.json());
  app.use(errors.requestIdMiddleware);
  app.use(metrics.metricsMiddleware);

  app.get('/health', (_req, res) => {
    res.json({
      service: 'simulator-service',
      status: 'up',
      running,
      matchId: engine.matchId,
      sequenceNumber: engine.sequenceNumber,
      lastLatencyMs,
      missedDeadlines,
      dependencies: {
        mongodb: healthCheck(),
        rabbitmq: rabbitmq ? rabbitmq.getHealth() : { status: 'not_configured' },
      },
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/metrics', metrics.metricsEndpoint);

  app.get('/api/simulator/status', (_req, res) => {
    res.json({
      success: true,
      data: {
        running,
        matchId: engine.matchId,
        status: engine.status,
        sequenceNumber: engine.sequenceNumber,
        intervalMs: currentIntervalMs,
        tickCount,
        missedDeadlines,
        lastLatencyMs,
        lastTickAt,
        probabilities: engine.probabilities,
      },
    });
  });

  app.post('/api/simulator/start', auth.requireAdminOrInternal, (_req, res) => {
    const started = startLoop();
    res.json({ success: true, data: { running: true, alreadyRunning: !started } });
  });

  app.post('/api/simulator/stop', auth.requireAdminOrInternal, (_req, res) => {
    const stopped = stopLoop();
    res.json({ success: true, data: { running: false, alreadyStopped: !stopped } });
  });

  app.post(
    '/api/simulator/reset',
    auth.requireAdminOrInternal,
    asyncHandler(async (_req, res) => {
      const snapshot = await resetMatch();
      res.json({ success: true, data: { match: snapshot } });
    })
  );

  app.patch('/api/simulator/config', auth.requireAdminOrInternal, (req, res) => {
    const { intervalMs: nextInterval, probabilities } = req.body || {};
    if (nextInterval !== undefined) {
      const ms = Number(nextInterval);
      if (!Number.isFinite(ms) || ms < 1000 || ms > 15000) {
        throw new AppError('intervalMs must be between 1000 and 15000.', 400, 'VALIDATION_ERROR');
      }
      currentIntervalMs = ms;
      if (running) {
        stopLoop();
        startLoop();
      }
    }
    if (probabilities && typeof probabilities === 'object') {
      engine.setProbabilities(probabilities);
    }
    res.json({
      success: true,
      data: { intervalMs: currentIntervalMs, probabilities: engine.probabilities },
    });
  });

  app.use(errors.createErrorHandler(logger));

  return { app, engine, startLoop, stopLoop, resetMatch, outboxRelay };
}

module.exports = { createSimulatorService };

