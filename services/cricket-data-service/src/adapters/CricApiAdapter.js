'use strict';

const { BaseCricketAdapter } = require('./BaseCricketAdapter');
const { constants } = require('@krikbuzz/shared');

function makeShortName(name = '') {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return 'TBD';
  if (words.length === 1) return words[0].slice(0, 3).toUpperCase();
  return words.slice(0, 3).map((w) => w[0].toUpperCase()).join('');
}

function normalizeFormat(raw = '') {
  const upper = String(raw).toUpperCase();
  if (upper.includes('T20')) return 'T20';
  if (upper.includes('T10')) return 'T10';
  if (upper.includes('ODI')) return 'ODI';
  if (upper.includes('TEST')) return 'TEST';
  return 'OTHER';
}

function normalizeStatus(item) {
  if (item.matchEnded) return constants.MATCH_STATUS.COMPLETED;
  if (item.matchStarted) return constants.MATCH_STATUS.LIVE;
  return constants.MATCH_STATUS.UPCOMING;
}

/**
 * Adapter for CricketData.org / CricAPI v1 format.
 * Configure via CRICKET_API_BASE_URL=https://api.cricapi.com/v1 and CRICKET_API_KEY=<key>.
 */
class CricApiAdapter extends BaseCricketAdapter {
  constructor(config = {}) {
    super({ ...config, providerName: 'cricapi' });
  }

  normalizeMatch(item) {
    const teamNames = Array.isArray(item.teams) ? item.teams : ['TBD', 'TBD'];
    const teamInfo = Array.isArray(item.teamInfo) ? item.teamInfo : [];
    const findInfo = (name) => teamInfo.find((t) => t.name === name) || {};

    const scores = Array.isArray(item.score) ? item.score : [];
    const latestScore = scores.length > 0 ? scores[scores.length - 1] : null;
    const status = normalizeStatus(item);
    const totalBalls = latestScore && Number.isFinite(Number(latestScore.o))
      ? Math.floor(Number(latestScore.o)) * 6 + Math.round((Number(latestScore.o) % 1) * 10)
      : 0;

    return {
      matchId: `ext_${this.providerName}_${item.id}`,
      externalId: String(item.id),
      source: constants.MATCH_SOURCE.PROVIDER,
      title: item.name || `${teamNames[0]} vs ${teamNames[1]}`,
      series: item.series_id ? `Series ${item.series_id}` : 'International Cricket',
      format: normalizeFormat(item.matchType),
      venue: item.venue || 'TBD',
      status,
      statusText: item.status || (status === 'live' ? 'Live' : status === 'completed' ? 'Completed' : 'Upcoming'),
      teams: {
        teamA: {
          name: teamNames[0] || 'Team A',
          shortName: findInfo(teamNames[0]).shortname || makeShortName(teamNames[0]),
          logoUrl: findInfo(teamNames[0]).img || '',
        },
        teamB: {
          name: teamNames[1] || 'Team B',
          shortName: findInfo(teamNames[1]).shortname || makeShortName(teamNames[1]),
          logoUrl: findInfo(teamNames[1]).img || '',
        },
      },
      currentScore: latestScore
        ? {
            battingTeam: latestScore.inning || teamNames[0],
            runs: Number(latestScore.r) || 0,
            wickets: Number(latestScore.w) || 0,
            legalBalls: totalBalls,
            overs: String(latestScore.o ?? '0.0'),
            runRate: totalBalls > 0 ? Number(((Number(latestScore.r) || 0) / (totalBalls / 6)).toFixed(2)) : 0,
          }
        : {
            battingTeam: '',
            runs: 0,
            wickets: 0,
            legalBalls: 0,
            overs: '0.0',
            runRate: 0,
          },
      inningsSummary: scores.map((s) => ({
        inning: s.inning,
        runs: Number(s.r) || 0,
        wickets: Number(s.w) || 0,
        overs: String(s.o ?? '0.0'),
      })),
      ballByBallAvailable: Boolean(item.bbbEnabled),
      providerName: this.providerName,
      providerLastSuccessAt: new Date(),
      isStale: false,
      scheduledAt: item.dateTimeGMT ? new Date(item.dateTimeGMT) : new Date(),
    };
  }

  async getCurrentMatches() {
    const data = await this.requestWithRetry('/currentMatches', {
      params: { apikey: this.apiKey, offset: 0 },
      operation: 'currentMatches',
    });
    if (data.status === 'failure') {
      throw new Error(data.reason || 'CricAPI returned failure status');
    }
    return Array.isArray(data.data) ? data.data.map((m) => this.normalizeMatch(m)) : [];
  }

  async getLiveMatches() {
    const all = await this.getCurrentMatches();
    return all.filter((m) => m.status === constants.MATCH_STATUS.LIVE);
  }

  async getRecentMatches() {
    const all = await this.getCurrentMatches();
    return all.filter((m) => m.status === constants.MATCH_STATUS.COMPLETED);
  }

  async getUpcomingMatches() {
    const data = await this.requestWithRetry('/matches', {
      params: { apikey: this.apiKey, offset: 0 },
      operation: 'matches',
    });
    if (data.status === 'failure') {
      throw new Error(data.reason || 'CricAPI returned failure status');
    }
    const items = Array.isArray(data.data) ? data.data.map((m) => this.normalizeMatch(m)) : [];
    return items.filter((m) => m.status === constants.MATCH_STATUS.UPCOMING);
  }

  async getScorecard(externalId) {
    const data = await this.requestWithRetry('/match_scorecard', {
      params: { apikey: this.apiKey, id: externalId },
      operation: 'match_scorecard',
    });
    if (data.status === 'failure') {
      throw new Error(data.reason || 'CricAPI scorecard failure');
    }
    const raw = data.data || {};
    const scorecard = Array.isArray(raw.scorecard) ? raw.scorecard : [];
    return {
      matchId: `ext_${this.providerName}_${externalId}`,
      externalId,
      providerName: this.providerName,
      ballByBallAvailable: false,
      innings: scorecard.map((inn, idx) => ({
        inningsNumber: idx + 1,
        battingTeam: inn.inning || `Innings ${idx + 1}`,
        bowlingTeam: '',
        batting: (inn.batting || []).map((b) => ({
          name: b.batsman?.name || 'Unknown',
          runs: Number(b.r) || 0,
          balls: Number(b.b) || 0,
          fours: Number(b['4s']) || 0,
          sixes: Number(b['6s']) || 0,
          strikeRate: Number(b.sr) || 0,
          dismissalText: b['dismissal-text'] || 'not out',
          isOut: Boolean(b['dismissal-text'] && b['dismissal-text'] !== 'not out'),
        })),
        bowling: (inn.bowling || []).map((bw) => ({
          name: bw.bowler?.name || 'Unknown',
          overs: String(bw.o ?? '0.0'),
          maidens: Number(bw.m) || 0,
          runsConceded: Number(bw.r) || 0,
          wickets: Number(bw.w) || 0,
          economy: Number(bw.eco) || 0,
        })),
      })),
    };
  }
}

module.exports = { CricApiAdapter };

