'use strict';

const request = require('supertest');
const { auth } = require('@krikbuzz/shared');
const { createChatApp } = require('../../services/chat-service/src/app');
const { createAiApp } = require('../../services/ai-service/src/app');

describe('Chat Moderation, Rate Limiting & Grounded Ask Match AI', () => {
  test('Chat rejects abusive messages with 422 before saving and enforces 5/10s rate limit', async () => {
    const savedMessages = [];
    const counters = new Map();

    const Chat = {
      create: async (doc) => {
        const saved = { ...doc, _id: `c_${savedMessages.length + 1}` };
        savedMessages.push(saved);
        return saved;
      },
      find: () => ({
        sort: () => ({
          limit: () => ({ lean: async () => savedMessages }),
        }),
      }),
    };

    const checkRateLimit = async (userId) => {
      const next = (counters.get(userId) || 0) + 1;
      counters.set(userId, next);
      return { allowed: next <= 5, count: next, retryAfterSec: 10 };
    };

    const moderateMessage = async (msg) => {
      if (msg.toLowerCase().includes('hate') || msg.toLowerCase().includes('idiot')) {
        return { allowed: false, reason: 'Abusive language detected.' };
      }
      return { allowed: true, reason: '' };
    };

    const app = createChatApp({ Chat, checkRateLimit, moderateMessage });
    const token = auth.signAccessToken({ id: 'fan1', email: 'fan@x.com', name: 'Fan One', role: 'fan' });

    // Abusive message -> 422 and NOT saved
    const abusive = await request(app)
      .post('/api/chat')
      .set('Authorization', `Bearer ${token}`)
      .send({ matchId: 'm1', message: 'You are an idiot' });
    expect(abusive.status).toBe(422);
    expect(savedMessages).toHaveLength(0);

    // 4 valid messages succeed (counter hits 5 total)
    for (let i = 0; i < 4; i++) {
      const ok = await request(app)
        .post('/api/chat')
        .set('Authorization', `Bearer ${token}`)
        .send({ matchId: 'm1', message: `Great shot #${i}!` });
      expect(ok.status).toBe(201);
    }
    expect(savedMessages).toHaveLength(4);

    // 6th message within window -> 429
    const limited = await request(app)
      .post('/api/chat')
      .set('Authorization', `Bearer ${token}`)
      .send({ matchId: 'm1', message: 'Too fast!' });
    expect(limited.status).toBe(429);
  });

  test('Ask Match AI returns grounded answers, refuses unsupported questions, and handles Gemini failure', async () => {
    const mockMatch = {
      matchId: 'm1',
      title: 'Mumbai Strikers vs Bengaluru Titans',
      source: 'simulator',
      status: 'live',
      statusText: 'Live • MST batting',
      venue: 'Wankhede Stadium',
      format: 'T20',
      oversLimit: 20,
      currentInnings: 1,
      currentScore: { battingTeam: 'Mumbai Strikers', runs: 84, wickets: 2, overs: '9.3', runRate: 8.84 },
      lastUpdatedAt: new Date(),
    };

    const mockInnings = [
      {
        inningsNumber: 1,
        battingTeam: 'Mumbai Strikers',
        bowlingTeam: 'Bengaluru Titans',
        runs: 84,
        wickets: 2,
        overs: '9.3',
        runRate: 8.84,
        batting: [{ name: 'Aarav Sharma', runs: 48, balls: 29, fours: 6, sixes: 2, strikeRate: 165.52 }],
        bowling: [{ name: 'Vikram Menon', wickets: 2, runsConceded: 21, overs: '3.0', economy: 7.0, legalBalls: 18 }],
      },
    ];

    const failingGemini = {
      model: 'gemini-2.0-flash',
      isConfigured: () => true,
      generateText: async () => {
        throw new Error('Upstream Gemini 503');
      },
    };

    const { app } = createAiApp({
      gemini: failingGemini,
      Match: { findOne: () => ({ lean: async () => mockMatch }) },
      InningsStats: { find: () => ({ sort: () => ({ lean: async () => mockInnings }) }) },
      Ball: { find: () => ({ sort: () => ({ limit: () => ({ lean: async () => [] }) }) }) },
      Commentary: { findOne: () => ({ lean: async () => null }) },
    });

    // Grounded top scorer question succeeds via fallback even when Gemini fails
    const grounded = await request(app)
      .post('/api/ai/ask')
      .send({ matchId: 'm1', question: 'Who is the top scorer?' });
    expect(grounded.status).toBe(200);
    expect(grounded.body.data.answer).toContain('Aarav Sharma');
    expect(grounded.body.data.answer).toContain('48');
    expect(grounded.body.data.refused).toBe(false);

    // Unsupported question is cleanly refused
    const refused = await request(app)
      .post('/api/ai/ask')
      .send({ matchId: 'm1', question: 'What is the weather and ticket price tomorrow?' });
    expect(refused.status).toBe(200);
    expect(refused.body.data.refused).toBe(true);
  });
});

