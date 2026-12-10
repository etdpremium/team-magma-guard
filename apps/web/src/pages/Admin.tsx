import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import Map, { Marker, Source, Layer, NavigationControl } from 'react-map-gl/maplibre';
import type { Feature, Polygon } from 'geojson';
import { apiGet, apiPost, sseUrl, type AdminState, type VolcanoView } from '../api.js';
import { circlePolygon, wedgePolygon } from '@magma-guard/shared';
import { OSM_RASTER_STYLE, MAP_COLORS } from '../lib/mapStyle.js';
import Icon from '../components/Icon.js';
import { DonutScore } from '../components/charts.js';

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
    // stay logged in across reloads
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
          <span className="grid place-items-center w-12 h-12 mb-5 rounded-xl bg-magma-600/20 text-magma-400">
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
            className="w-full px-4 py-3 rounded-lg bg-white/5 border border-white/15 outline-none mb-3 focus:border-magma-500 transition"
          />
          {error && (
            <div className="flex items-center gap-2 text-red-400 text-sm mb-3">
              <Icon name="alert" size={15} />
              {error}
            </div>
          )}
          <button
            type="submit"
            className="w-full px-6 py-3 rounded-lg bg-magma-600 hover:bg-magma-500 font-semibold transition"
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

function CommandCenter({ adminToken }: { adminToken: string }) {
  const [state, setState] = useState<AdminState | null>(null);
  const [pantau, setPantau] = useState<VolcanoView[]>([]);
  const [tick, setTick] = useState(0);
  const [busy, setBusy] = useState(false);
  const [log, setLog] = useState<string[]>([]);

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
      setState(s);
      setPantau(p.volcanoes);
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

  if (!state) {
    return (
      <div className="min-h-full grid place-items-center bg-slate-950 text-slate-400">
        <div className="flex items-center gap-3">
          <Icon name="activity" size={20} className="animate-pulse" />
          Memuat command center…
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-full bg-slate-950 text-slate-100">
      <div className="mx-auto max-w-7xl p-4 md:p-6">
        <div className="flex items-center justify-between flex-wrap gap-3 mb-6">
          <div className="flex items-center gap-3">
            <span className="grid place-items-center w-10 h-10 rounded-lg bg-magma-600 text-white">
              <Icon name="volcano" size={22} />
            </span>
            <div>
              <div className="text-[11px] text-magma-400 uppercase tracking-wider font-bold">MAGMA-Guard</div>
              <h1 className="text-2xl font-bold leading-tight">Command Center</h1>
            </div>
          </div>
          <div className="flex items-center gap-4 text-xs text-slate-500">
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
              SSE aktif
            </span>
            <span>{state.subscribers.admin} admin · {state.subscribers.pantau} warga online</span>
          </div>
        </div>

        {/* Volcano cards with charts */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 mb-6">
          {pantau.map((v) => (
            <div
              key={v.code}
              className={`rounded-2xl p-5 border ${
                v.stage === 'EVAKUASI'
                  ? 'bg-red-950/60 border-red-700'
                  : v.stage === 'SIAGA'
                    ? 'bg-orange-950/40 border-orange-700'
                    : 'bg-white/5 border-white/10'
              }`}
            >
              <div className="flex justify-between items-start mb-4">
                <div>
                  <div className="text-lg font-bold">{v.name}</div>
                  <div className="text-xs text-slate-400">{v.levelLabel}</div>
                </div>
                <span
                  className={`px-3 py-1 rounded-md text-xs font-bold tracking-wide ${
                    v.stage === 'EVAKUASI' ? 'bg-red-600' : v.stage === 'SIAGA' ? 'bg-orange-500' : 'bg-emerald-600'
                  }`}
                >
                  {v.stage}
                </span>
              </div>
              <div className="flex items-center gap-4 mb-4">
                <DonutScore score={v.indexScore} label={`Indikator ${v.indexScore} dari 100`} />
                <div className="flex-1 min-w-0 space-y-2 text-xs text-slate-400">
                  {v.indexFactors.slice(0, 3).map((f) => (
                    <div key={f.key} className="flex items-center justify-between gap-2">
                      <span className="truncate">{f.label}</span>
                      <span className="text-slate-300 tabular-nums">+{f.contribution.toFixed(0)}</span>
                    </div>
                  ))}
                  {v.wind && (
                    <div className="flex items-center justify-between gap-2 pt-2 border-t border-white/10">
                      <span className="inline-flex items-center gap-1.5">
                        <Icon name="wind" size={13} />
                        Angin
                      </span>
                      <span className="text-slate-300 capitalize">{compass(v.wind.bearingDeg)}</span>
                    </div>
                  )}
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <SimBtn disabled={busy} onClick={() => simulate('level', v.code, { level: 3 })} label="Level III" />
                <SimBtn disabled={busy} onClick={() => simulate('eruption', v.code)} label="Erupsi" className="bg-red-700" />
                <SimBtn disabled={busy} onClick={() => simulate('decay', v.code)} label="Aman" className="bg-emerald-700" />
              </div>
            </div>
          ))}
        </div>

        {/* Situation map */}
        <div className="rounded-2xl overflow-hidden shadow-2xl bg-white/5 border border-white/10 mb-6">
          <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-300">
              <Icon name="globe" size={16} />
              Peta situasi nasional
            </div>
            <div className="text-xs text-slate-500">Radius bahaya 5 km · sektor hujan abu</div>
          </div>
          <Map
            initialViewState={{ longitude: 112.4, latitude: -7.8, zoom: 8 }}
            style={{ width: '100%', height: '52vh' }}
            mapStyle={OSM_RASTER_STYLE as never}
            attributionControl={{ compact: true }}
          >
            <NavigationControl position="top-right" />
            {pantau.map((v) => {
              const [lng, lat] = [
                v.code === 'SMR' ? 112.92 : v.code === 'MER' ? 110.4463 : 125.448,
                v.code === 'SMR' ? -8.108 : v.code === 'MER' ? -7.5421 : 3.687,
              ];
              const ringFeature = (ring: [number, number][]): Feature<Polygon> => ({
                type: 'Feature',
                geometry: { type: 'Polygon', coordinates: [ring] },
                properties: {},
              });
              return (
                <div key={v.code}>
                  <Marker longitude={lng} latitude={lat} anchor="bottom">
                    <div className="relative flex flex-col items-center">
                      <div
                        className="grid place-items-center w-8 h-8 rounded-full text-white shadow-lg ring-2 ring-white"
                        style={{
                          backgroundColor:
                            v.stage === 'EVAKUASI' ? MAP_COLORS.danger : v.stage === 'SIAGA' ? '#ea580c' : '#16a34a',
                        }}
                      >
                        <Icon name="volcano" size={16} />
                      </div>
                      <span className="sr-only">{v.name}</span>
                    </div>
                  </Marker>
                  {v.wind && (
                    <Source
                      type="geojson"
                      data={ringFeature(wedgePolygon({ lng, lat }, v.wind.bearingDeg, 30, 11, 32))}
                    >
                      <Layer type="fill" paint={{ 'fill-color': '#64748b', 'fill-opacity': 0.3 }} />
                    </Source>
                  )}
                  <Source
                    type="geojson"
                    data={ringFeature(circlePolygon({ lng, lat }, 5, 48))}
                  >
                    <Layer type="fill" paint={{ 'fill-color': '#dc2626', 'fill-opacity': 0.1 }} />
                  </Source>
                </div>
              );
            })}
          </Map>
        </div>

        {/* Logs */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <Panel title="Delivery Log WhatsApp" icon="send" count={state.deliveryLog.length}>
            {state.deliveryLog.length === 0 && <Empty icon="inbox">Belum ada pengiriman.</Empty>}
            {state.deliveryLog.map((row, i) => (
              <div
                key={i}
                className="py-2.5 border-b border-white/5 text-sm flex justify-between gap-3 items-start"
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
                  {String(row.at).replace('T', ' ').slice(0, 19)}
                </div>
              </div>
            ))}
          </Panel>
          <Panel title="Notifikasi warga" icon="message" count={state.notifications.length}>
            {state.notifications.length === 0 && <Empty icon="inbox">Belum ada notifikasi.</Empty>}
            {state.notifications.slice(0, 12).map((row, i) => (
              <div key={i} className="py-2.5 border-b border-white/5 text-sm">
                <div className="flex justify-between gap-2 items-center">
                  <span className="font-semibold text-slate-300">
                    {String(row.resident_id).replace('res-demo-', 'warga-')}
                  </span>
                  <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-white/10 text-slate-400">
                    {String(row.stage)}
                  </span>
                </div>
                <div className="text-slate-500 text-xs truncate max-w-md mt-0.5">
                  {String(row.text).replace(/\n/g, ' ').slice(0, 90)}…
                </div>
              </div>
            ))}
          </Panel>
        </div>

        {log.length > 0 && (
          <div className="mt-4 bg-black/50 border border-white/10 rounded-xl p-4 font-mono text-xs text-emerald-400">
            {log.map((line, i) => (
              <div key={i}>{line}</div>
            ))}
          </div>
        )}

        <div className="mt-8 pt-6 border-t border-white/10 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-slate-600">
          <Link to="/" className="hover:text-slate-400 inline-flex items-center gap-1.5">
            <Icon name="arrow-right" size={13} className="rotate-180" />
            Beranda
          </Link>
          <span className="text-slate-700">Akses warga:</span>
          {state.residents.slice(0, 3).map((r, i) => (
            <Link
              key={i}
              to={`/evakuasi/${r.token}`}
              className="hover:text-slate-400 inline-flex items-center gap-1.5"
            >
              <Icon name="users" size={13} />
              warga-{i + 1}
            </Link>
          ))}
        </div>
      </div>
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

function SimBtn({
  disabled,
  onClick,
  label,
  className = 'bg-orange-700',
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
      className={`px-3 py-1.5 rounded-lg text-xs font-semibold text-white transition hover:brightness-125 ${className} disabled:opacity-50`}
    >
      {label}
    </button>
  );
}

function Panel({
  title,
  icon,
  count,
  children,
}: {
  title: string;
  icon: React.ComponentProps<typeof Icon>['name'];
  count: number;
  children: React.ReactNode;
}) {
  return (
    <div className="bg-white/5 border border-white/10 rounded-2xl p-5">
      <div className="font-bold mb-3 flex justify-between items-center">
        <span className="inline-flex items-center gap-2 text-sm">
          <Icon name={icon} size={15} className="text-slate-500" />
          {title}
        </span>
        <span className="text-slate-500 text-xs tabular-nums bg-white/5 px-2 py-0.5 rounded">{count}</span>
      </div>
      <div className="max-h-72 overflow-y-auto">{children}</div>
    </div>
  );
}

function Empty({
  children,
  icon,
}: {
  children: React.ReactNode;
  icon: React.ComponentProps<typeof Icon>['name'];
}) {
  return (
    <div className="flex flex-col items-center gap-2 text-slate-600 text-sm py-8">
      <Icon name={icon} size={22} />
      {children}
    </div>
  );
}

function compass(bearing: number): string {
  const dirs = ['utara', 'timur laut', 'timur', 'tenggara', 'selatan', 'barat daya', 'barat', 'barat laut'];
  return dirs[Math.round(((bearing % 360) / 45)) % 8];
}
