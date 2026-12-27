'use strict';

/**
 * End-to-end smoke check verifying ALL running microservices via the API Gateway,
 * WebSocket replay, Predictions, Chat moderation, Grounded Ask AI, Admin endpoints,
 * and Frontend SPA serving.
 */
const axios = require('axios');
const WebSocket = require('ws');

const GW = process.env.API_BASE_URL || 'http://127.0.0.1:8080';
const FE = process.env.FE_BASE_URL || 'http://127.0.0.1:3000';
const WS_URL = process.env.WS_BASE_URL || 'ws://127.0.0.1:8080';

const http = axios.create({ proxy: false, timeout: 8000, validateStatus: () => true });

function assert(cond, msg) {
  if (!cond) throw new Error(`FAIL: ${msg}`);
  console.log(`PASS: ${msg}`);
}

async function run() {
  // 1. Frontend SPA
  const fe = await http.get(`${FE}/`);
  assert(fe.status === 200 && String(fe.data).includes('Krikbuzz Live'), 'Frontend SPA responds 200 at :3000');

  // 2. API Gateway & all 9 internal microservices
  const gwHealth = await http.get(`${GW}/health`);
  assert(gwHealth.status === 200 && gwHealth.data.status === 'up', 'API Gateway /health is up');

  const svcHealth = await http.get(`${GW}/api/health/services`);
  assert(svcHealth.status === 200 && svcHealth.data.overall === 'healthy', 'All 9 internal microservices healthy');
  const names = Object.keys(svcHealth.data.services);
  console.log(`   -> Verified services: ${names.join(', ')}`);

  // 3. Auth login (seeded admin + public signup role lock)
  const adminLogin = await http.post(`${GW}/api/auth/login`, {
    email: 'admin@krikbuzz.live',
    password: 'ChangeMeAdmin123!',
  });
  assert(adminLogin.status === 200 && adminLogin.data.data.user.role === 'admin', 'Admin login works');
  const adminToken = adminLogin.data.data.token;

  const email = `smoke_${Date.now()}@example.com`;
  const signup = await http.post(`${GW}/api/auth/signup`, {
    name: 'Smoke Tester',
    email,
    password: 'Password123!',
    role: 'admin',
  });
  assert(signup.status === 201 && signup.data.data.user.role === 'fan', 'Public signup works and blocks admin injection');
  const fanToken = signup.data.data.token;

  // 4. Match Service (list, details, scorecard, balls)
  const matches = await http.get(`${GW}/api/matches`);
  assert(matches.status === 200 && matches.data.data.matches.length >= 1, 'Match listing returns live demo match');
  const demo = matches.data.data.matches.find((m) => m.matchId === 'demo-live-001');
  assert(Boolean(demo), 'Demo simulator match (demo-live-001) exists');

  const scorecard = await http.get(`${GW}/api/matches/demo-live-001/scorecard`);
  assert(scorecard.status === 200 && scorecard.data.data.innings.length >= 1, 'Scorecard endpoint returns innings stats');

  const balls = await http.get(`${GW}/api/matches/demo-live-001/balls?since=0`);
  assert(balls.status === 200 && balls.data.data.balls.length >= 1, `Balls replay returns ${balls.data.data.balls.length} persisted ball(s)`);

  // 5. Cricket Data Service status
  const provider = await http.get(`${GW}/api/cricket-data/status`);
  assert(provider.status === 200 && provider.data.success === true, 'Cricket Data Service status responds');

  // 6. Live Feed WebSocket replay + live stream
  const wsMsgs = await new Promise((resolve, reject) => {
    const msgs = [];
    const ws = new WebSocket(`${WS_URL}/ws?matchId=demo-live-001&since=0`);
    const timer = setTimeout(() => { ws.close(); resolve(msgs); }, 2500);
    ws.on('message', (d) => msgs.push(JSON.parse(d.toString())));
    ws.on('error', (err) => { clearTimeout(timer); reject(err); });
  });
  assert(wsMsgs.some((m) => m.type === 'connected'), 'WebSocket connected event received');
  assert(wsMsgs.some((m) => m.type === 'ball.created'), 'WebSocket replayed ball.created event(s)');

  // 7. Prediction Service (submit future over + duplicate rejection + leaderboard)
  const targetOver = Math.min(20, Math.floor((demo.currentScore?.legalBalls || 0) / 6) + 3);
  const pred = await http.post(
    `${GW}/api/predictions`,
    { matchId: 'demo-live-001', inningsNumber: demo.currentInnings || 1, overNumber: targetOver, bucket: '6-10' },
    { headers: { Authorization: `Bearer ${fanToken}` } }
  );
  assert(pred.status === 201, `Prediction accepted for over ${targetOver}`);

  const predDup = await http.post(
    `${GW}/api/predictions`,
    { matchId: 'demo-live-001', inningsNumber: demo.currentInnings || 1, overNumber: targetOver, bucket: '11+' },
    { headers: { Authorization: `Bearer ${fanToken}` } }
  );
  assert(predDup.status === 409, 'Duplicate prediction rejected with 409');

  const lb = await http.get(`${GW}/api/predictions/leaderboard`);
  assert(lb.status === 200 && lb.data.data.leaderboard.length >= 2, 'Leaderboard returns ranked users');

  // 8. Chat Service (AI moderation 422 + approved message)
  const badChat = await http.post(
    `${GW}/api/chat`,
    { matchId: 'demo-live-001', message: 'You are a stupid bastard' },
    { headers: { Authorization: `Bearer ${fanToken}` } }
  );
  assert(badChat.status === 422, 'Chat rejects abusive message with HTTP 422');

  const goodChat = await http.post(
    `${GW}/api/chat`,
    { matchId: 'demo-live-001', message: 'What a thrilling match!' },
    { headers: { Authorization: `Bearer ${fanToken}` } }
  );
  assert(goodChat.status === 201, 'Chat accepts and persists clean message');

  // 9. AI Service (grounded answer + unsupported refusal)
  const askOk = await http.post(`${GW}/api/ai/ask`, {
    matchId: 'demo-live-001',
    question: 'What is the current score and run rate?',
  });
  assert(askOk.status === 200 && askOk.data.data.grounded === true && askOk.data.data.refused === false, 'Ask Match AI answers grounded question');

  const askRefuse = await http.post(`${GW}/api/ai/ask`, {
    matchId: 'demo-live-001',
    question: 'What is the ticket price and weather tomorrow?',
  });
  assert(askRefuse.status === 200 && askRefuse.data.data.refused === true, 'Ask Match AI refuses unsupported question');

  // 10. Admin endpoints (Simulator status, Users list, Notifications)
  const simStatus = await http.get(`${GW}/api/simulator/status`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  assert(simStatus.status === 200 && simStatus.data.data.running === true, `Simulator running (seq #${simStatus.data.data.sequenceNumber})`);

  const fanBlocked = await http.get(`${GW}/api/simulator/status`, {
    headers: { Authorization: `Bearer ${fanToken}` },
  });
  assert(fanBlocked.status === 403, 'Fan blocked from admin simulator route (403)');

  const metrics = await http.get(`${GW}/metrics`);
  assert(metrics.status === 200 && String(metrics.data).includes('krikbuzz_http_requests_total'), 'Prometheus /metrics live');

  console.log('\nALL LIVE END-TO-END CHECKS PASSED!');
}

run().catch((err) => {
  console.error(err.message);
  process.exit(1);
});

