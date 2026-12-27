import { useState } from 'react';
import { Sparkles, Send, ShieldCheck, AlertTriangle } from 'lucide-react';
import { aiApi, extractErrorMessage } from '../services/api';

const SUGGESTED_QUESTIONS = [
  'What is the current score and run rate?',
  'Who is the top scorer so far?',
  'Who is the leading wicket taker?',
  'How many fours and sixes have been hit?',
  'What is the target and required run rate?',
];

export default function AskAiPanel({ matchId }) {
  const [messages, setMessages] = useState([
    {
      role: 'assistant',
      text: 'Ask me anything about this match! Every response is grounded strictly in verified backend match statistics.',
      grounded: true,
    },
  ]);
  const [question, setQuestion] = useState('');
  const [loading, setLoading] = useState(false);

  async function askQuestion(q) {
    const trimmed = q.trim();
    if (!trimmed || !matchId) return;
    setMessages((prev) => [...prev, { role: 'user', text: trimmed }]);
    setQuestion('');
    setLoading(true);
    try {
      const res = await aiApi.ask(matchId, trimmed);
      setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          text: res.data.answer,
          grounded: res.data.grounded,
          refused: res.data.refused,
          provider: res.data.provider,
        },
      ]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          text: extractErrorMessage(err, 'Unable to query AI right now.'),
          error: true,
        },
      ]);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="rounded-2xl border border-slate-800 bg-surface-800/70 flex flex-col h-[540px]">
      <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-pitch-400" />
          <h3 className="font-bold text-white text-sm">Ask Match AI</h3>
        </div>
        <span className="inline-flex items-center gap-1 text-[11px] text-emerald-400">
          <ShieldCheck className="h-3.5 w-3.5" /> Grounded in verified data
        </span>
      </div>

      <div className="px-4 py-2.5 border-b border-slate-800/70 flex flex-wrap gap-2 bg-surface-900/40">
        {SUGGESTED_QUESTIONS.map((q) => (
          <button
            key={q}
            type="button"
            disabled={loading}
            onClick={() => askQuestion(q)}
            className="text-xs px-3 py-1.5 rounded-full border border-slate-700 bg-surface-800 hover:border-pitch-500/50 text-slate-300 hover:text-white transition"
          >
            {q}
          </button>
        ))}
      </div>

      <div className="flex-1 overflow-y-auto scrollbar-thin p-4 space-y-3">
        {messages.map((m, idx) => (
          <div key={idx} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
            <div
              className={`max-w-[85%] rounded-2xl px-4 py-3 text-sm leading-relaxed ${
                m.role === 'user'
                  ? 'bg-pitch-600 text-white'
                  : m.error
                  ? 'bg-rose-500/10 border border-rose-500/30 text-rose-300'
                  : 'bg-surface-900 border border-slate-700 text-slate-200'
              }`}
            >
              <div>{m.text}</div>
              {m.role === 'assistant' && !m.error && (
                <div className="mt-1.5 flex items-center gap-2 text-[10px] text-slate-400">
                  {m.refused ? (
                    <span className="inline-flex items-center gap-1 text-amber-400">
                      <AlertTriangle className="h-3 w-3" /> Unsupported question refused
                    </span>
                  ) : (
                    <span className="text-pitch-400">
                      Verified ({m.provider === 'gemini' ? 'Gemini AI' : 'Backend Grounded'})
                    </span>
                  )}
                </div>
              )}
            </div>
          </div>
        ))}
        {loading && (
          <div className="flex justify-start">
            <div className="rounded-2xl px-4 py-3 bg-surface-900 border border-slate-700 text-xs text-slate-400 animate-pulse">
              Checking verified match data...
            </div>
          </div>
        )}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          askQuestion(question);
        }}
        className="p-4 border-t border-slate-800 bg-surface-900/50 flex items-center gap-2"
      >
        <input
          type="text"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder="Ask about score, top scorer, wickets, run rate..."
          className="flex-1 rounded-xl bg-surface-800 border border-slate-700 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-pitch-500"
        />
        <button
          type="submit"
          disabled={loading || !question.trim()}
          className="px-4 py-2.5 rounded-xl bg-pitch-600 hover:bg-pitch-500 disabled:opacity-50 text-white text-sm font-semibold inline-flex items-center gap-1.5 transition"
        >
          <Send className="h-4 w-4" />
          Ask
        </button>
      </form>
    </div>
  );
}

