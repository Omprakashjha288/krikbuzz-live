import axios from 'axios';

export const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || 'http://localhost:8080';
export const WS_BASE_URL =
  import.meta.env.VITE_WS_BASE_URL ||
  API_BASE_URL.replace(/^http/, 'ws');

export const api = axios.create({
  baseURL: API_BASE_URL,
  timeout: 15000,
});

api.interceptors.request.use((config) => {
  const token = localStorage.getItem('krikbuzz_token');
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

// Auth API
export const authApi = {
  signup: (payload) => api.post('/api/auth/signup', payload).then((r) => r.data),
  login: (payload) => api.post('/api/auth/login', payload).then((r) => r.data),
  me: () => api.get('/api/auth/me').then((r) => r.data),
  listUsers: (params) => api.get('/api/auth/users', { params }).then((r) => r.data),
  updateRole: (id, role) => api.patch(`/api/auth/users/${id}/role`, { role }).then((r) => r.data),
  updateStatus: (id, isActive) => api.patch(`/api/auth/users/${id}/status`, { isActive }).then((r) => r.data),
};

// Matches API
export const matchApi = {
  list: (params) => api.get('/api/matches', { params }).then((r) => r.data),
  get: (matchId) => api.get(`/api/matches/${matchId}`).then((r) => r.data),
  scorecard: (matchId) => api.get(`/api/matches/${matchId}/scorecard`).then((r) => r.data),
  balls: (matchId, params) => api.get(`/api/matches/${matchId}/balls`, { params }).then((r) => r.data),
  snapshots: (matchId) => api.get(`/api/matches/${matchId}/snapshots`).then((r) => r.data),
  commentary: (matchId) => api.get(`/api/matches/${matchId}/commentary`).then((r) => r.data),
  update: (matchId, payload) => api.patch(`/api/matches/${matchId}`, payload).then((r) => r.data),
  remove: (matchId) => api.delete(`/api/matches/${matchId}`).then((r) => r.data),
};

// Predictions API
export const predictionApi = {
  submit: (payload) => api.post('/api/predictions', payload).then((r) => r.data),
  mine: (matchId) => api.get('/api/predictions/my', { params: matchId ? { matchId } : {} }).then((r) => r.data),
  matchStats: (matchId, params) => api.get(`/api/predictions/match/${matchId}`, { params }).then((r) => r.data),
  leaderboard: (limit = 25) => api.get('/api/predictions/leaderboard', { params: { limit } }).then((r) => r.data),
};

// Chat API
export const chatApi = {
  list: (matchId) => api.get(`/api/chat/${matchId}`).then((r) => r.data),
  send: (payload) => api.post('/api/chat', payload).then((r) => r.data),
  adminRecent: () => api.get('/api/chat/admin/recent').then((r) => r.data),
  removeMessage: (messageId, reason) => api.delete(`/api/chat/messages/${messageId}`, { data: { reason } }).then((r) => r.data),
};

// AI API
export const aiApi = {
  ask: (matchId, question) => api.post('/api/ai/ask', { matchId, question }).then((r) => r.data),
  summary: (matchId) => api.post(`/api/ai/summary/${matchId}`).then((r) => r.data),
};

// Cricket Data API
export const cricketDataApi = {
  status: () => api.get('/api/cricket-data/status').then((r) => r.data),
  sync: () => api.post('/api/cricket-data/sync').then((r) => r.data),
};

// Simulator & System Admin API
export const adminApi = {
  servicesHealth: () => api.get('/api/health/services').then((r) => r.data),
  simulatorStatus: () => api.get('/api/simulator/status').then((r) => r.data),
  simulatorStart: () => api.post('/api/simulator/start').then((r) => r.data),
  simulatorStop: () => api.post('/api/simulator/stop').then((r) => r.data),
  simulatorReset: () => api.post('/api/simulator/reset').then((r) => r.data),
  simulatorConfig: (payload) => api.patch('/api/simulator/config', payload).then((r) => r.data),
};

export function extractErrorMessage(err, fallback = 'Something went wrong.') {
  return err?.response?.data?.error?.message || err?.message || fallback;
}

