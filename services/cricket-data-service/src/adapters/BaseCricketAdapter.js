'use strict';

const axios = require('axios');

/**
 * Base Cricket Data Provider Adapter.
 * All external provider implementations extend this class and normalize responses
 * into Krikbuzz Live's internal Match / ScoreSnapshot / InningsStats format.
 *
 * IMPORTANT: Never invent fake ball-by-ball events for real matches.
 */
class BaseCricketAdapter {
  constructor(config = {}) {
    this.providerName = config.providerName || 'base';
    this.baseUrl = (config.baseUrl || '').replace(/\/+$/, '');
    this.apiKey = config.apiKey || '';
    this.apiHost = config.apiHost || '';
    this.timeoutMs = Number(config.timeoutMs) || 8000;
    this.maxRetries = Number(config.maxRetries) || 3;
    this.logger = config.logger;
    this.metrics = config.metrics;
  }

  isConfigured() {
    return Boolean(this.baseUrl && this.apiKey);
  }

  /**
   * HTTP GET wrapper with timeout, 429 handling, and exponential backoff retries.
   */
  async requestWithRetry(path, { params = {}, headers = {}, operation = 'request' } = {}) {
    if (!this.isConfigured()) {
      const err = new Error(`Provider '${this.providerName}' is not configured (missing CRICKET_API_BASE_URL or CRICKET_API_KEY).`);
      err.code = 'PROVIDER_NOT_CONFIGURED';
      throw err;
    }

    const url = `${this.baseUrl}${path}`;
    let lastErr;

    for (let attempt = 1; attempt <= this.maxRetries; attempt++) {
      try {
        const res = await axios.get(url, {
          params,
          headers,
          timeout: this.timeoutMs,
        });
        return res.data;
      } catch (err) {
        lastErr = err;
        const status = err.response?.status;
        const isRetryable = !status || status === 429 || status >= 500;

        if (this.metrics && this.metrics.providerFailuresTotal) {
          this.metrics.providerFailuresTotal.inc({ provider: this.providerName, operation });
        }

        if (!isRetryable || attempt === this.maxRetries) break;

        const retryAfterSec = Number(err.response?.headers?.['retry-after']);
        const delayMs = Number.isFinite(retryAfterSec) && retryAfterSec > 0
          ? retryAfterSec * 1000
          : Math.min(500 * Math.pow(2, attempt - 1), 8000);

        if (this.logger) {
          this.logger.warn('Cricket provider request failed, retrying', {
            provider: this.providerName,
            operation,
            attempt,
            status,
            delayMs,
            error: err.message,
          });
        }
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      }
    }

    throw lastErr;
  }

  async getLiveMatches() {
    throw new Error('getLiveMatches() not implemented');
  }

  async getRecentMatches() {
    throw new Error('getRecentMatches() not implemented');
  }

  async getUpcomingMatches() {
    throw new Error('getUpcomingMatches() not implemented');
  }

  async getScorecard(_externalId) {
    throw new Error('getScorecard() not implemented');
  }

  async getBallByBall(_externalId) {
    // Default: indicate clearly that provider does not supply ball-by-ball data
    return { available: false, balls: [], reason: 'Provider does not expose ball-by-ball feed.' };
  }
}

module.exports = { BaseCricketAdapter };

