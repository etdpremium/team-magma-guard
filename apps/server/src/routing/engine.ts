/**
 * Wind-aware evacuation routing engine.
 *
 * Pipeline:
 *   1. Score every TEA (Temporary Evacuation Area): penalize any that sits
 *      inside the ash wedge; prefer nearest.
 *   2. Ask OSRM for a driving route to each candidate in rank order.
 *   3. Reject a route if >15% of its length crosses the ash wedge — try the
 *      next candidate instead.
 *   4. Fall back to the nearest TEA with a visible warning badge.
 *
 * All geometry is pure JS (haversine/bearing), so this runs on Workers too.
 */

import type { LngLat, RouteResult, Tea, Wind } from '@magma-guard/shared';
import {
  bearingDeg,
  haversineKm,
  routeContamination,
  wedgePolygon,
} from '@magma-guard/shared';

export interface DangerZone {
  center: LngLat;
  /** general danger radius around the crater, km */
  radiusKm: number;
  /** ash drift azimuth (direction the ash travels toward), or null */
  ashBearing: number | null;
  /** half-angle of the ash wedge, degrees */
  ashSpreadDeg: number;
  /** reach of the ash wedge, km */
  ashReachKm: number;
}

export interface RoutingDeps {
  osrmBaseUrl: string;
  fetchRoute: (coords: [number, number][], baseUrl: string) => Promise<{
    geometry: [number, number][];
    distanceKm: number;
    durationMin: number;
  }>;
}

const MAX_CONTAMINATION = 0.15;

export class RoutingEngine {
  constructor(private readonly deps: RoutingDeps) {}

  /** Main entry: find the best safe route for one resident. */
  async routeResident(
    from: LngLat,
    teas: Tea[],
    danger: DangerZone,
  ): Promise<RouteResult> {
    const wedge =
      danger.ashBearing !== null
        ? wedgePolygon(
            danger.center,
            danger.ashBearing,
            danger.ashSpreadDeg,
            danger.ashReachKm,
          )
        : null;

    const rejected: RouteResult['rejectedRoutes'] = [];
    const ranked = this.rankTeas(from, teas, danger, wedge);

    let fallback: RouteResult | null = null;

    for (const cand of ranked) {
      const geometry: [number, number][] = [ [from.lng, from.lat], [cand.tea.lng, cand.tea.lat] ];
      try {
        const route = await this.deps.fetchRoute(geometry, this.deps.osrmBaseUrl);
        const contamination = wedge ? routeContamination(route.geometry, wedge) : 0;
        if (contamination > MAX_CONTAMINATION) {
          rejected.push({
            teaName: cand.tea.name,
            reason: `${Math.round(contamination * 100)}% rute memotong sektor hujan abu`,
            distanceKm: route.distanceKm,
          });
          continue;
        }
        return {
          tea: cand.tea,
          distanceKm: route.distanceKm,
          durationMin: route.durationMin,
          geometry: route.geometry,
          alternative: cand.alternative,
          avoidedAsh: contamination > 0,
          warning: false,
          rejectedRoutes: rejected,
        };
      } catch {
        // OSRM unreachable: keep trying, remember first viable straight-line fallback
        if (!fallback) {
          fallback = {
            tea: cand.tea,
            distanceKm: haversineKm(from, cand.tea),
            durationMin: haversineKm(from, cand.tea) * 2.5, // rough walk/drive estimate
            geometry,
            alternative: cand.alternative,
            avoidedAsh: wedge ? false : true,
            warning: true,
            rejectedRoutes: rejected,
          };
        }
      }
    }

    if (fallback) {
      fallback.rejectedRoutes = rejected;
      return fallback;
    }

    // Absolute last resort: nearest TEA by straight line.
    const nearest = ranked[0]?.tea ?? teas[0];
    return {
      tea: nearest,
      distanceKm: nearest ? haversineKm(from, nearest) : 0,
      durationMin: nearest ? haversineKm(from, nearest) * 2.5 : 0,
      geometry: [[from.lng, from.lat], nearest ? [nearest.lng, nearest.lat] : [from.lng, from.lat]],
      alternative: false,
      avoidedAsh: false,
      warning: true,
      rejectedRoutes: rejected,
    };
  }

  /** Rank TEAs: those inside the ash sector are pushed to the back. */
  rankTeas(from: LngLat, teas: Tea[], danger: DangerZone, wedge: [number, number][] | null) {
    type Cand = { tea: Tea; km: number; alternative: boolean };
    const safe: Cand[] = [];
    const exposed: Cand[] = [];
    for (const tea of teas) {
      const km = haversineKm(from, tea);
      const exposedNow =
        wedge !== null && this.inWedge({ lng: tea.lng, lat: tea.lat }, danger);
      (exposedNow ? exposed : safe).push({ tea, km, alternative: false });
    }
    safe.sort((a, b) => a.km - b.km);
    exposed.sort((a, b) => a.km - b.km);
    // Mark non-first entries as "alternative" so the UI can badge them.
    const ranked = safe.concat(exposed);
    return ranked.map((c, i) => ({ ...c, alternative: i > 0 }));
  }

  /** Is a point inside the ash wedge? */
  inWedge(point: LngLat, danger: DangerZone): boolean {
    if (danger.ashBearing === null) return false;
    const dist = haversineKm(danger.center, point);
    if (dist > danger.ashReachKm) return false;
    const brg = bearingDeg(danger.center, point);
    const diff = angleDiff(brg, danger.ashBearing);
    return diff <= danger.ashSpreadDeg;
  }
}

export function angleDiff(a: number, b: number): number {
  let d = Math.abs(a - b) % 360;
  if (d > 180) d = 360 - d;
  return d;
}

/** Default danger zone derived from parsed recommendation + wind. */
export function dangerFromParsed(
  center: LngLat,
  radiusKm: number,
  wind: Wind | null,
): DangerZone {
  return {
    center,
    radiusKm,
    ashBearing: wind?.bearingDeg ?? null,
    ashSpreadDeg: 30, // 60°-wide sector, conservative default
    ashReachKm: (wind ? 1.6 : 1) * radiusKm * 2.2, // ash travels further than the PZ
  };
}
