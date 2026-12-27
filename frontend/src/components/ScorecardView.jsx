import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, CartesianGrid } from 'recharts';

export default function ScorecardView({ scorecard, loading }) {
  if (loading) {
    return <div className="text-center py-12 text-slate-400">Loading scorecard...</div>;
  }

  const innings = scorecard?.innings || [];
  if (innings.length === 0) {
    return (
      <div className="rounded-xl border border-slate-800 bg-surface-800/50 p-8 text-center text-slate-400">
        {scorecard?.ballByBallAvailable === false
          ? 'Detailed scorecard is not yet available from the third-party provider.'
          : 'No innings data recorded yet.'}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {innings.map((inn) => {
        const overData = Object.entries(inn.overRuns || {})
          .map(([over, runs]) => ({ over: `Ov ${over}`, runs: Number(runs) || 0 }))
          .sort((a, b) => Number(a.over.slice(3)) - Number(b.over.slice(3)));

        return (
          <div key={inn.inningsNumber} className="rounded-2xl border border-slate-800 bg-surface-800/60 overflow-hidden">
            <div className="px-5 py-4 bg-surface-900/70 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-lg font-bold text-white">
                  Innings {inn.inningsNumber}: {inn.battingTeam}
                </h3>
                <p className="text-xs text-slate-400">
                  Run Rate: {inn.runRate ?? 0} • Extras: {inn.extras?.total ?? 0} (W {inn.extras?.wides ?? 0}, NB {inn.extras?.noBalls ?? 0}, B {inn.extras?.byes ?? 0}, LB {inn.extras?.legByes ?? 0})
                </p>
              </div>
              <div className="text-2xl font-extrabold text-pitch-400 tabular-nums">
                {inn.runs}/{inn.wickets} <span className="text-sm font-medium text-slate-300">({inn.overs} ov)</span>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="text-xs uppercase text-slate-400 bg-surface-900/40">
                  <tr>
                    <th className="px-4 py-2.5">Batter</th>
                    <th className="px-4 py-2.5">Status</th>
                    <th className="px-3 py-2.5 text-right">R</th>
                    <th className="px-3 py-2.5 text-right">B</th>
                    <th className="px-3 py-2.5 text-right">4s</th>
                    <th className="px-3 py-2.5 text-right">6s</th>
                    <th className="px-4 py-2.5 text-right">SR</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {(inn.batting || [])
                    .filter((b) => b.balls > 0 || b.isOut || b.runs > 0)
                    .map((b) => (
                      <tr key={b.name} className="hover:bg-slate-800/40">
                        <td className="px-4 py-2.5 font-medium text-white">{b.name}</td>
                        <td className="px-4 py-2.5 text-xs text-slate-400">{b.dismissalText}</td>
                        <td className="px-3 py-2.5 text-right font-bold text-white tabular-nums">{b.runs}</td>
                        <td className="px-3 py-2.5 text-right text-slate-300 tabular-nums">{b.balls}</td>
                        <td className="px-3 py-2.5 text-right text-slate-300 tabular-nums">{b.fours}</td>
                        <td className="px-3 py-2.5 text-right text-slate-300 tabular-nums">{b.sixes}</td>
                        <td className="px-4 py-2.5 text-right text-slate-300 tabular-nums">{b.strikeRate}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>

            <div className="border-t border-slate-800 overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="text-xs uppercase text-slate-400 bg-surface-900/40">
                  <tr>
                    <th className="px-4 py-2.5">Bowler</th>
                    <th className="px-3 py-2.5 text-right">O</th>
                    <th className="px-3 py-2.5 text-right">M</th>
                    <th className="px-3 py-2.5 text-right">R</th>
                    <th className="px-3 py-2.5 text-right">W</th>
                    <th className="px-3 py-2.5 text-right">WD</th>
                    <th className="px-3 py-2.5 text-right">NB</th>
                    <th className="px-4 py-2.5 text-right">ECO</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {(inn.bowling || [])
                    .filter((bw) => bw.legalBalls > 0 || bw.wides > 0 || bw.noBalls > 0)
                    .map((bw) => (
                      <tr key={bw.name} className="hover:bg-slate-800/40">
                        <td className="px-4 py-2.5 font-medium text-white">{bw.name}</td>
                        <td className="px-3 py-2.5 text-right text-slate-300 tabular-nums">{bw.overs}</td>
                        <td className="px-3 py-2.5 text-right text-slate-300 tabular-nums">{bw.maidens}</td>
                        <td className="px-3 py-2.5 text-right text-slate-300 tabular-nums">{bw.runsConceded}</td>
                        <td className="px-3 py-2.5 text-right font-bold text-pitch-400 tabular-nums">{bw.wickets}</td>
                        <td className="px-3 py-2.5 text-right text-slate-400 tabular-nums">{bw.wides}</td>
                        <td className="px-3 py-2.5 text-right text-slate-400 tabular-nums">{bw.noBalls}</td>
                        <td className="px-4 py-2.5 text-right text-slate-300 tabular-nums">{bw.economy}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>

            {inn.fallOfWickets?.length > 0 && (
              <div className="px-5 py-3 border-t border-slate-800 text-xs text-slate-400">
                <span className="font-semibold text-slate-300 mr-2">Fall of Wickets:</span>
                {inn.fallOfWickets.map((f) => `${f.runs}-${f.wicketNumber} (${f.batterName}, ${f.overs})`).join(' • ')}
              </div>
            )}

            {overData.length > 0 && (
              <div className="p-5 border-t border-slate-800">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-3">
                  Runs Per Over Analytics
                </h4>
                <div className="h-48 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={overData}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                      <XAxis dataKey="over" stroke="#94a3b8" fontSize={11} />
                      <YAxis stroke="#94a3b8" fontSize={11} />
                      <Tooltip
                        contentStyle={{ backgroundColor: '#0f172a', border: '1px solid #334155', borderRadius: 8 }}
                      />
                      <Bar dataKey="runs" fill="#10b981" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

