import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiGet, apiPost, sseUrl, type AdminState, type VolcanoView } from '../api.js';
import { circlePolygon, wedgePolygon } from '@magma-guard/shared';
import { MAP_COLORS } from '../lib/mapStyle.js';
import LeafletMap, { type MapMarker, type MapPoly, type LegendItem } from '../components/LeafletMap.js';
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
      <div className="min-h-full grid place-items-center bg-slate-100 text-slate-900">
        <form onSubmit={login} className="w-full max-w-sm p-8">
          <span className="grid place-items-center w-12 h-12 mb-5 rounded-xl bg-white shadow-sm border border-slate-200 text-cyan-700">
            <Icon name="shield" size={26} />
          </span>
          <h1 className="text-2xl font-bold mb-1">Command Center</h1>
          <p className="text-sm text-slate-500 mb-6">
            Dasbor otoritas BPBD/PVMBG untuk memantau dan menjalankan skenario.
          </p>
          <label className="block text-xs font-semibold text-slate-500 uppercase tracking-wider mb-2">
            Password admin
          </label>
          <input
            type="password"
            placeholder="••••••••"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="w-full px-4 py-3 rounded-lg bg-white border border-slate-300 outline-none mb-3 focus:border-cyan-500 focus:ring-2 focus:ring-cyan-100 transition shadow-sm"
          />
          {error && (
            <div className="flex items-center gap-2 text-red-600 text-sm mb-3">
              <Icon name="alert" size={15} />
              {error}
            </div>
          )}
          <button
            type="submit"
            className="w-full px-6 py-3 rounded-lg font-semibold transition text-white shadow-sm"
            style={{ backgroundColor: OPS_DARK }}
          >
            Masuk
          </button>
          <p className="text-xs text-slate-400 mt-4">
            Password default ada di <code className="bg-slate-200 px-1.5 py-0.5 rounded">.env</code> (ADMIN_PASSWORD).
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
  const [panel, setPanel] = useState<'status' | 'map' | 'alerts'>('map');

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
      <div className="min-h-full grid place-items-center bg-slate-100 text-slate-400">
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
    <div className="h-[100dvh] lg:h-full flex flex-col bg-slate-100 text-slate-800 overflow-hidden">
      {/* Header */}
      <header className="shrink-0 border-b border-slate-200 px-4 md:px-6 py-3 bg-white shadow-sm">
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
              <p className="text-[11px] text-slate-500">Dasbor Peringatan Dini &amp; Evakuasi Gunung Api · Tim Swara Bumi</p>
            </div>
          </div>
          <div className="flex items-center gap-3 text-xs text-slate-500">
            {state.dataSource && (
              <span
                className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-md font-medium ${
                  state.dataSource.live
                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                    : 'bg-amber-50 text-amber-700 border border-amber-200'
                }`}
                title={
                  state.dataSource.lastFetchedAt
                    ? `Data diambil ${new Date(state.dataSource.lastFetchedAt).toLocaleString('id-ID')} WIB`
                    : 'Belum ada data'
                }
              >
                <span
                  className={`inline-block w-2 h-2 rounded-full ${
                    state.dataSource.live ? 'bg-emerald-500 animate-pulse' : 'bg-amber-500'
                  }`}
                />
                {state.dataSource.live ? 'MAGMA LIVE' : 'MAGMA SNAPSHOT'}
              </span>
            )}
            <span className="hidden md:inline-flex items-center gap-1.5">
              <span className="inline-block w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
              {state.subscribers.admin} admin · {state.subscribers.pantau} warga terhubung
            </span>
            <ExportMenu />
            <Link to="/" className="hover:text-slate-700 inline-flex items-center gap-1.5">
              <Icon name="arrow-right" size={13} className="rotate-180" />
              Beranda
            </Link>
          </div>
        </div>
      </header>

      {/* Counter bar — putih & ringan; di HP jadi ubin 2-baris agar utuh tanpa scroll */}
      <div className="shrink-0 grid grid-cols-4 lg:flex lg:overflow-x-auto border-b border-slate-200 bg-white text-xs">
        {([
          ['Gunung Api', pantau.length],
          ['Siaga', siagaCount],
          ['Evakuasi', evakuasiCount],
          ['VEN', venCount],
          ['Warga', state.residents.length],
          ['Terkirim', sentCount],
          ['Posko', 8],
          ['Simulasi', simCount],
        ] as const).map(([label, n]) => (
          <div
            key={String(label)}
            className="flex flex-col lg:flex-row lg:items-baseline gap-0.5 lg:gap-1.5 px-3 lg:px-4 py-2 border-r border-slate-100"
          >
            <span className="font-bold tabular-nums text-slate-900 text-base leading-none">{n}</span>
            <span className="text-slate-500 font-medium text-[10px] lg:text-xs">{label}</span>
          </div>
        ))}
      </div>

      {/* Tab panel khusus mobile — konsep satu layar tanpa scroll vertikal */}
      <div className="lg:hidden shrink-0 flex border-b border-slate-200 bg-white">
        {([
          ['status', 'Status', 'activity'],
          ['map', 'Peta', 'globe'],
          ['alerts', 'Peringatan', 'alert'],
        ] as const).map(([key, label, icon]) => (
          <button
            key={key}
            onClick={() => setPanel(key)}
            className={`flex-1 flex items-center justify-center gap-2 py-3 text-xs font-bold uppercase tracking-wide border-b-2 transition ${
              panel === key
                ? 'text-cyan-700 border-cyan-500 bg-cyan-50/50'
                : 'text-slate-400 border-transparent hover:text-slate-600'
            }`}
          >
            <Icon name={icon} size={14} />
            {label}
          </button>
        ))}
      </div>

      {/* 3-column dashboard body (mobile: tampil sesuai tab terpilih) */}
      <div className="flex-1 grid grid-cols-1 lg:grid-cols-[280px_1fr_320px] min-h-0">
        {/* Left panel — status & aksi gunung */}
        <aside
          className={`border-r border-slate-200 bg-white overflow-y-auto p-4 min-h-0 order-2 lg:order-1 ${
            panel === 'status' ? 'block' : 'hidden lg:block'
          }`}
        >
          <PanelTitle icon="alert">Status &amp; Aksi Cepat</PanelTitle>
          <div className="space-y-1.5">
            {pantau.map((v) => (
              <button
                key={v.code}
                onClick={() => setFocused(focused === v.code ? null : v.code)}
                className={`w-full text-left p-3 rounded-lg border transition ${
                  focused === v.code
                    ? 'bg-cyan-50 border-cyan-400'
                    : 'bg-slate-50 border-slate-200 hover:bg-slate-100'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-sm">{v.name}</span>
                  <StageChip stage={v.stage} />
                </div>
                <div className="text-[11px] text-slate-600 mt-1.5 flex items-center gap-1.5">
                  <Icon name="activity" size={12} />
                  <span className="font-medium">{v.levelLabel}</span>
                  <span className="text-slate-400">· Indikator {v.indexScore}/100</span>
                </div>
                {v.wind && (
                  <div className="text-[11px] text-slate-500 mt-1 flex items-center gap-1.5">
                    <Icon name="wind" size={12} />
                    Angin ke <span className="capitalize text-slate-700 font-medium">{compass(v.wind.bearingDeg)}</span>
                  </div>
                )}
                <div className="flex gap-1.5 mt-2.5">
                  <SimBtn disabled={busy} onClick={() => simulate('level', v.code, { level: 3 })} label="Naik Level" />
                  <SimBtn disabled={busy} onClick={() => simulate('eruption', v.code)} label="Erupsi" className="bg-red-700" />
                  <SimBtn disabled={busy} onClick={() => simulate('decay', v.code)} label="Aman" className="bg-emerald-700" />
                </div>
              </button>
            ))}
          </div>

          <PanelTitle icon="route" className="mt-6">
            Posko &amp; Warga Terdaftar
          </PanelTitle>
          <div className="space-y-1.5 text-xs">
            {state.residents.slice(0, 6).map((r) => (
              <Link
                key={r.id}
                to={`/evakuasi/${r.token}`}
                className="block p-2.5 rounded-lg bg-slate-50 border border-slate-200 hover:bg-slate-100 transition"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-700 truncate">{r.name}</span>
                  {r.voice_language !== 'none' && (
                    <span className="px-1.5 py-0.5 rounded text-[10px] bg-cyan-500/15 text-cyan-700 font-semibold">
                      {r.voice_language.toUpperCase()}
                    </span>
                  )}
                </div>
                <div className="text-slate-400 mt-0.5 font-mono">{r.phone}</div>
              </Link>
            ))}
          </div>
        </aside>

        {/* Center — map */}
        <main
          className={`relative min-h-[60vh] lg:min-h-0 order-1 lg:order-2 flex flex-col bg-slate-100 ${
            panel === 'map' ? 'block' : 'hidden lg:flex'
          }`}
        >
          <div className="flex-1 min-h-[420px]">
            <SituationMap pantau={pantau} focused={focused} />
          </div>
        </main>

        {/* Right panel — alerts */}
        <aside
          className={`border-l border-slate-200 bg-white flex flex-col min-h-0 order-3 ${
            panel === 'alerts' ? 'block' : 'hidden lg:flex'
          }`}
        >
          <div className="flex border-b border-slate-200 shrink-0">
            <TabBtn active={tab === 'hazard'} onClick={() => setTab('hazard')} icon="alert">
              Peringatan Aktif
            </TabBtn>
            <TabBtn active={tab === 'delivery'} onClick={() => setTab('delivery')} icon="send">
              Riwayat Pengiriman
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
        <div className="shrink-0 bg-slate-900 border-t border-slate-200 p-3 font-mono text-xs text-emerald-400 max-h-28 overflow-y-auto">
          {log.map((line, i) => (
            <div key={i}>{line}</div>
          ))}
        </div>
      )}

      {/* Attribution & disclaimer (Ketentuan Teknis §8) */}
      <div className="shrink-0 px-4 py-1.5 bg-white border-t border-slate-200 text-[10px] text-slate-400 flex flex-wrap items-center gap-x-3 gap-y-0.5">
        <span>Sumber: MAGMA Indonesia, PVMBG</span>
        <span>Indikator Eskalasi: himbauan dini rule-based, bukan prediksi erupsi</span>
        <span>Bukan kanal peringatan resmi PVMBG</span>
      </div>
    </div>
  );
}

