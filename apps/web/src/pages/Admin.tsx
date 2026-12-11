import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import Map, { Marker, Source, Layer, NavigationControl, FullscreenControl } from 'react-map-gl/maplibre';
import type { Feature, Polygon } from 'geojson';
import { apiGet, apiPost, sseUrl, type AdminState, type VolcanoView } from '../api.js';
import { circlePolygon, wedgePolygon } from '@magma-guard/shared';
import { OSM_DARK_STYLE, MAP_COLORS } from '../lib/mapStyle.js';
import Icon from '../components/Icon.js';

// ArcGIS-style dashboard palette
const OPS = '#17a2b8'; // teal ops accent
const OPS_DARK = '#0e7490';

export default function Admin() {
  const [authed, setAuthed] = useState(false);
  const [password, setPassword] = useState('');
  const [adminToken, setAdminToken] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  function login(e: React.FormEvent) {
    e.preventDefault();
    apiPost<{ ok: boolean; token?: string }>('/api/admin/login', { password })
      .then((res) => {
        if (res.ok && res.token) {
          setAdminToken(res.token);
          setAuthed(true);
          setError(null);
        }
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'Gagal login'));
  }

  useEffect(() => {
    const saved = sessionStorage.getItem('mg-admin');
    if (saved) {
      setAdminToken(saved);
      setAuthed(true);
    }
  }, []);
  useEffect(() => {
    if (adminToken) sessionStorage.setItem('mg-admin', adminToken);
  }, [adminToken]);

  if (!authed) {
    return (
      <div className="min-h-full grid place-items-center bg-slate-950 text-white">
        <form onSubmit={login} className="w-full max-w-sm p-8">
          <span className="grid place-items-center w-12 h-12 mb-5 rounded-xl" style={{ background: `${OPS}22`, color: OPS }}>
            <Icon name="shield" size={26} />
          </span>
          <h1 className="text-2xl font-bold mb-1">Command Center</h1>
          <p className="text-sm text-slate-500 mb-6">
            Dasbor otoritas BPBD/PVMBG untuk memantau dan menjalankan skenario.
          </p>
          <label className="block text-xs font-semibold text-slate-400 uppercase tracking-wider mb-2">
            Password admin
          </label>
          <input
            type="password"
            placeholder="••••••••"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="w-full px-4 py-3 rounded-lg bg-white/5 border border-white/15 outline-none mb-3 focus:border-cyan-500 transition"
          />
          {error && (
            <div className="flex items-center gap-2 text-red-400 text-sm mb-3">
              <Icon name="alert" size={15} />
              {error}
            </div>
          )}
          <button
            type="submit"
            className="w-full px-6 py-3 rounded-lg font-semibold transition text-white"
            style={{ backgroundColor: OPS_DARK }}
          >
            Masuk
          </button>
          <p className="text-xs text-slate-600 mt-4">
            Password default ada di <code className="bg-white/10 px-1.5 py-0.5 rounded">.env</code> (ADMIN_PASSWORD).
          </p>
        </form>
      </div>
    );
  }

  return <CommandCenter adminToken={adminToken!} />;
}

interface Ctx {
  state: AdminState;
  pantau: VolcanoView[];
}

