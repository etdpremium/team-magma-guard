import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { apiGet, apiPost, sseUrl, type PantauData, type VolcanoView } from '../api.js';
import Icon from '../components/Icon.js';
import { StagePill } from '../components/charts.js';
import LeafletMap, { type MapMarker, type MapPoly, type LegendItem } from '../components/LeafletMap.js';
import { circlePolygon, wedgePolygon } from '@magma-guard/shared';
import { MAP_COLORS, stageColor } from '../lib/mapStyle.js';

// Palet kontraproduktif untuk kontras dan kenyamanan mata
const OPS = '#ea580c'; // brand oranye MAGMA

export default function Pantau() {
  const [params] = useSearchParams();
  const token =
    params.get('t') ??
    (typeof sessionStorage !== 'undefined' ? sessionStorage.getItem('mg-token') ?? '' : '');
  const [data, setData] = useState<PantauData | null>(null);
  const [updated, setUpdated] = useState<string | null>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let cancelled = false;
    const load = () =>
      apiGet<PantauData>(`/api/pantau${token ? `?t=${encodeURIComponent(token)}` : ''}`)
        .then((d) => {
          if (!cancelled) {
            setData(d);
            setUpdated(new Date().toLocaleTimeString('id-ID'));
          }
        })
        .catch(() => {});
    load();
    const id = setInterval(load, 30_000);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [token]);

  // SSE: refresh the moment the engine fires.
  useEffect(() => {
    const es = new EventSource(sseUrl('engine'));
    es.onmessage = () => setTick((t) => t + 1);
    return () => es.close();
  }, []);

  // reload data when an engine event arrives
  useEffect(() => {
    if (tick === 0) return;
    apiGet<PantauData>(`/api/pantau${token ? `?t=${encodeURIComponent(token)}` : ''}`)
      .then(setData)
      .catch(() => {});
  }, [tick, token]);

  if (!data) {
    return (
      <div className="min-h-full grid place-items-center bg-slate-50">
        <div className="flex items-center gap-3 text-slate-500">
          <Icon name="activity" size={20} className="animate-pulse" />
          Memuat data pantauan…
        </div>
      </div>
    );
  }

  return <WargaDashboard data={data} token={token} updated={updated} />;
}

/* =========================================================
   Dashboard warga — layout Command Center (3 panel + peta)
   ========================================================= */

