import { useEffect, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import Map, { Marker, Source, Layer, NavigationControl } from 'react-map-gl/maplibre';
import type { Feature, Polygon, LineString } from 'geojson';
import { apiGet, type EvakuasiData } from '../api.js';
import { circlePolygon, wedgePolygon } from '@magma-guard/shared';
import { OSM_RASTER_STYLE, MAP_COLORS } from '../lib/mapStyle.js';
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

  const ringFeature = (ring: [number, number][]): Feature<Polygon> => ({
    type: 'Feature',
    geometry: { type: 'Polygon', coordinates: [ring] },
    properties: {},
  });
  const lineFeature = (coords: [number, number][]): Feature<LineString> => ({
    type: 'Feature',
    geometry: { type: 'LineString', coordinates: coords },
    properties: {},
  });

  const bounds: [[number, number], [number, number]] = [
    [Math.min(vLng, route.tea.lng, resident.lng) - 0.06, Math.min(vLat, route.tea.lat, resident.lat) - 0.06],
    [Math.max(vLng, route.tea.lng, resident.lng) + 0.06, Math.max(vLat, route.tea.lat, resident.lat) + 0.06],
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
            to="/pantau"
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
          <Map
            initialViewState={{ bounds }}
            mapStyle={OSM_RASTER_STYLE as never}
            style={{ width: '100%', height: '60vh' }}
            attributionControl={{ compact: true }}
          >
            <NavigationControl position="top-right" />

            <Source type="geojson" data={ringFeature(ashWedge)}>
              <Layer {...ashFill} />
            </Source>
            <Source type="geojson" data={ringFeature(dangerRing)}>
              <Layer {...dangerFill} />
            </Source>

            <Source type="geojson" data={lineFeature(route.geometry)}>
              <Layer {...routeLine} />
            </Source>

            <Marker longitude={vLng} latitude={vLat} anchor="bottom">
              <PinMarker color={MAP_COLORS.danger} icon="volcano" label="Kawah" />
            </Marker>
            <Marker longitude={resident.lng} latitude={resident.lat} anchor="bottom">
              <PinMarker color={MAP_COLORS.resident} icon="pin" label="Rumah Anda" />
            </Marker>
            <Marker longitude={route.tea.lng} latitude={route.tea.lat} anchor="bottom">
              <PinMarker color={MAP_COLORS.tea} icon="shield" label="Titik Kumpul" />
            </Marker>
          </Map>
        </div>

        {/* Legend */}
        <div className="flex flex-wrap gap-4 mt-3 text-xs text-slate-600">
          <LegendDot color={MAP_COLORS.danger} label="Radius bahaya 5 km" />
          <LegendDot color={MAP_COLORS.ash} label="Sektor hujan abu" filled />
          <LegendDot color={MAP_COLORS.routeSafe} label="Rute Anda" line />
          <LegendDot color={MAP_COLORS.tea} label="Titik kumpul (TEA)" />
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
      </div>
    </div>
  );
}

function PinMarker({
  color,
  icon,
  label,
}: {
  color: string;
  icon: React.ComponentProps<typeof Icon>['name'];
  label: string;
}) {
  return (
    <div className="relative flex flex-col items-center">
      <div
        className="grid place-items-center w-9 h-9 rounded-full text-white shadow-lg ring-2 ring-white"
        style={{ backgroundColor: color }}
      >
        <Icon name={icon} size={18} />
      </div>
      <div
        className="w-2.5 h-2.5 rotate-45 -mt-1.5 shadow"
        style={{ backgroundColor: color }}
        aria-hidden="true"
      />
      <span className="sr-only">{label}</span>
    </div>
  );
}

function LegendDot({
  color,
  label,
  filled,
  line,
}: {
  color: string;
  label: string;
  filled?: boolean;
  line?: boolean;
}) {
  if (line) {
    return (
      <span className="inline-flex items-center gap-1.5">
        <span className="w-5 h-1 rounded-full" style={{ backgroundColor: color }} />
        {label}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5">
      <span
        className={`w-3 h-3 rounded-sm border ${filled ? '' : 'bg-white'}`}
        style={{ borderColor: color, backgroundColor: filled ? color : undefined }}
      />
      {label}
    </span>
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
          to="/daftar"
          className="inline-flex items-center gap-2 text-magma-600 font-medium hover:underline"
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
type AnyLayer = React.ComponentProps<typeof Layer>;

const dangerFill: AnyLayer = {
  id: 'danger-fill',
  type: 'fill',
  paint: {
    'fill-color': '#dc2626',
    'fill-opacity': 0.12,
  },
};
const ashFill: AnyLayer = {
  id: 'ash-fill',
  type: 'fill',
  paint: {
    'fill-color': '#64748b',
    'fill-opacity': 0.35,
  },
};
const routeLine: AnyLayer = {
  id: 'route-line',
  type: 'line',
  paint: {
    'line-color': '#ea580c',
    'line-width': 5,
    'line-opacity': 0.9,
  },
  layout: { 'line-cap': 'round', 'line-join': 'round' },
};