function CommandCenter({ adminToken }: { adminToken: string }) {
  const [ctx, setCtx] = useState<Ctx | null>(null);
  const [tick, setTick] = useState(0);
  const [busy, setBusy] = useState(false);
  const [log, setLog] = useState<string[]>([]);
  const [focused, setFocused] = useState<string | null>(null);
  const [tab, setTab] = useState<'hazard' | 'delivery'>('hazard');

  useEffect(() => {
    const es = new EventSource(sseUrl('admin'));
    es.onmessage = () => setTick((t) => t + 1);
    return () => es.close();
  }, []);

  useEffect(() => {
    refresh();
  }, [tick]);

  async function refresh() {
    try {
      const [s, p] = await Promise.all([
        apiPost<AdminState>('/api/admin/state', undefined).catch(() =>
          fetch('/api/admin/state', { headers: { 'x-admin-token': adminToken } }).then((r) => r.json() as Promise<AdminState>),
        ),
        apiGet<{ volcanoes: VolcanoView[] }>('/api/pantau'),
      ]);
      setCtx({ state: s, pantau: p.volcanoes });
    } catch {
      // ignore
    }
  }

  async function simulate(kind: string, volcanoCode: string, extra?: Record<string, unknown>) {
    setBusy(true);
    setLog((l) => [`${new Date().toLocaleTimeString('id-ID')} → ${kind} ${volcanoCode}`, ...l]);
    try {
      await fetch('/api/admin/simulate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-admin-token': adminToken },
        body: JSON.stringify({ kind, volcanoCode, ...extra }),
      });
      setTick((t) => t + 1);
    } finally {
      setBusy(false);
    }
  }

  if (!ctx) {
    return (
      <div className="min-h-full grid place-items-center bg-slate-950 text-slate-400">
        <div className="flex items-center gap-3">
          <Icon name="activity" size={20} className="animate-pulse" />
          Memuat command center…
        </div>
      </div>
    );
  }

  const { state, pantau } = ctx;
  const siagaCount = pantau.filter((v) => v.stage === 'SIAGA').length;
  const evakuasiCount = pantau.filter((v) => v.stage === 'EVAKUASI').length;
  const venCount = state.events.filter((e) => e.kind === 'VEN').length;
  const sentCount = state.deliveryLog.filter((d) => d.status === 'sent' || d.status === 'simulated').length;
  const simCount = state.deliveryLog.filter((d) => d.status === 'simulated').length;

  return (
    <div className="min-h-full flex flex-col bg-slate-950 text-slate-100">
      {/* Header */}
      <header className="shrink-0 border-b border-white/10 px-4 md:px-6 py-3 bg-slate-900">
        <div className="flex items-center justify-between flex-wrap gap-3">
          <div className="flex items-center gap-3">
            <span
              className="grid place-items-center w-10 h-10 rounded-lg text-white"
              style={{ backgroundColor: OPS_DARK }}
            >
              <Icon name="volcano" size={22} />
            </span>
            <div>
              <h1 className="text-lg font-bold leading-tight">MAGMA-Guard Command Center</h1>
              <p className="text-[11px] text-slate-500">Sistem Peringatan Dini &amp; Evakuasi Gunung Api · Tim Swara Bumi</p>
            </div>
          </div>
          <div className="flex items-center gap-4 text-xs text-slate-400">
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
              SSE: {state.subscribers.admin} admin · {state.subscribers.pantau} warga
            </span>
            <Link to="/" className="hover:text-slate-200 inline-flex items-center gap-1.5">
              <Icon name="arrow-right" size={13} className="rotate-180" />
              Beranda
            </Link>
          </div>
        </div>
      </header>

      {/* Counter bar */}
      <div className="shrink-0 flex items-stretch overflow-x-auto border-b border-white/10 text-xs" style={{ backgroundColor: OPS_DARK }}>
        {[
          ['Gunung Terpantau', pantau.length],
          ['Siaga', siagaCount],
          ['Evakuasi', evakuasiCount],
          ['VEN', venCount],
          ['Warga Terdaftar', state.residents.length],
          ['Notifikasi', sentCount],
          ['TEA Aktif', 8],
          ['Simulasi', simCount],
        ].map(([label, n]) => (
          <div key={String(label)} className="flex items-center gap-2 px-4 py-2.5 border-r border-white/15 whitespace-nowrap">
            <span className="font-bold tabular-nums text-base text-white">{n}</span>
            <span className="text-cyan-100/80">{label}</span>
          </div>
        ))}
      </div>

      {/* 3-column dashboard body */}
      <div className="flex-1 grid grid-cols-1 lg:grid-cols-[280px_1fr_320px] min-h-0">
        {/* Left panel — hazard list */}
        <aside className="border-r border-white/10 bg-slate-900 overflow-y-auto p-4 order-2 lg:order-1">
          <PanelTitle icon="alert">Status &amp; Darurat</PanelTitle>
          <div className="space-y-1.5">
            {pantau.map((v) => (
              <button
                key={v.code}
                onClick={() => setFocused(focused === v.code ? null : v.code)}
                className={`w-full text-left p-3 rounded-lg border transition ${
                  focused === v.code
                    ? 'bg-cyan-500/10 border-cyan-500/50'
                    : 'bg-white/[0.03] border-white/10 hover:bg-white/[0.06]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-sm">{v.name}</span>
                  <StageChip stage={v.stage} />
                </div>
                <div className="text-[11px] text-slate-400 mt-1.5 flex items-center gap-1.5">
                  <Icon name="activity" size={12} />
                  {v.levelLabel} · Indikator {v.indexScore}/100
                </div>
                {v.wind && (
                  <div className="text-[11px] text-slate-500 mt-1 flex items-center gap-1.5">
                    <Icon name="wind" size={12} />
                    Angin ke <span className="capitalize text-slate-300">{compass(v.wind.bearingDeg)}</span>
                  </div>
                )}
                <div className="flex gap-1.5 mt-2.5">
                  <SimBtn disabled={busy} onClick={() => simulate('level', v.code, { level: 3 })} label="Level III" />
                  <SimBtn disabled={busy} onClick={() => simulate('eruption', v.code)} label="Erupsi" className="bg-red-700" />
                  <SimBtn disabled={busy} onClick={() => simulate('decay', v.code)} label="Aman" className="bg-emerald-700" />
                </div>
              </button>
            ))}
          </div>

          <PanelTitle icon="route" className="mt-6">
            Titik Kumpul (TEA)
          </PanelTitle>
          <div className="space-y-1.5 text-xs">
            {state.residents.slice(0, 6).map((r) => (
              <Link
                key={r.id}
                to={`/evakuasi/${r.token}`}
                className="block p-2.5 rounded-lg bg-white/[0.03] border border-white/10 hover:bg-white/[0.06] transition"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-300 truncate">{r.name}</span>
                  {r.voice_language !== 'none' && (
                    <span className="px-1.5 py-0.5 rounded text-[10px] bg-cyan-500/15 text-cyan-300 font-semibold">
                      {r.voice_language.toUpperCase()}
                    </span>
                  )}
                </div>
                <div className="text-slate-500 mt-0.5 font-mono">{r.phone}</div>
              </Link>
            ))}
          </div>
        </aside>

        {/* Center — map */}
        <main className="relative min-h-[60vh] lg:min-h-0 order-1 lg:order-2">
          <SituationMap pantau={pantau} focused={focused} />
        </main>

        {/* Right panel — alerts */}
        <aside className="border-l border-white/10 bg-slate-900 flex flex-col min-h-0 order-3">
          <div className="flex border-b border-white/10 shrink-0">
            <TabBtn active={tab === 'hazard'} onClick={() => setTab('hazard')} icon="alert">
              Peringatan Aktif
            </TabBtn>
            <TabBtn active={tab === 'delivery'} onClick={() => setTab('delivery')} icon="send">
              Delivery Log
            </TabBtn>
          </div>
          <div className="flex-1 overflow-y-auto p-4">
            {tab === 'hazard' ? (
              <AlertList pantau={pantau} notifications={state.notifications} />
            ) : (
              <DeliveryList log={state.deliveryLog} />
            )}
          </div>
        </aside>
      </div>

      {log.length > 0 && (
        <div className="shrink-0 bg-black/50 border-t border-white/10 p-3 font-mono text-xs text-emerald-400 max-h-28 overflow-y-auto">
          {log.map((line, i) => (
            <div key={i}>{line}</div>
          ))}
        </div>
      )}
    </div>
  );
}

/* ---------------- center map ---------------- */

const V_COORDS: Record<string, [number, number]> = {
  SMR: [112.92, -8.108],
  MER: [110.4463, -7.5421],
  AWU: [125.448, 3.687],
};

function SituationMap({ pantau, focused }: { pantau: VolcanoView[]; focused: string | null }) {
  const ringFeature = (ring: [number, number][]): Feature<Polygon> => ({
    type: 'Feature',
    geometry: { type: 'Polygon', coordinates: [ring] },
    properties: {},
  });

  const focusV = focused ? pantau.find((v) => v.code === focused) : null;
  const viewState = focusV
    ? { longitude: V_COORDS[focusV.code]?.[0] ?? 112.4, latitude: V_COORDS[focusV.code]?.[1] ?? -7.8, zoom: 10 }
    : { longitude: 112.4, latitude: -7.8, zoom: 7.6 };

  return (
    <Map
      initialViewState={viewState}
      mapStyle={OSM_DARK_STYLE as never}
      style={{ width: '100%', height: '100%' }}
      attributionControl={{ compact: true }}
    >
      <NavigationControl position="bottom-right" />
      <FullscreenControl position="bottom-right" />

      {pantau.map((v) => {
        const c = V_COORDS[v.code];
        if (!c) return null;
        const [lng, lat] = c;
        const color = v.stage === 'EVAKUASI' ? MAP_COLORS.danger : v.stage === 'SIAGA' ? '#f59e0b' : '#10b981';
        return (
          <div key={v.code}>
            <Marker longitude={lng} latitude={lat} anchor="bottom">
              <div className="flex flex-col items-center -translate-y-3">
                <div
                  className="grid place-items-center w-9 h-9 rounded-full text-white shadow-lg ring-2 ring-white/80"
                  style={{ backgroundColor: color }}
                >
                  <Icon name="volcano" size={18} />
                </div>
                <div className="mt-0.5 px-2 py-0.5 rounded text-[10px] font-bold text-white bg-slate-900/80 whitespace-nowrap shadow">
                  {v.name}
                </div>
              </div>
            </Marker>
            {v.wind && (
              <Source
                type="geojson"
                data={ringFeature(wedgePolygon({ lng, lat }, v.wind.bearingDeg, 30, 11, 32))}
              >
                <Layer type="fill" paint={{ 'fill-color': '#94a3b8', 'fill-opacity': 0.28 }} />
              </Source>
            )}
            <Source type="geojson" data={ringFeature(circlePolygon({ lng, lat }, 5, 48))}>
              <Layer type="fill" paint={{ 'fill-color': '#dc2626', 'fill-opacity': 0.14 }} />
            </Source>
            {focused === v.code && (
              <Source type="geojson" data={ringFeature(circlePolygon({ lng, lat }, 7, 48))}>
                <Layer
                  type="line"
                  paint={{ 'line-color': '#22d3ee', 'line-width': 2, 'line-dasharray': [4, 3] }}
                />
              </Source>
            )}
          </div>
        );
      })}

      <div className="maplibregl-ctrl-bottom-left">
        <div className="m-2 p-2.5 rounded-lg bg-slate-900/90 border border-white/15 text-[10px] text-slate-300 space-y-1.5">
          <div className="font-bold text-slate-400 uppercase tracking-wider text-[9px] mb-1">Legenda</div>
          <div className="flex items-center gap-2">
            <span className="w-3 h-3 rounded-full" style={{ backgroundColor: '#dc2626' }} />
            Radius bahaya 5 km
          </div>
          <div className="flex items-center gap-2">
            <span className="w-3 h-3 rounded-sm bg-slate-400/60" />
            Sektor hujan abu
          </div>
          <div className="flex items-center gap-2">
            <span className="w-3 h-3 rounded-full" style={{ backgroundColor: '#f59e0b' }} />
            Status Siaga
          </div>
          <div className="flex items-center gap-2">
            <span className="w-3 h-3 rounded-full" style={{ backgroundColor: '#10b981' }} />
            Normal
          </div>
        </div>
      </div>
    </Map>
  );
}

/* ---------------- right panel content ---------------- */

function AlertList({
  pantau,
  notifications,
}: {
  pantau: VolcanoView[];
  notifications: AdminState['notifications'];
}) {
  const active = pantau.filter((v) => v.stage !== 'NORMAL');

  return (
    <div>
      {active.length === 0 && notifications.length === 0 && (
        <EmptyState icon="check" text="Tidak ada peringatan aktif. Semua gunung api dalam tahap NORMAL." />
      )}

      {active.map((v) => (
        <div
          key={v.code}
          className={`rounded-lg border p-3.5 mb-3 ${
            v.stage === 'EVAKUASI'
              ? 'bg-red-500/10 border-red-500/40'
              : 'bg-amber-500/10 border-amber-500/40'
          }`}
        >
          <div className="flex items-center justify-between gap-2 mb-2">
            <div className="flex items-center gap-2">
              <Icon name="alert" size={16} className={v.stage === 'EVAKUASI' ? 'text-red-400' : 'text-amber-400'} />
              <span className="font-bold text-sm">{v.name}</span>
            </div>
            <StageChip stage={v.stage} />
          </div>
          <AlertRow label="Status resmi" value={v.levelLabel} />
          {v.since && (
            <AlertRow label="Berlaku sejak" value={fmtTime(v.since)} />
          )}
          {v.wind && (
            <AlertRow label="Arah angin" value={`${compass(v.wind.bearingDeg)} · ${Math.round(v.wind.speedKmh)} km/jam`} />
          )}
          {v.danger && v.danger.sectors.length > 0 && (
            <AlertRow label="Sektor terdampak" value={v.danger.sectors.map((s) => `${s.dir} (${s.reachKm} km)`).join(', ')} />
          )}
          <div className="mt-2.5 pt-2.5 border-t border-white/10 flex items-center gap-1.5 text-[11px] text-slate-400">
            <Icon name="info" size={12} />
            {(notifications as Array<Record<string, unknown>>)
              .filter((n) => String(n.stage) === v.stage)
              .slice(-1)[0] &&
              'Notifikasi WhatsApp terakhir telah dikirim ke warga terdaftar.'}
          </div>
        </div>
      ))}

      {notifications.length > 0 && (
        <>
          <PanelTitle icon="message" className="mb-2">
            Riwayat notifikasi ({notifications.length})
          </PanelTitle>
          <div className="space-y-1.5">
            {(notifications as Array<Record<string, unknown>>).slice(0, 10).map((n, i) => (
              <div key={i} className="p-2.5 rounded-md bg-white/[0.03] border border-white/10 text-xs">
                <div className="flex justify-between gap-2 items-center">
                  <span className="font-semibold text-slate-300">
                    {String(n.resident_id).replace('res-demo-', 'warga-')}
                  </span>
                  <span
                    className="px-1.5 py-0.5 rounded text-[10px] font-bold"
                    style={{
                      background: `${OPS}22`,
                      color: '#67e8f9',
                    }}
                  >
                    {String(n.stage)}
                  </span>
                </div>
                <div className="text-slate-500 mt-1 leading-snug">
                  {String(n.text).replace(/\n/g, ' ').slice(0, 90)}
                  {String(n.text).length > 90 ? '…' : ''}
                </div>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

function DeliveryList({ log }: { log: AdminState['deliveryLog'] }) {
  if (log.length === 0) return <EmptyState icon="inbox" text="Belum ada pengiriman." />;
  return (
    <div className="space-y-1.5">
      {log.map((row, i) => (
        <div
          key={i}
          className="py-2.5 px-3 rounded-md bg-white/[0.03] border border-white/10 text-sm flex justify-between gap-3 items-start"
        >
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 flex-wrap">
              <DeliveryBadge status={String(row.status)} />
              <span className="text-slate-400 text-xs">{String(row.provider)}</span>
            </div>
            {row.error ? (
              <div className="text-red-400 text-xs mt-1 truncate">{String(row.error).slice(0, 80)}</div>
            ) : null}
          </div>
          <div className="text-slate-500 text-xs tabular-nums shrink-0">
            {String(row.at).replace('T', ' ').slice(0, 16)}
          </div>
        </div>
      ))}
    </div>
  );
}

/* ---------------- small components ---------------- */

function PanelTitle({
  icon,
  children,
  className = '',
}: {
  icon: React.ComponentProps<typeof Icon>['name'];
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`flex items-center gap-2 text-xs font-bold uppercase tracking-wider px-3 py-2 rounded-md mb-3 ${className}`}
      style={{ backgroundColor: `${OPS}1f`, color: '#67e8f9' }}
    >
      <Icon name={icon} size={14} />
      {children}
    </div>
  );
}

function TabBtn({
  active,
  onClick,
  icon,
  children,
}: {
  active: boolean;
  onClick: () => void;
  icon: React.ComponentProps<typeof Icon>['name'];
  children: React.ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      className={`flex-1 flex items-center justify-center gap-2 py-3 text-xs font-bold uppercase tracking-wider transition border-b-2 ${
        active ? 'text-cyan-300' : 'text-slate-500 border-transparent hover:text-slate-300'
      }`}
      style={active ? { borderColor: OPS } : undefined}
    >
      <Icon name={icon} size={14} />
      {children}
    </button>
  );
}

function StageChip({ stage }: { stage: 'NORMAL' | 'SIAGA' | 'EVAKUASI' }) {
  const conf: Record<string, { cls: string; dot: string; label: string }> = {
    NORMAL: { cls: 'bg-emerald-500/15 text-emerald-400', dot: 'bg-emerald-500', label: 'NORMAL' },
    SIAGA: { cls: 'bg-amber-500/15 text-amber-400', dot: 'bg-amber-500', label: 'SIAGA' },
    EVAKUASI: { cls: 'bg-red-500/15 text-red-400', dot: 'bg-red-500', label: 'EVAKUASI' },
  };
  const c = conf[stage];
  return (
    <span className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-[10px] font-bold tracking-wider ${c.cls}`}>
      <span className={`w-1.5 h-1.5 rounded-full ${c.dot} ${stage === 'EVAKUASI' ? 'animate-pulse' : ''}`} />
      {c.label}
    </span>
  );
}

function AlertRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-3 text-xs py-1">
      <span className="text-slate-500 shrink-0">{label}</span>
      <span className="text-slate-200 text-right font-medium capitalize">{value}</span>
    </div>
  );
}

