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

  const { resident, volcano, route } = data;
  const [vLng, vLat] = [volcano.lng, volcano.lat];
  const windBearing = data.wind?.bearingDeg ?? 135;

  const dangerRing = circlePolygon({ lng: vLng, lat: vLat }, 5, 48);
  const ashWedge = wedgePolygon({ lng: vLng, lat: vLat }, windBearing, 30, 11, 32);

  const markers: MapMarker[] = [
    { id: 'kawah', lng: vLng, lat: vLat, color: MAP_COLORS.danger, label: volcano.name, icon: '▲' },
    { id: 'rumah', lng: resident.lng, lat: resident.lat, color: MAP_COLORS.resident, label: 'Rumah Anda', icon: '●' },
    { id: 'tea', lng: route.tea.lng, lat: route.tea.lat, color: MAP_COLORS.tea, label: route.tea.name, icon: '✓' },
  ];
  const polys: MapPoly[] = [
    { id: 'ash', kind: 'polygon', coords: ashWedge, color: MAP_COLORS.ash, fillOpacity: 0.35, weight: 1 },
    { id: 'danger', kind: 'polygon', coords: dangerRing, color: MAP_COLORS.danger, fillOpacity: 0.12, weight: 1 },
    { id: 'route', kind: 'line', coords: route.geometry, color: MAP_COLORS.routeSafe, weight: 6 },
  ];
  const legend: LegendItem[] = [
    { color: MAP_COLORS.danger, label: 'Radius bahaya 5 km' },
    { color: MAP_COLORS.ash, label: 'Sektor hujan abu', shape: 'square' },
    { color: MAP_COLORS.routeSafe, label: 'Rute Anda', shape: 'line' },
    { color: MAP_COLORS.tea, label: 'Titik kumpul (TEA)' },
  ];

  return (
    <div className="min-h-full bg-slate-50">
      <div className="mx-auto max-w-4xl p-4 md:p-6">
        <div className="flex items-center justify-between mb-4 flex-wrap gap-2">
          <div>
            <div className="text-xs text-slate-500 uppercase tracking-wider font-semibold flex items-center gap-1.5">
              <Icon name={data.stage === 'EVAKUASI' ? 'alert' : 'route'} size={14} />
              {data.stage === 'EVAKUASI' ? 'Instruksi Evakuasi' : 'Pratinjau Rute'}
            </div>
            <h1 className="text-2xl font-bold text-slate-900">{volcano.name}</h1>
          </div>
          <Link
            to={`/pantau${token ? `?t=${token}` : ''}`}
            className="inline-flex items-center gap-1.5 text-sm text-slate-500 hover:text-slate-700"
          >
            <Icon name="arrow-right" size={15} className="rotate-180" />
            Pantau
          </Link>
        </div>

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
            scrollZoom
            height="60vh"
          />
        </div>

        <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-5 mt-4">
          <div className="flex items-start justify-between gap-4 flex-wrap">
            <div>
              <div className="font-bold text-slate-900">Tujuan: {route.tea.name}</div>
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
            </div>
            <div className="text-right">
              <div className="text-[11px] text-slate-400 uppercase tracking-wider">Kapasitas TEA</div>
              <div className="text-lg font-bold text-slate-900 tabular-nums">{route.tea.capacity} orang</div>
            </div>
          </div>
          <div className="mt-5 pt-4 border-t border-slate-100">
            <div className="text-xs text-slate-500 mb-2">Laporkan status Anda ke command center:</div>
            <div className="flex gap-2 flex-wrap">
              {(
                [
                  ['ready', 'Saya siap', 'check'],
                  ['enroute', 'Saya berangkat', 'route'],
                  ['arrived', 'Saya sampai', 'pin'],
                ] as const
              ).map(([val, label, icon]) => (
                <button
                  key={val}
                  onClick={() => {
                    setStatus(val);
                    fetch(`/api/evakuasi/${token}/status`, {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({ status: val, teaId: route.tea.id }),
                    }).catch(() => {});
                  }}
                  className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium border transition ${
                    status === val
                      ? 'bg-magma-600 text-white border-magma-600'
                      : 'bg-white text-slate-600 border-slate-300 hover:border-magma-400'
                  }`}
                >
                  <Icon name={icon} size={15} />
                  {label}
                </button>
              ))}
            </div>
            {status !== 'idle' && (
              <div className="mt-3 text-sm text-emerald-700 flex items-center gap-1.5">
                <Icon name="check" size={15} />
                Status <strong>{statusLabel(status)}</strong> tercatat di command center.
              </div>
            )}
          </div>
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
        <span className="grid place-items-center w-14 h-14 mx-auto mb-4 rounded-2xl bg-slate-100 text-slate-400">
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

