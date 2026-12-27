import { useEffect, useState, useCallback } from 'react';
import { Shield, Play, Square, RotateCcw, RefreshCw, Trash2, CheckCircle2, XCircle, Activity } from 'lucide-react';
import { adminApi, authApi, matchApi, chatApi, cricketDataApi, extractErrorMessage } from '../services/api';
import { useAuth } from '../context/AuthContext';

export default function AdminDashboardPage() {
  const { isAdmin } = useAuth();
  const [health, setHealth] = useState(null);
  const [simStatus, setSimStatus] = useState(null);
  const [providerStatus, setProviderStatus] = useState(null);
  const [matches, setMatches] = useState([]);
  const [users, setUsers] = useState([]);
  const [recentChat, setRecentChat] = useState([]);
  const [intervalInput, setIntervalInput] = useState(3000);
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(true);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [h, s, p, m, u, c] = await Promise.all([
        adminApi.servicesHealth().catch(() => null),
        adminApi.simulatorStatus().catch(() => null),
        cricketDataApi.status().catch(() => null),
        matchApi.list({ limit: 50 }).catch(() => ({ data: { matches: [] } })),
        authApi.listUsers({ limit: 50 }).catch(() => ({ data: { users: [] } })),
        chatApi.adminRecent().catch(() => ({ data: { messages: [] } })),
      ]);
      setHealth(h);
      if (s?.data) {
        setSimStatus(s.data);
        setIntervalInput(s.data.intervalMs || 3000);
      }
      if (p?.data) setProviderStatus(p.data);
      setMatches(m.data.matches || []);
      setUsers(u.data.users || []);
      setRecentChat(c.data.messages || []);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isAdmin) loadAll();
  }, [isAdmin, loadAll]);

  async function runAction(fn, successMsg) {
    setNotice('');
    try {
      await fn();
      setNotice(successMsg);
      await loadAll();
    } catch (err) {
      setNotice(`Error: ${extractErrorMessage(err)}`);
    }
  }

  if (!isAdmin) {
    return (
      <div className="max-w-lg mx-auto py-16 text-center space-y-3">
        <Shield className="h-10 w-10 text-rose-400 mx-auto" />
        <h1 className="text-xl font-bold text-white">Admin Access Required</h1>
        <p className="text-sm text-slate-400">You must be signed in as an administrator to view the Admin Dashboard.</p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-2.5">
          <Shield className="h-6 w-6 text-pitch-400" />
          <div>
            <h1 className="text-2xl font-extrabold text-white">Admin Dashboard</h1>
            <p className="text-xs text-slate-400">Manage simulator, matches, users, chat moderation, and microservice health</p>
          </div>
        </div>
        <button
          onClick={loadAll}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-surface-800 border border-slate-700 hover:bg-surface-700 text-sm text-white transition"
        >
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          Refresh All
        </button>
      </div>

      {notice && (
        <div className={`rounded-xl px-4 py-3 text-sm border ${notice.startsWith('Error') ? 'bg-rose-500/10 border-rose-500/30 text-rose-300' : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'}`}>
          {notice}
        </div>
      )}

      {/* Simulator Controls */}
      <section className="rounded-2xl border border-slate-800 bg-surface-800/70 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-white">Cricket Simulator Controls</h2>
            <p className="text-xs text-slate-400">
              Match: <span className="text-slate-200">{simStatus?.matchId || 'demo-live-001'}</span> • Seq #{simStatus?.sequenceNumber ?? 0} • Last latency: {simStatus?.lastLatencyMs ?? 0} ms • Missed deadlines: {simStatus?.missedDeadlines ?? 0}
            </p>
          </div>
          <span className={`px-3 py-1 rounded-full text-xs font-bold border ${simStatus?.running ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' : 'bg-slate-700 text-slate-300 border-slate-600'}`}>
            {simStatus?.running ? 'RUNNING' : 'STOPPED'}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            onClick={() => runAction(adminApi.simulatorStart, 'Simulator started.')}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-pitch-600 hover:bg-pitch-500 text-white text-sm font-semibold transition"
          >
            <Play className="h-4 w-4" /> Start
          </button>
          <button
            onClick={() => runAction(adminApi.simulatorStop, 'Simulator stopped.')}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-sm font-semibold transition"
          >
            <Square className="h-4 w-4" /> Stop
          </button>
          <button
            onClick={() => runAction(adminApi.simulatorReset, 'Demo match reset.')}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-sm font-semibold transition"
          >
            <RotateCcw className="h-4 w-4" /> Reset Match
          </button>

          <div className="flex items-center gap-2 ml-auto">
            <label className="text-xs text-slate-400">Ball Interval (ms):</label>
            <input
              type="number"
              min={1000}
              max={15000}
              step={500}
              value={intervalInput}
              onChange={(e) => setIntervalInput(Number(e.target.value))}
              className="w-24 rounded-lg bg-surface-900 border border-slate-700 px-2.5 py-1.5 text-sm text-white"
            />
            <button
              onClick={() => runAction(() => adminApi.simulatorConfig({ intervalMs: intervalInput }), 'Interval updated.')}
              className="px-3 py-1.5 rounded-lg bg-slate-700 hover:bg-slate-600 text-xs font-semibold text-white"
            >
              Apply
            </button>
          </div>
        </div>
      </section>

      {/* Microservice Health Grid */}
      <section className="rounded-2xl border border-slate-800 bg-surface-800/70 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Activity className="h-5 w-5 text-pitch-400" />
            <h2 className="text-lg font-bold text-white">Service Health Monitor</h2>
          </div>
          {providerStatus && (
            <button
              onClick={() => runAction(cricketDataApi.sync, 'Real cricket provider sync executed.')}
              className="px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-xs font-semibold text-white"
            >
              Sync Real Cricket API
            </button>
          )}
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {Object.entries(health?.services || {}).map(([name, info]) => (
            <div key={name} className="rounded-xl bg-surface-900/70 border border-slate-800 p-3.5 flex items-center justify-between">
              <div>
                <div className="text-sm font-semibold text-white capitalize">{name}</div>
                <div className="text-[11px] text-slate-400">
                  {info.status === 'up' ? `${info.latencyMs ?? 0} ms` : info.error || 'Unreachable'}
                </div>
              </div>
              {info.status === 'up' ? (
                <CheckCircle2 className="h-5 w-5 text-emerald-400" />
              ) : (
                <XCircle className="h-5 w-5 text-rose-400" />
              )}
            </div>
          ))}
        </div>
      </section>

      {/* Matches & Users */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="rounded-2xl border border-slate-800 bg-surface-800/70 p-5">
          <h2 className="text-lg font-bold text-white mb-3">Match Management ({matches.length})</h2>
          <div className="space-y-2 max-h-80 overflow-y-auto scrollbar-thin">
            {matches.map((m) => (
              <div key={m.matchId} className="flex items-center justify-between gap-2 p-3 rounded-xl bg-surface-900/70 border border-slate-800">
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-white truncate">{m.title}</div>
                  <div className="text-[11px] text-slate-400 uppercase">{m.status} • {m.source}</div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    onClick={() => runAction(() => matchApi.update(m.matchId, { featured: !m.featured }), 'Match updated.')}
                    className={`text-xs px-2.5 py-1 rounded-lg border ${m.featured ? 'border-amber-400 text-amber-300 bg-amber-500/10' : 'border-slate-700 text-slate-400'}`}
                  >
                    {m.featured ? 'Featured' : 'Feature'}
                  </button>
                  <button
                    onClick={() => runAction(() => matchApi.remove(m.matchId), 'Match deleted.')}
                    className="p-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-400"
                    title="Delete match"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="rounded-2xl border border-slate-800 bg-surface-800/70 p-5">
          <h2 className="text-lg font-bold text-white mb-3">User Management ({users.length})</h2>
          <div className="space-y-2 max-h-80 overflow-y-auto scrollbar-thin">
            {users.map((u) => (
              <div key={u.id} className="flex items-center justify-between gap-2 p-3 rounded-xl bg-surface-900/70 border border-slate-800">
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-white truncate">{u.name}</div>
                  <div className="text-[11px] text-slate-400 truncate">{u.email} • {u.points} pts</div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    onClick={() =>
                      runAction(
                        () => authApi.updateRole(u.id, u.role === 'admin' ? 'fan' : 'admin'),
                        `Updated role for ${u.name}.`
                      )
                    }
                    className="text-xs px-2.5 py-1 rounded-lg border border-slate-700 text-slate-200 hover:border-pitch-400"
                  >
                    {u.role}
                  </button>
                  <button
                    onClick={() =>
                      runAction(() => authApi.updateStatus(u.id, !u.isActive), `Updated status for ${u.name}.`)
                    }
                    className={`text-xs px-2.5 py-1 rounded-lg ${u.isActive ? 'bg-emerald-500/15 text-emerald-300' : 'bg-rose-500/15 text-rose-300'}`}
                  >
                    {u.isActive ? 'Active' : 'Disabled'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* Chat Moderation Queue */}
      <section className="rounded-2xl border border-slate-800 bg-surface-800/70 p-5">
        <h2 className="text-lg font-bold text-white mb-3">Chat Moderation</h2>
        <div className="space-y-2 max-h-72 overflow-y-auto scrollbar-thin">
          {recentChat.length === 0 ? (
            <p className="text-sm text-slate-400">No chat messages yet.</p>
          ) : (
            recentChat.map((msg) => (
              <div key={msg._id} className="flex items-start justify-between gap-3 p-3 rounded-xl bg-surface-900/70 border border-slate-800">
                <div className="min-w-0">
                  <div className="text-xs">
                    <span className="font-semibold text-pitch-400">{msg.userName}</span>{' '}
                    <span className="text-slate-500">in {msg.matchId} • {msg.moderationStatus}</span>
                  </div>
                  <div className="text-sm text-slate-200 mt-0.5 break-words">{msg.message}</div>
                </div>
                {msg.moderationStatus === 'approved' && (
                  <button
                    onClick={() =>
                      runAction(() => chatApi.removeMessage(msg._id, 'Removed by admin'), 'Message removed.')
                    }
                    className="shrink-0 px-2.5 py-1 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 text-xs font-medium"
                  >
                    Remove
                  </button>
                )}
              </div>
            ))
          )}
        </div>
      </section>
    </div>
  );
}

