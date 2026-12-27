import { useEffect, useState } from 'react';
import { MessageSquare } from 'lucide-react';
import { matchApi } from '../services/api';
import { useLiveMatchSocket } from '../hooks/useLiveMatchSocket';
import ChatPanel from '../components/ChatPanel';

export default function ChatPage() {
  const [matches, setMatches] = useState([]);
  const [selectedMatchId, setSelectedMatchId] = useState('');
  const [incoming, setIncoming] = useState([]);
  const [removed, setRemoved] = useState([]);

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

  useLiveMatchSocket(selectedMatchId, 0, {
    onChat: (msg) => setIncoming((prev) => [...prev.slice(-20), msg]),
    onChatModerated: (evt) => {
      if (evt.action === 'removed') setRemoved((prev) => [...prev, evt.messageId]);
    },
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-2.5">
          <MessageSquare className="h-6 w-6 text-pitch-400" />
          <div>
            <h1 className="text-2xl font-extrabold text-white">Live Fan Chat</h1>
            <p className="text-xs text-slate-400">Real-time match rooms with AI moderation and distributed rate limiting</p>
          </div>
        </div>
        {matches.length > 0 && (
          <select
            value={selectedMatchId}
            onChange={(e) => {
              setSelectedMatchId(e.target.value);
              setIncoming([]);
              setRemoved([]);
            }}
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
        <ChatPanel matchId={selectedMatchId} incomingMessages={incoming} removedMessageIds={removed} />
      ) : (
        <div className="rounded-2xl border border-slate-800 bg-surface-800/50 p-10 text-center text-slate-400">
          No matches available for chat yet.
        </div>
      )}
    </div>
  );
}

