'use strict';

const Redis = require('ioredis');

function createRedisClient(url, logger, name = 'redis') {
  const redisUrl = url || process.env.REDIS_URL || 'redis://localhost:6379';
  const client = new Redis(redisUrl, {
    maxRetriesPerRequest: 3,
    enableReadyCheck: true,
    lazyConnect: false,
    retryStrategy(times) {
      return Math.min(times * 250, 5000);
    },
  });

  client.on('connect', () => {
    if (logger) logger.info(`Redis [${name}] connected`);
  });

  client.on('error', (err) => {
    if (logger) logger.error(`Redis [${name}] error`, { error: err.message });
  });

  return client;
}

async function checkRedisHealth(client) {
  if (!client) return { status: 'down', error: 'client_not_initialized' };
  try {
    const start = Date.now();
    const pong = await client.ping();
    return {
      status: pong === 'PONG' ? 'up' : 'down',
      latencyMs: Date.now() - start,
    };
  } catch (err) {
    return { status: 'down', error: err.message };
  }
}

module.exports = {
  createRedisClient,
  checkRedisHealth,
};