function WargaDashboard({
  data,
  token,
  updated,
}: {
  data: PantauData;
  token: string;
  updated: string | null;
}) {
  const { resident, volcanoes, checklist, dataSource, teas, distToCraterKm, mode } = data;
  const myCode = resident?.volcano_code ?? null;
  const mine = volcanoes.find((v) => v.code === myCode) ?? volcanoes[0] ?? null;
  const stageLabel =
    mine?.stage === 'EVAKUASI' ? 'Evakuasi' : mine?.stage === 'SIAGA' ? 'Siaga' : 'Normal';
  const stageCls =
    mine?.stage === 'EVAKUASI'
      ? 'text-red-600'
      : mine?.stage === 'SIAGA'
        ? 'text-amber-600'
        : 'text-emerald-600';
  const [panel, setPanel] = useState<'profil' | 'map' | 'peringatan'>('map');

  const [popupDismissed, setPopupDismissed] = useState(false);
  // § Popup realtime: hanya saat mode REALTIME & warga punya gunung yang
  // dipantau. SIAGA → "belum peringatan"; NORMAL → "tidak ada peringatan".
  const showSiagaPopup = mode === 'realtime' && mine?.stage === 'SIAGA' && !popupDismissed;
  const showNormalPopup = mode === 'realtime' && mine?.stage === 'NORMAL' && !popupDismissed;

  return (
    <div className="h-[100dvh] lg:h-full flex flex-col bg-slate-100 overflow-hidden">
      {/* Popup status realtime (di HP muncul sebagai overlay di atas halaman) */}
      {/* Popup status realtime — MINIMALIS: di HP muncul sebagai toast kecil
          menempel di bawah header (tidak menutupi peta), di desktop card tengah */}
      {showSiagaPopup && (
        <div
          className="fixed z-[2000] inset-0 sm:grid sm:place-items-center sm:bg-slate-900/40 sm:p-4 flex items-start justify-center px-3 pt-2"
          onClick={() => setPopupDismissed(true)}
        >
          <div
            className="sm:max-w-sm w-full bg-white sm:rounded-2xl rounded-xl sm:shadow-2xl shadow-lg border border-orange-200 sm:p-5 p-3 flex items-center gap-2.5 sm:block"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-2.5 sm:gap-3 min-w-0">
              <span className="grid place-items-center w-9 h-9 sm:w-11 sm:h-11 rounded-lg sm:rounded-xl bg-orange-100 text-orange-700 shrink-0">
                <Icon name="alert" size={18} />
              </span>
              <div className="min-w-0">
                <div className="font-bold text-slate-900 text-sm sm:text-base">Status ini masih Siaga</div>
                <p className="text-xs sm:text-sm text-slate-600 mt-0.5">
                  Belum ada peringatan. <span className="sm:hidden">{mine?.name} </span>
                  <strong className="hidden sm:inline">{mine?.name}</strong>
                  <span className="hidden sm:inline"> berstatus <strong>{mine?.levelLabel}</strong>. Tetap pantau halaman ini — Anda akan diberi tahu bila kondisi meningkat.</span>
                  <span className="sm:hidden">berstatus {mine?.levelLabel}. Tetap pantau halaman ini.</span>
                </p>
              </div>
            </div>
            <button
              onClick={() => setPopupDismissed(true)}
              className="sm:mt-4 sm:w-full shrink-0 px-3 sm:px-4 py-1.5 sm:py-2.5 rounded-lg bg-slate-900 text-white text-xs sm:text-sm font-semibold hover:bg-slate-700 transition"
            >
              Mengerti
            </button>
          </div>
        </div>
      )}
      {showNormalPopup && (
        <div
          className="fixed z-[2000] inset-0 sm:grid sm:place-items-center sm:bg-slate-900/40 sm:p-4 flex items-start justify-center px-3 pt-2"
          onClick={() => setPopupDismissed(true)}
        >
          <div
            className="sm:max-w-sm w-full bg-white sm:rounded-2xl rounded-xl sm:shadow-2xl shadow-lg border border-orange-200 sm:p-5 p-3 flex items-center gap-2.5 sm:block"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-2.5 sm:gap-3 min-w-0">
              <span className="grid place-items-center w-9 h-9 sm:w-11 sm:h-11 rounded-lg sm:rounded-xl bg-orange-100 text-orange-700 shrink-0">
                <Icon name="check" size={18} />
              </span>
              <div className="min-w-0">
                <div className="font-bold text-slate-900 text-sm sm:text-base">Status Realtime: Normal</div>
                <p className="text-xs sm:text-sm text-slate-600 mt-0.5">
                  {mine?.name ? `${mine.name} dalam kondisi normal. ` : ''}
                  Tidak ada peringatan aktif saat ini.
                </p>
              </div>
            </div>
            <button
              onClick={() => setPopupDismissed(true)}
              className="sm:mt-4 sm:w-full shrink-0 px-3 sm:px-4 py-1.5 sm:py-2.5 rounded-lg bg-slate-900 text-white text-xs sm:text-sm font-semibold hover:bg-slate-700 transition"
            >
              Mengerti
            </button>
          </div>
        </div>
      )}
      {/* Header — sesuai Command Center: badge sumber + jam update */}
      <header className="shrink-0 border-b border-slate-200 px-4 md:px-6 py-3 bg-white shadow-sm">
        <div className="flex items-center justify-between flex-wrap gap-3">
          <div className="flex items-center gap-3">
            <span className="grid place-items-center w-10 h-10 rounded-lg text-white" style={{ backgroundColor: OPS }}>
              <Icon name="volcano" size={22} />
            </span>
            <div>
              <h1 className="text-lg font-bold leading-tight text-slate-900">MAGMA-Guard</h1>
              <p className="text-[11px] text-slate-500">Peringatan Dini &amp; Evakuasi Gunung Api · Tim Swara Bumi</p>
            </div>
          </div>
          <div className="flex items-center gap-3 text-xs text-slate-500">
            {dataSource && (
              <span
                className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-md font-medium ${
                  dataSource.live
                    ? 'bg-orange-50 text-orange-700 border border-orange-200'
                    : 'bg-amber-50 text-amber-700 border border-amber-200'
                }`}
                title={dataSource.lastFetchedAt ? `Data diambil ${new Date(dataSource.lastFetchedAt).toLocaleString('id-ID')} WIB` : 'Belum ada data'}
              >
                <span className={`inline-block w-2 h-2 rounded-full ${dataSource.live ? 'bg-orange-500 animate-pulse' : 'bg-amber-500'}`} />
                {dataSource.live ? 'MAGMA LIVE' : 'MAGMA SNAPSHOT'}
              </span>
            )}
            {mode === 'simulasi' && (
              <span
                className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md font-medium bg-orange-50 text-orange-700 border border-orange-200"
                title="Command Center sedang menjalankan skenario tes"
              >
                <span className="inline-block w-2 h-2 rounded-full bg-orange-500 animate-pulse" />
                SKENARIO TES
              </span>
            )}
            {updated && (
              <span className="hidden sm:inline-flex items-center gap-1.5 text-slate-400">
                <Icon name="clock" size={13} />
                {updated}
              </span>
            )}
            <button
              onClick={() => {
                sessionStorage.removeItem('mg-token');
                window.location.href = '/';
              }}
              className="inline-flex items-center gap-1.5 text-slate-500 hover:text-slate-700 font-medium"
            >
              <Icon name="logout" size={14} />
              Keluar
            </button>
          </div>
        </div>
      </header>

      {/* Counter bar — KECIL & MINIMALIS: 4 kartu sama lebar, pas di HP 390px
          tanpa truncate. "Status" memakai semantik (Siaga/Normal/Evakuasi),
          bukan angka 0/1. Selalu update live via SSE. */}
      <div className="shrink-0 grid grid-cols-4 gap-1.5 sm:gap-2 p-2 bg-slate-100 border-b border-slate-200">
        {([
          { v: mine?.name ?? '-', l: 'Gunung Anda', cls: 'text-slate-900' },
          { v: stageLabel, l: 'Status', cls: stageCls },
          { v: String(teas?.length ?? 0), l: 'Posko', cls: 'text-slate-900' },
          {
            v: distToCraterKm == null ? '-' : `${distToCraterKm.toFixed(1)} km`,
            l: 'Jarak Kawah',
            cls: 'text-slate-900',
          },
        ] as const).map((c) => (
          <div
            key={c.l}
            className="min-w-0 flex flex-col gap-0.5 px-2 py-1.5 bg-white border border-slate-200 rounded-lg shadow-sm"
          >
            <span className={`font-bold tabular-nums text-sm leading-none truncate ${c.cls}`}>{c.v}</span>
            <span className="text-slate-500 font-medium text-[9px] leading-tight truncate">{c.l}</span>
          </div>
        ))}
      </div>

      {/* Tab panel khusus mobile — satu layar tanpa scroll vertikal */}
      <div className="lg:hidden shrink-0 flex border-b border-slate-200 bg-white">
        {([
          ['profil', 'Profil', 'users'],
          ['map', 'Peta', 'globe'],
          ['peringatan', 'Peringatan', 'alert'],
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

      {/* Body 3-kolom (mobile: tampil sesuai tab terpilih) */}
      <div className="flex-1 grid grid-cols-1 lg:grid-cols-[320px_1fr_320px] min-h-0">
        {/* Panel kiri — profil & gunung Anda */}
        <aside
          className={`border-r border-slate-200 bg-white overflow-y-auto p-4 order-2 lg:order-1 min-h-0 ${
            panel === 'profil' ? 'block' : 'hidden lg:block'
          }`}
        >
          <PanelTitle icon="users">Profil Saya</PanelTitle>
          {resident ? (
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5">
              <div className="flex items-center gap-3">
                <span
                  className="grid place-items-center w-9 h-9 rounded-lg text-white shrink-0"
                  style={{ backgroundColor: OPS }}
                >
                  <Icon name="users" size={17} />
                </span>
                <div className="min-w-0">
                  <div className="font-bold text-slate-900 truncate">{resident.name}</div>
                  <div className="text-[11px] text-slate-500 font-mono truncate">{resident.phone}</div>
                </div>
              </div>
              <div className="mt-2.5 pt-2.5 border-t border-slate-200 text-[11px] text-slate-500 flex items-center gap-1.5">
                <Icon name="volcano" size={12} />
                Wilayah {mine?.name ?? '-'} · jarak {distToCraterKm == null ? '-' : `${distToCraterKm.toFixed(1)} km`} dari kawah
              </div>
            </div>
          ) : (
            <Link to="/" className="block text-sm text-orange-700 hover:underline">
              Daftarkan nomor WhatsApp Anda →
            </Link>
          )}

          {mine && (
            <>
              <PanelTitle icon="alert" className="mt-6">
                Gunung Anda
              </PanelTitle>
              <MyVolcanoCard v={mine} distKm={distToCraterKm} />
            </>
          )}
        </aside>

        {/* Panel tengah — peta situasi */}
        <main
          className={`relative min-h-[60vh] lg:min-h-0 order-1 lg:order-2 flex flex-col bg-slate-100 ${
            panel === 'map' ? 'block' : 'hidden lg:flex'
          }`}
        >
          <div className="flex-1 min-h-[380px]">
            <SituationMap mine={mine} resident={resident} teas={teas ?? []} />
          </div>
        </main>

        {/* Panel kanan — peringatan, rute aman, dan daftar posko */}
        <aside
          className={`border-l border-slate-200 bg-white flex flex-col min-h-0 order-3 overflow-y-auto ${
            panel === 'peringatan' ? 'block' : 'hidden lg:flex'
          }`}
        >
          <PanelTitle icon="alert">Peringatan Aktif</PanelTitle>
          <div className="px-4">
            <ActiveAlertView mine={mine} />
          </div>

          {resident && token && (
            <div className="px-4 mt-4">
              <Link
                to={`/evakuasi/${token}`}
                className="flex items-center justify-center gap-2 w-full px-4 py-3 rounded-lg text-white text-sm font-bold shadow-sm hover:brightness-110 transition"
                style={{ backgroundColor: OPS }}
              >
                <Icon name="route" size={17} />
                Cari Rute Aman
              </Link>
              <p className="text-[11px] text-slate-400 mt-1.5 text-center">
                Rute personal dari rumah Anda ke posko terdekat, menghindari sektor hujan abu.
              </p>
            </div>
          )}

          <PanelTitle icon="pin" className="mt-6">
            Posko Pengungsian
          </PanelTitle>
          <div className="px-4 space-y-2">
            <div className="text-[10px] text-slate-400 px-1 leading-tight">
              Data posko adalah referensi infrastruktur pengungsian (BPBD), bukan dari MAGMA —
              MAGMA tidak menyediakan API posko.
            </div>
            {(teas ?? []).length === 0 && (
              <div className="text-xs text-slate-400 px-1">Belum ada posko aktif untuk wilayah Anda.</div>
            )}
            {(teas ?? []).map((t) => (
              <a
                key={t.id}
                href={`https://www.google.com/maps/search/?api=1&query=${t.lat},${t.lng}`}
                target="_blank"
                rel="noopener noreferrer"
                className="block p-2.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-white hover:border-orange-300 transition"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-2 text-sm font-medium text-slate-800 min-w-0">
                    <span className="shrink-0" style={{ color: MAP_COLORS.tea }}>⌂</span>
                    <span className="truncate">{t.name}</span>
                  </span>
                  {t.capacity > 0 && (
                    <span className="shrink-0 text-[10px] text-slate-500 bg-white border border-slate-200 rounded px-1.5 py-0.5">
                      kap. {t.capacity}
                    </span>
                  )}
                </div>
                {t.pic && (
                  <div className="flex items-center gap-1.5 mt-1.5 text-[11px] text-slate-600">
                    <Icon name="users" size={11} />
                    <span className="truncate">PJ: {t.pic}</span>
                  </div>
                )}
                <div className="flex items-center justify-between gap-2 mt-1">
                  {t.picPhone ? (
                    <a
                      href={`tel:${t.picPhone.replace(/[^0-9+]/g, '')}`}
                      onClick={(e) => e.stopPropagation()}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-orange-700 hover:underline"
                    >
                      <Icon name="phone" size={11} />
                      {t.picPhone}
                    </a>
                  ) : (
                    <span />
                  )}
                  <span className="inline-flex items-center gap-1 text-[11px] font-medium" style={{ color: OPS }}>
                    <Icon name="globe" size={11} />
                    Maps
                  </span>
                </div>
              </a>
            ))}
          </div>

          {mine?.stage === 'SIAGA' && resident && checklist.length > 0 && (
            <>
              <PanelTitle icon="shield" className="mt-6">
                Checklist Kesiapan
              </PanelTitle>
              <div className="px-4 space-y-2 pb-4">
                {checklist.map((it) => (
                  <label
                    key={it.item}
                    className="flex items-center gap-3 text-sm text-slate-700 cursor-pointer p-2 rounded-lg hover:bg-slate-50 border border-transparent hover:border-slate-200 transition"
                  >
                    <input
                      type="checkbox"
                      defaultChecked={it.checked === 1}
                      onChange={async (e) => {
                        await apiPost(
                          `/api/pantau/checklist${token ? `?t=${encodeURIComponent(token)}` : ''}`,
                          { item: it.item, checked: e.target.checked },
                        ).catch(() => {});
                      }}
                      className="w-5 h-5 rounded border-slate-300 text-orange-600 focus:ring-orange-500"
                      style={{ accentColor: OPS }}
                    />
                    {it.item}
                  </label>
                ))}
              </div>
            </>
          )}
        </aside>
      </div>

      {/* Attribution bar — Ketentuan Teknis §8 */}
      <div className="shrink-0 px-4 py-1.5 bg-white border-t border-slate-200 text-[10px] text-slate-400 flex flex-wrap items-center gap-x-3 gap-y-0.5">
        <span>
          Sumber: MAGMA Indonesia, PVMBG
          {dataSource?.lastFetchedAt && (
            <span className="ml-1">
              · data {new Date(dataSource.lastFetchedAt).toLocaleString('id-ID', { dateStyle: 'short', timeStyle: 'short' })} WIB
            </span>
          )}
        </span>
        <span>Indikator Eskalasi: himbauan dini rule-based, bukan prediksi erupsi</span>
        <span>Bukan kanal peringatan resmi PVMBG</span>
      </div>
    </div>
  );
}

