'use strict';

const mongoose = require('mongoose');

async function connectMongo(uri, logger, options = {}) {
  const maxRetries = options.maxRetries ?? 10;
  const retryDelayMs = options.retryDelayMs ?? 3000;
  const targetUri = uri || process.env.MONGODB_URI || 'mongodb://localhost:27017/krikbuzz';

  mongoose.set('strictQuery', true);

  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      await mongoose.connect(targetUri, {
        serverSelectionTimeoutMS: 5000,
        maxPoolSize: options.maxPoolSize || 20,
      });
      if (logger) logger.info('Connected to MongoDB', { attempt });
      return mongoose.connection;
    } catch (err) {
      if (logger) {
        logger.warn('MongoDB connection failed, retrying', {
          attempt,
          maxRetries,
          error: err.message,
        });
      }
      if (attempt === maxRetries) throw err;
      await new Promise((resolve) => setTimeout(resolve, retryDelayMs));
    }
  }
  return mongoose.connection;
}

function getMongoHealth() {
  const stateMap = {
    0: 'disconnected',
    1: 'connected',
    2: 'connecting',
    3: 'disconnecting',
  };
  const state = stateMap[mongoose.connection.readyState] || 'unknown';
  return {
    status: mongoose.connection.readyState === 1 ? 'up' : 'down',
    state,
  };
}

async function withTransaction(fn) {
  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      result = await fn(session);
    });
    return result;
  } catch (err) {
    // Fallback gracefully on standalone MongoDB without replica set ONLY when explicitly allowed in dev/test
    if (
      err &&
      typeof err.message === 'string' &&
      err.message.includes('Transaction numbers are only allowed on a replica set') &&
      process.env.ALLOW_STANDALONE_MONGO_FALLBACK === 'true'
    ) {
      return fn(null);
    }
    throw err;
  } finally {
    await session.endSession();
  }
}

module.exports = {
  connectMongo,
  getMongoHealth,
  withTransaction,
};

