'use strict';

const { CricApiAdapter } = require('./CricApiAdapter');

function createCricketAdapter(config = {}) {
  const provider = (config.provider || process.env.CRICKET_PROVIDER || 'cricapi').toLowerCase();
  const baseConfig = {
    baseUrl: config.baseUrl ?? process.env.CRICKET_API_BASE_URL,
    apiKey: config.apiKey ?? process.env.CRICKET_API_KEY,
    apiHost: config.apiHost ?? process.env.CRICKET_API_HOST,
    timeoutMs: config.timeoutMs ?? process.env.CRICKET_REQUEST_TIMEOUT_MS,
    logger: config.logger,
    metrics: config.metrics,
  };

  switch (provider) {
    case 'cricapi':
    case 'cricketdata':
    default:
      return new CricApiAdapter(baseConfig);
  }
}

module.exports = { createCricketAdapter };

