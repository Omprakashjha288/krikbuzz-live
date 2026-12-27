import { useEffect, useState, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { Search, Radio, Calendar, CheckCircle2, RefreshCw, Sparkles } from 'lucide-react';
import { matchApi, cricketDataApi } from '../services/api';
import MatchCard from '../components/MatchCard';

export default function HomePage() {
  const [matches, setMatches] = useState([]);
  const [providerStatus, setProviderStatus] = useState(null);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  async function fetchMatches() {
    setLoading(true);
    setError('');
    try {
      const [mRes, pRes] = await Promise.all([
        matchApi.list({ limit: 50 }),
        cricketDataApi.status().catch(() => null),
      ]);
      setMatches(mRes.data.matches || []);
      if (pRes) setProviderStatus(pRes.data);
    } catch (err) {
      setError('Unable to load matches right now. Make sure the API Gateway and backend services are running.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    fetchMatches();
    const poll = setInterval(fetchMatches, 15000);
    return () => clearInterval(poll);
  }, []);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return matches;
    return matches.filter(
      (m) =>
        m.title?.toLowerCase().includes(q) ||
        m.series?.toLowerCase().includes(q) ||
        m.venue?.toLowerCase().includes(q) ||
        m.teams?.teamA?.name?.toLowerCase().includes(q) ||
        m.teams?.teamB?.name?.toLowerCase().includes(q)
    );
  }, [matches, search]);

  const liveMatches = filtered.filter((m) => m.status === 'live');
  const upcomingMatches = filtered.filter((m) => m.status === 'upcoming');
  const recentMatches = filtered.filter((m) => m.status === 'completed');
  const featured = liveMatches.find((m) => m.featured) || liveMatches[0] || filtered[0];

  return (
    <div className="space-y-8">
      {/* Hero Banner */}
      <section className="relative overflow-hidden rounded-3xl border border-emerald-500/20 bg-gradient-to-br from-surface-900 via-emerald-950/30 to-surface-900 p-6 sm:p-8">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="max-w-2xl">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-pitch-500/15 border border-pitch-500/30 text-pitch-400 text-xs font-semibold mb-4">
              <Sparkles className="h-3.5 w-3.5" />
              Real-Time WebSockets • Grounded AI Commentary • Over Predictions
            </div>
            <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-white">
              Every Ball. Every Stat. <span className="text-pitch-400">Live.</span>
            </h1>
            <p className="text-slate-300 mt-2.5 text-sm sm:text-base">
              Follow real international fixtures alongside our continuously running cricket simulator with sub-second score delivery, live predictions, moderated fan chat, and grounded Ask Match AI.
            </p>
          </div>

          {featured && (
            <Link
              to={`/match/${featured.matchId}`}
              className="lg:w-96 shrink-0 rounded-2xl border border-slate-700/80 bg-surface-900/90 hover:border-pitch-400/50 p-5 transition shadow-xl"
            >
              <div className="flex items-center justify-between text-xs mb-2">
                <span className="inline-flex items-center gap-1.5 text-rose-400 font-semibold">
                  <Radio className="h-3.5 w-3.5 animate-pulse" />
                  FEATURED MATCH
                </span>
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/30 uppercase font-semibold">
                  {featured.source === 'simulator' ? 'Simulator Demo' : 'Live API'}
                </span>
              </div>
              <div className="font-bold text-white text-lg truncate">{featured.title}</div>
              <div className="text-3xl font-extrabold text-pitch-400 mt-2 tabular-nums">
                {featured.currentScore?.runs ?? 0}/{featured.currentScore?.wickets ?? 0}{' '}
                <span className="text-sm font-medium text-slate-300">
                  ({featured.currentScore?.overs ?? '0.0'} ov)
                </span>
              </div>
              <div className="text-xs text-slate-300 mt-2 truncate">{featured.statusText}</div>
            </Link>
          )}
        </div>
      </section>

      {/* Search + Provider Notice */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="relative flex-1 max-w-md">
          <Search className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search teams, series, or venues..."
            className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-surface-800 border border-slate-700 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-pitch-500"
          />
        </div>
        <div className="flex items-center gap-3 text-xs">
          {providerStatus && !providerStatus.configured && (
            <span className="px-3 py-1.5 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-300">
              Real Cricket API key not configured — showing demo simulator
            </span>
          )}
          <button
            onClick={fetchMatches}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-surface-800 hover:bg-surface-700 border border-slate-700 text-slate-200 transition"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-300">
          {error}
        </div>
      )}

      {/* Live Section */}
      <section className="space-y-3">
        <div className="flex items-center gap-2">
          <Radio className="h-4 w-4 text-rose-400" />
          <h2 className="text-lg font-bold text-white">Live Matches ({liveMatches.length})</h2>
        </div>
        {loading && matches.length === 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-48 rounded-2xl bg-surface-800/50 border border-slate-800 animate-pulse" />
            ))}
          </div>
        ) : liveMatches.length === 0 ? (
          <div className="rounded-2xl border border-slate-800 bg-surface-800/40 p-6 text-sm text-slate-400">
            No live matches right now.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {liveMatches.map((m) => (
              <MatchCard key={m.matchId} match={m} />
            ))}
          </div>
        )}
      </section>

      {/* Upcoming Section */}
      <section className="space-y-3">
        <div className="flex items-center gap-2">
          <Calendar className="h-4 w-4 text-sky-400" />
          <h2 className="text-lg font-bold text-white">Upcoming Matches ({upcomingMatches.length})</h2>
        </div>
        {upcomingMatches.length === 0 ? (
          <div className="rounded-2xl border border-slate-800 bg-surface-800/40 p-6 text-sm text-slate-400">
            No upcoming matches cached. Configure `CRICKET_API_KEY` to sync real upcoming fixtures.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {upcomingMatches.map((m) => (
              <MatchCard key={m.matchId} match={m} />
            ))}
          </div>
        )}
      </section>

      {/* Recent Section */}
      <section className="space-y-3">
        <div className="flex items-center gap-2">
          <CheckCircle2 className="h-4 w-4 text-pitch-400" />
          <h2 className="text-lg font-bold text-white">Recent Results ({recentMatches.length})</h2>
        </div>
        {recentMatches.length === 0 ? (
          <div className="rounded-2xl border border-slate-800 bg-surface-800/40 p-6 text-sm text-slate-400">
            No completed matches recorded yet.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {recentMatches.map((m) => (
              <MatchCard key={m.matchId} match={m} />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

