'use strict';

/**
 * Local Dev Runner for Krikbuzz Live (NO Docker / MongoDB / Redis / RabbitMQ required).
 *
 * Starts all 10 real microservice Express/WebSocket apps on their real ports (3001-3009 + 8080)
 * plus the built React frontend SPA on http://localhost:3000, wired together with an
 * in-memory datastore and local event bus so you can use the full app immediately.
 *
 * For production or full Docker infrastructure (MongoDB, Redis, RabbitMQ, Prometheus, Grafana),
 * run: docker compose up --build -d
 */

const fs = require('fs');
const path = require('path');
const http = require('http');
const express = require('express');
const { auth, constants, createLogger } = require('@krikbuzz/shared');
const { createLocalStore } = require('./local-store');

// Point API Gateway to localhost internal service ports
process.env.AUTH_SERVICE_URL = 'http://127.0.0.1:3001';
process.env.MATCH_SERVICE_URL = 'http://127.0.0.1:3002';
process.env.CRICKET_DATA_SERVICE_URL = 'http://127.0.0.1:3003';
process.env.LIVE_FEED_SERVICE_URL = 'http://127.0.0.1:3004';
process.env.PREDICTION_SERVICE_URL = 'http://127.0.0.1:3005';
process.env.CHAT_SERVICE_URL = 'http://127.0.0.1:3006';
process.env.AI_SERVICE_URL = 'http://127.0.0.1:3007';
process.env.SIMULATOR_SERVICE_URL = 'http://127.0.0.1:3008';
process.env.NOTIFICATION_SERVICE_URL = 'http://127.0.0.1:3009';
process.env.CORS_ORIGIN = 'http://localhost:3000,http://127.0.0.1:3000,http://localhost:5173';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'local-dev-secret-change-in-production-32chars';
process.env.INTERNAL_SERVICE_KEY = process.env.INTERNAL_SERVICE_KEY || 'local-internal-key';

const { createGatewayApp } = require('../services/api-gateway/src/app');
const { createAuthApp } = require('../services/auth-service/src/app');
const { createMatchApp } = require('../services/match-service/src/app');
const { createCricketDataApp } = require('../services/cricket-data-service/src/app');
const { createLiveFeedServer } = require('../services/live-feed-service/src/app');
const { createPredictionApp } = require('../services/prediction-service/src/app');
const { createChatApp } = require('../services/chat-service/src/app');
const { createAiApp } = require('../services/ai-service/src/app');
const { createSimulatorService } = require('../services/simulator-service/src/app');
const { createNotificationApp } = require('../services/notification-service/src/app');

const logger = createLogger('dev-local');
const okHealth = () => ({ status: 'up', mode: 'local-in-memory' });

