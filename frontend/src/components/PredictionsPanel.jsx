import { useState, useEffect, useCallback } from 'react';
import { Trophy, Lock, CheckCircle2, AlertCircle } from 'lucide-react';
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip } from 'recharts';
import { predictionApi, extractErrorMessage } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { Link } from 'react-router-dom';

const BUCKETS = [
  { id: '0-5', label: '0–5 Runs', desc: 'Tight over / wickets' },
  { id: '6-10', label: '6–10 Runs', desc: 'Steady run rate' },
  { id: '11+', label: '11+ Runs', desc: 'Big boundary over' },
];

export default function PredictionsPanel({ matchId, refreshTrigger = 0 }) {
  const { isAuthenticated } = useAuth();
  const [stats, setStats] = useState(null);
  const [mine, setMine] = useState([]);
  const [leaderboard, setLeaderboard] = useState([]);
  const [selected, setSelected] = useState('6-10');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState(null);

  const loadData = useCallback(async () => {
    try {
      const [lbRes, statsRes] = await Promise.all([
        predictionApi.leaderboard(15),
        matchId ? predictionApi.matchStats(matchId) : Promise.resolve(null),
      ]);
      setLeaderboard(lbRes.data.leaderboard || []);
      if (statsRes) setStats(statsRes.data);
      if (isAuthenticated) {
        const myRes = await predictionApi.mine(matchId);
        setMine(myRes.data.predictions || []);
      }
    } catch {
      // handled gracefully
    }
  }, [matchId, isAuthenticated]);

  useEffect(() => {
    loadData();
  }, [loadData, refreshTrigger]);

  async function handleSubmit(e) {
    e.preventDefault();
    if (!matchId || !stats) return;
    setSubmitting(true);
    setFeedback(null);
    try {
      await predictionApi.submit({
        matchId,
        inningsNumber: stats.inningsNumber,
        overNumber: stats.targetOver,
        bucket: selected,
      });
      setFeedback({ type: 'success', text: `Prediction "${selected}" locked in for Over ${stats.targetOver}!` });
      await loadData();
    } catch (err) {
      setFeedback({ type: 'error', text: extractErrorMessage(err, 'Could not submit prediction.') });
    } finally {
      setSubmitting(false);
    }
  }

  const chartData = stats
    ? BUCKETS.map((b) => ({ name: b.id, votes: stats.buckets?.[b.id] || 0 }))
    : [];

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
      <div className="lg:col-span-2 space-y-6">
        {matchId && stats && (
          <div className="rounded-2xl border border-slate-800 bg-surface-800/70 p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
              <div>
                <h3 className="text-lg font-bold text-white">Predict Over {stats.targetOver} Runs</h3>
                <p className="text-xs text-slate-400">
                  Innings {stats.inningsNumber} • Exact: <strong className="text-pitch-400">10 pts</strong> • Adjacent: <strong className="text-sky-400">3 pts</strong>
                </p>
              </div>
              {stats.locked ? (
                <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-rose-500/15 text-rose-300 border border-rose-500/30 text-xs font-semibold">
                  <Lock className="h-3.5 w-3.5" /> Locked
                </span>
              ) : (
                <span className="px-3 py-1 rounded-full bg-pitch-500/15 text-pitch-400 border border-pitch-500/30 text-xs font-semibold">
                  Open for Predictions
                </span>
              )}
            </div>

            {!isAuthenticated ? (
              <div className="rounded-xl bg-surface-900/70 border border-slate-700 p-4 text-sm text-slate-300">
                Please <Link to="/login" className="text-pitch-400 font-semibold underline">log in</Link> to submit over predictions and climb the leaderboard.
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  {BUCKETS.map((b) => (
                    <button
                      type="button"
                      key={b.id}
                      onClick={() => setSelected(b.id)}
                      className={`p-4 rounded-xl border text-left transition ${
                        selected === b.id
                          ? 'border-pitch-400 bg-pitch-500/15 ring-1 ring-pitch-400/50'
                          : 'border-slate-700 bg-surface-900/60 hover:border-slate-600'
                      }`}
                    >
                      <div className="font-bold text-white">{b.label}</div>
                      <div className="text-xs text-slate-400 mt-1">{b.desc}</div>
                    </button>
                  ))}
                </div>

                {feedback && (
                  <div
                    className={`flex items-center gap-2 rounded-lg px-3.5 py-2.5 text-sm border ${
                      feedback.type === 'success'
                        ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                        : 'bg-rose-500/10 border-rose-500/30 text-rose-300'
                    }`}
                  >
                    {feedback.type === 'success' ? <CheckCircle2 className="h-4 w-4" /> : <AlertCircle className="h-4 w-4" />}
                    {feedback.text}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={submitting || stats.locked}
                  className="w-full sm:w-auto px-6 py-2.5 rounded-xl bg-pitch-600 hover:bg-pitch-500 disabled:opacity-50 text-white font-semibold text-sm transition"
                >
                  {submitting ? 'Submitting...' : `Submit Prediction (${selected})`}
                </button>
              </form>
            )}

            {chartData.length > 0 && (
              <div className="mt-6 pt-5 border-t border-slate-800">
                <h4 className="text-xs uppercase tracking-wider text-slate-400 mb-3">
                  Fan Distribution ({stats.totalPredictions} votes)
                </h4>
                <div className="h-40 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={chartData}>
                      <XAxis dataKey="name" stroke="#94a3b8" fontSize={12} />
                      <YAxis allowDecimals={false} stroke="#94a3b8" fontSize={11} />
                      <Tooltip contentStyle={{ backgroundColor: '#0f172a', border: '1px solid #334155', borderRadius: 8 }} />
                      <Bar dataKey="votes" fill="#34d399" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            )}
          </div>
        )}

        <div className="rounded-2xl border border-slate-800 bg-surface-800/60 p-5">
          <h3 className="font-bold text-white mb-3">Your Prediction History</h3>
          {!isAuthenticated ? (
            <p className="text-sm text-slate-400">Log in to view your prediction history.</p>
          ) : mine.length === 0 ? (
            <p className="text-sm text-slate-400">No predictions submitted yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="text-xs uppercase text-slate-400 border-b border-slate-800">
                  <tr>
                    <th className="py-2 pr-3">Innings / Over</th>
                    <th className="py-2 pr-3">Pick</th>
                    <th className="py-2 pr-3">Actual</th>
                    <th className="py-2 text-right">Points</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {mine.map((p) => (
                    <tr key={p._id}>
                      <td className="py-2.5 pr-3 text-slate-200">
                        Inn {p.inningsNumber} • Ov {p.overNumber}
                      </td>
                      <td className="py-2.5 pr-3 font-semibold text-white">{p.bucket}</td>
                      <td className="py-2.5 pr-3 text-slate-400">
                        {p.status === 'scored' ? `${p.actualRuns} (${p.actualBucket})` : 'Pending'}
                      </td>
                      <td className="py-2.5 text-right font-bold tabular-nums">
                        {p.status === 'scored' ? (
                          <span className={p.pointsAwarded === 10 ? 'text-pitch-400' : p.pointsAwarded === 3 ? 'text-sky-400' : 'text-slate-500'}>
                            +{p.pointsAwarded}
                          </span>
                        ) : (
                          <span className="text-amber-400 text-xs">Open</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      <div className="rounded-2xl border border-slate-800 bg-surface-800/70 p-5 h-fit">
        <div className="flex items-center gap-2 mb-4">
          <Trophy className="h-5 w-5 text-amber-400" />
          <h3 className="font-bold text-white">Leaderboard</h3>
        </div>
        {leaderboard.length === 0 ? (
          <p className="text-sm text-slate-400">No players on the leaderboard yet.</p>
        ) : (
          <div className="space-y-2">
            {leaderboard.map((entry) => (
              <div
                key={entry.userId}
                className="flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl bg-surface-900/60 border border-slate-800"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span
                    className={`h-6 w-6 rounded-full flex items-center justify-center text-xs font-bold shrink-0 ${
                      entry.rank === 1
                        ? 'bg-amber-400 text-slate-950'
                        : entry.rank === 2
                        ? 'bg-slate-300 text-slate-950'
                        : entry.rank === 3
                        ? 'bg-amber-700 text-white'
                        : 'bg-slate-800 text-slate-400'
                    }`}
                  >
                    {entry.rank}
                  </span>
                  <div className="truncate">
                    <div className="text-sm font-medium text-white truncate">{entry.name}</div>
                    <div className="text-[11px] text-slate-400">{entry.predictionsCount} scored</div>
                  </div>
                </div>
                <span className="font-bold text-pitch-400 tabular-nums text-sm">{entry.points} pts</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

