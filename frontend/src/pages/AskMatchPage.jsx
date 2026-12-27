import { useEffect, useState } from 'react';
import { Sparkles } from 'lucide-react';
import { matchApi } from '../services/api';
import AskAiPanel from '../components/AskAiPanel';

export default function AskMatchPage() {
  const [matches, setMatches] = useState([]);
  const [selectedMatchId, setSelectedMatchId] = useState('');

  useEffect(() => {
    matchApi
      .list({ limit: 20 })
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
          <Sparkles className="h-6 w-6 text-pitch-400" />
          <div>
            <h1 className="text-2xl font-extrabold text-white">Ask Match AI</h1>
            <p className="text-xs text-slate-400">Powered by Gemini with strict grounding on verified match records</p>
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

      {selectedMatchId ? (
        <AskAiPanel matchId={selectedMatchId} />
      ) : (
        <div className="rounded-2xl border border-slate-800 bg-surface-800/50 p-10 text-center text-slate-400">
          Select a live or recent match once available to ask grounded questions.
        </div>
      )}
    </div>
  );
}