/* ---------------- peta situasi warga ---------------- */

function SituationMap({
  mine,
  resident,
  teas,
}: {
  mine: VolcanoView | null;
  resident: PantauData['resident'];
  teas: { id: string; name: string; lat: number; lng: number; capacity: number }[];
}) {
  if (!mine) {
    return (
      <div className="h-full grid place-items-center text-slate-400 text-sm">
        Belum ada gunung api terpantau.
      </div>
    );
  }

  // Zona bahaya murni dari teks rekomendasi VAR. Tanpa data → tidak digambar,
  // bukan memakai angka tetap karangan.
  const hasRadius = mine.danger?.radiusKm != null;
  const dangerKm = mine.danger?.radiusKm ?? 0;
  const sectorReachKm = mine.danger?.sectors?.length
    ? Math.max(...mine.danger.sectors.map((s) => s.reachKm))
    : hasRadius
      ? dangerKm * 2.2
      : 0;
  // Warna marker kawah & zona mengikuti status resmi: NORMAL hijau, SIAGA
  // amber, EVAKUASI merah — merah dicadangkan hanya untuk evakuasi.
  const sc = stageColor(mine.stage);

  const markers: MapMarker[] = [
    { id: 'kawah', lng: mine.lng, lat: mine.lat, color: sc, label: mine.name, icon: '▲' },
  ];
  if (resident) {
    markers.push({
      id: 'rumah',
      lng: resident.lng,
      lat: resident.lat,
      color: '#0284c7',
      label: 'Rumah Anda',
      icon: '●',
    });
  }
  for (const t of teas) {
    markers.push({
      id: `tea-${t.id}`,
      lng: t.lng,
      lat: t.lat,
      color: MAP_COLORS.tea,
      label: t.name,
      icon: '⌂',
      onClick: () => {
        window.open(`https://www.google.com/maps/search/?api=1&query=${t.lat},${t.lng}`, '_blank', 'noopener,noreferrer');
      },
    });
  }

  // Urutan: sektor abu dulu, LALU radius bahaya di atasnya — zona larangan
  // (merah, semantik PVMBG) harus terlihat menutupi sektor abu di bawahnya.
  // Warna merah hanya untuk zona; ikon kawah tetap mengikuti tahap (sc).
  const polys: MapPoly[] = [];
  if (mine.wind && sectorReachKm > 0) {
    polys.push({
      id: 'ash',
      kind: 'polygon',
      coords: wedgePolygon({ lng: mine.lng, lat: mine.lat }, mine.wind.bearingDeg, 30, sectorReachKm, 32),
      color: MAP_COLORS.ash,
      fillOpacity: 0.3,
      weight: 1,
    });
  }
  if (hasRadius) {
    polys.push({ id: 'danger', kind: 'polygon', coords: circlePolygon({ lng: mine.lng, lat: mine.lat }, dangerKm, 48), color: MAP_COLORS.danger, fillOpacity: 0.12, weight: 1 });
  }

  const legend: LegendItem[] = [];
  if (hasRadius) legend.push({ color: MAP_COLORS.danger, label: `Radius bahaya ${dangerKm} km` });
  if (mine.wind && sectorReachKm > 0) {
    legend.push({ color: MAP_COLORS.ash, label: `Sektor hujan abu (${Math.round(sectorReachKm)} km)`, shape: 'square' });
  }
  legend.push(
    { color: MAP_COLORS.tea, label: 'Posko pengungsian (referensi BPBD)' },
    { color: '#0284c7', label: 'Rumah Anda' },
  );

  return (
    <div className="relative h-full">
      <LeafletMap
        markers={markers}
        polys={polys}
        legend={legend}
        fitToContent
        center={[mine.lng, mine.lat]}
        zoom={10}
        height="100%"
        className="h-full"
      />
    </div>
  );
}

