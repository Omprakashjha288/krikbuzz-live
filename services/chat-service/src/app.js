'use strict';

const axios = require('axios');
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
  events,
  db,
  redis,
  models,
} = require('@krikbuzz/shared');

const { AppError, asyncHandler } = errors;

/**
 * Distributed Redis rate limiter: max N messages per user within windowSec seconds.
 */
function createRedisRateLimiter(redisClient, { max = 5, windowSec = 10 } = {}) {
  return async function checkLimit(userId) {
    if (!redisClient) return { allowed: true, count: 0, retryAfterSec: 0 };
    const key = `krikbuzz:ratelimit:chat:${userId}`;
    const current = await redisClient.incr(key);
    if (current === 1) {
      await redisClient.expire(key, windowSec);
    }
    const ttl = await redisClient.ttl(key);
    return {
      allowed: current <= max,
      count: current,
      retryAfterSec: ttl > 0 ? ttl : windowSec,
    };
  };
}

/**
 * Default AI Service moderation client.
 */
function createAiModerationClient(aiServiceUrl, internalKey) {
  return async function moderate(message, context = {}) {
    try {
      const response = await axios.post(
        `${aiServiceUrl}/api/ai/moderate`,
        { message, context },
        {
          timeout: 5000,
          proxy: false,
          headers: internalKey ? { 'x-internal-key': internalKey } : {},
        }
      );
      return response.data?.data || { allowed: true, reason: '' };
    } catch (err) {
      // Fail-closed on explicit rejection response; fail-safe on network timeout only via strict local check
      const blocked = /\b(idiot|stupid|scam|bastard|fuck|shit|bitch|kill yourself|die|hate you)\b/i.test(message);
      if (blocked) {
        return { allowed: false, reason: 'Message contains abusive or prohibited language (fallback filter).' };
      }
      return { allowed: true, reason: '', fallback: true, error: err.message };
    }
  };
}