function DeliveryBadge({ status }: { status: string }) {
  const ok = status === 'sent' || status === 'delivered';
  const sim = status === 'simulated';
  const cls = ok
    ? 'bg-emerald-500/15 text-emerald-400'
    : sim
      ? 'bg-amber-500/15 text-amber-400'
      : 'bg-red-500/15 text-red-400';
  return (
    <span className={`px-2 py-0.5 rounded text-[10px] font-bold tracking-wide ${cls}`}>{status.toUpperCase()}</span>
  );
}

function EmptyState({ icon, text }: { icon: React.ComponentProps<typeof Icon>['name']; text: string }) {
  return (
    <div className="flex flex-col items-center gap-3 text-slate-600 text-sm py-12 text-center">
      <Icon name={icon} size={28} />
      {text}
    </div>
  );
}

function SimBtn({
  disabled,
  onClick,
  label,
  className = 'bg-cyan-700',
}: {
  disabled: boolean;
  onClick: () => void;
  label: string;
  className?: string;
}) {
  return (
    <button
      disabled={disabled}
      onClick={onClick}
      className={`flex-1 px-2 py-1 rounded-md text-[10px] font-bold text-white transition hover:brightness-125 ${className} disabled:opacity-50`}
    >
      {label}
    </button>
  );
}

function compass(bearing: number): string {
  const dirs = ['utara', 'timur laut', 'timur', 'tenggara', 'selatan', 'barat daya', 'barat', 'barat laut'];
  return dirs[Math.round(((bearing % 360) / 45)) % 8];
}

function fmtTime(iso: string): string {
  try {
    return new Date(iso).toLocaleString('id-ID', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}
