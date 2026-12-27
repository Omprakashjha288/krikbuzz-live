'use strict';

const http = require('http');
const { URL } = require('url');
const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const { WebSocketServer, WebSocket } = require('ws');
const {
  createLogger,
  createMetricsRegistry,
  errors,
  constants,
  db,
  redis,
  models,
} = require('@krikbuzz/shared');

const MAX_REPLAY_BUFFER_SIZE = 500;
const MAX_WS_BUFFERED_BYTES = 256 * 1024; // 256 KB backpressure limit per client

/**
 * Default MongoDB-backed persistence adapter for WebSocket replay.
 */
function createDefaultBallStore() {
  return {
    async getHighWaterSequence(matchId) {
      const latest = await models.Ball.findOne({ matchId })
        .sort({ sequenceNumber: -1 })
        .select('sequenceNumber')
        .lean();
      return latest ? latest.sequenceNumber : 0;
    },
    async getMissedBalls(matchId, sinceSeq, highWaterSeq) {
      if (highWaterSeq <= sinceSeq) return [];
      return models.Ball.find({
        matchId,
        sequenceNumber: { $gt: sinceSeq, $lte: highWaterSeq },
      })
        .sort({ sequenceNumber: 1 })
        .limit(MAX_REPLAY_BUFFER_SIZE)
        .lean();
    },
  };
}

