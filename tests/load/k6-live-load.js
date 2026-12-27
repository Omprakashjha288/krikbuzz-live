// k6 Load Test for Krikbuzz Live
// Run with: k6 run tests/load/k6-live-load.js
// Note: Adjust VUs/stages carefully on local hardware; scaling to 100k concurrent fans
// requires horizontally scaled Live Feed replicas behind a load balancer with Redis Pub/Sub.

import http from 'k6/http';
import ws from 'k6/ws';
import { check, sleep } from 'k6';

const BASE_URL = __ENV.API_BASE_URL || 'http://localhost:8080';
const WS_URL = __ENV.WS_BASE_URL || 'ws://localhost:8080';
const MATCH_ID = __ENV.MATCH_ID || 'demo-live-001';

export const options = {
  stages: [
    { duration: '20s', target: 50 },
    { duration: '40s', target: 200 },
    { duration: '20s', target: 0 },
  ],
  thresholds: {
    http_req_duration: ['p(95)<500'],
    http_req_failed: ['rate<0.02'],
  },
};

export default function () {
  const res = http.get(`${BASE_URL}/api/matches`);
  check(res, { 'matches status 200': (r) => r.status === 200 });

  const url = `${WS_URL}/ws?matchId=${MATCH_ID}&since=0`;
  const wsRes = ws.connect(url, {}, (socket) => {
    socket.on('open', () => {
      socket.send(JSON.stringify({ type: 'ping' }));
    });
    socket.on('message', (data) => {
      check(data, { 'received valid json frame': (d) => d.startsWith('{') });
    });
    socket.setTimeout(() => socket.close(), 3000);
  });

  check(wsRes, { 'ws status 101': (r) => r && r.status === 101 });
  sleep(1);
}

