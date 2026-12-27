import { useEffect, useState } from 'react';
import { Trophy } from 'lucide-react';
import { matchApi } from '../services/api';
import PredictionsPanel from '../components/PredictionsPanel';

export default function PredictionsPage() {
  const [matches, setMatches] = useState([]);
  const [selectedMatchId, setSelectedMatchId] = useState('');

  useEffect(() => {
    matchApi
      .list({ status: 'live', limit: 20 })
      .then((res) => {
        const list = res.data.matches || [];
        setMatches(list);
        if (list.length > 0) setSelectedMatchId(list[0].matchId);
      })
      .catch(() => {});
  }, []);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-2.5">
          <Trophy className="h-6 w-6 text-amber-400" />
          <div>
            <h1 className="text-2xl font-extrabold text-white">Over Predictions & Leaderboard</h1>
            <p className="text-xs text-slate-400">Predict runs before the over starts to earn leaderboard points</p>
          </div>
        </div>
        {matches.length > 0 && (
          <select
            value={selectedMatchId}
            onChange={(e) => setSelectedMatchId(e.target.value)}
            className="rounded-xl bg-surface-800 border border-slate-700 px-3.5 py-2 text-sm text-white"
          >
            {matches.map((m) => (
              <option key={m.matchId} value={m.matchId}>
                {m.title}
              </option>
            ))}
          </select>
        )}
      </div>

      <PredictionsPanel matchId={selectedMatchId} />
    </div>
  );
}

