import { Sparkles } from 'lucide-react';
import BallPill from './BallPill';

export default function BallByBallView({ balls, ballByBallAvailable = true, commentaryBySeq = {} }) {
  if (!ballByBallAvailable) {
    return (
      <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-6 text-amber-200 text-sm">
        Ball-by-ball commentary is unavailable from the configured real cricket data provider for this match.
        Krikbuzz Live never generates fake ball events for real matches; scoreboard snapshots continue updating automatically.
      </div>
    );
  }

  if (!balls || balls.length === 0) {
    return (
      <div className="rounded-2xl border border-slate-800 bg-surface-800/50 p-10 text-center text-slate-400">
        Waiting for the next delivery...
      </div>
    );
  }

  return (
    <div className="space-y-2.5">
      {balls.map((ball) => {
        const aiComm = commentaryBySeq[ball.sequenceNumber] || ball.commentary;
        return (
          <div
            key={`${ball.matchId}-${ball.sequenceNumber}`}
            className={`rounded-xl border p-4 transition ${
              ball.isWicket
                ? 'border-rose-500/40 bg-rose-950/20'
                : ball.isSix
                ? 'border-purple-500/40 bg-purple-950/20'
                : ball.isFour
                ? 'border-sky-500/40 bg-sky-950/20'
                : 'border-slate-800 bg-surface-800/60'
            }`}
          >
            <div className="flex items-start gap-3">
              <div className="flex flex-col items-center gap-1 shrink-0 w-12">
                <span className="text-xs font-bold text-slate-300 tabular-nums">{ball.overNotation}</span>
                <BallPill label={ball.label} size="md" />
              </div>

              <div className="flex-1 min-w-0">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                  <span className="text-sm font-semibold text-white">
                    {ball.bowlerName} to {ball.batterName}
                  </span>
                  <span className="text-xs text-slate-400 tabular-nums">
                    Seq #{ball.sequenceNumber} • {ball.scoreAfterBall?.runs}/{ball.scoreAfterBall?.wickets}
                  </span>
                </div>
                <p className="text-sm text-slate-300">{ball.description}</p>

                {aiComm?.text && (
                  <div className="mt-2.5 flex items-start gap-2 rounded-lg bg-surface-900/70 border border-slate-700/70 px-3 py-2 text-xs text-emerald-200">
                    <Sparkles className="h-3.5 w-3.5 text-pitch-400 shrink-0 mt-0.5" />
                    <div>
                      <span className="font-semibold text-pitch-400 mr-1.5">
                        AI Commentary ({aiComm.provider === 'gemini' ? 'Gemini' : 'Grounded'}):
                      </span>
                      {aiComm.text}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

