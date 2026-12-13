import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiGet, apiPost, sseUrl, type AdminState, type DataSourceStatus, type ResidentView, type TeaView, type VolcanoView } from '../api.js';
import { circlePolygon, wedgePolygon } from '@magma-guard/shared';
import { MAP_COLORS, stageColor } from '../lib/mapStyle.js';
import LeafletMap, { type MapMarker, type MapPoly, type LegendItem } from '../components/LeafletMap.js';
import Icon from '../components/Icon.js';

// Brand oranye MAGMA — satu palet untuk seluruh dashboard admin (ikon, tombol,
// tab aktif). Versi sebelumnya memakai #c2410c (oranye tua/coklat) yang terlihat
// tidak konsisten dengan brand halaman warga.
const OPS = '#ea580c';

export default function Admin() {
  const [authed, setAuthed] = useState(false);
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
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
          <span className="grid place-items-center w-12 h-12 mb-5 rounded-xl bg-orange-600 shadow-sm text-white">
            <Icon name="shield" size={26} />
          </span>
          <h1 className="text-2xl font-bold mb-1">Command Center</h1>
          <p className="text-sm text-slate-500 mb-6">
            Dasbor otoritas BPBD/PVMBG untuk memantau dan menjalankan skenario.
          </p>
          <label className="block text-xs font-semibold text-slate-500 uppercase tracking-wider mb-2">
            Password admin
          </label>
          <div className="relative mb-3">
            <input
              type={showPw ? 'text' : 'password'}
              placeholder="••••••••"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full px-4 py-3 pr-11 rounded-lg bg-white border border-slate-300 outline-none focus:border-orange-500 focus:ring-2 focus:ring-orange-100 transition shadow-sm"
            />
            <button
              type="button"
              onClick={() => setShowPw((s) => !s)}
              className="absolute right-2 top-1/2 -translate-y-1/2 grid place-items-center w-8 h-8 rounded-md text-slate-400 hover:text-orange-600 hover:bg-orange-50 transition"
              title={showPw ? 'Sembunyikan password' : 'Lihat password'}
              aria-label={showPw ? 'Sembunyikan password' : 'Lihat password'}
            >
              <Icon name={showPw ? 'eye-off' : 'eye'} size={16} />
            </button>
          </div>
          {error && (
            <div className="flex items-center gap-2 text-red-600 text-sm mb-3">
              <Icon name="alert" size={15} />
              {error}
            </div>
          )}
          <button
            type="submit"
            className="w-full px-6 py-3 rounded-lg font-semibold transition text-white shadow-sm"
            style={{ backgroundColor: OPS }}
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

  return (
    <CommandCenter
      adminToken={adminToken!}
      onLogout={() => {
        sessionStorage.removeItem('mg-admin');
        setAdminToken(null);
        setAuthed(false);
      }}
    />
  );
}

interface Ctx {
  state: AdminState;
  pantau: VolcanoView[];
}

