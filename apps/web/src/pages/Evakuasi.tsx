import { useEffect, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import Map, { Marker, Source, Layer, NavigationControl } from 'react-map-gl/maplibre';
import type { Feature, Polygon, LineString } from 'geojson';
import { apiGet, type EvakuasiData } from '../api.js';
import { circlePolygon, wedgePolygon } from '@magma-guard/shared';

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
      <div className="min-h-full flex items-center justify-center text-slate-500">
        Menghitung rute aman Anda…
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
            <div className="text-xs text-slate-500 uppercase tracking-wider font-semibold">
              {data.stage === 'EVAKUASI' ? 'Instruksi Evakuasi' : 'Pratinjau Rute'}
            </div>
            <h1 className="text-2xl font-bold text-slate-900">{volcano.name}</h1>
          </div>
          <Link to="/pantau" className="text-sm text-slate-500">← Pantau</Link>
        </div>

        {data.stage === 'EVAKUASI' && (
          <div className="bg-red-600 text-white rounded-2xl p-5 mb-4 shadow-lg animate-pulse">
            <div className="text-lg font-bold">🏃 Segera evakuasi dengan tenang</div>
            <div className="text-sm text-red-100">
              Tujuan: <strong>{route.tea.name}</strong> · {route.distanceKm.toFixed(1)} km · sekitar {Math.round(route.durationMin)} menit
            </div>
          </div>
        )}

        {route.warning && (
          <div className="bg-amber-50 border border-amber-300 rounded-xl p-3 mb-4 text-sm text-amber-800">
            ⚠️ Rute darurat (server routing tidak terjangkau) — gunakan jalan utama menuju titik kumpul.
          </div>
        )}
        {route.rejectedRoutes.length > 0 && (
          <div className="bg-white border border-slate-200 rounded-xl p-4 mb-4 text-sm">
            <div className="font-semibold text-slate-800 mb-1">Rute yang ditolak sistem:</div>
            <ul className="text-slate-600 space-y-1 list-disc pl-5">
              {route.rejectedRoutes.map((r, i) => (
                <li key={i}>
                  {r.teaName} — {r.reason} ({r.distanceKm.toFixed(1)} km)
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="rounded-2xl overflow-hidden shadow-xl bg-white">
          <Map
            initialViewState={{ bounds }}
            mapStyle="https://tiles.openstreetmap.org/styles/osm-bright/style.json" style={{ width: '100%', height: '60vh' }}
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

            <Marker longitude={vLng} latitude={vLat} color="#dc2626">
              <div className="text-2xl">🌋</div>
            </Marker>
            <Marker longitude={resident.lng} latitude={resident.lat} color="#2563eb">
              <div className="text-2xl">🏠</div>
            </Marker>
            <Marker longitude={route.tea.lng} latitude={route.tea.lat} color="#16a34a">
              <div className="text-2xl">⚑</div>
            </Marker>
          </Map>
        </div>

        <div className="bg-white rounded-2xl shadow p-5 mt-4">
          <div className="font-bold text-slate-900 mb-1">Tujuan: {route.tea.name}</div>
          <div className="text-sm text-slate-600 mb-4">
            {route.distanceKm.toFixed(1)} km · ±{Math.round(route.durationMin)} menit berkendara
            {route.alternative ? ' · rute alternatif' : ''}
          </div>
          <div className="flex gap-2 flex-wrap">
            {(
              [
                ['ready', '✋ Saya siap'],
                ['enroute', '🚶 Saya berangkat'],
                ['arrived', '✅ Saya sampai'],
              ] as const
            ).map(([val, label]) => (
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
                className={`px-4 py-2 rounded-lg text-sm font-medium border transition ${
                  status === val
                    ? 'bg-magma-600 text-white border-magma-600'
                    : 'bg-white text-slate-600 border-slate-300 hover:border-magma-400'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          {status !== 'idle' && (
            <div className="mt-3 text-sm text-green-700">
              Status <strong>{statusLabel(status)}</strong> tercatat di command center.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function Missing({ message = 'Token tidak ditemukan' }: { message?: string }) {
  return (
    <div className="min-h-full flex items-center justify-center bg-slate-50">
      <div className="text-center">
        <div className="text-4xl mb-3">🤔</div>
        <div className="text-slate-700 font-semibold mb-2">{message}</div>
        <Link to="/daftar" className="text-magma-600 font-medium">Daftar terlebih dahulu →</Link>
      </div>
    </div>
  );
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
