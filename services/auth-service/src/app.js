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
} = require('@krikbuzz/shared');
const { defaultUserRepository } = require('./repository');

const { AppError, asyncHandler } = errors;

function serializeUser(user) {
  if (!user) return null;
  if (typeof user.toSafeJSON === 'function') return user.toSafeJSON();
  return {
    id: String(user._id || user.id),
    name: user.name,
    email: user.email,
    role: user.role,
    points: user.points || 0,
    predictionsCount: user.predictionsCount || 0,
    isActive: user.isActive !== false,
    lastLoginAt: user.lastLoginAt || null,
    createdAt: user.createdAt || null,
  };
}

function createAuthApp(deps = {}) {
  const logger = deps.logger || createLogger('auth-service');
  const metrics = deps.metrics || createMetricsRegistry('auth-service');
  const userRepo = deps.userRepo || defaultUserRepository;

  const app = express();
  app.use(helmet());
  app.use(cors());
  app.use(express.json({ limit: '1mb' }));
  app.use(errors.requestIdMiddleware);
  app.use(metrics.metricsMiddleware);

  app.get('/health', (_req, res) => {
    const mongo = deps.healthCheck ? deps.healthCheck() : db.getMongoHealth();
    const ok = mongo.status === 'up';
    res.status(ok ? 200 : 503).json({
      service: 'auth-service',
      status: ok ? 'up' : 'degraded',
      dependencies: { mongodb: mongo },
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/metrics', metrics.metricsEndpoint);

  // Public signup - strictly assigns FAN role regardless of request payload
  app.post(
    '/api/auth/signup',
    asyncHandler(async (req, res) => {
      const { valid, errors: validationErrors, data } = validators.validateSignupInput(req.body);
      if (!valid) {
        throw new AppError('Validation failed.', 400, 'VALIDATION_ERROR', validationErrors);
      }

      const existing = await userRepo.findByEmail(data.email);
      if (existing) {
        throw new AppError('An account with this email already exists.', 409, 'EMAIL_EXISTS');
      }

      const passwordHash = await auth.hashPassword(data.password);
      // Security guarantee: NEVER allow public signup to assign admin role
      const user = await userRepo.create({
        name: data.name,
        email: data.email,
        passwordHash,
        role: constants.ROLES.FAN,
        points: 0,
        predictionsCount: 0,
        isActive: true,
      });

      const token = auth.signAccessToken(user);
      logger.info('User registered', { requestId: req.requestId, email: user.email, role: user.role });

      res.status(201).json({
        success: true,
        data: {
          token,
          user: serializeUser(user),
        },
      });
    })
  );

  // Public login
  app.post(
    '/api/auth/login',
    asyncHandler(async (req, res) => {
      const { valid, errors: validationErrors, data } = validators.validateLoginInput(req.body);
      if (!valid) {
        throw new AppError('Validation failed.', 400, 'VALIDATION_ERROR', validationErrors);
      }

      const user = await userRepo.findByEmail(data.email, true);
      if (!user) {
        throw new AppError('Invalid email or password.', 401, 'INVALID_CREDENTIALS');
      }
      if (user.isActive === false) {
        throw new AppError('This account has been deactivated.', 403, 'ACCOUNT_DEACTIVATED');
      }

      const match = await auth.comparePassword(data.password, user.passwordHash);
      if (!match) {
        throw new AppError('Invalid email or password.', 401, 'INVALID_CREDENTIALS');
      }

      await userRepo.updateLastLogin(user._id || user.id);
      const token = auth.signAccessToken(user);

      res.json({
        success: true,
        data: {
          token,
          user: serializeUser(user),
        },
      });
    })
  );

  // Authenticated profile
  app.get(
    '/api/auth/me',
    auth.authenticate,
    asyncHandler(async (req, res) => {
      const user = await userRepo.findById(req.user.id);
      if (!user) {
        throw new AppError('User not found.', 404, 'NOT_FOUND');
      }
      res.json({
        success: true,
        data: { user: serializeUser(user) },
      });
    })
  );

  // Token verification endpoint
  app.get('/api/auth/verify', auth.authenticate, (req, res) => {
    res.json({
      success: true,
      data: { user: req.user },
    });
  });

  // Admin: list users
  app.get(
    '/api/auth/users',
    auth.authenticate,
    auth.authorizeRoles(constants.ROLES.ADMIN),
    asyncHandler(async (req, res) => {
      const page = Math.max(1, Number(req.query.page) || 1);
      const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 25));
      const search = validators.sanitizeString(req.query.search || '', 100);

      const result = await userRepo.list({ page, limit, search });
      res.json({
        success: true,
        data: {
          users: result.users.map(serializeUser),
          total: result.total,
          page: result.page,
          limit: result.limit,
        },
      });
    })
  );

  // Admin: update role
  app.patch(
    '/api/auth/users/:id/role',
    auth.authenticate,
    auth.authorizeRoles(constants.ROLES.ADMIN),
    asyncHandler(async (req, res) => {
      const role = req.body?.role;
      if (!Object.values(constants.ROLES).includes(role)) {
        throw new AppError('Role must be fan or admin.', 400, 'VALIDATION_ERROR');
      }
      const user = await userRepo.updateRole(req.params.id, role);
      if (!user) {
        throw new AppError('User not found.', 404, 'NOT_FOUND');
      }
      logger.info('User role updated', {
        adminId: req.user.id,
        targetUserId: req.params.id,
        newRole: role,
      });
      res.json({ success: true, data: { user: serializeUser(user) } });
    })
  );

  // Admin: toggle user active status
  app.patch(
    '/api/auth/users/:id/status',
    auth.authenticate,
    auth.authorizeRoles(constants.ROLES.ADMIN),
    asyncHandler(async (req, res) => {
      if (typeof req.body?.isActive !== 'boolean') {
        throw new AppError('isActive boolean is required.', 400, 'VALIDATION_ERROR');
      }
      const user = await userRepo.updateStatus(req.params.id, req.body.isActive);
      if (!user) {
        throw new AppError('User not found.', 404, 'NOT_FOUND');
      }
      res.json({ success: true, data: { user: serializeUser(user) } });
    })
  );

  app.use(errors.createErrorHandler(logger));
  return app;
}

module.exports = { createAuthApp };

