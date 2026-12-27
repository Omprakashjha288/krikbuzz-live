import { useState, useEffect, useRef } from 'react';
import { Send, ShieldAlert, MessageSquare } from 'lucide-react';
import { Link } from 'react-router-dom';
import { chatApi, extractErrorMessage } from '../services/api';
import { useAuth } from '../context/AuthContext';

export default function ChatPanel({ matchId, incomingMessages = [], removedMessageIds = [] }) {
  const { isAuthenticated } = useAuth();
  const [messages, setMessages] = useState([]);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const bottomRef = useRef(null);

  useEffect(() => {
    if (!matchId) return;
    chatApi
      .list(matchId)
      .then((res) => setMessages(res.data.messages || []))
      .catch(() => setMessages([]));
  }, [matchId]);

  useEffect(() => {
    if (incomingMessages.length === 0) return;
    setMessages((prev) => {
      const existingIds = new Set(prev.map((m) => String(m.id || m._id)));
      const additions = incomingMessages.filter((m) => !existingIds.has(String(m.id || m._id)));
      return additions.length > 0 ? [...prev, ...additions] : prev;
    });
  }, [incomingMessages]);

  useEffect(() => {
    if (removedMessageIds.length === 0) return;
    const removedSet = new Set(removedMessageIds.map(String));
    setMessages((prev) => prev.filter((m) => !removedSet.has(String(m.id || m._id))));
  }, [removedMessageIds]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  async function handleSend(e) {
    e.preventDefault();
    const text = draft.trim();
    if (!text || !matchId) return;
    setSending(true);
    setError('');
    try {
      const res = await chatApi.send({ matchId, message: text });
      const created = res.data.message;
      setMessages((prev) => {
        const id = String(created.id || created._id);
        return prev.some((m) => String(m.id || m._id) === id) ? prev : [...prev, created];
      });
      setDraft('');
    } catch (err) {
      const status = err?.response?.status;
      if (status === 422) {
        setError(`Moderation rejected: ${extractErrorMessage(err, 'Please keep the chat respectful.')}`);
      } else if (status === 429) {
        setError(extractErrorMessage(err, 'Slow down! Max 5 messages per 10 seconds.'));
      } else {
        setError(extractErrorMessage(err, 'Failed to send message.'));
      }
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="rounded-2xl border border-slate-800 bg-surface-800/70 flex flex-col h-[520px]">
      <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <MessageSquare className="h-4 w-4 text-pitch-400" />
          <h3 className="font-bold text-white text-sm">Live Fan Chat</h3>
        </div>
        <span className="text-[11px] text-slate-400">AI Moderated • 5 msgs / 10s</span>
      </div>

      <div className="flex-1 overflow-y-auto scrollbar-thin p-4 space-y-3">
        {messages.length === 0 ? (
          <div className="h-full flex items-center justify-center text-sm text-slate-400">
            No messages yet. Start the conversation!
          </div>
        ) : (
          messages.map((msg) => (
            <div key={msg.id || msg._id} className="rounded-xl bg-surface-900/70 border border-slate-800/80 px-3.5 py-2.5">
              <div className="flex items-center justify-between gap-2 mb-1">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-semibold text-pitch-400">{msg.userName}</span>
                  {msg.userRole === 'admin' && (
                    <span className="text-[9px] uppercase px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 font-bold">
                      ADMIN
                    </span>
                  )}
                </div>
                <span className="text-[10px] text-slate-500">
                  {msg.timestamp ? new Date(msg.timestamp).toLocaleTimeString() : ''}
                </span>
              </div>
              <p className="text-sm text-slate-200 break-words">{msg.message}</p>
            </div>
          ))
        )}
        <div ref={bottomRef} />
      </div>

      <div className="p-4 border-t border-slate-800 bg-surface-900/50">
        {error && (
          <div className="mb-2.5 flex items-center gap-2 rounded-lg bg-rose-500/10 border border-rose-500/30 px-3 py-2 text-xs text-rose-300">
            <ShieldAlert className="h-4 w-4 shrink-0" />
            {error}
          </div>
        )}
        {!isAuthenticated ? (
          <div className="text-xs text-slate-400 text-center py-1">
            <Link to="/login" className="text-pitch-400 font-semibold underline">Log in</Link> to join the live chat.
          </div>
        ) : (
          <form onSubmit={handleSend} className="flex items-center gap-2">
            <input
              type="text"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              maxLength={500}
              placeholder="Share your reaction to the match..."
              className="flex-1 rounded-xl bg-surface-800 border border-slate-700 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-pitch-500"
            />
            <button
              type="submit"
              disabled={sending || !draft.trim()}
              className="px-4 py-2.5 rounded-xl bg-pitch-600 hover:bg-pitch-500 disabled:opacity-50 text-white text-sm font-semibold inline-flex items-center gap-1.5 transition"
            >
              <Send className="h-4 w-4" />
              Send
            </button>
          </form>
        )}
      </div>
    </div>
  );
}

