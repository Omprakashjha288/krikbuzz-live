export default function BallPill({ label, size = 'sm' }) {
  const val = String(label || '0');
  let colors = 'bg-slate-800 text-slate-200 border-slate-700';

  if (val === 'W') colors = 'bg-rose-600 text-white border-rose-500 font-bold';
  else if (val === '6') colors = 'bg-purple-600 text-white border-purple-500 font-bold';
  else if (val === '4') colors = 'bg-sky-600 text-white border-sky-500 font-bold';
  else if (val.includes('Wd') || val.includes('Nb')) colors = 'bg-amber-500/20 text-amber-300 border-amber-500/40 font-semibold';
  else if (val.includes('B')) colors = 'bg-teal-500/20 text-teal-300 border-teal-500/40';
  else if (val === '0') colors = 'bg-slate-800/80 text-slate-400 border-slate-700';
  else colors = 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30 font-semibold';

  const dims = size === 'md' ? 'h-9 min-w-[2.25rem] px-2 text-sm' : 'h-7 min-w-[1.75rem] px-1.5 text-xs';

  return (
    <span className={`inline-flex items-center justify-center rounded-full border ${dims} ${colors} tabular-nums`}>
      {val}
    </span>
  );
}

