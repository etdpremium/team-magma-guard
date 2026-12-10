/**
 * Grafik profesional — SVG murni, tanpa dependency.
 * Skema warna brand-matched, gridlines halus, label Bahasa Indonesia.
 */

interface BarItem {
  label: string;
  value: number; // normalized 0..100
  caption?: string;
}

export function HBarChart({ items, max = 100 }: { items: BarItem[]; max?: number }) {
  return (
    <div className="space-y-3">
      {items.map((it) => (
        <div key={it.label}>
          <div className="flex justify-between items-baseline text-[13px] mb-1">
            <span className="text-slate-700 font-medium">{it.label}</span>
            <span className="text-slate-500 tabular-nums">{it.caption ?? `${Math.round(it.value)}`}</span>
          </div>
          <div className="h-2 rounded-full bg-slate-200 overflow-hidden">
            <div
              className="h-full rounded-full bg-gradient-to-r from-orange-500 to-orange-600 transition-all duration-500"
              style={{ width: `${Math.min(100, (it.value / max) * 100)}%` }}
            />
          </div>
        </div>
      ))}
    </div>
  );
}

interface SeriesPoint {
  t: string;
  v: number;
}

export function TrendChart({
  data,
  unit = 'kt',
  color = '#ea580c',
  height = 140,
}: {
  data: SeriesPoint[];
  unit?: string;
  color?: string;
  height?: number;
}) {
  if (data.length < 2) {
    return <div className="text-slate-400 text-sm py-8 text-center">Data belum cukup untuk grafik</div>;
  }
  const w = 560;
  const h = height;
  const pad = { l: 30, r: 12, t: 12, b: 24 };
  const iw = w - pad.l - pad.r;
  const ih = h - pad.t - pad.b;
  const maxV = Math.max(...data.map((d) => d.v)) * 1.15 || 1;
  const minV = 0;
  const x = (i: number) => pad.l + (i / (data.length - 1)) * iw;
  const y = (v: number) => pad.t + ih - ((v - minV) / (maxV - minV)) * ih;

  const points = data.map((d, i) => `${x(i).toFixed(1)},${y(d.v).toFixed(1)}`).join(' ');
  const areaPath = `M${pad.l},${pad.t + ih} L${data.map((d, i) => `${x(i).toFixed(1)},${y(d.v).toFixed(1)}`).join(' L')} L${x(data.length - 1).toFixed(1)},${pad.t + ih} Z`;
  const ticks = [0, 0.5, 1].map((f) => {
    const gy = pad.t + ih - f * ih;
    const gv = f * maxV;
    return (
      <g key={f}>
        <line x1={pad.l} x2={w - pad.r} y1={gy} y2={gy} stroke="#e2e8f0" strokeWidth={1} />
        <text x={pad.l - 6} y={gy + 3.5} fontSize={9} fill="#94a3b8" textAnchor="end">
          {Math.round(gv)}
        </text>
      </g>
    );
  });

  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-auto" role="img" aria-label="Grafik tren">
      <path d={areaPath} fill={color} opacity={0.08} />
      <polyline points={points} fill="none" stroke={color} strokeWidth={2} strokeLinejoin="round" />
      {data.map((d, i) => (
        <circle key={i} cx={x(i)} cy={y(d.v)} r={2.4} fill="#fff" stroke={color} strokeWidth={1.6} />
      ))}
      {ticks}
      <text x={pad.l} y={h - 6} fontSize={9} fill="#94a3b8">
        {data[0].t}
      </text>
      <text x={w - pad.r} y={h - 6} fontSize={9} fill="#94a3b8" textAnchor="end">
        {data[data.length - 1].t}
      </text>
      <text x={w - pad.r} y={pad.t + 8} fontSize={9} fill="#94a3b8" textAnchor="end">
        {unit}
      </text>
    </svg>
  );
}

export function DonutScore({ score, label }: { score: number; label?: string }) {
  const r = 52;
  const c = 2 * Math.PI * r;
  const dash = (score / 100) * c;
  const color = score > 60 ? '#ea580c' : score > 35 ? '#eab308' : '#16a34a';
  return (
    <div className="relative inline-flex items-center justify-center">
      <svg width="128" height="128" viewBox="0 0 128 128" className="-rotate-90">
        <circle cx="64" cy="64" r={r} fill="none" stroke="#e2e8f0" strokeWidth="10" />
        <circle
          cx="64"
          cy="64"
          r={r}
          fill="none"
          stroke={color}
          strokeWidth="10"
          strokeLinecap="round"
          strokeDasharray={`${dash} ${c - dash}`}
          style={{ transition: 'stroke-dasharray .6s ease' }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-3xl font-bold text-slate-900 tabular-nums">{score}</span>
        <span className="text-[10px] text-slate-400 uppercase tracking-wider">/100</span>
      </div>
      {label && <div className="sr-only">{label}</div>}
    </div>
  );
}

export function StagePill({ stage }: { stage: 'NORMAL' | 'SIAGA' | 'EVAKUASI' }) {
  const conf: Record<string, { label: string; cls: string; dot: string }> = {
    NORMAL: { label: 'NORMAL', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200', dot: 'bg-emerald-500' },
    SIAGA: { label: 'SIAGA', cls: 'bg-amber-50 text-amber-700 border-amber-200', dot: 'bg-amber-500' },
    EVAKUASI: { label: 'EVAKUASI', cls: 'bg-red-50 text-red-700 border-red-200', dot: 'bg-red-500' },
  };
  const c = conf[stage];
  return (
    <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-xs font-bold tracking-wide ${c.cls}`}>
      <span className={`w-1.5 h-1.5 rounded-full ${c.dot} ${stage === 'EVAKUASI' ? 'animate-pulse' : ''}`} />
      {c.label}
    </span>
  );
}
