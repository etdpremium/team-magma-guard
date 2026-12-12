import { useEffect, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { apiGet, type EvakuasiData } from '../api.js';
import { circlePolygon, wedgePolygon } from '@magma-guard/shared';
import { MAP_COLORS } from '../lib/mapStyle.js';
import LeafletMap, { type MapMarker, type MapPoly, type LegendItem } from '../components/LeafletMap.js';
import Icon from '../components/Icon.js';

export default function Evakuasi() {
  const { token } = useParams<{ token: string }>();
  const [data, setData] = useState<EvakuasiData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string>('idle');

  useEffect(() => {
    if (!token) return;
    apiGet<EvakuasiData>(`/api/evakuasi/${token}`)
      .then(setData)
      .catch((e) => setError(e instanceof Error ? e.message : 'Gagal memuat'));
  }, [token]);

  if (!token) return <Missing />;
  if (error) return <Missing message={error} />;
  if (!data) {
    return (
      <div className="min-h-full grid place-items-center bg-slate-50">
        <div className="flex items-center gap-3 text-slate-500">
          <Icon name="route" size={20} className="animate-pulse" />
          Menghitung rute aman Anda…
        </div>
      </div>
    );
  }

  const { resident, volcano, route, posko } = data;
  const [vLng, vLat] = [volcano.lng, volcano.lat];
  const windBearing = data.wind?.bearingDeg ?? 135;
  // Radius & sektor bahaya langsung dari data resmi MAGMA (parse VAR) — bukan angka tetap.
  const dangerKm = data.danger?.radiusKm ?? 5;
  const sectorReachKm = data.danger?.sectors?.length
    ? Math.max(...data.danger.sectors.map((s) => s.reachKm))
    : dangerKm * 2.2;

  const dangerRing = circlePolygon({ lng: vLng, lat: vLat }, dangerKm, 48);
  const ashWedge = wedgePolygon({ lng: vLng, lat: vLat }, windBearing, 30, sectorReachKm, 32);

  const markers: MapMarker[] = [
    { id: 'kawah', lng: vLng, lat: vLat, color: MAP_COLORS.danger, label: volcano.name, icon: '▲' },
    { id: 'rumah', lng: resident.lng, lat: resident.lat, color: MAP_COLORS.resident, label: 'Rumah Anda', icon: '●' },
    { id: 'tea', lng: route.tea.lng, lat: route.tea.lat, color: MAP_COLORS.tea, label: route.tea.name, icon: '✓' },
    // Semua posko aman (bukan hanya tujuan) — dipetakan hijau.
    ...(posko?.safe ?? [])
      .filter((p) => p.id !== route.tea.id)
      .map((p) => ({
        id: `safe-${p.id}`,
        lng: p.lng,
        lat: p.lat,
        color: MAP_COLORS.tea,
        label: p.name,
        icon: '⌂',
      })),
    // Posko yang ditolak sistem — dipetakan abu-abu silang.
    ...(posko?.rejected ?? [])
      .filter((p) => p.lat != null && p.lng != null)
      .map((p, i) => ({
        id: `rej-${i}`,
        lng: p.lng!,
        lat: p.lat!,
        color: MAP_COLORS.routeRejected,
        label: `${p.teaName} — tidak aman`,
        icon: '✕',
      })),
  ];
  const polys: MapPoly[] = [
    { id: 'ash', kind: 'polygon', coords: ashWedge, color: MAP_COLORS.ash, fillOpacity: 0.35, weight: 1 },
    { id: 'danger', kind: 'polygon', coords: dangerRing, color: MAP_COLORS.danger, fillOpacity: 0.12, weight: 1 },
    { id: 'route', kind: 'line', coords: route.geometry, color: MAP_COLORS.routeSafe, weight: 6 },
  ];
  const legend: LegendItem[] = [
    { color: MAP_COLORS.danger, label: `Radius bahaya ${dangerKm} km` },
    { color: MAP_COLORS.ash, label: `Sektor hujan abu (${Math.round(sectorReachKm)} km)`, shape: 'square' },
    { color: MAP_COLORS.routeSafe, label: 'Rute Anda', shape: 'line' },
    { color: MAP_COLORS.tea, label: 'Posko aman (TEA)' },
  ];

  return (
    <div className="min-h-full bg-slate-50 flex flex-col">
      <header className="shrink-0 border-b border-slate-200 px-4 md:px-6 py-3 bg-white shadow-sm">
        <div className="mx-auto max-w-4xl flex items-center justify-between flex-wrap gap-3">
          <div className="flex items-center gap-3">
            <span className="grid place-items-center w-10 h-10 rounded-lg bg-orange-600 text-white">
              <Icon name="alert" size={22} />
            </span>
            <div>
              <h1 className="text-lg font-bold leading-tight text-slate-900">
                {data.stage === 'EVAKUASI' ? 'Instruksi Evakuasi' : 'Rute Evakuasi Anda'}
              </h1>
              <p className="text-[11px] text-slate-400">
                Personal · {volcano.name} · disusun dari data resmi MAGMA
              </p>
            </div>
          </div>
          <div className="flex items-center gap-3 text-xs">
            {data.danger && (
              <span className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md font-medium bg-red-50 text-red-700 border border-red-200">
                <Icon name="alert" size={12} />
                Radius {data.danger.radiusKm} km
              </span>
            )}
            <Link
              to={`/pantau${token ? `?t=${token}` : ''}`}
              className="inline-flex items-center gap-1.5 text-slate-500 hover:text-slate-700"
            >
              <Icon name="arrow-right" size={13} className="rotate-180" />
              Pantau
            </Link>
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-4xl w-full p-4 md:p-6 flex-1">
        {data.stage === 'EVAKUASI' && (
          <div className="bg-red-600 text-white rounded-2xl p-5 mb-4 shadow-lg">
            <div className="flex items-center gap-2.5 text-lg font-bold">
              <Icon name="alert" size={22} />
              Segera evakuasi dengan tenang
            </div>
            <div className="text-sm text-red-100 mt-1">
              Tujuan: <strong>{route.tea.name}</strong> · {route.distanceKm.toFixed(1)} km · sekitar{' '}
              {Math.round(route.durationMin)} menit
            </div>
          </div>
        )}

        {route.warning && (
          <div className="bg-amber-50 border border-amber-300 rounded-xl p-3 mb-4 text-sm text-amber-800 flex items-start gap-2">
            <Icon name="alert" size={16} className="mt-0.5 shrink-0" />
            <span>
              Rute darurat (server routing tidak terjangkau) — gunakan jalan utama menuju titik kumpul.
            </span>
          </div>
        )}
        {route.rejectedRoutes.length > 0 && (
          <div className="bg-white border border-slate-200 rounded-xl p-4 mb-4 text-sm">
            <div className="font-semibold text-slate-800 mb-2 flex items-center gap-2">
              <Icon name="x" size={15} className="text-slate-400" />
              Rute yang ditolak sistem
            </div>
            <ul className="text-slate-600 space-y-1.5">
              {route.rejectedRoutes.map((r, i) => (
                <li key={i} className="flex items-start gap-2">
                  <span className="w-1.5 h-1.5 rounded-full bg-slate-400 mt-2 shrink-0" />
                  <span>
                    {r.teaName} — {r.reason} ({r.distanceKm.toFixed(1)} km)
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="rounded-2xl overflow-hidden shadow-xl bg-white border border-slate-200">
          <LeafletMap
            markers={markers}
            polys={polys}
            legend={legend}
            fitToContent
            height="60vh"
          />
        </div>

        <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-5 mt-4">
          <div className="flex items-start justify-between gap-4 flex-wrap">
            <div className="min-w-0">
              <div className="font-bold text-slate-900 text-base">Tujuan: {route.tea.name}</div>
              <div className="text-sm text-slate-600 mt-0.5">
                {route.distanceKm.toFixed(1)} km · ±{Math.round(route.durationMin)} menit berkendara
                {route.alternative ? ' · rute alternatif' : ''}
                {route.avoidedAsh ? ' · menghindari sektor abu' : ''}
              </div>
              {data.wind && (
                <div className="text-xs text-slate-500 mt-1.5 flex items-center gap-1.5">
                  <Icon name="wind" size={13} />
                  Angin ke arah <strong className="capitalize">{compass(data.wind.bearingDeg)}</strong> — rute
                  ini berada di luar sektor hujan abu.
                </div>
              )}
              {data.danger && (
                <div className="text-xs text-slate-500 mt-1 flex items-center gap-1.5">
                  <Icon name="alert" size={12} className="text-red-500" />
                  Radius bahaya {data.danger.radiusKm} km
                  {data.danger.sectors.length > 0 &&
                    ` · sektor abu ${data.danger.sectors.map((s) => `${s.dir} ${s.reachKm} km`).join(', ')}`}
                </div>
              )}
              {/* Aksi utama: buka navigasi ke posko di peta warga (Google Maps) */}
              <a
                href={`https://www.google.com/maps/dir/?api=1&destination=${route.tea.lat},${route.tea.lng}`}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-3 inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-orange-600 text-white text-sm font-semibold hover:bg-orange-500 transition shadow-sm"
              >
                <Icon name="route" size={16} />
                Buka rute di Google Maps
              </a>
              {/* Penanggung jawab posko — nomor yang dapat dihubungi admin untuk verifikasi */}
              <div className="mt-3 pt-3 border-t border-slate-100 flex items-center justify-between gap-3 flex-wrap">
                <div className="min-w-0">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Penanggung Jawab Posko</div>
                  <div className="text-sm font-medium text-slate-800 truncate">
                    {route.tea.pic ?? 'Belum ada data'}
                  </div>
                </div>
                {route.tea.picPhone && (
                  <a
                    href={`tel:${route.tea.picPhone.replace(/[^0-9+]/g, '')}`}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-orange-300 bg-orange-50 text-orange-700 text-xs font-semibold hover:bg-orange-100 transition"
                  >
                    <Icon name="phone" size={13} />
                    {route.tea.picPhone}
                  </a>
                )}
              </div>
            </div>
            <div className="text-right">
              <div className="text-[11px] text-slate-400 uppercase tracking-wider">Kapasitas</div>
              <div className="text-lg font-bold text-slate-900 tabular-nums">{route.tea.capacity} orang</div>
            </div>
          </div>

          {(posko?.safe?.length ?? 0) > 0 && (
            <div className="mt-5 pt-4 border-t border-slate-100">
              <div className="text-xs text-slate-500 mb-2 flex items-center gap-1.5">
                <Icon name="pin" size={13} />
                Posko pengungsian aman lainnya di sekitar {volcano.name} ({posko!.safe.length}):
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {posko!.safe.map((p) => (
                  // Bukan <a> luar yang membungkus <a> tel: — anchor bersarang
                  // dilarang HTML & memutus link peta. Nama posko = link peta,
                  // telepon PJ = anchor terpisah di bawah.
                  <div
                    key={p.id}
                    className="p-2.5 rounded-lg bg-orange-50 border border-orange-200 text-sm"
                  >
                    <a
                      href={`https://www.google.com/maps/dir/?api=1&destination=${p.lat},${p.lng}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center justify-between gap-2 rounded -mx-1 px-1 py-0.5 hover:bg-orange-100 active:bg-orange-100 transition"
                    >
                      <span className="flex items-center gap-2 text-sm font-semibold text-slate-800 min-w-0">
                        <span className="shrink-0" style={{ color: MAP_COLORS.tea }}>⌂</span>
                        <span className="truncate">{p.name}</span>
                      </span>
                      <span className="flex items-center gap-1.5 shrink-0">
                        {p.capacity > 0 && (
                          <span className="text-[10px] text-slate-500 bg-white border border-slate-200 rounded px-1.5 py-0.5">
                            kap. {p.capacity}
                          </span>
                        )}
                        <Icon name="route" size={12} className="text-orange-600" />
                      </span>
                    </a>
                    {p.pic && (
                      <div className="text-[11px] text-slate-600 mt-1 flex items-center gap-1.5">
                        <Icon name="users" size={10} />
                        <span className="truncate">PJ: {p.pic}</span>
                      </div>
                    )}
                    {p.picPhone && (
                      <div className="mt-1">
                        <a
                          href={`tel:${p.picPhone.replace(/[^0-9+]/g, '')}`}
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-orange-700 hover:underline"
                        >
                          <Icon name="phone" size={10} />
                          {p.picPhone}
                        </a>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
        <div className="mt-5 text-xs text-slate-400 leading-relaxed space-y-1.5">
          <div>
            Radius bahaya &amp; sektor hujan abu dihitung dari data resmi <strong>MAGMA Indonesia, PVMBG</strong>
            {data.wind && <> (deskripsi klimatologi VAR)</>}.
          </div>
          <div>
            Rute dihitung ulang setiap saat dari kondisi terkini. Tetap ikuti instruksi petugas setempat —
            aplikasi ini bukan kanal peringatan resmi PVMBG.
          </div>
        </div>
      </div>
    </div>
  );
}


function Missing({ message = 'Token tidak ditemukan' }: { message?: string }) {
  return (
    <div className="min-h-full grid place-items-center bg-slate-50">
      <div className="text-center max-w-sm px-5">
        <span className="grid place-items-center w-14 h-14 mx-auto mb-4 rounded-2xl bg-orange-100 text-orange-500">
          <Icon name="alert" size={28} />
        </span>
        <div className="text-slate-700 font-semibold mb-2 text-lg">{message}</div>
        <div className="text-sm text-slate-500 mb-5">
          Tautan evakuasi bersifat personal. Pastikan Anda membuka tautan dari pesan WhatsApp.
        </div>
        <Link
          to="/"
          className="inline-flex items-center gap-2 text-orange-600 font-medium hover:underline"
        >
          Daftar terlebih dahulu
          <Icon name="arrow-right" size={16} />
        </Link>
      </div>
    </div>
  );
}

function compass(bearing: number): string {
  const dirs = ['utara', 'timur laut', 'timur', 'tenggara', 'selatan', 'barat daya', 'barat', 'barat laut'];
  return dirs[Math.round(((bearing % 360) / 45)) % 8];
}

function statusLabel(s: string): string {
  return s === 'ready' ? 'siap' : s === 'enroute' ? 'berangkat' : 'sampai';
}