/* ---------------- panel kiri: kartu gunung warga ---------------- */

function MyVolcanoCard({ v, distKm }: { v: VolcanoView; distKm?: number | null }) {
  return (
    <div
      className={`rounded-lg border p-3.5 ${
        v.stage === 'EVAKUASI' ? 'bg-red-50 border-red-300' : v.stage === 'SIAGA' ? 'bg-amber-50 border-amber-300' : 'bg-white border-slate-200'
      }`}
    >
      <div className="flex items-center justify-between gap-2 mb-2">
        <span className="inline-flex items-center gap-1.5 font-bold text-slate-900">
          <span
            className="grid place-items-center w-7 h-7 rounded text-white text-xs"
            style={{
              backgroundColor: v.stage === 'EVAKUASI' ? '#dc2626' : v.stage === 'SIAGA' ? '#d97706' : '#059669',
            }}
          >
            <Icon name="volcano" size={14} />
          </span>
          {v.name}
        </span>
        <StagePill stage={v.stage} />
      </div>

      <div className="space-y-1 text-xs">
        <Row label="Tingkat resmi" value={v.levelLabel} />
        {v.levelSince && <Row label="Berlaku sejak" value={fmtTime(v.levelSince)} />}
        {distKm != null && <Row label="Rumah → kawah" value={`${distKm.toFixed(1)} km`} />}
        {v.wind && <Row label="Arah angin" value={`${compass(v.wind.bearingDeg)} · ${v.wind.speedKmh != null ? `${Math.round(v.wind.speedKmh)} km/j` : 'kec. tak dilaporkan'}`} />}
        {v.danger && <Row label="Radius bahaya" value={v.danger.radiusKm != null ? `${v.danger.radiusKm} km` : 'tidak disebut teks VAR'} />}
        {v.danger && v.danger.sectors.length > 0 && (
          <Row label="Sektor abu" value={v.danger.sectors.map((s) => `${s.dir} ${s.reachKm} km`).join(', ')} />
        )}
      </div>

      {(v.stage === 'SIAGA' || v.stage === 'EVAKUASI') && (
        <div className="mt-3 pt-3 border-t border-slate-200/60">
          <div className="flex items-center gap-2 mb-1.5">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Indikator Eskalasi</span>
            <span className="text-xs font-bold tabular-nums" style={{ color: OPS }}>{v.indexScore}/100</span>
          </div>
          <div className="flex h-2 rounded-full bg-slate-200 overflow-hidden">
            <div
              className="h-full rounded-full transition-all"
              style={{ width: `${v.indexScore}%`, backgroundColor: v.indexScore > 60 ? '#f59e0b' : OPS }}
            />
          </div>
          <div className="text-[10px] text-slate-400 mt-1.5">Indeks rule-based dari data MAGMA — himbauan dini, bukan prediksi erupsi.</div>
        </div>
      )}

      {v.stage === 'EVAKUASI' && (
        <div className="mt-3 p-2.5 rounded-md bg-red-100 border border-red-200 text-xs text-red-800">
          <strong>Segera evakuasi.</strong> Ikuti rute yang tertera di tautan evakuasi Anda.
        </div>
      )}
    </div>
  );
}