function CommandCenter({ adminToken, onLogout }: { adminToken: string; onLogout: () => void }) {
  const [ctx, setCtx] = useState<Ctx | null>(null);
  const [tick, setTick] = useState(0);
  const [busy, setBusy] = useState(false);
  const [focused, setFocused] = useState<string | null>(null);
  const [tab, setTab] = useState<'hazard' | 'delivery'>('hazard');
  const [panel, setPanel] = useState<'status' | 'map' | 'alerts'>('map');
  const [crud, setCrud] = useState<{ kind: 'resident' | 'tea'; editing: ResidentView | TeaView | null } | null>(null);
  const [mode, setMode] = useState<'realtime' | 'simulasi'>('realtime');
  const [modeMsg, setModeMsg] = useState<string | null>(null);

  useEffect(() => {
    const es = new EventSource(sseUrl('admin'));
    es.onmessage = () => setTick((t) => t + 1);
    return () => es.close();
  }, []);

  // Marker peta memancarkan fokus gunung (klik ▲ → fokus ring).
  useEffect(() => {
    const h = (e: Event) => {
      const code = (e as CustomEvent<string>).detail;
      setFocused(code);
    };
    window.addEventListener('mg-focus', h as EventListener);
    return () => window.removeEventListener('mg-focus', h as EventListener);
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
      if (s.mode) setMode(s.mode);
    } catch {
      // ignore
    }
  }

  async function setRuntimeMode(m: 'realtime' | 'simulasi') {
    setBusy(true);
    try {
      const res = await fetch('/api/admin/mode', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-admin-token': adminToken },
        body: JSON.stringify({ mode: m }),
      });
      const body = (await res.json().catch(() => ({}))) as { message?: string };
      setModeMsg(body.message ?? null);
      setTick((t) => t + 1);
    } finally {
      setBusy(false);
    }
  }

  async function realtimeTest(volcanoCode: string) {
    setBusy(true);
    try {
      const res = await fetch('/api/admin/realtime-test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-admin-token': adminToken },
        body: JSON.stringify({ volcanoCode }),
      });
      const body = (await res.json().catch(() => ({}))) as { stage?: string; error?: string };
      setModeMsg(
        body.error
          ? body.error
          : `Tes realtime: status resmi terkini ${volcanoCode} = ${String(body.stage ?? '?').toUpperCase()} — notifikasi terkirim ke warga.`,
      );
      setTick((t) => t + 1);
    } finally {
      setBusy(false);
    }
  }

  async function simulate(kind: string, volcanoCode: string, extra?: Record<string, unknown>) {
    setBusy(true);
    try {
      const res = await fetch('/api/admin/simulate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-admin-token': adminToken },
        body: JSON.stringify({ kind, volcanoCode, ...extra }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (body.error) setModeMsg(body.error);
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
      <header className="shrink-0 border-b border-slate-200 px-3 md:px-6 py-2.5 md:py-3 bg-white shadow-sm">
        <div className="flex items-center justify-between flex-wrap gap-2 md:gap-3">
          <div className="flex items-center gap-2 md:gap-3 min-w-0">
            <span
              className="grid place-items-center w-9 h-9 md:w-10 md:h-10 rounded-lg text-white shrink-0"
              style={{ backgroundColor: OPS }}
            >
              <Icon name="volcano" size={20} />
            </span>
            <div className="min-w-0">
              <h1 className="text-base md:text-lg font-bold leading-tight truncate">MAGMA-Guard Command Center</h1>
              <p className="text-[11px] text-slate-500 truncate">Dasbor Peringatan Dini &amp; Evakuasi Gunung Api · Tim MAGMA-Guard</p>
            </div>
          </div>
          <div className="flex items-center gap-1.5 md:gap-3 text-xs text-slate-500 flex-wrap justify-end">
            {state.dataSource && (
              <span
                className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-md font-medium ${
                  state.dataSource.live
                    ? 'bg-orange-50 text-orange-700 border border-orange-200'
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
                    state.dataSource.live ? 'bg-orange-500 animate-pulse' : 'bg-amber-500'
                  }`}
                />
                {state.dataSource.live ? 'MAGMA LIVE' : 'MAGMA SNAPSHOT'}
              </span>
            )}
            <span
              className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md font-medium border bg-orange-50 text-orange-700 border-orange-200"
            >
              <span className="inline-block w-2 h-2 rounded-full bg-orange-500 animate-pulse" />
              {mode === 'realtime' ? 'MODE REALTIME' : 'MODE SKENARIO'}
            </span>
            <span className="hidden md:inline-flex items-center gap-1.5">
              <span className="inline-block w-2 h-2 rounded-full bg-orange-500 animate-pulse" />
              {state.subscribers.admin} admin · {state.subscribers.pantau} warga terhubung
            </span>
            <ExportMenu />
            <button
              onClick={onLogout}
              className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md border border-red-300 bg-red-50 text-red-700 font-medium hover:bg-red-100 transition shrink-0"
              title="Keluar dari Command Center"
            >
              <Icon name="logout" size={13} />
              Keluar
            </button>
          </div>
        </div>
      </header>

      {/* Counter bar — KARTU STATIK BERBINGKAI: nilai di atas, label di bawah.
          HP 4-kolom (2 baris), desktop 8-kolom sama lebar; angka tabular-nums
          rata kiri — presisi, selalu update live via SSE.
          Warna = sinyal status, bukan dekorasi: kartu dengan angka 0 tetap
          netral (putih); kartu aktif menyala sesuai semantik tetap —
          amber=Siaga, merah=Evakuasi, oranye=brand MAGMA, hijau=sukses. */}
      <div className="shrink-0 grid grid-cols-4 lg:grid-cols-7 gap-1.5 lg:gap-2 p-2 bg-slate-100 border-b border-slate-200">
        {([
          // [label, nilai, ikon, kelas saat n > 0 (aktif), kelas saat n = 0]
          ['Gunung Api', pantau.length, 'volcano', 'border-orange-200 bg-orange-50 text-orange-700', ''],
          ['Siaga', siagaCount, 'alert', 'border-amber-200 bg-amber-50 text-amber-700', ''],
          ['Evakuasi', evakuasiCount, 'route', 'border-red-200 bg-red-50 text-red-700', ''],
          ['VEN', venCount, 'activity', 'border-orange-200 bg-orange-50 text-orange-700', ''],
          ['Warga', state.residents.length, 'users', 'border-orange-200 bg-orange-50 text-orange-700', ''],
          ['Terkirim', sentCount, 'send', 'border-emerald-200 bg-emerald-50 text-emerald-700', ''],
          ['Posko', state.poskoCount ?? 0, 'shield', 'border-orange-200 bg-orange-50 text-orange-700', ''],
        ] as const).map(([label, n, icon, on, off]) => {
          const cls = n > 0 ? on : off;
          return (
            <div
              key={String(label)}
              className={`min-w-0 flex flex-col gap-0.5 px-2 lg:px-3 py-1.5 bg-white border rounded-lg shadow-sm transition-colors ${cls}`}
            >
              <span className="flex items-center gap-1 font-bold tabular-nums text-base leading-none">
                <Icon name={icon} size={12} className={`${n > 0 ? '' : 'text-slate-400'} shrink-0`} />
                <span className="truncate">{n}</span>
              </span>
              <span className={`font-medium text-[10px] leading-tight truncate ${n > 0 ? 'text-slate-600' : 'text-slate-500'}`}>
                {label}
              </span>
            </div>
          );
        })}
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
                ? 'text-orange-700 border-orange-500 bg-orange-50/50'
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
        {/* Left panel — mode operasi & status gunung */}
        <aside
          className={`border-r border-slate-200 bg-white overflow-y-auto p-4 min-h-0 order-2 lg:order-1 ${
            panel === 'status' ? 'block' : 'hidden lg:block'
          }`}
        >
          <PanelTitle icon="activity">Mode &amp; Status</PanelTitle>

          {/* Mode REALTIME */}
          <div
            className={`rounded-lg border p-3.5 mb-3 transition ${
              mode === 'realtime' ? 'bg-orange-50 border-orange-300' : 'bg-slate-50 border-slate-200'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span
                  className={`grid place-items-center w-8 h-8 rounded-lg text-white shrink-0 ${
                    mode === 'realtime' ? 'bg-orange-600' : 'bg-slate-400'
                  }`}
                >
                  <Icon name="globe" size={16} />
                </span>
                <div>
                  <div className="font-bold text-sm text-slate-800 flex items-center gap-2">
                    Tes Status Realtime
                    {mode === 'realtime' && <span className="text-[9px] font-bold text-orange-700 bg-orange-100 px-1.5 py-0.5 rounded">AKTIF</span>}
                  </div>
                  <div className="text-[11px] text-slate-500">Data status langsung dari MAGMA API</div>
                </div>
              </div>
            </div>
            <div className="mt-2.5 space-y-1">
              {pantau.map((v) => (
                <button
                  key={`rt-${v.code}`}
                  disabled={busy}
                  onClick={() => realtimeTest(v.code)}
                  className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-md border text-xs transition ${
                    mode === 'realtime'
                      ? 'bg-white border-orange-200 hover:border-orange-400'
                      : 'bg-slate-100 border-slate-200 opacity-60 cursor-not-allowed'
                  }`}
                  title={mode === 'realtime' ? `Tes notifikasi realtime ${v.name}` : 'Aktifkan mode realtime dulu'}
                >
                  <span className="flex items-center gap-1.5 font-medium text-slate-700">
                    <Icon name="volcano" size={12} />
                    {v.name}
                  </span>
                  <span className="flex items-center gap-2">
                    {v.stage !== 'NORMAL' && (
                      <span
                        className={`inline-flex items-center gap-1 text-[9px] font-bold px-1.5 py-0.5 rounded ${
                          v.stage === 'EVAKUASI'
                            ? 'bg-red-100 text-red-700'
                            : 'bg-amber-100 text-amber-700'
                        }`}
                      >
                        {v.stage === 'EVAKUASI' ? '⚠ ERUPSI' : 'SIAGA'}
                      </span>
                    )}
                    <Icon name="arrow-right" size={12} className="text-slate-400" />
                  </span>
                </button>
              ))}
            </div>
            {mode === 'simulasi' && (
              <div className="mt-2.5 pt-2.5 border-t border-slate-200 text-[10px] text-slate-500 flex items-start gap-1.5">
                <Icon name="info" size={11} className="mt-0.5 shrink-0" />
                <span>Tes realtime terkunci saat mode skenario aktif. Aktifkan mode realtime untuk mengetesnya.</span>
              </div>
            )}
          </div>

          {/* Mode SKENARIO TES */}
          <div
            className={`rounded-lg border p-3.5 mb-3 transition ${
              mode === 'simulasi' ? 'bg-orange-50 border-orange-300' : 'bg-slate-50 border-slate-200'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span
                  className={`grid place-items-center w-8 h-8 rounded-lg text-white shrink-0 ${
                    mode === 'simulasi' ? 'bg-orange-600' : 'bg-slate-400'
                  }`}
                >
                  <Icon name="alert" size={16} />
                </span>
                <div>
                  <div className="font-bold text-sm text-slate-800 flex items-center gap-2">
                    Tes Status Saat Erupsi
                    {mode === 'simulasi' && <span className="text-[9px] font-bold text-orange-700 bg-orange-100 px-1.5 py-0.5 rounded">AKTIF</span>}
                  </div>
                  <div className="text-[11px] text-slate-500">Simulasi kondisi erupsi</div>
                </div>
              </div>
            </div>
            <div className="mt-2.5 space-y-1.5">
              {pantau.map((v) => (
                <div
                  key={`sim-${v.code}`}
                  className={`p-2.5 rounded-md border text-xs transition ${
                    mode === 'simulasi'
                      ? 'bg-white border-orange-200'
                      : 'bg-slate-100 border-slate-200 opacity-60'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5 font-medium text-slate-700">
                      <Icon name="volcano" size={12} />
                      {v.name}
                    </span>
                    <StageChip stage={v.stage} />
                  </div>
                  {/* Cuma tombol Erupsi — untuk skenario siaga/aman memakai
                      Tes Status Realtime (data resmi MAGMA) atau alihkan mode
                      realtime (auto-reset ke level resmi). */}
                  <div className="flex gap-1.5 mt-2">
                    <SimBtn
                      disabled={busy || mode !== 'simulasi'}
                      onClick={() => simulate('eruption', v.code)}
                      label="Erupsi"
                      className="bg-red-700"
                    />
                  </div>
                </div>
              ))}
            </div>
            {mode === 'realtime' && (
              <div className="mt-2.5 pt-2.5 border-t border-slate-200 text-[10px] text-slate-500 flex items-start gap-1.5">
                <Icon name="info" size={11} className="mt-0.5 shrink-0" />
                <span>Tes erupsi terkunci saat mode realtime aktif. Nonaktifkan realtime untuk menjalankan skenario.</span>
              </div>
            )}
          </div>

          {/* Tombol alih mode — mutually exclusive */}
          <div className="flex gap-2">
            <button
              disabled={busy || mode === 'realtime'}
              onClick={() => setRuntimeMode('realtime')}
              className="flex-1 px-3 py-2 rounded-lg text-xs font-bold text-white bg-orange-600 hover:bg-orange-500 disabled:opacity-40 disabled:cursor-not-allowed transition"
            >
              Mode Realtime
            </button>
            <button
              disabled={busy || mode === 'simulasi'}
              onClick={() => setRuntimeMode('simulasi')}
              className="flex-1 px-3 py-2 rounded-lg text-xs font-bold text-white bg-orange-600 hover:bg-orange-500 disabled:opacity-40 disabled:cursor-not-allowed transition"
            >
              Mode Skenario Erupsi
            </button>
          </div>

          {modeMsg && (
            <div className="mt-2.5 p-2.5 rounded-md bg-orange-50 border border-orange-200 text-[11px] text-orange-800 flex items-start gap-1.5">
              <Icon name="info" size={12} className="mt-0.5 shrink-0" />
              <span>{modeMsg}</span>
            </div>
          )}

          <PanelTitle icon="route" className="mt-6">
            Kelola Data
          </PanelTitle>
          <div className="flex items-center justify-between px-1 mb-1.5">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Warga ({state.residents.length})
            </span>
            <button
              onClick={() => setCrud({ kind: 'resident', editing: null })}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[10px] font-semibold border border-orange-300 bg-orange-50 text-orange-700 hover:bg-orange-100 transition"
            >
              <Icon name="edit" size={11} />
              Tambah
            </button>
          </div>
          <div className="space-y-1.5 text-xs">
            {state.residents.map((r) => (
              <div
                key={r.id}
                className="p-2.5 rounded-lg bg-slate-50 border border-slate-200"
              >
                <div className="flex items-start justify-between gap-2">
                  <Link to={`/evakuasi/${r.token}`} className="min-w-0 flex-1 hover:underline">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-700 truncate">{r.name}</span>
                      {r.voice_language !== 'none' && (
                        <span className="px-1.5 py-0.5 rounded text-[10px] bg-orange-500/15 text-orange-700 font-semibold shrink-0">
                          {r.voice_language.toUpperCase()}
                        </span>
                      )}
                    </div>
                    <div className="text-slate-400 mt-0.5 font-mono">{r.phone}</div>
                  </Link>
                  <div className="flex items-center gap-0.5 shrink-0">
                    <button
                      title="Edit warga"
                      onClick={() => setCrud({ kind: 'resident', editing: r })}
                      className="grid place-items-center w-7 h-7 rounded-md text-slate-400 hover:text-orange-600 hover:bg-orange-50 transition"
                    >
                      <Icon name="edit" size={13} />
                    </button>
                    <button
                      title="Hapus warga"
                      onClick={() => {
                        if (window.confirm(`Hapus warga ${r.name}? Riwayat notifikasinya ikut dihapus.`)) {
                          fetch(`/api/admin/resident/${r.id}`, {
                            method: 'DELETE',
                            headers: { 'x-admin-token': adminToken },
                          }).then(() => setTick((t) => t + 1));
                        }
                      }}
                      className="grid place-items-center w-7 h-7 rounded-md text-slate-400 hover:text-red-600 hover:bg-red-50 transition"
                    >
                      <Icon name="trash" size={13} />
                    </button>
                  </div>
                </div>
              </div>
            ))}
            {state.residents.length === 0 && (
              <div className="text-slate-400 px-1">Belum ada warga terdaftar.</div>
            )}
          </div>

          <div className="flex items-center justify-between px-1 mb-1.5 mt-5">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Posko ({state.teas?.length ?? 0})
            </span>
            <button
              onClick={() => setCrud({ kind: 'tea', editing: null })}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[10px] font-semibold border border-orange-300 bg-orange-50 text-orange-700 hover:bg-orange-100 transition"
            >
              <Icon name="edit" size={11} />
              Tambah
            </button>
          </div>
          <div className="text-[10px] text-slate-400 px-1 leading-tight mb-1.5">
            Data posko: referensi BPBD — bukan dari MAGMA (tidak ada API posko).
          </div>
          <div className="space-y-1.5 text-xs pb-4">
            {(state.teas ?? []).map((t) => (
              <div
                key={t.id}
                className="p-2.5 rounded-lg bg-slate-50 border border-slate-200"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-700 truncate">{t.name}</span>
                      <span className="text-[10px] text-slate-400 shrink-0 font-mono">{t.volcano_code}</span>
                    </div>
                    <div className="text-slate-400 mt-0.5 truncate">
                      kap. {t.capacity} orang · {t.pic ?? 'tanpa PJ'}
                    </div>
                  </div>
                  <div className="flex items-center gap-0.5 shrink-0">
                    <button
                      title="Edit posko"
                      onClick={() => setCrud({ kind: 'tea', editing: t })}
                      className="grid place-items-center w-7 h-7 rounded-md text-slate-400 hover:text-orange-600 hover:bg-orange-50 transition"
                    >
                      <Icon name="edit" size={13} />
                    </button>
                    <button
                      title="Hapus posko"
                      onClick={() => {
                        if (window.confirm(`Hapus posko ${t.name}?`)) {
                          fetch(`/api/admin/tea/${t.id}`, {
                            method: 'DELETE',
                            headers: { 'x-admin-token': adminToken },
                          }).then(() => setTick((t2) => t2 + 1));
                        }
                      }}
                      className="grid place-items-center w-7 h-7 rounded-md text-slate-400 hover:text-red-600 hover:bg-red-50 transition"
                    >
                      <Icon name="trash" size={13} />
                    </button>
                  </div>
                </div>
              </div>
            ))}
            {(state.teas?.length ?? 0) === 0 && (
              <div className="text-slate-400 px-1">Belum ada posko.</div>
            )}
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
              <span className="hidden sm:inline">Peringatan Aktif</span>
              <span className="sm:hidden">Peringatan</span>
            </TabBtn>
            <TabBtn active={tab === 'delivery'} onClick={() => setTab('delivery')} icon="send">
              <span className="hidden sm:inline">Riwayat Pengiriman</span>
              <span className="sm:hidden">Riwayat</span>
            </TabBtn>
          </div>
          <div className="flex-1 overflow-y-auto p-4">
            {tab === 'hazard' ? (
              <AlertList pantau={pantau} notifications={state.notifications} mode={mode} residents={state.residents} dataSource={state.dataSource} />
            ) : (
              <DeliveryList log={state.deliveryLog} />
            )}
          </div>
        </aside>
      </div>

      {/* CRUD sheet (Kelola Data) — overlay fixed, tidak mengganggu layout HP */}
      {crud && (
        <CrudSheet
          crud={crud}
          adminToken={adminToken}
          volcanoes={pantau}
          onClose={() => setCrud(null)}
          onDone={() => {
            setCrud(null);
            setTick((t) => t + 1);
          }}
        />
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
    <div className="relative shrink-0">
      <button
        onClick={() => setOpen((o) => !o)}
        className="inline-flex items-center gap-1.5 px-2 py-1.5 rounded-md border border-slate-300 bg-white hover:bg-slate-50 text-slate-600 font-medium transition"
      >
        <Icon name="download" size={13} />
        Ekspor
        <Icon name="chevron-down" size={12} />
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-[1500] bg-slate-900/30" onClick={() => setOpen(false)} />
          {/* HP: bottom-sheet (tidak menumpang konten header/counter);
              desktop: dropdown absolute di bawah tombol.
              z-[2000] harus mengalahkan pane Leaflet (legenda/marker, z~400-1000). */}
          <div className="fixed inset-x-0 bottom-0 z-[2000] mx-3 mb-3 rounded-2xl bg-white border border-slate-200 shadow-2xl overflow-hidden sm:absolute sm:inset-x-auto sm:bottom-auto sm:right-0 sm:top-full sm:mx-0 sm:mb-0 sm:mt-1 sm:w-60 sm:rounded-lg">
            <div className="px-3 py-2 text-[10px] font-bold uppercase tracking-wider text-slate-400 bg-slate-50 border-b border-slate-100">
              Unduh rangkuman dashboard
            </div>
            <button
              onClick={() => download('md')}
              className="w-full text-left px-3 py-3 sm:py-2.5 hover:bg-orange-50 active:bg-orange-50 flex items-center gap-2.5 text-sm text-slate-700"
            >
              <Icon name="download" size={14} className="text-orange-700" />
              <span>
                Laporan (Markdown)
                <span className="block text-[11px] text-slate-400">Naratif terbaca — untuk briefing</span>
              </span>
            </button>
            <button
              onClick={() => download('csv')}
              className="w-full text-left px-3 py-3 sm:py-2.5 hover:bg-orange-50 active:bg-orange-50 flex items-center gap-2.5 text-sm text-slate-700 border-t border-slate-100"
            >
              <Icon name="download" size={14} className="text-orange-700" />
              <span>
                Tabel (CSV)
                <span className="block text-[11px] text-slate-400">Buka di Excel/Sheets</span>
              </span>
            </button>
            <button
              onClick={() => download('json')}
              className="w-full text-left px-3 py-3 sm:py-2.5 hover:bg-orange-50 active:bg-orange-50 flex items-center gap-2.5 text-sm text-slate-700 border-t border-slate-100"
            >
              <Icon name="download" size={14} className="text-orange-700" />
              <span>
                Mentah (JSON)
                <span className="block text-[11px] text-slate-400">Integrasi sistem lain</span>
              </span>
            </button>
            <button
              onClick={() => setOpen(false)}
              className="sm:hidden w-full px-3 py-3 border-t border-slate-100 text-center text-sm font-semibold text-slate-600 active:bg-slate-50"
            >
              Tutup
            </button>
          </div>
        </>
      )}
    </div>
  );
}

/* ---------------- CRUD sheet (Kelola Data) ---------------- */

function CrudSheet({
  crud,
  adminToken,
  volcanoes,
  onClose,
  onDone,
}: {
  crud: { kind: 'resident' | 'tea'; editing: ResidentView | TeaView | null };
  adminToken: string;
  volcanoes: VolcanoView[];
  onClose: () => void;
  onDone: () => void;
}) {
  const isResident = crud.kind === 'resident';
  const editing = crud.editing;
  // Saat tambah baru: koordinat & gunung default diisi dari gunung pertama
  // (warga ±3 km dari kawah) supaya admin tidak harus mengetik manual.
  const defV = editing ? null : volcanoes[0] ?? null;
  const [name, setName] = useState(editing?.name ?? '');
  const [phone, setPhone] = useState(isResident ? (editing as ResidentView | null)?.phone ?? '' : '');
  const [voice, setVoice] = useState(isResident ? (editing as ResidentView | null)?.voice_language ?? 'jv' : 'jv');
  const [volcanoCode, setVolcanoCode] = useState(editing?.volcano_code ?? defV?.code ?? '');
  const [lat, setLat] = useState(
    editing ? String(editing.lat) : defV ? String((defV.lat + (isResident ? 0.03 : 0)).toFixed(4)) : '',
  );
  const [lng, setLng] = useState(editing ? String(editing.lng) : defV ? String(defV.lng.toFixed(4)) : '');
  const [capacity, setCapacity] = useState(!isResident ? String((editing as TeaView | null)?.capacity ?? 500) : '500');
  const [pic, setPic] = useState(!isResident ? (editing as TeaView | null)?.pic ?? '' : '');
  const [picPhone, setPicPhone] = useState(!isResident ? (editing as TeaView | null)?.pic_phone ?? '' : '');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  /** Memilih gunung mengisi koordinat (±3 km dari kawah untuk warga). */
  function pickVolcano(code: string) {
    setVolcanoCode(code);
    if (!editing) {
      const v = volcanoes.find((x) => x.code === code);
      if (v) {
        setLat(String((v.lat + (isResident ? 0.03 : 0)).toFixed(4)));
        setLng(String(v.lng.toFixed(4)));
      }
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    const base = isResident ? '/api/admin/resident' : '/api/admin/tea';
    const url = editing ? `${base}/${editing.id}` : base;
    const body = isResident
      ? {
          name,
          phone,
          lat: Number(lat),
          lng: Number(lng),
          voiceLanguage: voice,
          ...(editing ? { volcanoCode } : {}),
        }
      : {
          name,
          volcanoCode,
          lat: Number(lat),
          lng: Number(lng),
          capacity: Number(capacity),
          ...(pic ? { pic } : {}),
          ...(picPhone ? { picPhone } : {}),
        };
    setBusy(true);
    try {
      const res = await fetch(url, {
        method: editing ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json', 'x-admin-token': adminToken },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const j = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(j.error ?? `HTTP ${res.status}`);
      }
      onDone();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'Gagal menyimpan');
    } finally {
      setBusy(false);
    }
  }

  const inputCls =
    'w-full px-3 py-2.5 rounded-lg bg-white border border-slate-300 outline-none focus:border-orange-500 focus:ring-2 focus:ring-orange-100 transition text-sm text-slate-900';

  return (
    <div
      className="fixed inset-0 z-[2000] bg-slate-900/30 flex items-end sm:items-center justify-center p-3"
      onClick={onClose}
    >
      <form
        onSubmit={submit}
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-sm bg-white rounded-2xl border border-slate-200 shadow-2xl p-4 max-h-[88vh] overflow-y-auto"
      >
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-sm font-bold text-slate-800">
            {editing ? 'Edit' : 'Tambah'} {isResident ? 'Warga' : 'Posko'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="grid place-items-center w-7 h-7 rounded-md text-slate-400 hover:bg-slate-100 transition"
          >
            <Icon name="x" size={14} />
          </button>
        </div>
        <div className="space-y-3">
          <label className="block">
            <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">Nama</span>
            <input value={name} onChange={(e) => setName(e.target.value)} className={inputCls} required maxLength={80} />
          </label>
          {isResident ? (
            <>
              <label className="block">
                <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                  Nomor WhatsApp
                </span>
                <input
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className={`${inputCls} font-mono`}
                  placeholder="62xxxxxxxxxxx"
                  required
                />
              </label>
              <div>
                <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                  Bahasa daerah (voice)
                </span>
                <div className="grid grid-cols-2 gap-2">
                  {(['jv', 'su'] as const).map((v) => (
                    <button
                      key={v}
                      type="button"
                      onClick={() => setVoice(v)}
                      className={`px-3 py-2 rounded-lg border text-xs font-medium transition ${
                        voice === v
                          ? 'bg-orange-600 text-white border-orange-600'
                          : 'bg-white text-slate-600 border-slate-300 hover:border-orange-400'
                      }`}
                    >
                      {v === 'jv' ? 'Jawa' : 'Sunda'}
                    </button>
                  ))}
                </div>
              </div>
            </>
          ) : (
            <>
              <label className="block">
                <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                  Kapasitas (orang)
                </span>
                <input
                  type="number"
                  min={0}
                  value={capacity}
                  onChange={(e) => setCapacity(e.target.value)}
                  className={inputCls}
                  required
                />
              </label>
              <label className="block">
                <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                  Penanggung jawab
                </span>
                <input value={pic} onChange={(e) => setPic(e.target.value)} className={inputCls} maxLength={120} />
              </label>
              <label className="block">
                <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                  Telepon PJ
                </span>
                <input value={picPhone} onChange={(e) => setPicPhone(e.target.value)} className={inputCls} maxLength={40} />
              </label>
            </>
          )}
          <label className="block">
            <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">Gunung</span>
            <select
              value={volcanoCode}
              onChange={(e) => pickVolcano(e.target.value)}
              className={inputCls}
            >
              {volcanoes.map((v) => (
                <option key={v.code} value={v.code}>
                  {v.name}
                </option>
              ))}
            </select>
          </label>
          <div className="grid grid-cols-2 gap-2">
            <label className="block">
              <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">Latitude</span>
              <input
                type="number"
                step="any"
                value={lat}
                onChange={(e) => setLat(e.target.value)}
                className={inputCls}
                required
              />
            </label>
            <label className="block">
              <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">Longitude</span>
              <input
                type="number"
                step="any"
                value={lng}
                onChange={(e) => setLng(e.target.value)}
                className={inputCls}
                required
              />
            </label>
          </div>
          {err && (
            <div className="flex items-center gap-1.5 text-red-600 text-xs">
              <Icon name="alert" size={13} />
              {err}
            </div>
          )}
          <button
            type="submit"
            disabled={busy}
            className="w-full px-4 py-2.5 rounded-lg font-semibold transition text-white shadow-sm disabled:opacity-60"
            style={{ backgroundColor: OPS }}
          >
            {busy ? 'Menyimpan…' : editing ? 'Simpan Perubahan' : 'Tambah'}
          </button>
        </div>
      </form>
    </div>
  );
}

/* ---------------- center map ---------------- */

function SituationMap({ pantau, focused }: { pantau: VolcanoView[]; focused: string | null }) {
  // Koordinat langsung dari data gunung (disinkron dari MAGMA setiap poll) —
  // bukan angka statik registry.
  const markerFor = (v: VolcanoView): MapMarker | null => {
    if (v.lat == null || v.lng == null) return null;
    const color = stageColor(v.stage);
    return {
      id: v.code,
      lng: v.lng,
      lat: v.lat,
      color,
      label: v.name,
      icon: '▲',
      onClick: () => {
        window.dispatchEvent(new CustomEvent('mg-focus', { detail: v.code }));
      },
    } as MapMarker;
  };
  const markers: MapMarker[] = pantau
    .map(markerFor)
    .filter((x): x is MapMarker => x !== null);

  const polys: MapPoly[] = pantau.flatMap((v) => {
    if (v.lat == null || v.lng == null) return [];
    const lng = v.lng;
    const lat = v.lat;
    // Radius & jangkauan abu dari data resmi MAGMA (parse VAR) — bukan angka tetap.
    // Bila teks tidak menyebut radius, lingkaran tidak digambar (tidak dikarang).
    // Zona radius bahaya selalu MERAH ( zona larangan, semantik PVMBG) dan
    // digambar DI ATAS sektor abu; ikon/status gunung tetap mengikuti tahap.
    const hasRadius = v.danger?.radiusKm != null;
    const radiusKm = v.danger?.radiusKm ?? 0;
    const reachKm = v.danger?.sectors?.length
      ? Math.max(...v.danger.sectors.map((s) => s.reachKm))
      : hasRadius
        ? radiusKm * 2.2
        : 0;
    const list: MapPoly[] = [];
    if (v.wind && reachKm > 0) {
      list.push({
        id: `${v.code}-ash`,
        kind: 'polygon',
        coords: wedgePolygon({ lng, lat }, v.wind.bearingDeg, 30, reachKm, 32),
        color: MAP_COLORS.ash,
        fillOpacity: 0.28,
        weight: 1,
      });
    }
    if (hasRadius) {
      list.push({ id: `${v.code}-ring`, kind: 'polygon', coords: circlePolygon({ lng, lat }, radiusKm, 48), color: MAP_COLORS.danger, fillOpacity: 0.14, weight: 1 });
    }
    if (focused === v.code && hasRadius) {
      list.push({
        id: `${v.code}-focus`,
        kind: 'polygon',
        coords: circlePolygon({ lng, lat }, radiusKm + 2, 48),
        color: '#ea580c',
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
  // Pusat peta: gunung fokus (koordinat MAGMA) atau pusat geografis default.
  const center: [number, number] =
    focusV && focusV.lat != null && focusV.lng != null ? [focusV.lng, focusV.lat] : [111.68, -7.82];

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
  mode,
  residents,
  dataSource,
}: {
  pantau: VolcanoView[];
  notifications: AdminState['notifications'];
  mode: 'realtime' | 'simulasi';
  residents: ResidentView[];
  dataSource?: DataSourceStatus;
}) {
  const active = pantau.filter((v) => v.stage !== 'NORMAL');
  const resName = new Map(residents.map((r) => [r.id, r.name]));
  const [expanded, setExpanded] = useState<string | null>(null);
  const fmtResident = (id: string) =>
    resName.get(id) ?? id.replace(/^res-demo-/, 'warga-').replace(/^res-/, 'warga-');

  return (
    <div>
      {active.length === 0 && notifications.length === 0 && (
        <EmptyState icon="check" text="Tidak ada peringatan aktif. Semua gunung api dalam tahap NORMAL." />
      )}

      {/* Status Gunung — setiap baris bisa diklik untuk melihat detail
          lengkap: level resmi, Indikator Eskalasi, sumber, waktu pembaruan. */}
      <div className="rounded-lg border border-slate-200 bg-white overflow-hidden mb-3">
        <div className="flex items-center gap-2 px-3.5 py-2.5 border-b border-slate-100 bg-slate-50/80">
          <Icon name="volcano" size={15} className="text-orange-700" />
          <span className="font-bold text-sm text-slate-800">Status Gunung</span>
          <span className="ml-auto text-[10px] text-slate-400 font-medium">
            {mode === 'realtime' ? 'Realtime MAGMA' : 'Skenario Tes'}
          </span>
        </div>
        <div className="divide-y divide-slate-100">
          {pantau.map((v) => {
            const open = expanded === v.code;
            return (
              <div key={v.code}>
                <button
                  onClick={() => setExpanded(open ? null : v.code)}
                  className="w-full flex items-center justify-between gap-2 text-xs py-2.5 px-3 hover:bg-slate-50 transition text-left"
                >
                  <span className="flex items-center gap-1.5 font-medium text-slate-700 min-w-0">
                    <Icon name="volcano" size={12} className="shrink-0" />
                    <span className="truncate">{v.name}</span>
                  </span>
                  <span className="flex items-center gap-2 shrink-0">
                    <span className="text-slate-500 hidden sm:inline">{v.levelLabel}</span>
                    {v.stage === 'EVAKUASI' ? (
                      <span className="inline-flex items-center gap-1 text-[9px] font-bold px-1.5 py-0.5 rounded bg-red-100 text-red-700">⚠ ERUPSI</span>
                    ) : v.stage === 'SIAGA' ? (
                      <span className="inline-flex items-center gap-1 text-[9px] font-bold px-1.5 py-0.5 rounded bg-amber-100 text-amber-700">SIAGA</span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-[9px] font-bold px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-700">NORMAL</span>
                    )}
                    <Icon
                      name="chevron-down"
                      size={13}
                      className={`text-slate-400 transition-transform ${open ? 'rotate-180' : ''}`}
                    />
                  </span>
                </button>
                {open && (
                  <div className="px-3.5 pb-3.5 pt-1 bg-slate-50/60 border-t border-slate-100">
                    <div className="rounded-md bg-white border border-slate-200 p-3 space-y-1.5">
                      <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-slate-100">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Detail {v.name}</span>
                        <span className="text-[10px] font-bold tabular-nums" style={{ color: OPS }}>
                          Indikator {v.indexScore}/100
                        </span>
                      </div>
                      <AlertRow label="Level resmi" value={v.levelLabel} />
                      {v.levelSince && <AlertRow label="Berlaku sejak" value={fmtTime(v.levelSince)} />}
                      {v.since && <AlertRow label="Tahap sejak" value={fmtTime(v.since)} />}
                      {v.wind && (
                        <AlertRow
                          label="Arah angin"
                          value={`${compass(v.wind.bearingDeg)} · ${v.wind.speedKmh != null ? `${Math.round(v.wind.speedKmh)} km/j` : 'kec. tak dilaporkan'}`}
                        />
                      )}
                      {v.danger && (
                        <AlertRow
                          label="Radius bahaya"
                          value={v.danger.radiusKm != null ? `${v.danger.radiusKm} km` : 'tidak disebut teks VAR'}
                        />
                      )}
                      {v.danger && v.danger.sectors.length > 0 && (
                        <AlertRow
                          label="Sektor abu"
                          value={v.danger.sectors.map((s) => `${s.dir} ${s.reachKm} km`).join(', ')}
                        />
                      )}
                      {v.wind && <AlertRow label="Sumber angin" value={v.wind.source} />}
                      {v.danger && <AlertRow label="Sumber radius" value={v.danger.source} />}
                      {dataSource?.lastFetchedAt && (
                        <AlertRow label="Data MAGMA" value={`${dataSource.live ? 'live' : 'snapshot'} · ${fmtTime(dataSource.lastFetchedAt)}`} />
                      )}
                      {v.indexFactors.length > 0 && (
                        <div className="pt-2 border-t border-slate-100">
                          <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                            Faktor Indikator Eskalasi
                          </div>
                          <div className="space-y-1">
                            {v.indexFactors.map((f) => (
                              <div key={f.key} className="text-[11px]">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="text-slate-600 truncate">{f.label}</span>
                                  <span className="text-slate-400 tabular-nums shrink-0">+{Math.round(f.contribution * 10) / 10}</span>
                                </div>
                                {f.detail && (
                                  <div className="text-[10px] text-slate-400 leading-tight mb-0.5">
                                    {f.detail}
                                  </div>
                                )}
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                      <div className="pt-1.5 text-[10px] text-slate-400 flex items-start gap-1.5">
                        <Icon name="info" size={11} className="mt-0.5 shrink-0" />
                        <span>Indikator rule-based dari data MAGMA — himbauan dini, bukan prediksi erupsi.</span>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {notifications.length > 0 && (
        <>
          <PanelTitle icon="message" className="mb-2">
            Riwayat notifikasi ({notifications.length})
          </PanelTitle>
          <div className="space-y-1.5">
            {(notifications as Array<Record<string, unknown>>).slice(0, 10).map((n, i) => (
              <div key={i} className="p-2.5 rounded-md bg-slate-50 border border-slate-200 text-xs">
                <div className="flex justify-between gap-2 items-center">
                  <span className="text-slate-700 font-mono truncate">{fmtResident(String(n.resident_id))}</span>
                  <span
                    className="px-1.5 py-0.5 rounded text-[10px] font-bold"
                    style={{ background: `${OPS}1a`, color: OPS }}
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

  // Kelompokkan baris log per notifikasi (satu penekanan tombol = satu grup
  // yang berisi tepat 2 pesan: teks Bahasa Indonesia + voice bahasa daerah).
  const groups = new Map<string, { rows: typeof log; resident: string | null; stage: string | null; at: string }>();
  for (const row of log) {
    const nid = String(row.notification_id);
    const g = groups.get(nid);
    if (g) {
      g.rows.push(row);
    } else {
      groups.set(nid, {
        rows: [row],
        resident: row.resident_name ? String(row.resident_name) : null,
        stage: row.stage ? String(row.stage) : null,
        at: String(row.at),
      });
    }
  }

  const stageCls: Record<string, string> = {
    SIAGA: 'bg-amber-100 text-amber-700',
    EVAKUASI: 'bg-red-100 text-red-700',
    ALL_CLEAR: 'bg-emerald-100 text-emerald-700',
  };

  return (
    <div className="space-y-2.5">
      {[...groups.entries()].map(([nid, g]) => (
        <div key={nid} className="rounded-lg border border-slate-200 bg-white overflow-hidden">
          <div className="flex items-center gap-2 px-3 py-2 bg-slate-50/80 border-b border-slate-100 flex-wrap">
            <span className="text-xs font-bold text-slate-800 truncate">{g.resident ?? 'Warga'}</span>
            {g.stage && (
              <span className={`px-1.5 py-0.5 rounded text-[9px] font-bold tracking-wide ${stageCls[g.stage] ?? 'bg-slate-100 text-slate-600'}`}>
                {g.stage.replace('ALL_CLEAR', 'AMAN')}
              </span>
            )}
            <span className="text-slate-400 text-[10px] tabular-nums ml-auto">
              {g.at.replace('T', ' ').slice(0, 16)}
            </span>
          </div>
          <div className="divide-y divide-slate-100">
            {g.rows
              .slice()
              .sort((a, b) => String(a.kind).localeCompare(String(b.kind)))
              .map((row, i) => {
                const kind = String(row.kind ?? 'teks');
                const isVoice = kind === 'voice';
                return (
                  <div key={i} className="flex items-center gap-2 px-3 py-2">
                    <Icon name={isVoice ? 'play' : 'message'} size={13} className={isVoice ? 'text-orange-600' : 'text-slate-400'} />
                    <div className="min-w-0 flex-1">
                      <div className="text-[11px] font-semibold text-slate-700">
                        {isVoice ? 'Voice note (bahasa daerah)' : 'Teks (Bahasa Indonesia)'}
                      </div>
                      {row.error ? (
                        <div className="text-red-400 text-[10px] truncate">{String(row.error).slice(0, 60)}</div>
                      ) : null}
                    </div>
                    <DeliveryBadge status={String(row.status)} />
                  </div>
                );
              })}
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
      style={{ backgroundColor: `${OPS}18`, color: OPS }}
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
      className={`flex-1 flex items-center justify-center gap-2 py-3 text-xs font-bold uppercase tracking-wider transition border-b-2 whitespace-nowrap overflow-hidden ${
        active ? 'text-orange-700' : 'text-slate-400 border-transparent hover:text-slate-600'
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
  const pending = status === 'pending';
  const cls = ok
    ? 'bg-emerald-100 text-emerald-700'
    : sim
      ? 'bg-amber-100 text-amber-700'
      : pending
        ? 'bg-sky-100 text-sky-700'
        : 'bg-red-100 text-red-700';
  const label = pending ? 'PENDING' : status.toUpperCase();
  return (
    <span className={`px-2 py-0.5 rounded text-[10px] font-bold tracking-wide ${cls}`}>{label}</span>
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
  className = 'bg-orange-600',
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
    // MAGMA endpoint statusDate hanya memberikan tanggal ("2026-12-12") —
    // jangan ada jam palsu; tampilkan apa adanya sebagai tanggal.
    if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) {
      return new Date(`${iso}T00:00:00`).toLocaleDateString('id-ID', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      });
    }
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
