'use strict';

const { v4: uuidv4 } = require('uuid');

class AppError extends Error {
  constructor(message, statusCode = 500, code = 'INTERNAL_ERROR', details = null) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
    this.isOperational = true;
    Error.captureStackTrace(this, this.constructor);
  }
}

function asyncHandler(fn) {
  return (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

function requestIdMiddleware(req, res, next) {
  const incoming = req.headers['x-request-id'];
  const requestId = typeof incoming === 'string' && incoming.trim() ? incoming.trim() : uuidv4();
  req.requestId = requestId;
  res.setHeader('X-Request-Id', requestId);
  next();
}

function createErrorHandler(logger) {
  return (err, req, res, _next) => {
    const isMongoDuplicate = err && err.code === 11000;
    const statusCode = isMongoDuplicate
      ? 409
      : err.statusCode || (err.name === 'ValidationError' ? 400 : 500);
    const code = isMongoDuplicate ? 'DUPLICATE_KEY' : err.code || 'INTERNAL_ERROR';
    const message = isMongoDuplicate
      ? 'Resource already exists.'
      : err.isOperational || statusCode < 500
      ? err.message
      : 'Internal server error.';

    if (logger) {
      logger.error('Request error', {
        requestId: req.requestId,
        method: req.method,
        path: req.originalUrl,
        statusCode,
        code,
        error: err.message,
        stack: statusCode >= 500 ? err.stack : undefined,
      });
    }

    res.status(statusCode).json({
      success: false,
      error: {
        code,
        message,
        ...(err.details ? { details: err.details } : {}),
      },
      requestId: req.requestId,
    });
  };
}

module.exports = {
  AppError,
  asyncHandler,
  requestIdMiddleware,
  createErrorHandler,
};