function ExportMenu() {
  const [open, setOpen] = useState(false);
  const [token] = useState(() => sessionStorage.getItem('mg-admin') ?? '');

  async function download(format: 'md' | 'csv' | 'json') {
    setOpen(false);
    const res = await fetch(`/api/admin/export?format=${format}`, {
      headers: { 'x-admin-token': token },
    });
    if (!res.ok) return;
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download =
      res.headers.get('Content-Disposition')?.split('filename=')[1]?.replace(/"/g, '') ??
      `magma-guard-rangkuman.${format}`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="relative">
      <button
        onClick={() => setOpen((o) => !o)}
        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-slate-300 bg-white hover:bg-slate-50 text-slate-600 font-medium transition"
      >
        <Icon name="download" size={13} />
        Ekspor
        <Icon name="chevron-down" size={12} />
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
          <div className="absolute right-0 top-full mt-1 z-50 w-60 bg-white border border-slate-200 rounded-lg shadow-lg overflow-hidden">
            <div className="px-3 py-2 text-[10px] font-bold uppercase tracking-wider text-slate-400 bg-slate-50 border-b border-slate-100">
              Unduh rangkuman dashboard
            </div>
            <button
              onClick={() => download('md')}
              className="w-full text-left px-3 py-2.5 hover:bg-cyan-50 flex items-center gap-2.5 text-sm text-slate-700"
            >
              <Icon name="download" size={14} className="text-cyan-700" />
              <span>
                Laporan (Markdown)
                <span className="block text-[11px] text-slate-400">Naratif terbaca — untuk briefing</span>
              </span>
            </button>
            <button
              onClick={() => download('csv')}
              className="w-full text-left px-3 py-2.5 hover:bg-cyan-50 flex items-center gap-2.5 text-sm text-slate-700 border-t border-slate-100"
            >
              <Icon name="download" size={14} className="text-cyan-700" />
              <span>
                Tabel (CSV)
                <span className="block text-[11px] text-slate-400">Buka di Excel/Sheets</span>
              </span>
            </button>
            <button
              onClick={() => download('json')}
              className="w-full text-left px-3 py-2.5 hover:bg-cyan-50 flex items-center gap-2.5 text-sm text-slate-700 border-t border-slate-100"
            >
              <Icon name="download" size={14} className="text-cyan-700" />
              <span>
                Mentah (JSON)
                <span className="block text-[11px] text-slate-400">Integrasi sistem lain</span>
              </span>
            </button>
          </div>
        </>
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
  const markers: MapMarker[] = pantau
    .map((v) => {
      const c = V_COORDS[v.code];
      if (!c) return null;
      const color = v.stage === 'EVAKUASI' ? MAP_COLORS.danger : v.stage === 'SIAGA' ? '#f59e0b' : '#10b981';
      return {
        id: v.code,
        lng: c[0],
        lat: c[1],
        color,
        label: v.name,
        icon: '▲',
      } as MapMarker;
    })
    .filter((x): x is MapMarker => x !== null);

  const polys: MapPoly[] = pantau.flatMap((v) => {
    const c = V_COORDS[v.code];
    if (!c) return [];
    const [lng, lat] = c;
    // Radius & jangkauan abu dari data resmi MAGMA (parse VAR) — bukan angka tetap.
    const radiusKm = v.danger?.radiusKm ?? 5;
    const reachKm = v.danger?.sectors?.length
      ? Math.max(...v.danger.sectors.map((s) => s.reachKm))
      : radiusKm * 2.2;
    const list: MapPoly[] = [
      { id: `${v.code}-ring`, kind: 'polygon', coords: circlePolygon({ lng, lat }, radiusKm, 48), color: MAP_COLORS.danger, fillOpacity: 0.14, weight: 1 },
    ];
    if (v.wind) {
      list.push({
        id: `${v.code}-ash`,
        kind: 'polygon',
        coords: wedgePolygon({ lng, lat }, v.wind.bearingDeg, 30, reachKm, 32),
        color: MAP_COLORS.ash,
        fillOpacity: 0.28,
        weight: 1,
      });
    }
    if (focused === v.code) {
      list.push({
        id: `${v.code}-focus`,
        kind: 'polygon',
        coords: circlePolygon({ lng, lat }, radiusKm + 2, 48),
        color: '#22d3ee',
        fillOpacity: 0,
        weight: 2,
        dashArray: '5 4',
      });
    }
    return list;
  });

  const legend: LegendItem[] = [
    { color: MAP_COLORS.danger, label: 'Radius bahaya (data VAR MAGMA)' },
    { color: MAP_COLORS.ash, label: 'Sektor hujan abu', shape: 'square' },
    { color: '#f59e0b', label: 'Status Siaga' },
    { color: '#10b981', label: 'Normal' },
  ];

  const focusV = focused ? pantau.find((v) => v.code === focused) : null;
  const center: [number, number] = focusV && V_COORDS[focusV.code] ? V_COORDS[focusV.code] : [111.68, -7.82];

  return (
    <div className="relative h-full">
      <LeafletMap
        markers={markers}
        polys={polys}
        legend={legend}
        fitToContent
        center={center}
        zoom={focusV ? 10 : 8}
        height="100%"
        className="h-full"
      />
    </div>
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
              ? 'bg-red-50 border-red-300'
              : 'bg-amber-50 border-amber-300'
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
          <div className="mt-2.5 pt-2.5 border-t border-slate-100 flex items-center gap-1.5 text-[11px] text-slate-400">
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
              <div key={i} className="p-2.5 rounded-md bg-slate-50 border border-slate-200 text-xs">
                <div className="flex justify-between gap-2 items-center">
                  <span className="font-semibold text-slate-700">
                    {String(n.resident_id).replace('res-demo-', 'warga-')}
                  </span>
                  <span
                    className="px-1.5 py-0.5 rounded text-[10px] font-bold"
                    style={{
                      background: `${OPS}1a`,
                      color: OPS_DARK,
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
          className="py-2.5 px-3 rounded-md bg-slate-50 border border-slate-200 text-sm flex justify-between gap-3 items-start"
        >
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 flex-wrap">
              <DeliveryBadge status={String(row.status)} />
              <span className="text-slate-500 text-xs">{String(row.provider)}</span>
            </div>
            {row.error ? (
              <div className="text-red-400 text-xs mt-1 truncate">{String(row.error).slice(0, 80)}</div>
            ) : null}
          </div>
          <div className="text-slate-400 text-xs tabular-nums shrink-0">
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
      style={{ backgroundColor: `${OPS}18`, color: OPS_DARK }}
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
        active ? 'text-cyan-700' : 'text-slate-400 border-transparent hover:text-slate-600'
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
    NORMAL: { cls: 'bg-emerald-100 text-emerald-700', dot: 'bg-emerald-500', label: 'NORMAL' },
    SIAGA: { cls: 'bg-amber-100 text-amber-700', dot: 'bg-amber-500', label: 'SIAGA' },
    EVAKUASI: { cls: 'bg-red-100 text-red-700', dot: 'bg-red-500', label: 'EVAKUASI' },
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
      <span className="text-slate-400 shrink-0">{label}</span>
      <span className="text-slate-700 text-right font-medium capitalize">{value}</span>
    </div>
  );
}

function DeliveryBadge({ status }: { status: string }) {
  const ok = status === 'sent' || status === 'delivered';
  const sim = status === 'simulated';
  const cls = ok
    ? 'bg-emerald-100 text-emerald-700'
    : sim
      ? 'bg-amber-100 text-amber-700'
      : 'bg-red-100 text-red-700';
  return (
    <span className={`px-2 py-0.5 rounded text-[10px] font-bold tracking-wide ${cls}`}>{status.toUpperCase()}</span>
  );
}

function EmptyState({ icon, text }: { icon: React.ComponentProps<typeof Icon>['name']; text: string }) {
  return (
    <div className="flex flex-col items-center gap-3 text-slate-400 text-sm py-12 text-center">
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
