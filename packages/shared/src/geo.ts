/**
 * MAGMA-Guard — geodesy & hazard geometry helpers (pure functions, zero deps).
 *
 * The system models volcanic danger as:
 *  - a danger CIRCLE around the crater (radius from the parsed recommendation),
 *  - an ash WEDGE (circular sector) pointing along the wind bearing,
 * both expressed as GeoJSON polygons so MapLibre can draw them directly.
 */

import type { LngLat } from './types.js';

const R_EARTH_KM = 6371.0088;

const toRad = (deg: number): number => (deg * Math.PI) / 180;
const toDeg = (rad: number): number => (rad * 180) / Math.PI;

/** Great-circle distance in kilometres. */
export function haversineKm(a: LngLat, b: LngLat): number {
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const s =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return 2 * R_EARTH_KM * Math.asin(Math.min(1, Math.sqrt(s)));
}

/** Initial bearing (compass, 0=N, clockwise) from a to b, in degrees. */
export function bearingDeg(a: LngLat, b: LngLat): number {
  const φ1 = toRad(a.lat);
  const φ2 = toRad(b.lat);
  const Δλ = toRad(b.lng - a.lng);
  const y = Math.sin(Δλ) * Math.cos(φ2);
  const x = Math.cos(φ1) * Math.sin(φ2) - Math.sin(φ1) * Math.cos(φ2) * Math.cos(Δλ);
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

/** Destination point given a start, a bearing and a distance in km. */
export function destinationPoint(from: LngLat, bearing: number, distanceKm: number): LngLat {
  const δ = distanceKm / R_EARTH_KM;
  const θ = toRad(bearing);
  const φ1 = toRad(from.lat);
  const λ1 = toRad(from.lng);
  const sinφ2 = Math.sin(φ1) * Math.cos(δ) + Math.cos(φ1) * Math.sin(δ) * Math.cos(θ);
  const φ2 = Math.asin(sinφ2);
  const y = Math.sin(θ) * Math.sin(δ) * Math.cos(φ1);
  const x = Math.cos(δ) - Math.sin(φ1) * sinφ2;
  const λ2 = λ1 + Math.atan2(y, x);
  return { lng: ((toDeg(λ2) + 540) % 360) - 180, lat: toDeg(φ2) };
}

/** Full circle polygon (GeoJSON ring) approximating a radius around a center. */
export function circlePolygon(center: LngLat, radiusKm: number, steps = 48): [number, number][] {
  const ring: [number, number][] = [];
  for (let i = 0; i <= steps; i++) {
    const bearing = (i / steps) * 360;
    const p = destinationPoint(center, bearing, radiusKm);
    ring.push([p.lng, p.lat]);
  }
  return ring;
}

/**
 * Ash-fall wedge: circular sector pointing along `azimuthDeg` (direction the ash
 * travels towards), with half-angle `spreadDeg` and reach `radiusKm`.
 */
export function wedgePolygon(
  center: LngLat,
  azimuthDeg: number,
  spreadDeg: number,
  radiusKm: number,
  steps = 32
): [number, number][] {
  const ring: [number, number][] = [[center.lng, center.lat]];
  const start = azimuthDeg - spreadDeg;
  const end = azimuthDeg + spreadDeg;
  for (let i = 0; i <= steps; i++) {
    const bearing = start + ((end - start) * i) / steps;
    const p = destinationPoint(center, bearing, radiusKm);
    ring.push([p.lng, p.lat]);
  }
  ring.push([center.lng, center.lat]);
  return ring;
}

/** Point-in-polygon (ray casting) for GeoJSON-style rings. */
export function pointInRing(point: LngLat, ring: [number, number][]): boolean {
  let inside = false;
  const x = point.lng;
  const y = point.lat;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0];
    const yi = ring[i][1];
    const xj = ring[j][0];
    const yj = ring[j][1];
    const intersect =
      yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

/**
 * Estimate what fraction of a route lies inside a polygon by uniformly
 * resampling the polyline. Good enough for demo-time evacuation decisions.
 */
export function routeContamination(
  route: [number, number][],
  ring: [number, number][],
  sampleIntervalKm = 0.25
): number {
  if (route.length < 2) return 0;
  let totalSamples = 0;
  let insideSamples = 0;
  for (let i = 0; i < route.length - 1; i++) {
    const a: LngLat = { lng: route[i][0], lat: route[i][1] };
    const b: LngLat = { lng: route[i + 1][0], lat: route[i + 1][1] };
    const segKm = haversineKm(a, b);
    const n = Math.max(1, Math.round(segKm / sampleIntervalKm));
    for (let k = 0; k < n; k++) {
      const t = k / n;
      totalSamples++;
      if (pointInRing({ lng: a.lng + (b.lng - a.lng) * t, lat: a.lat + (b.lat - a.lat) * t }, ring)) {
        insideSamples++;
      }
    }
  }
  // include final vertex
  totalSamples++;
  if (pointInRing({ lng: route[route.length - 1][0], lat: route[route.length - 1][1] }, ring)) {
    insideSamples++;
  }
  return totalSamples === 0 ? 0 : insideSamples / totalSamples;
}

/** Nearest point from a list, with distance. */
export function nearestOf(target: LngLat, points: { point: LngLat; meta?: unknown }[]) {
  let best: { point: LngLat; meta?: unknown; km: number } | null = null;
  for (const p of points) {
    const km = haversineKm(target, p.point);
    if (best === null || km < best.km) best = { ...p, km };
  }
  return best;
}

/** Format coordinates for display. */
export function fmtCoord(lat: number, lng: number): string {
  const ns = lat >= 0 ? 'LU' : 'LS';
  const ew = lng >= 0 ? 'BT' : 'BW';
  return `${Math.abs(lat).toFixed(4)}° ${ns}, ${Math.abs(lng).toFixed(4)}° ${ew}`;
}

/** Compile a compass rose direction (16-wind) from a bearing. */
const COMPASS_16 = [
  'utara', 'timur laut', 'timur', 'tenggara', 'selatan', 'barat daya', 'barat', 'barat laut',
] as const;

export function compassDir(bearing: number): string {
  const idx = Math.round(((bearing % 360) / 45)) % 8;
  return COMPASS_16[idx];
}
