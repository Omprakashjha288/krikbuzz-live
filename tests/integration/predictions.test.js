'use strict';

const request = require('supertest');
const { auth, cricketMath } = require('@krikbuzz/shared');
const { createPredictionApp } = require('../../services/prediction-service/src/app');

function makeMockDeps() {
  const preds = [];
  const users = new Map([
    ['u1', { _id: 'u1', name: 'Alice', points: 0, predictionsCount: 0, isActive: true }],
    ['u2', { _id: 'u2', name: 'Bob', points: 0, predictionsCount: 0, isActive: true }],
  ]);

  let currentMatch = {
    matchId: 'm1',
    status: 'live',
    currentInnings: 1,
    currentScore: { legalBalls: 0 },
  };

  const Match = {
    findOne: () => ({ lean: async () => currentMatch }),
  };

  const Prediction = {
    findOne: (filter) => ({
      lean: async () =>
        preds.find(
          (p) =>
            p.userId === filter.userId &&
            p.matchId === filter.matchId &&
            p.inningsNumber === filter.inningsNumber &&
            p.overNumber === filter.overNumber
        ) || null,
    }),
    create: async (doc) => {
      const saved = {
        ...doc,
        _id: `p_${preds.length + 1}`,
        async save() {
          return this;
        },
      };
      preds.push(saved);
      return saved;
    },
    find: (filter = {}) => {
      const filtered = preds.filter((p) => {
        if (filter.userId && p.userId !== filter.userId) return false;
        if (filter.matchId && p.matchId !== filter.matchId) return false;
        if (filter.inningsNumber && p.inningsNumber !== filter.inningsNumber) return false;
        if (filter.overNumber && p.overNumber !== filter.overNumber) return false;
        if (filter.status && p.status !== filter.status) return false;
        return true;
      });
      const result = Promise.resolve(filtered);
      result.sort = () => result;
      result.limit = () => result;
      result.lean = async () => filtered;
      return result;
    },
  };

  const User = {
    findByIdAndUpdate: async (id, update) => {
      const u = users.get(String(id));
      if (u && update.$inc) {
        u.points += update.$inc.points || 0;
        u.predictionsCount += update.$inc.predictionsCount || 0;
      }
      return u;
    },
    find: () => ({
      sort: () => ({
        limit: () => ({
          select: () => ({
            lean: async () => [...users.values()].sort((a, b) => b.points - a.points),
          }),
        }),
      }),
    }),
  };

  return {
    Match,
    Prediction,
    User,
    setMatchBalls(legalBalls) {
      currentMatch = { ...currentMatch, currentScore: { legalBalls } };
    },
  };
}

describe('Prediction Service Scoring & Locks', () => {
  test('scoring rules award 10 exact, 3 adjacent, and 0 wrong', () => {
    expect(cricketMath.scorePrediction('0-5', 4)).toEqual({ points: 10, actualBucket: '0-5', outcome: 'exact' });
    expect(cricketMath.scorePrediction('6-10', 4)).toEqual({ points: 3, actualBucket: '0-5', outcome: 'adjacent' });
    expect(cricketMath.scorePrediction('11+', 3)).toEqual({ points: 0, actualBucket: '0-5', outcome: 'wrong' });
    expect(cricketMath.scorePrediction('11+', 14)).toEqual({ points: 10, actualBucket: '11+', outcome: 'exact' });
  });

  test('valid prediction, duplicate rejection, lock enforcement, scoring, and leaderboard', async () => {
    const deps = makeMockDeps();
    const { app, scoreOver } = createPredictionApp(deps);

    const tokenA = auth.signAccessToken({ id: 'u1', email: 'a@x.com', name: 'Alice', role: 'fan' });
    const tokenB = auth.signAccessToken({ id: 'u2', email: 'b@x.com', name: 'Bob', role: 'fan' });

    // Valid prediction for over 1
    const ok = await request(app)
      .post('/api/predictions')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ matchId: 'm1', inningsNumber: 1, overNumber: 1, bucket: '6-10' });
    expect(ok.status).toBe(201);

    // Duplicate prediction rejected with 409
    const dup = await request(app)
      .post('/api/predictions')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ matchId: 'm1', inningsNumber: 1, overNumber: 1, bucket: '11+' });
    expect(dup.status).toBe(409);
    expect(dup.body.error.code).toBe('DUPLICATE_PREDICTION');

    // Bob picks adjacent bucket for over 1
    const bob = await request(app)
      .post('/api/predictions')
      .set('Authorization', `Bearer ${tokenB}`)
      .send({ matchId: 'm1', inningsNumber: 1, overNumber: 1, bucket: '0-5' });
    expect(bob.status).toBe(201);

    // Over 1 has started (legalBalls = 1) -> locked!
    deps.setMatchBalls(1);
    const locked = await request(app)
      .post('/api/predictions')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ matchId: 'm1', inningsNumber: 1, overNumber: 1, bucket: '0-5' });
    expect(locked.status).toBe(409);
    expect(locked.body.error.code).toBe('PREDICTION_LOCKED');

    // Score over 1 with 8 actual runs (bucket '6-10')
    await scoreOver('m1', 1, 1, 8);

    const lb = await request(app).get('/api/predictions/leaderboard');
    expect(lb.status).toBe(200);
    expect(lb.body.data.leaderboard[0]).toMatchObject({ name: 'Alice', points: 10, rank: 1 });
    expect(lb.body.data.leaderboard[1]).toMatchObject({ name: 'Bob', points: 3, rank: 2 });
  });
});