function createLiveFeedServer(deps = {}) {
  const logger = deps.logger || createLogger('live-feed-service');
  const metrics = deps.metrics || createMetricsRegistry('live-feed-service');
  const ballStore = deps.ballStore || createDefaultBallStore();
  const redisPub = deps.redisPub || null;
  const redisSub = deps.redisSub || null;
  const rabbitmq = deps.rabbitmq || null;
  const instanceId = deps.instanceId || `live-feed-${process.pid}`;

  // Map<matchId, Set<clientCtx>>
  const clientsByMatch = new Map();
  let totalConnections = 0;

  function addClient(ctx) {
    if (!clientsByMatch.has(ctx.matchId)) {
      clientsByMatch.set(ctx.matchId, new Set());
    }
    clientsByMatch.get(ctx.matchId).add(ctx);
    totalConnections += 1;
    metrics.wsConnectionsGauge.set({ match_id: ctx.matchId }, clientsByMatch.get(ctx.matchId).size);
  }

  function removeClient(ctx) {
    const set = clientsByMatch.get(ctx.matchId);
    if (set && set.delete(ctx)) {
      totalConnections = Math.max(0, totalConnections - 1);
      metrics.wsConnectionsGauge.set({ match_id: ctx.matchId }, set.size);
      if (set.size === 0) clientsByMatch.delete(ctx.matchId);
    }
  }

  function safeSend(ctx, envelope) {
    if (ctx.ws.readyState !== WebSocket.OPEN) return false;

    // Backpressure protection: drop non-critical updates or disconnect severely slow clients
    if (ctx.ws.bufferedAmount > MAX_WS_BUFFERED_BYTES) {
      logger.warn('Slow WebSocket client exceeded backpressure buffer, closing', {
        instanceId,
        matchId: ctx.matchId,
        bufferedAmount: ctx.ws.bufferedAmount,
      });
      ctx.ws.close(1013, 'Slow consumer backpressure limit exceeded');
      return false;
    }

    // Deduplication and gap detection strictly for ball events with sequenceNumber
    if (envelope.type === constants.EVENT_TYPES.BALL_CREATED) {
      const seq = Number(envelope.payload?.sequenceNumber);
      if (Number.isFinite(seq)) {
        if (ctx.deliveredBallSeqs.has(seq) || seq <= ctx.lastBallSeq) {
          return false; // Duplicate prevented
        }
        if (ctx.lastBallSeq > 0 && seq > ctx.lastBallSeq + 1) {
          // Notify client about sequence gap so it can request targeted replay if needed
          ctx.ws.send(
            JSON.stringify({
              type: 'sequence.gap',
              payload: {
                matchId: ctx.matchId,
                expectedSeq: ctx.lastBallSeq + 1,
                receivedSeq: seq,
              },
              timestamp: new Date().toISOString(),
            })
          );
        }
        ctx.lastBallSeq = seq;
        ctx.deliveredBallSeqs.add(seq);
        if (ctx.deliveredBallSeqs.size > 1000) {
          const oldest = ctx.deliveredBallSeqs.values().next().value;
          ctx.deliveredBallSeqs.delete(oldest);
        }
      }
    }

    ctx.ws.send(JSON.stringify(envelope));
    return true;
  }

  function deliverToClient(ctx, envelope) {
    if (ctx.state === 'replaying') {
      // Step 1-4 active: buffer incoming live events up to bounded capacity
      if (ctx.buffer.length < MAX_REPLAY_BUFFER_SIZE) {
        ctx.buffer.push(envelope);
      } else {
        ctx.buffer.shift();
        ctx.buffer.push(envelope);
      }
      return;
    }
    safeSend(ctx, envelope);
  }

  function broadcastLocal(envelope) {
    const matchId = envelope.payload?.matchId;
    if (!matchId) return;
    const clients = clientsByMatch.get(matchId);
    if (!clients || clients.size === 0) return;

    for (const ctx of clients) {
      deliverToClient(ctx, envelope);
    }
  }

  /**
   * Publish to Redis Pub/Sub so ALL Live Feed instances receive the event,
   * or fall back to local fan-out when running standalone/in unit tests.
   */
  async function publishBroadcast(envelope) {
    if (redisPub) {
      await redisPub.publish(constants.REDIS_CHANNELS.LIVE_FEED, JSON.stringify(envelope));
    } else {
      broadcastLocal(envelope);
    }
  }

  if (redisSub) {
    redisSub.subscribe(constants.REDIS_CHANNELS.LIVE_FEED, (err) => {
      if (err) logger.error('Failed to subscribe to Redis live feed channel', { error: err.message });
    });
    redisSub.on('message', (channel, message) => {
      if (channel !== constants.REDIS_CHANNELS.LIVE_FEED) return;
      try {
        const envelope = JSON.parse(message);
        broadcastLocal(envelope);
      } catch (err) {
        logger.error('Failed to parse Redis pub/sub message', { error: err.message });
      }
    });
  }

  const app = express();
  app.use(helmet());
  app.use(cors());
  app.use(express.json());
  app.use(errors.requestIdMiddleware);
  app.use(metrics.metricsMiddleware);

  app.get('/health', (_req, res) => {
    res.json({
      service: 'live-feed-service',
      instanceId,
      status: 'up',
      activeConnections: totalConnections,
      activeMatches: clientsByMatch.size,
      dependencies: {
        mongodb: deps.mongoHealth ? deps.mongoHealth() : db.getMongoHealth(),
        rabbitmq: rabbitmq ? rabbitmq.getHealth() : { status: 'not_configured' },
      },
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/metrics', metrics.metricsEndpoint);

  app.get('/api/live-feed/stats', (_req, res) => {
    const matchCounts = {};
    for (const [matchId, set] of clientsByMatch.entries()) {
      matchCounts[matchId] = set.size;
    }
    res.json({
      success: true,
      data: {
        instanceId,
        activeConnections: totalConnections,
        matches: matchCounts,
      },
    });
  });

  const server = http.createServer(app);
  const wss = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 });

  server.on('upgrade', (req, socket, head) => {
    try {
      const parsed = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
      if (parsed.pathname !== '/ws') {
        socket.destroy();
        return;
      }
      wss.handleUpgrade(req, socket, head, (ws) => {
        wss.emit('connection', ws, req, parsed);
      });
    } catch {
      socket.destroy();
    }
  });

  wss.on('connection', async (ws, _req, parsedUrl) => {
    const matchId = parsedUrl.searchParams.get('matchId');
    const sinceParam = parsedUrl.searchParams.get('since');
    const hasSince = sinceParam !== null && sinceParam !== '';
    const sinceSeq = hasSince ? Math.max(0, Number(sinceParam) || 0) : null;

    if (!matchId) {
      ws.close(1008, 'matchId query parameter is required');
      return;
    }

    // Step 1: Register the client in 'replaying' mode with an event buffer
    const ctx = {
      ws,
      matchId,
      state: 'replaying',
      buffer: [],
      lastBallSeq: hasSince ? sinceSeq : 0,
      deliveredBallSeqs: new Set(),
      isAlive: true,
    };
    addClient(ctx);

    ws.on('pong', () => {
      ctx.isAlive = true;
    });

    ws.on('close', () => {
      removeClient(ctx);
    });

    ws.on('error', () => {
      removeClient(ctx);
    });

    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString());
        if (msg.type === 'ping') {
          ws.send(JSON.stringify({ type: 'pong', timestamp: new Date().toISOString() }));
        }
      } catch {
        // Ignore malformed client frames
      }
    });

    try {
      // Step 2: Capture the current high-water sequence
      const highWaterSeq = await ballStore.getHighWaterSequence(matchId);

      // Acknowledge connection and high-water mark
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(
          JSON.stringify({
            type: 'connected',
            payload: { matchId, sinceSeq: sinceSeq ?? highWaterSeq, highWaterSeq, instanceId },
            timestamp: new Date().toISOString(),
          })
        );
      }

      // Step 3 & 4: Retrieve all missed persisted events (sinceSeq < seq <= highWaterSeq) and send in order
      if (hasSince && sinceSeq < highWaterSeq) {
        const missed = await ballStore.getMissedBalls(matchId, sinceSeq, highWaterSeq);
        missed.sort((a, b) => a.sequenceNumber - b.sequenceNumber);
        for (const ball of missed) {
          safeSend(ctx, {
            type: constants.EVENT_TYPES.BALL_CREATED,
            replayed: true,
            payload: ball,
            timestamp: new Date().toISOString(),
          });
        }
      } else if (!hasSince) {
        ctx.lastBallSeq = highWaterSeq;
      }

      // Step 5: Drain buffered live events that arrived after highWaterSeq (ordered & deduplicated)
      const bufferedBalls = [];
      const bufferedOther = [];
      for (const evt of ctx.buffer) {
        if (evt.type === constants.EVENT_TYPES.BALL_CREATED) {
          const seq = Number(evt.payload?.sequenceNumber);
          if (Number.isFinite(seq) && seq > highWaterSeq) {
            bufferedBalls.push(evt);
          }
        } else {
          bufferedOther.push(evt);
        }
      }
      ctx.buffer = [];
      bufferedBalls.sort((a, b) => Number(a.payload.sequenceNumber) - Number(b.payload.sequenceNumber));

      for (const evt of bufferedBalls) {
        safeSend(ctx, evt);
      }
      for (const evt of bufferedOther) {
        safeSend(ctx, evt);
      }

      // Step 6: Switch to normal live delivery
      ctx.state = 'live';
    } catch (err) {
      logger.error('WebSocket replay error', { matchId, error: err.message });
      ctx.state = 'live';
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(
          JSON.stringify({
            type: 'error',
            payload: { code: 'REPLAY_FAILED', message: 'Failed to replay missed events.' },
          })
        );
      }
    }
  });

  // Heartbeat to prune dead TCP connections
  const heartbeat = setInterval(() => {
    for (const set of clientsByMatch.values()) {
      for (const ctx of set) {
        if (!ctx.isAlive) {
          ctx.ws.terminate();
          removeClient(ctx);
          continue;
        }
        ctx.isAlive = false;
        ctx.ws.ping();
      }
    }
  }, 30000);
  if (heartbeat.unref) heartbeat.unref();

  return {
    app,
    server,
    wss,
    publishBroadcast,
    broadcastLocal,
    close: () => {
      clearInterval(heartbeat);
      return new Promise((resolve) => {
        wss.close(() => server.close(resolve));
      });
    },
  };
}

module.exports = { createLiveFeedServer };

