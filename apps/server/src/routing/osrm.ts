/**
 * OSRM route fetcher. Uses the public OSRM demo server by default
 * (verified: real Merapi routes return 200). Self-hostable via Docker.
 */

import type { LngLat } from '@magma-guard/shared';

export interface OsrmRoute {
  geometry: [number, number][]; // [lng,lat] polyline
  distanceKm: number;
  durationMin: number;
}

export async function fetchOsrmRoute(
  coords: [number, number][],
  baseUrl: string,
): Promise<OsrmRoute> {
  const path = coords.map(([lng, lat]) => `${lng},${lat}`).join(';');
  const url = `${baseUrl}/route/v1/driving/${path}?overview=full&geometries=geojson&alternatives=false`;
  const res = await fetch(url, {
    signal: AbortSignal.timeout(20_000),
    headers: { Accept: 'application/json' },
  });
  if (!res.ok) throw new Error(`OSRM HTTP ${res.status}`);
  const data = (await res.json()) as {
    code?: string;
    routes?: { geometry?: { coordinates?: [number, number][] }; distance?: number; duration?: number }[];
  };
  const route = data.routes?.[0];
  if (!route?.geometry?.coordinates?.length) throw new Error('OSRM: no route');
  return {
    geometry: route.geometry.coordinates!,
    distanceKm: (route.distance ?? 0) / 1000,
    durationMin: (route.duration ?? 0) / 60,
  };
}

/** Straight-line fallback used when OSRM is unreachable (demo resilience). */
export function straightLine(a: LngLat, b: LngLat): OsrmRoute {
  return {
    geometry: [
      [a.lng, a.lat],
      [b.lng, b.lat],
    ],
    distanceKm: 0,
    durationMin: 0,
  };
}