function createChatApp(deps = {}) {
  const logger = deps.logger || createLogger('chat-service');
  const metrics = deps.metrics || createMetricsRegistry('chat-service');
  const Chat = deps.Chat || models.Chat;
  const rabbitmq = deps.rabbitmq || null;
  const redisClient = deps.redisClient || null;

  const rateLimitMax = Number(process.env.CHAT_RATE_LIMIT_MAX) || 5;
  const rateLimitWindowSec = Number(process.env.CHAT_RATE_LIMIT_WINDOW_SEC) || 10;
  const healthCheck = deps.healthCheck || (() => db.getMongoHealth());

  const checkRateLimit =
    deps.checkRateLimit ||
    createRedisRateLimiter(redisClient, { max: rateLimitMax, windowSec: rateLimitWindowSec });

  const moderateMessage =
    deps.moderateMessage ||
    createAiModerationClient(
      process.env.AI_SERVICE_URL || 'http://ai-service:3007',
      process.env.INTERNAL_SERVICE_KEY
    );

  const app = express();
  app.use(helmet());
  app.use(cors());
  app.use(express.json({ limit: '100kb' }));
  app.use(errors.requestIdMiddleware);
  app.use(metrics.metricsMiddleware);

  app.get('/health', async (_req, res) => {
    const redisHealth = redisClient ? await redis.checkRedisHealth(redisClient) : { status: 'not_configured' };
    res.json({
      service: 'chat-service',
      status: 'up',
      dependencies: {
        mongodb: healthCheck(),
        redis: redisHealth,
        rabbitmq: rabbitmq ? rabbitmq.getHealth() : { status: 'not_configured' },
      },
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/metrics', metrics.metricsEndpoint);

  // Get approved messages for a match
  app.get(
    '/api/chat/:matchId',
    asyncHandler(async (req, res) => {
      const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 60));
      const messages = await Chat.find({
        matchId: req.params.matchId,
        moderationStatus: constants.MODERATION_STATUS.APPROVED,
      })
        .sort({ timestamp: -1 })
        .limit(limit)
        .lean();

      res.json({
        success: true,
        data: { messages: messages.reverse() },
      });
    })
  );

  // Post a new chat message (rate limit + AI moderation BEFORE saving or broadcasting!)
  app.post(
    '/api/chat',
    auth.authenticate,
    asyncHandler(async (req, res) => {
      const { valid, errors: validationErrors, data } = validators.validateChatInput(req.body);
      if (!valid) {
        throw new AppError('Validation failed.', 400, 'VALIDATION_ERROR', validationErrors);
      }

      // 1. Distributed rate limit: max 5 messages per 10 seconds per user
      const rate = await checkRateLimit(req.user.id);
      if (!rate.allowed) {
        res.setHeader('Retry-After', String(rate.retryAfterSec));
        throw new AppError(
          `Rate limit exceeded: max ${rateLimitMax} messages per ${rateLimitWindowSec} seconds.`,
          429,
          'CHAT_RATE_LIMIT',
          { retryAfterSec: rate.retryAfterSec }
        );
      }

      // 2. AI Moderation check BEFORE persistence or broadcast
      const moderation = await moderateMessage(data.message, {
        matchId: data.matchId,
        userId: req.user.id,
      });
      if (!moderation || moderation.allowed === false) {
        logger.info('Chat message rejected by moderation', {
          matchId: data.matchId,
          userId: req.user.id,
          reason: moderation?.reason,
        });
        throw new AppError(
          moderation?.reason || 'Message was rejected by moderation.',
          422,
          'MESSAGE_REJECTED_MODERATION'
        );
      }

      // 3. Persist approved message
      const saved = await Chat.create({
        matchId: data.matchId,
        userId: req.user.id,
        userName: req.user.name,
        userRole: req.user.role,
        message: data.message,
        moderationStatus: constants.MODERATION_STATUS.APPROVED,
        timestamp: new Date(),
      });

      const payload = {
        id: String(saved._id),
        matchId: saved.matchId,
        userId: String(saved.userId),
        userName: saved.userName,
        userRole: saved.userRole,
        message: saved.message,
        moderationStatus: saved.moderationStatus,
        timestamp: saved.timestamp,
      };

      // 4. Broadcast via RabbitMQ -> Live Feed Service -> WebSockets
      if (rabbitmq && rabbitmq.connected) {
        const evt = events.createEvent(constants.EVENT_TYPES.CHAT_CREATED, payload, {
          source: 'chat-service',
        });
        await rabbitmq.publish(evt).catch((err) => {
          logger.warn('Failed to publish chat.created event', { error: err.message });
        });
      }

      res.status(201).json({ success: true, data: { message: payload } });
    })
  );

  // Admin: remove a chat message
  app.delete(
    '/api/chat/messages/:messageId',
    auth.authenticate,
    auth.authorizeRoles(constants.ROLES.ADMIN),
    asyncHandler(async (req, res) => {
      const removed = await Chat.findByIdAndUpdate(
        req.params.messageId,
        {
          $set: {
            moderationStatus: constants.MODERATION_STATUS.REMOVED,
            moderationReason: validators.sanitizeString(req.body?.reason || 'Removed by moderator', 200),
            moderatedBy: req.user.id,
          },
        },
        { new: true }
      ).lean();

      if (!removed) throw new AppError('Message not found.', 404, 'NOT_FOUND');

      if (rabbitmq && rabbitmq.connected) {
        const evt = events.createEvent(
          constants.EVENT_TYPES.CHAT_MODERATED,
          { matchId: removed.matchId, messageId: String(removed._id), action: 'removed' },
          { source: 'chat-service' }
        );
        await rabbitmq.publish(evt).catch(() => {});
      }

      res.json({ success: true, data: { message: removed } });
    })
  );

  // Admin: recent messages across matches for moderation console
  app.get(
    '/api/chat/admin/recent',
    auth.authenticate,
    auth.authorizeRoles(constants.ROLES.ADMIN),
    asyncHandler(async (req, res) => {
      const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 50));
      const messages = await Chat.find({}).sort({ timestamp: -1 }).limit(limit).lean();
      res.json({ success: true, data: { messages } });
    })
  );

  app.use(errors.createErrorHandler(logger));
  return app;
}

module.exports = { createChatApp, createRedisRateLimiter };

