'use strict';

const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const { AppError } = require('./errors');
const { ROLES } = require('../constants');

function getJwtSecret() {
  const secret = process.env.JWT_SECRET;
  if (!secret || secret.length < 16) {
    if (process.env.NODE_ENV === 'production') {
      throw new Error('JWT_SECRET must be configured with at least 16 characters in production.');
    }
    return 'dev-only-insecure-secret-change-me-32chars';
  }
  return secret;
}

function signAccessToken(user) {
  const payload = {
    sub: String(user._id || user.id),
    email: user.email,
    name: user.name,
    role: user.role || ROLES.FAN,
  };
  return jwt.sign(payload, getJwtSecret(), {
    expiresIn: process.env.JWT_EXPIRES_IN || '24h',
    issuer: 'krikbuzz-auth',
  });
}

function verifyAccessToken(token) {
  return jwt.verify(token, getJwtSecret(), { issuer: 'krikbuzz-auth' });
}

async function hashPassword(password) {
  const rounds = Number(process.env.BCRYPT_ROUNDS) || 10;
  return bcrypt.hash(password, rounds);
}

async function comparePassword(password, hash) {
  return bcrypt.compare(password, hash);
}

function extractBearerToken(req) {
  const authHeader = req.headers.authorization;
  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  return null;
}

function authenticate(req, _res, next) {
  const token = extractBearerToken(req);
  if (!token) {
    return next(new AppError('Authentication required.', 401, 'UNAUTHORIZED'));
  }
  try {
    const decoded = verifyAccessToken(token);
    req.user = {
      id: decoded.sub,
      email: decoded.email,
      name: decoded.name,
      role: decoded.role,
    };
    return next();
  } catch (err) {
    return next(
      new AppError(
        err.name === 'TokenExpiredError' ? 'Token expired.' : 'Invalid authentication token.',
        401,
        'UNAUTHORIZED'
      )
    );
  }
}

function optionalAuth(req, _res, next) {
  const token = extractBearerToken(req);
  if (!token) return next();
  try {
    const decoded = verifyAccessToken(token);
    req.user = {
      id: decoded.sub,
      email: decoded.email,
      name: decoded.name,
      role: decoded.role,
    };
  } catch {
    // Ignore invalid optional token
  }
  return next();
}

function authorizeRoles(...allowedRoles) {
  return (req, _res, next) => {
    if (!req.user) {
      return next(new AppError('Authentication required.', 401, 'UNAUTHORIZED'));
    }
    if (!allowedRoles.includes(req.user.role)) {
      return next(new AppError('Insufficient permissions.', 403, 'FORBIDDEN'));
    }
    return next();
  };
}

function isValidInternalKey(req) {
  const expected = process.env.INTERNAL_SERVICE_KEY;
  if (!expected) return false;
  return req.headers['x-internal-key'] === expected;
}

function requireInternalKey(req, _res, next) {
  if (isValidInternalKey(req)) return next();
  return next(new AppError('Forbidden internal endpoint.', 403, 'FORBIDDEN'));
}

function requireAdminOrInternal(req, res, next) {
  if (isValidInternalKey(req)) {
    req.isInternalService = true;
    return next();
  }
  return authenticate(req, res, (err) => {
    if (err) return next(err);
    return authorizeRoles(ROLES.ADMIN)(req, res, next);
  });
}

module.exports = {
  getJwtSecret,
  signAccessToken,
  verifyAccessToken,
  hashPassword,
  comparePassword,
  extractBearerToken,
  authenticate,
  optionalAuth,
  authorizeRoles,
  isValidInternalKey,
  requireInternalKey,
  requireAdminOrInternal,
};

