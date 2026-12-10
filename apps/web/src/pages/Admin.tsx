import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import Map, { Marker, Source, Layer, NavigationControl } from 'react-map-gl/maplibre';
import type { Feature, Polygon } from 'geojson';
import { apiGet, apiPost, sseUrl, type AdminState, type VolcanoView } from '../api.js';
import { circlePolygon, wedgePolygon } from '@magma-guard/shared';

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
      <div className="min-h-full flex items-center justify-center bg-slate-900 text-white">
        <form onSubmit={login} className="w-full max-w-sm p-8">
          <div className="text-4xl mb-2">🛡️</div>
          <h1 className="text-2xl font-bold mb-6">Command Center</h1>
          <input
            type="password"
            placeholder="Password admin"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="w-full px-4 py-3 rounded-lg bg-white/10 border border-white/20 outline-none mb-3 focus:border-magma-500"
          />
          {error && <div className="text-red-400 text-sm mb-3">{error}</div>}
          <button type="submit" className="w-full px-6 py-3 rounded-lg bg-magma-600 hover:bg-magma-500 font-semibold">
            Masuk
          </button>
          <p className="text-xs text-slate-500 mt-4">
            Password default ada di <code className="bg-white/10 px-1 rounded">.env</code> (ADMIN_PASSWORD).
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
      <div className="min-h-full flex items-center justify-center bg-slate-950 text-slate-400">
        Memuat command center…
      </div>
    );
  }

  return (
    <div className="min-h-full bg-slate-950 text-slate-100">
      <div className="mx-auto max-w-7xl p-4 md:p-6">
        <div className="flex items-center justify-between flex-wrap gap-3 mb-6">
          <div>
            <div className="text-xs text-magma-400 uppercase tracking-wider font-bold">MAGMA-Guard</div>
            <h1 className="text-2xl font-bold">Command Center</h1>
          </div>
          <div className="text-xs text-slate-500">
            SSE: {state.subscribers.admin} admin · {state.subscribers.pantau} warga online
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 mb-6">
          {pantau.map((v) => (
            <div
              key={v.code}
              className={`rounded-2xl p-5 border ${
                v.stage === 'EVAKUASI'
                  ? 'bg-red-950/60 border-red-700'
                  : v.stage === 'SIAGA'
                    ? 'bg-orange-950/60 border-orange-700'
                    : 'bg-white/5 border-white/10'
              }`}
            >
              <div className="flex justify-between items-start mb-3">
                <div>
                  <div className="text-lg font-bold">{v.name}</div>
                  <div className="text-xs text-slate-400">{v.levelLabel}</div>
                </div>
                <span
                  className={`px-3 py-1 rounded-full text-xs font-bold ${
                    v.stage === 'EVAKUASI' ? 'bg-red-600' : v.stage === 'SIAGA' ? 'bg-orange-500' : 'bg-green-600'
                  }`}
                >
                  {v.stage}
                </span>
              </div>
              <div className="text-sm text-slate-300 mb-3">
                Indikator: <strong className={v.indexScore > 60 ? 'text-orange-400' : 'text-green-400'}>{v.indexScore}/100</strong>
                {v.wind && <> · angin ke <strong>{compass(v.wind.bearingDeg)}</strong></>}
              </div>
              <div className="flex flex-wrap gap-2">
                <SimBtn disabled={busy} onClick={() => simulate('level', v.code, { level: 3 })} label="↑ Level III" />
                <SimBtn disabled={busy} onClick={() => simulate('eruption', v.code)} label="💥 Erupsi" className="bg-red-700" />
                <SimBtn disabled={busy} onClick={() => simulate('decay', v.code)} label="↓ Aman" className="bg-green-700" />
              </div>
            </div>
          ))}
        </div>

        <div className="rounded-2xl overflow-hidden shadow-2xl bg-white/5 border border-white/10 mb-6">
          <Map
            initialViewState={{ longitude: 112.4, latitude: -7.8, zoom: 8 }}
            style={{ width: '100%', height: '52vh' }}
            mapStyle="https://tiles.openstreetmap.org/styles/osm-bright/style.json"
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
                  <Marker longitude={lng} latitude={lat}>
                    <div className="text-3xl">🌋</div>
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

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <Panel title="Delivery Log (WhatsApp)" count={state.deliveryLog.length}>
            {state.deliveryLog.length === 0 && <Empty>Belum ada pengiriman.</Empty>}
            {state.deliveryLog.map((row, i) => (
              <div key={i} className="py-2 border-b border-white/5 text-sm flex justify-between gap-2">
                <div>
                  <strong>{String(row.status)}</strong>{' '}
                  <span className="text-slate-400">{String(row.provider)}</span>
                  {row.error ? <div className="text-red-400 text-xs">{String(row.error).slice(0, 80)}</div> : null}
                </div>
                <div className="text-slate-500 text-xs">{String(row.at).replace('T', ' ').slice(0, 19)}</div>
              </div>
            ))}
          </Panel>
          <Panel title="Notifikasi warga" count={state.notifications.length}>
            {state.notifications.length === 0 && <Empty>Belum ada notifikasi.</Empty>}
            {state.notifications.slice(0, 12).map((row, i) => (
              <div key={i} className="py-2 border-b border-white/5 text-sm">
                <div className="flex justify-between gap-2">
                  <strong>{String(row.resident_id).replace('res-demo-', 'warga-')}</strong>
                  <span className="text-slate-500 text-xs">{String(row.stage)}</span>
                </div>
                <div className="text-slate-400 text-xs truncate max-w-md">{String(row.text).replace(/\n/g, ' ').slice(0, 90)}…</div>
              </div>
            ))}
          </Panel>
        </div>

        {log.length > 0 && (
          <div className="mt-4 bg-black/50 border border-white/10 rounded-xl p-4 font-mono text-xs text-green-400">
            {log.map((line, i) => (
              <div key={i}>{line}</div>
            ))}
          </div>
        )}

        <div className="mt-8 text-xs text-slate-600">
          <Link to="/" className="hover:text-slate-400">← Beranda</Link>
          {' · '}Demo links: {state.residents.slice(0, 3).map((r, i) => (
            <Link key={i} to={`/evakuasi/${r.token}`} className="hover:text-slate-400 mr-2">
              warga-{i + 1}
            </Link>
          ))}
        </div>
      </div>
    </div>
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

function Panel({ title, count, children }: { title: string; count: number; children: React.ReactNode }) {
  return (
    <div className="bg-white/5 border border-white/10 rounded-2xl p-5">
      <div className="font-bold mb-2 flex justify-between">
        {title} <span className="text-slate-500 text-sm">{count}</span>
      </div>
      <div className="max-h-72 overflow-y-auto">{children}</div>
    </div>
  );
}

function Empty({ children }: { children: React.ReactNode }) {
  return <div className="text-slate-600 text-sm py-4">{children}</div>;
}

function compass(bearing: number): string {
  const dirs = ['utara', 'timur laut', 'timur', 'tenggara', 'selatan', 'barat daya', 'barat', 'barat laut'];
  return dirs[Math.round(((bearing % 360) / 45)) % 8];
}
