'use strict';

const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const rateLimit = require('express-rate-limit');
const axios = require('axios');
const { createProxyMiddleware } = require('http-proxy-middleware');
const { createLogger, createMetricsRegistry, errors, auth } = require('@krikbuzz/shared');

const logger = createLogger('api-gateway');
const metrics = createMetricsRegistry('api-gateway');

function getServiceMap() {
  return {
    auth: process.env.AUTH_SERVICE_URL || 'http://auth-service:3001',
    match: process.env.MATCH_SERVICE_URL || 'http://match-service:3002',
    cricketData: process.env.CRICKET_DATA_SERVICE_URL || 'http://cricket-data-service:3003',
    liveFeed: process.env.LIVE_FEED_SERVICE_URL || 'http://live-feed-service:3004',
    prediction: process.env.PREDICTION_SERVICE_URL || 'http://prediction-service:3005',
    chat: process.env.CHAT_SERVICE_URL || 'http://chat-service:3006',
    ai: process.env.AI_SERVICE_URL || 'http://ai-service:3007',
    simulator: process.env.SIMULATOR_SERVICE_URL || 'http://simulator-service:3008',
    notification: process.env.NOTIFICATION_SERVICE_URL || 'http://notification-service:3009',
  };
}

function createGatewayApp() {
  const app = express();
  const services = getServiceMap();
  const allowedOrigins = (process.env.CORS_ORIGIN || 'http://localhost:5173,http://localhost:3000')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);

  app.set('trust proxy', 1);
  app.use(helmet());
  app.use(
    cors({
      origin: (origin, cb) => {
        if (!origin || allowedOrigins.includes(origin) || allowedOrigins.includes('*')) {
          return cb(null, true);
        }
        return cb(new errors.AppError('CORS origin not allowed', 403, 'CORS_ERROR'));
      },
      credentials: true,
    })
  );
  app.use(errors.requestIdMiddleware);
  app.use(metrics.metricsMiddleware);

  // Global rate limiter
  const limiter = rateLimit({
    windowMs: Number(process.env.RATE_LIMIT_WINDOW_MS) || 60 * 1000,
    max: Number(process.env.RATE_LIMIT_MAX_REQUESTS) || 120,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
      success: false,
      error: { code: 'RATE_LIMIT_EXCEEDED', message: 'Too many requests, please try again shortly.' },
    },
  });
  app.use('/api', limiter);

  // Structured request log
  app.use((req, res, next) => {
    const start = Date.now();
    res.on('finish', () => {
      logger.info('Gateway request', {
        requestId: req.requestId,
        method: req.method,
        path: req.originalUrl,
        statusCode: res.statusCode,
        durationMs: Date.now() - start,
      });
    });
    next();
  });

  // Liveness health check
  app.get('/health', (_req, res) => {
    res.json({
      service: 'api-gateway',
      status: 'up',
      timestamp: new Date().toISOString(),
    });
  });

  // Aggregated system health check for Admin Dashboard
  app.get('/api/health/services', async (_req, res) => {
    const entries = await Promise.all(
      Object.entries(services).map(async ([name, url]) => {
        try {
          const start = Date.now();
          const response = await axios.get(`${url}/health`, { timeout: 2500, proxy: false });
          return [
            name,
            {
              status: 'up',
              latencyMs: Date.now() - start,
              details: response.data,
            },
          ];
        } catch (err) {
          return [
            name,
            {
              status: 'down',
              error: err.message,
            },
          ];
        }
      })
    );
    const serviceStatuses = Object.fromEntries(entries);
    const allUp = Object.values(serviceStatuses).every((s) => s.status === 'up');
    res.status(allUp ? 200 : 207).json({
      success: true,
      overall: allUp ? 'healthy' : 'degraded',
      services: serviceStatuses,
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/metrics', metrics.metricsEndpoint);

  // Helper to build proxies that preserve full path and forward request ID & user context
  function buildProxy(target, pathRewrite) {
    return createProxyMiddleware({
      target,
      changeOrigin: true,
      pathRewrite,
      on: {
        proxyReq: (proxyReq, req) => {
          if (req.requestId) proxyReq.setHeader('X-Request-Id', req.requestId);
          if (req.user) {
            proxyReq.setHeader('X-User-Id', req.user.id);
            proxyReq.setHeader('X-User-Role', req.user.role);
            proxyReq.setHeader('X-User-Email', req.user.email);
          }
        },
        error: (err, req, res) => {
          logger.error('Upstream proxy error', {
            requestId: req.requestId,
            target,
            path: req.originalUrl,
            error: err.message,
          });
          if (!res.headersSent && typeof res.status === 'function') {
            res.status(502).json({
              success: false,
              error: {
                code: 'BAD_GATEWAY',
                message: 'Upstream service unavailable.',
              },
              requestId: req.requestId,
            });
          }
        },
      },
    });
  }

  // Gateway-level optional auth context extraction on public routes
  app.use('/api/auth', buildProxy(services.auth, (path) => `/api/auth${path}`));
  app.use('/api/matches', auth.optionalAuth, buildProxy(services.match, (path) => `/api/matches${path}`));
  app.use('/api/cricket-data', auth.optionalAuth, buildProxy(services.cricketData, (path) => `/api/cricket-data${path}`));
  app.use('/api/live-feed', auth.optionalAuth, buildProxy(services.liveFeed, (path) => `/api/live-feed${path}`));
  app.use('/api/predictions', auth.optionalAuth, buildProxy(services.prediction, (path) => `/api/predictions${path}`));
  app.use('/api/chat', auth.optionalAuth, buildProxy(services.chat, (path) => `/api/chat${path}`));
  app.use('/api/ai', auth.optionalAuth, buildProxy(services.ai, (path) => `/api/ai${path}`));
  app.use('/api/simulator', auth.authenticate, auth.authorizeRoles('admin'), buildProxy(services.simulator, (path) => `/api/simulator${path}`));
  app.use('/api/notifications', auth.authenticate, buildProxy(services.notification, (path) => `/api/notifications${path}`));

  // WebSocket proxy for /ws -> live-feed-service
  const wsProxy = createProxyMiddleware({
    target: services.liveFeed,
    changeOrigin: true,
    ws: true,
    pathFilter: '/ws',
  });
  app.use(wsProxy);

  // 404 fallback
  app.use((req, res) => {
    res.status(404).json({
      success: false,
      error: { code: 'NOT_FOUND', message: `Route ${req.originalUrl} not found.` },
      requestId: req.requestId,
    });
  });

  app.use(errors.createErrorHandler(logger));

  return { app, wsProxy, services };
}

module.exports = { createGatewayApp, logger };

