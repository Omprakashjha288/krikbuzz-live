import { useEffect, useState, useCallback } from 'react';
import { useParams, Link } from 'react-router-dom';
import { ArrowLeft, Wifi, WifiOff, Clock, Radio, Sparkles } from 'lucide-react';
import { matchApi, aiApi } from '../services/api';
import { useLiveMatchSocket } from '../hooks/useLiveMatchSocket';
import BallPill from '../components/BallPill';
import ScorecardView from '../components/ScorecardView';
import BallByBallView from '../components/BallByBallView';
import PredictionsPanel from '../components/PredictionsPanel';
import ChatPanel from '../components/ChatPanel';
import AskAiPanel from '../components/AskAiPanel';

const TABS = [
  { id: 'overview', label: 'Overview' },
  { id: 'scorecard', label: 'Scorecard' },
  { id: 'balls', label: 'Ball-by-Ball' },
  { id: 'predictions', label: 'Predictions' },
  { id: 'chat', label: 'Chat' },
  { id: 'ai', label: 'Ask AI' },
];

export default function MatchCentrePage() {
  const { matchId } = useParams();
  const [activeTab, setActiveTab] = useState('overview');
  const [match, setMatch] = useState(null);
  const [scorecard, setScorecard] = useState(null);
  const [balls, setBalls] = useState([]);
  const [commentaryBySeq, setCommentaryBySeq] = useState({});
  const [incomingChat, setIncomingChat] = useState([]);
  const [removedChatIds, setRemovedChatIds] = useState([]);
  const [aiSummary, setAiSummary] = useState('');
  const [summaryLoading, setSummaryLoading] = useState(false);
  const [predRefresh, setPredRefresh] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadScorecard = useCallback(async () => {
    try {
      const res = await matchApi.scorecard(matchId);
      setScorecard(res.data);
    } catch {
      // ignore
    }
  }, [matchId]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    Promise.all([
      matchApi.get(matchId),
      matchApi.balls(matchId, { limit: 60 }).catch(() => ({ data: { balls: [] } })),
      matchApi.scorecard(matchId).catch(() => ({ data: null })),
    ])
      .then(([mRes, bRes, sRes]) => {
        if (!active) return;
        setMatch(mRes.data.match);
        const fetchedBalls = bRes.data.balls || [];
        setBalls(fetchedBalls);
        const map = {};
        for (const b of fetchedBalls) {
          if (b.commentary) map[b.sequenceNumber] = b.commentary;
        }
        setCommentaryBySeq(map);
        setScorecard(sRes.data);
      })
      .catch(() => {
        if (active) setError('Match not found or backend unavailable.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [matchId]);

  const { connectionState, lastSequence } = useLiveMatchSocket(matchId, match?.lastSequence || 0, {
    onBall: (ball) => {
      setBalls((prev) => {
        if (prev.some((b) => b.sequenceNumber === ball.sequenceNumber)) return prev;
        return [ball, ...prev].slice(0, 120);
      });
      if (ball.completedOver) {
        setPredRefresh((n) => n + 1);
      }
      if (activeTab === 'scorecard') {
        loadScorecard();
      }
    },
    onScore: (scoreEvt) => {
      setMatch((prev) =>
        prev
          ? {
              ...prev,
              status: scoreEvt.status || prev.status,
              statusText: scoreEvt.statusText || prev.statusText,
              currentScore: scoreEvt.currentScore || prev.currentScore,
              inningsSummary: scoreEvt.inningsSummary || prev.inningsSummary,
              lastSequence: Math.max(prev.lastSequence || 0, scoreEvt.sequenceNumber || 0),
              lastUpdatedAt: new Date().toISOString(),
            }
          : prev
      );
    },
    onCommentary: (comm) => {
      setCommentaryBySeq((prev) => ({ ...prev, [comm.ballSequence]: comm }));
    },
    onChat: (chatMsg) => {
      setIncomingChat((prev) => [...prev.slice(-20), chatMsg]);
    },
    onChatModerated: (evt) => {
      if (evt.action === 'removed' && evt.messageId) {
        setRemovedChatIds((prev) => [...prev, evt.messageId]);
      }
    },
    onPredictionScored: () => {
      setPredRefresh((n) => n + 1);
    },
  });

  async function handleGenerateSummary() {
    setSummaryLoading(true);
    try {
      const res = await aiApi.summary(matchId);
      setAiSummary(res.data.summary);
    } catch {
      setAiSummary('Could not generate summary right now.');
    } finally {
      setSummaryLoading(false);
    }
  }

  if (loading) {
    return <div className="py-20 text-center text-slate-400">Loading Match Centre...</div>;
  }

  if (error || !match) {
    return (
      <div className="py-16 text-center space-y-4">
        <div className="text-rose-400 font-semibold">{error || 'Match not found.'}</div>
        <Link to="/" className="text-pitch-400 underline text-sm">
          Return to Matches
        </Link>
      </div>
    );
  }

  const cs = match.currentScore || {};

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-2">
        <Link to="/" className="inline-flex items-center gap-1.5 text-sm text-slate-400 hover:text-white transition">
          <ArrowLeft className="h-4 w-4" /> All Matches
        </Link>
        <div className="flex items-center gap-2 text-xs">
          <span
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border ${
              connectionState === 'connected'
                ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30'
                : 'bg-amber-500/10 text-amber-300 border-amber-500/30'
            }`}
          >
            {connectionState === 'connected' ? <Wifi className="h-3.5 w-3.5" /> : <WifiOff className="h-3.5 w-3.5" />}
            WS {connectionState} (seq #{lastSequence})
          </span>
        </div>
      </div>

      {/* Live Score Header */}
      <section className="rounded-3xl border border-slate-800 bg-gradient-to-br from-surface-900 via-surface-800 to-surface-900 p-6">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div className="flex items-center gap-2 text-xs">
            {match.status === 'live' && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-rose-500/15 text-rose-400 border border-rose-500/30 font-semibold">
                <Radio className="h-3 w-3 animate-pulse" /> LIVE
              </span>
            )}
            <span className="px-2 py-0.5 rounded-full bg-slate-800 text-slate-300 border border-slate-700 font-medium">
              {match.format}
            </span>
            <span
              className={`px-2 py-0.5 rounded-full border uppercase text-[10px] font-semibold ${
                match.source === 'simulator'
                  ? 'bg-amber-500/10 text-amber-300 border-amber-500/30'
                  : 'bg-sky-500/10 text-sky-300 border-sky-500/30'
              }`}
            >
              {match.source === 'simulator' ? 'Simulator Demo' : 'Real Provider'}
            </span>
          </div>
          <div className="flex items-center gap-1.5 text-xs text-slate-400">
            <Clock className="h-3.5 w-3.5" />
            Updated {match.lastUpdatedAt ? new Date(match.lastUpdatedAt).toLocaleTimeString() : 'just now'}
          </div>
        </div>

        <h1 className="text-xl sm:text-2xl font-extrabold text-white">{match.title}</h1>
        <p className="text-xs text-slate-400 mt-0.5">{match.series} • {match.venue}</p>

        <div className="mt-5 flex flex-col md:flex-row md:items-end justify-between gap-6">
          <div>
            <div className="text-sm font-medium text-slate-300">{cs.battingTeam || match.teams?.teamA?.name}</div>
            <div className="text-4xl sm:text-5xl font-black text-white tabular-nums tracking-tight mt-1">
              {cs.runs ?? 0}/{cs.wickets ?? 0}{' '}
              <span className="text-xl font-semibold text-pitch-400">({cs.overs ?? '0.0'} ov)</span>
            </div>
            <div className="flex flex-wrap items-center gap-4 text-xs text-slate-300 mt-2">
              <span>CRR: <strong className="text-white">{cs.runRate ?? 0}</strong></span>
              {cs.target && (
                <>
                  <span>Target: <strong className="text-white">{cs.target}</strong></span>
                  <span>RRR: <strong className="text-amber-300">{cs.requiredRunRate ?? '—'}</strong></span>
                </>
              )}
            </div>
            <div className="text-sm font-semibold text-pitch-400 mt-2">{match.resultText || match.statusText}</div>
          </div>

          {cs.recentBalls?.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-[11px] uppercase tracking-wider text-slate-400">Recent Balls</div>
              <div className="flex flex-wrap items-center gap-1.5">
                {cs.recentBalls.slice(-10).map((b, i) => (
                  <BallPill key={`${i}-${b}`} label={b} size="md" />
                ))}
              </div>
            </div>
          )}
        </div>

        {(cs.striker || cs.bowler) && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mt-6 pt-5 border-t border-slate-800">
            {cs.striker && (
              <div className="rounded-xl bg-surface-900/70 border border-slate-800 px-4 py-3">
                <div className="text-[10px] uppercase text-pitch-400 font-semibold">Striker *</div>
                <div className="font-bold text-white mt-0.5">{cs.striker.name}</div>
                <div className="text-xs text-slate-300 tabular-nums mt-0.5">
                  {cs.striker.runs} ({cs.striker.balls}) • {cs.striker.fours}x4 • {cs.striker.sixes}x6 • SR {cs.striker.strikeRate}
                </div>
              </div>
            )}
            {cs.nonStriker && (
              <div className="rounded-xl bg-surface-900/70 border border-slate-800 px-4 py-3">
                <div className="text-[10px] uppercase text-slate-400 font-semibold">Non-Striker</div>
                <div className="font-bold text-white mt-0.5">{cs.nonStriker.name}</div>
                <div className="text-xs text-slate-300 tabular-nums mt-0.5">
                  {cs.nonStriker.runs} ({cs.nonStriker.balls}) • SR {cs.nonStriker.strikeRate}
                </div>
              </div>
            )}
            {cs.bowler && (
              <div className="rounded-xl bg-surface-900/70 border border-slate-800 px-4 py-3">
                <div className="text-[10px] uppercase text-sky-400 font-semibold">Current Bowler</div>
                <div className="font-bold text-white mt-0.5">{cs.bowler.name}</div>
                <div className="text-xs text-slate-300 tabular-nums mt-0.5">
                  {cs.bowler.wickets}/{cs.bowler.runsConceded} ({cs.bowler.overs} ov) • Eco {cs.bowler.economy}
                </div>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Tabs */}
      <div className="flex items-center gap-1 overflow-x-auto pb-1 border-b border-slate-800">
        {TABS.map((t) => (
          <button
            key={t.id}
            onClick={() => {
              setActiveTab(t.id);
              if (t.id === 'scorecard') loadScorecard();
            }}
            className={`px-4 py-2.5 text-sm font-semibold rounded-t-xl whitespace-nowrap border-b-2 transition ${
              activeTab === t.id
                ? 'border-pitch-400 text-pitch-400 bg-pitch-500/10'
                : 'border-transparent text-slate-400 hover:text-white'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Tab Content */}
      {activeTab === 'overview' && (
        <div className="space-y-6">
          <div className="rounded-2xl border border-slate-800 bg-surface-800/60 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-sm font-bold text-white">
                <Sparkles className="h-4 w-4 text-pitch-400" /> AI Match Summary
              </div>
              <p className="text-sm text-slate-300">
                {aiSummary || 'Generate an instant, fact-grounded summary from the latest verified scorecard.'}
              </p>
            </div>
            <button
              onClick={handleGenerateSummary}
              disabled={summaryLoading}
              className="shrink-0 px-4 py-2 rounded-xl bg-pitch-600 hover:bg-pitch-500 disabled:opacity-50 text-white text-sm font-semibold transition"
            >
              {summaryLoading ? 'Summarizing...' : 'Generate Summary'}
            </button>
          </div>
          <BallByBallView
            balls={balls.slice(0, 8)}
            ballByBallAvailable={match.ballByBallAvailable !== false}
            commentaryBySeq={commentaryBySeq}
          />
        </div>
      )}

      {activeTab === 'scorecard' && <ScorecardView scorecard={scorecard} loading={false} />}

      {activeTab === 'balls' && (
        <BallByBallView
          balls={balls}
          ballByBallAvailable={match.ballByBallAvailable !== false}
          commentaryBySeq={commentaryBySeq}
        />
      )}

      {activeTab === 'predictions' && <PredictionsPanel matchId={matchId} refreshTrigger={predRefresh} />}

      {activeTab === 'chat' && (
        <ChatPanel matchId={matchId} incomingMessages={incomingChat} removedMessageIds={removedChatIds} />
      )}

      {activeTab === 'ai' && <AskAiPanel matchId={matchId} />}
    </div>
  );
}