/* ---------------- panel kanan: peringatan ---------------- */

function ActiveAlertView({ mine }: { mine: VolcanoView | null }) {
  if (!mine || mine.stage === 'NORMAL') {
    return (
      <div className="rounded-lg border border-orange-200 bg-orange-50 p-3.5 flex items-start gap-2.5">
        <span className="grid place-items-center w-8 h-8 rounded-lg bg-orange-100 text-orange-700 shrink-0">
          <Icon name="check" size={17} />
        </span>
        <div>
          <div className="font-semibold text-orange-900 text-sm">Kondisi normal</div>
          <div className="text-xs text-orange-700 mt-0.5">
            {mine ? `${mine.name}: belum ada himbauan aktif. Halaman ini diperbarui otomatis dari MAGMA.` : 'Belum ada gunung terpantau.'}
          </div>
        </div>
      </div>
    );
  }
  return (
    <div
      className={`rounded-lg border p-3.5 ${
        mine.stage === 'EVAKUASI' ? 'bg-red-50 border-red-300' : 'bg-amber-50 border-amber-300'
      }`}
    >
      <div className="flex items-center justify-between gap-2 mb-2.5">
        <span className="flex items-center gap-2 font-bold text-sm text-slate-800">
          <Icon name="alert" size={15} className={mine.stage === 'EVAKUASI' ? 'text-red-500' : 'text-amber-500'} />
          {mine.name}
        </span>
        <StagePill stage={mine.stage} />
      </div>
      <div className="space-y-1 text-xs">
        <Row label="Status resmi" value={mine.levelLabel} />
        {mine.since && <Row label="Berlaku sejak" value={fmtTime(mine.since)} />}
        {mine.wind && <Row label="Arah angin" value={`${compass(mine.wind.bearingDeg)} · ${mine.wind.speedKmh != null ? `${Math.round(mine.wind.speedKmh)} km/j` : 'kec. tak dilaporkan'}`} />}
        {mine.danger && mine.danger.sectors.length > 0 && (
          <Row label="Sektor terdampak" value={mine.danger.sectors.map((s) => `${s.dir} (${s.reachKm} km)`).join(', ')} />
        )}
      </div>
      {mine.stage === 'SIAGA' && (
        <div className="mt-3 pt-2.5 border-t border-amber-200 text-[11px] text-amber-800 space-y-1">
          <div className="flex items-start gap-1.5">
            <Icon name="info" size={12} className="mt-0.5 shrink-0" />
            <span>Anda akan menerima himbauan via WhatsApp jika kondisi meningkat.</span>
          </div>
          <div className="flex items-start gap-1.5">
            <Icon name="info" size={12} className="mt-0.5 shrink-0" />
            <span>Keputusan evakuasi tetap dari otoritas setempat.</span>
          </div>
        </div>
      )}
      {mine.stage === 'EVAKUASI' && (
        <div className="mt-3 pt-2.5 border-t border-red-200 text-[11px] text-red-800 flex items-start gap-1.5">
          <Icon name="info" size={12} className="mt-0.5 shrink-0" />
          <span>Buka tautan evakuasi personal Anda untuk rute yang menghindari sektor hujan abu.</span>
        </div>
      )}
    </div>
  );
}

/* ---------------- komponen kecil ---------------- */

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
      style={{ backgroundColor: `${OPS}14`, color: OPS }}
    >
      <Icon name={icon} size={14} />
      {children}
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-3">
      <span className="text-slate-400 shrink-0">{label}</span>
      <span className="text-slate-700 text-right font-medium capitalize">{value}</span>
    </div>
  );
}

function compass(bearing: number): string {
  const dirs = ['utara', 'timur laut', 'timur', 'tenggara', 'selatan', 'barat daya', 'barat', 'barat laut'];
  return dirs[Math.round(((bearing % 360) / 45)) % 8];
}

function fmtTime(iso: string): string {
  try {
    return new Date(iso).toLocaleString('id-ID', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
  } catch {
    return iso;
  }
}
