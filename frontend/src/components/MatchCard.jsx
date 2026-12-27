import { Link } from 'react-router-dom';
import { Radio, Clock, AlertTriangle, ChevronRight } from 'lucide-react';
import BallPill from './BallPill';

function TeamBadge({ team }) {
  return (
    <div
      className="h-9 w-9 rounded-full flex items-center justify-center text-xs font-bold text-white shrink-0 border border-white/10"
      style={{ backgroundColor: team?.color || '#0f766e' }}
    >
      {team?.logoUrl ? (
        <img src={team.logoUrl} alt={team.name} className="h-9 w-9 rounded-full object-cover" />
      ) : (
        (team?.shortName || team?.name?.slice(0, 3) || 'TM').toUpperCase()
      )}
    </div>
  );
}

export default function MatchCard({ match }) {
  const isLive = match.status === 'live';
  const isSimulator = match.source === 'simulator';
  const score = match.currentScore || {};
  const recentBalls = Array.isArray(score.recentBalls) ? score.recentBalls.slice(-6) : [];

  return (
    <Link
      to={`/match/${match.matchId}`}
      className="group block rounded-2xl border border-slate-800 bg-surface-800/70 hover:bg-surface-800 hover:border-pitch-500/40 p-5 transition shadow-sm"
    >
      <div className="flex items-center justify-between gap-2 mb-3">
        <div className="flex items-center gap-2 text-xs">
          {isLive ? (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-rose-500/15 text-rose-400 border border-rose-500/30 font-semibold">
              <Radio className="h-3 w-3 animate-pulse" />
              LIVE
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-slate-700/60 text-slate-300 font-medium uppercase">
              {match.status}
            </span>
          )}
          <span
            className={`px-2 py-0.5 rounded-full font-medium text-[10px] uppercase tracking-wider border ${
              isSimulator
                ? 'bg-amber-500/10 text-amber-300 border-amber-500/30'
                : 'bg-sky-500/10 text-sky-300 border-sky-500/30'
            }`}
          >
            {isSimulator ? 'SIMULATOR' : 'LIVE API'}
          </span>
          {match.isStale && (
            <span className="inline-flex items-center gap-1 text-amber-400" title="Data may be stale">
              <AlertTriangle className="h-3.5 w-3.5" />
              Stale
            </span>
          )}
        </div>
        <span className="text-[11px] font-medium text-slate-400">{match.format || 'T20'}</span>
      </div>

      <div className="text-xs text-slate-400 truncate mb-3">{match.series} • {match.venue}</div>

      <div className="space-y-2.5 mb-4">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <TeamBadge team={match.teams?.teamA} />
            <span className="font-semibold text-white truncate">{match.teams?.teamA?.name}</span>
          </div>
          {score.battingTeam === match.teams?.teamA?.name ? (
            <span className="font-bold text-lg text-white tabular-nums shrink-0">
              {score.runs ?? 0}/{score.wickets ?? 0}{' '}
              <span className="text-xs font-normal text-slate-400">({score.overs ?? '0.0'})</span>
            </span>
          ) : (
            match.inningsSummary?.find((i) => i.battingTeam === match.teams?.teamA?.name) && (
              <span className="text-sm font-semibold text-slate-300 tabular-nums shrink-0">
                {match.inningsSummary.find((i) => i.battingTeam === match.teams?.teamA?.name).runs}/
                {match.inningsSummary.find((i) => i.battingTeam === match.teams?.teamA?.name).wickets}
              </span>
            )
          )}
        </div>

        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <TeamBadge team={match.teams?.teamB} />
            <span className="font-semibold text-white truncate">{match.teams?.teamB?.name}</span>
          </div>
          {score.battingTeam === match.teams?.teamB?.name ? (
            <span className="font-bold text-lg text-white tabular-nums shrink-0">
              {score.runs ?? 0}/{score.wickets ?? 0}{' '}
              <span className="text-xs font-normal text-slate-400">({score.overs ?? '0.0'})</span>
            </span>
          ) : (
            match.inningsSummary?.find((i) => i.battingTeam === match.teams?.teamB?.name) && (
              <span className="text-sm font-semibold text-slate-300 tabular-nums shrink-0">
                {match.inningsSummary.find((i) => i.battingTeam === match.teams?.teamB?.name).runs}/
                {match.inningsSummary.find((i) => i.battingTeam === match.teams?.teamB?.name).wickets}
              </span>
            )
          )}
        </div>
      </div>

      <div className="flex items-center justify-between gap-2 pt-3 border-t border-slate-700/70">
        <div className="text-xs text-pitch-400 font-medium truncate">
          {match.resultText || match.statusText}
        </div>
        <ChevronRight className="h-4 w-4 text-slate-500 group-hover:text-pitch-400 transition shrink-0" />
      </div>

      {recentBalls.length > 0 && (
        <div className="flex items-center gap-1.5 mt-3">
          {recentBalls.map((b, i) => (
            <BallPill key={`${i}-${b}`} label={b} />
          ))}
        </div>
      )}

      {match.lastUpdatedAt && (
        <div className="flex items-center gap-1 text-[10px] text-slate-500 mt-3">
          <Clock className="h-3 w-3" />
          Updated {new Date(match.lastUpdatedAt).toLocaleTimeString()}
        </div>
      )}
    </Link>
  );
}