async function startLocalStack() {
  const store = createLocalStore();
  const processedEvents = new Set();
  const claimEvent = async (event, consumer) => {
    const key = `${consumer}:${event.eventId}`;
    if (processedEvents.has(key)) return false;
    processedEvents.add(key);
    return true;
  };

  // Seed admin & demo fan users
  const adminHash = await auth.hashPassword('ChangeMeAdmin123!');
  const fanHash = await auth.hashPassword('FanPass123!');
  await store.User.create({
    name: 'Krikbuzz Admin',
    email: 'admin@krikbuzz.live',
    passwordHash: adminHash,
    role: constants.ROLES.ADMIN,
    points: 20,
    predictionsCount: 2,
    isActive: true,
  });
  await store.User.create({
    name: 'Aarav Fan',
    email: 'fan@krikbuzz.live',
    passwordHash: fanHash,
    role: constants.ROLES.FAN,
    points: 13,
    predictionsCount: 2,
    isActive: true,
  });

  // Seed sample upcoming & completed matches so Home Page looks rich immediately
  await store.Match.create({
    matchId: 'upcoming-ind-aus-01',
    source: constants.MATCH_SOURCE.PROVIDER,
    title: 'India vs Australia (Sample Fixture)',
    series: 'Border-Gavaskar T20 Series',
    format: 'T20',
    venue: 'MCG, Melbourne',
    status: constants.MATCH_STATUS.UPCOMING,
    statusText: 'Starts tomorrow at 14:00 UTC • Configure CRICKET_API_KEY for live real fixtures',
    teams: {
      teamA: { name: 'India', shortName: 'IND', color: '#2563eb' },
      teamB: { name: 'Australia', shortName: 'AUS', color: '#eab308' },
    },
    currentScore: { battingTeam: '', runs: 0, wickets: 0, legalBalls: 0, overs: '0.0', runRate: 0, recentBalls: [] },
    ballByBallAvailable: false,
    featured: false,
    lastUpdatedAt: new Date(),
  });
  await store.Match.create({
    matchId: 'recent-eng-sa-01',
    source: constants.MATCH_SOURCE.SIMULATOR,
    title: 'Chennai Kings vs Delhi Royals (Demo Result)',
    series: 'Krikbuzz Live Demo League',
    format: 'T20',
    venue: 'M. A. Chidambaram Stadium, Chennai',
    status: constants.MATCH_STATUS.COMPLETED,
    statusText: 'Chennai Kings won by 14 runs',
    resultText: 'Chennai Kings won by 14 runs',
    winner: 'Chennai Kings',
    teams: {
      teamA: { name: 'Chennai Kings', shortName: 'CHK', color: '#f59e0b' },
      teamB: { name: 'Delhi Royals', shortName: 'DLR', color: '#0284c7' },
    },
    currentScore: { battingTeam: 'Delhi Royals', runs: 164, wickets: 8, legalBalls: 120, overs: '20.0', runRate: 8.2, recentBalls: ['1', '4', 'W', '0', '2', '1'] },
    inningsSummary: [
      { inningsNumber: 1, battingTeam: 'Chennai Kings', battingShort: 'CHK', runs: 178, wickets: 6, overs: '20.0' },
      { inningsNumber: 2, battingTeam: 'Delhi Royals', battingShort: 'DLR', runs: 164, wickets: 8, overs: '20.0' },
    ],
    ballByBallAvailable: true,
    featured: false,
    lastUpdatedAt: new Date(),
  });

  // In-memory RabbitMQ-compatible event bus
  const subscribers = [];
  const eventBus = {
    connected: true,
    getHealth: okHealth,
    async publish(event) {
      setImmediate(() => {
        for (const fn of subscribers) {
          Promise.resolve(fn(event)).catch((err) => {
            logger.warn('Local event subscriber error', { type: event.type, error: err.message });
          });
        }
      });
      return true;
    },
    subscribe(fn) {
      subscribers.push(fn);
    },
  };

  // In-memory Redis chat rate limiter (5 messages / 10 seconds per user)
  const chatBuckets = new Map();
  const checkRateLimit = async (userId) => {
    const now = Date.now();
    const history = (chatBuckets.get(userId) || []).filter((t) => now - t < 10000);
    if (history.length >= 5) {
      chatBuckets.set(userId, history);
      return { allowed: false, count: history.length, retryAfterSec: Math.ceil((10000 - (now - history[0])) / 1000) };
    }
    history.push(now);
    chatBuckets.set(userId, history);
    return { allowed: true, count: history.length, retryAfterSec: 0 };
  };

  // 1. Auth Service (3001)
  const authRepo = {
    findByEmail: (email, includePassword) => store.User.findOne({ email }).select(includePassword ? '+passwordHash' : ''),
    findById: (id) => store.User.findById(id),
    create: (data) => store.User.create(data),
    updateLastLogin: (id) => store.User.findByIdAndUpdate(id, { $set: { lastLoginAt: new Date() } }),
    list: async ({ page = 1, limit = 25, search = '' }) => {
      const filter = search
        ? { $or: [{ name: { $regex: search, $options: 'i' } }, { email: { $regex: search, $options: 'i' } }] }
        : {};
      const [users, total] = await Promise.all([
        store.User.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit),
        store.User.countDocuments(filter),
      ]);
      return { users, total, page, limit };
    },
    updateRole: (id, role) => store.User.findByIdAndUpdate(id, { $set: { role } }),
    updateStatus: (id, isActive) => store.User.findByIdAndUpdate(id, { $set: { isActive } }),
  };
  const authApp = createAuthApp({ userRepo: authRepo, healthCheck: okHealth });
  authApp.listen(3001, '127.0.0.1');

  // 2. Match Service (3002)
  const matchApp = createMatchApp({
    Match: store.Match,
    Ball: store.Ball,
    InningsStats: store.InningsStats,
    ScoreSnapshot: store.ScoreSnapshot,
    Commentary: store.Commentary,
    healthCheck: okHealth,
  });
  matchApp.listen(3002, '127.0.0.1');

  // 3. Cricket Data Service (3003)
  const { app: cricketApp } = createCricketDataApp({
    Match: store.Match,
    ScoreSnapshot: store.ScoreSnapshot,
    healthCheck: okHealth,
  });
  cricketApp.listen(3003, '127.0.0.1');

  // 4. Live Feed WebSocket Service (3004)
  const liveFeed = createLiveFeedServer({
    ballStore: {
      async getHighWaterSequence(matchId) {
        const list = await store.Ball.find({ matchId }).sort({ sequenceNumber: -1 }).limit(1).lean();
        return list[0]?.sequenceNumber || 0;
      },
      async getMissedBalls(matchId, sinceSeq, highWaterSeq) {
        return store.Ball.find({
          matchId,
          sequenceNumber: { $gt: sinceSeq, $lte: highWaterSeq },
        }).sort({ sequenceNumber: 1 }).lean();
      },
    },
    rabbitmq: eventBus,
    mongoHealth: okHealth,
    instanceId: 'local-live-feed-1',
  });
  liveFeed.server.listen(3004, '127.0.0.1');

  // 5. Prediction Service (3005)
  const prediction = createPredictionApp({
    Match: store.Match,
    Prediction: store.Prediction,
    User: store.User,
    rabbitmq: eventBus,
    claimEvent,
    healthCheck: okHealth,
  });
  prediction.app.listen(3005, '127.0.0.1');

  // 6. Chat Service (3006)
  const chatApp = createChatApp({
    Chat: store.Chat,
    rabbitmq: eventBus,
    checkRateLimit,
    healthCheck: okHealth,
  });
  chatApp.listen(3006, '127.0.0.1');

  // 7. AI Service (3007)
  const ai = createAiApp({
    Match: store.Match,
    InningsStats: store.InningsStats,
    Ball: store.Ball,
    Commentary: store.Commentary,
    rabbitmq: eventBus,
    claimEvent,
    healthCheck: okHealth,
  });
  ai.app.listen(3007, '127.0.0.1');

  // 8. Simulator Service (3008)
  const sim = createSimulatorService({
    Match: store.Match,
    Ball: store.Ball,
    InningsStats: store.InningsStats,
    ScoreSnapshot: store.ScoreSnapshot,
    rabbitmq: eventBus,
    withTransaction: async (fn) => fn(null),
    enqueueEvent: async (evt) => eventBus.publish(evt),
    enableOutboxRelay: false,
    healthCheck: okHealth,
  });
  sim.app.listen(3008, '127.0.0.1');

  // 9. Notification Service (3009)
  const notif = createNotificationApp({
    Notification: store.Notification,
    rabbitmq: eventBus,
    claimEvent,
    healthCheck: okHealth,
  });
  notif.app.listen(3009, '127.0.0.1');

  // Wire event bus consumers (mirroring RabbitMQ queue bindings)
  eventBus.subscribe(async (event) => {
    const liveTypes = new Set([
      constants.EVENT_TYPES.BALL_CREATED,
      constants.EVENT_TYPES.SCORE_UPDATED,
      constants.EVENT_TYPES.MATCH_STARTED,
      constants.EVENT_TYPES.MATCH_COMPLETED,
      constants.EVENT_TYPES.WICKET_FALLEN,
      constants.EVENT_TYPES.COMMENTARY_GENERATED,
      constants.EVENT_TYPES.CHAT_CREATED,
      constants.EVENT_TYPES.CHAT_MODERATED,
      constants.EVENT_TYPES.PREDICTION_SCORED,
    ]);
    if (liveTypes.has(event.type)) {
      await liveFeed.publishBroadcast(event);
    }
    if (event.type === constants.EVENT_TYPES.BALL_CREATED) {
      await prediction.handleEvent(event);
    }
    if (event.type === constants.EVENT_TYPES.COMMENTARY_REQUESTED) {
      await ai.handleEvent(event);
    }
    if (
      event.type === constants.EVENT_TYPES.MATCH_STARTED ||
      event.type === constants.EVENT_TYPES.MATCH_COMPLETED ||
      event.type === constants.EVENT_TYPES.WICKET_FALLEN ||
      event.type === constants.EVENT_TYPES.PREDICTION_SCORED
    ) {
      await notif.handleEvent(event);
    }
  });

  // 10. API Gateway (8080) with WebSocket proxy
  const { app: gatewayApp, wsProxy } = createGatewayApp();
  const gatewayServer = http.createServer(gatewayApp);
  gatewayServer.on('upgrade', (req, socket, head) => {
    if (req.url && req.url.startsWith('/ws')) {
      wsProxy.upgrade(req, socket, head);
    } else {
      socket.destroy();
    }
  });
  gatewayServer.listen(8080, '127.0.0.1');

  // 11. Built Frontend SPA server on http://localhost:3000
  const distDir = path.join(__dirname, '..', 'frontend', 'dist');
  const frontendApp = express();
  frontendApp.use(express.static(distDir));
  frontendApp.get('*', (_req, res) => {
    res.sendFile(path.join(distDir, 'index.html'));
  });
  if (!fs.existsSync(path.join(distDir, 'index.html'))) {
    logger.warn('frontend/dist not found; run `npm run build:frontend` first.');
  }
  frontendApp.listen(3000, '127.0.0.1');

  // Start the live cricket simulator (1 ball every 3 seconds)
  sim.startLoop();

  console.log('=======================================================');
  console.log('  KRIKBUZZ LIVE - LOCAL MICROSERVICES STACK RUNNING');
  console.log('=======================================================');
  console.log('  Frontend:         http://localhost:3000');
  console.log('  API Gateway:      http://localhost:8080/health');
  console.log('  Service Health:   http://localhost:8080/api/health/services');
  console.log('  WebSocket Live:   ws://localhost:8080/ws?matchId=demo-live-001&since=0');
  console.log('-------------------------------------------------------');
  console.log('  Demo Admin Login: admin@krikbuzz.live / ChangeMeAdmin123!');
  console.log('  Demo Fan Login:   fan@krikbuzz.live   / FanPass123!');
  console.log('-------------------------------------------------------');
  console.log('  Note: Running with in-memory datastore/bus because Docker is');
  console.log('  not installed. For MongoDB, Redis, RabbitMQ UI (:15672),');
  console.log('  Prometheus (:9090), and Grafana (:3030), run docker compose.');
  console.log('=======================================================');
}

startLocalStack().catch((err) => {
  console.error('Failed to start local stack:', err);
  process.exit(1);
});

