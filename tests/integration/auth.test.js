'use strict';

const request = require('supertest');
const { createAuthApp } = require('../../services/auth-service/src/app');

function createInMemoryUserRepo() {
  const users = new Map();
  let seq = 1;
  return {
    async findByEmail(email) {
      for (const u of users.values()) {
        if (u.email === email) return u;
      }
      return null;
    },
    async findById(id) {
      return users.get(String(id)) || null;
    },
    async create(data) {
      const id = String(seq++);
      const user = { _id: id, id, ...data, createdAt: new Date() };
      users.set(id, user);
      return user;
    },
    async updateLastLogin(id) {
      const u = users.get(String(id));
      if (u) u.lastLoginAt = new Date();
      return u;
    },
    async list() {
      const list = [...users.values()];
      return { users: list, total: list.length, page: 1, limit: 25 };
    },
    async updateRole(id, role) {
      const u = users.get(String(id));
      if (!u) return null;
      u.role = role;
      return u;
    },
    async updateStatus(id, isActive) {
      const u = users.get(String(id));
      if (!u) return null;
      u.isActive = isActive;
      return u;
    },
  };
}

describe('Auth Service API', () => {
  let app;
  let userRepo;

  beforeEach(() => {
    userRepo = createInMemoryUserRepo();
    app = createAuthApp({
      userRepo,
      healthCheck: () => ({ status: 'up', state: 'connected' }),
    });
  });

  test('POST /api/auth/signup registers a fan and ignores admin role injection', async () => {
    const res = await request(app).post('/api/auth/signup').send({
      name: 'Rohit Fan',
      email: 'rohit@example.com',
      password: 'Password123!',
      role: 'admin', // attempted privilege escalation
    });

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.data.token).toBeTruthy();
    expect(res.body.data.user.role).toBe('fan'); // MUST stay fan
    expect(res.body.data.user.passwordHash).toBeUndefined();
  });

  test('POST /api/auth/signup rejects duplicate email with 409', async () => {
    await request(app).post('/api/auth/signup').send({
      name: 'User One',
      email: 'dup@example.com',
      password: 'Password123!',
    });

    const dup = await request(app).post('/api/auth/signup').send({
      name: 'User Two',
      email: 'dup@example.com',
      password: 'Password456!',
    });

    expect(dup.status).toBe(409);
    expect(dup.body.error.code).toBe('EMAIL_EXISTS');
  });

  test('POST /api/auth/login succeeds with valid credentials and fails on wrong password', async () => {
    await request(app).post('/api/auth/signup').send({
      name: 'Login User',
      email: 'login@example.com',
      password: 'CorrectPassword1!',
    });

    const bad = await request(app).post('/api/auth/login').send({
      email: 'login@example.com',
      password: 'WrongPassword!',
    });
    expect(bad.status).toBe(401);

    const ok = await request(app).post('/api/auth/login').send({
      email: 'login@example.com',
      password: 'CorrectPassword1!',
    });
    expect(ok.status).toBe(200);
    expect(ok.body.data.token).toBeTruthy();
  });

  test('Protected routes reject unauthorized and non-admin requests', async () => {
    const noToken = await request(app).get('/api/auth/me');
    expect(noToken.status).toBe(401);

    const signupRes = await request(app).post('/api/auth/signup').send({
      name: 'Normal Fan',
      email: 'fan@example.com',
      password: 'Password123!',
    });
    const fanToken = signupRes.body.data.token;

    const me = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${fanToken}`);
    expect(me.status).toBe(200);
    expect(me.body.data.user.email).toBe('fan@example.com');

    const adminOnly = await request(app).get('/api/auth/users').set('Authorization', `Bearer ${fanToken}`);
    expect(adminOnly.status).toBe(403);
  });
});

