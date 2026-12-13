/**
 * Typed API client for the MAGMA-Guard backend.
 */

const BASE = '';

export async function apiGet<T>(path: string): Promise<T> {
  const res = await fetch(`${BASE}${path}`, { headers: { Accept: 'application/json' } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()) as T;
}

export async function apiPost<T>(path: string, body?: unknown): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) {
    const err = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(err.error ?? `HTTP ${res.status}`);
  }
  return (await res.json()) as T;
}

// ------- shapes -------

export interface VolcanoView {
  code: string;
  name: string;
  lat: number;
  lng: number;
  level: number;
  levelLabel: string;
  levelSince: string | null;
  stage: 'NORMAL' | 'SIAGA' | 'EVAKUASI';
  since: string | null;
  indexScore: number;
  indexFactors: { key: string; label: string; weight: number; raw: number; contribution: number; detail?: string }[];
  wind: { bearingDeg: number; speedKmh: number | null; source: string } | null;
  danger: { radiusKm: number | null; sectors: { dir: string; reachKm: number }[]; source: string } | null;
}

export interface ResidentView {
  id: string;
  name: string;
  phone: string;
  lat: number;
  lng: number;
  voice_language: string;
  volcano_code: string | null;
  token: string;
}

/** Status sumber data untuk transparansi (Ketentuan Teknis §8). */
export interface DataSourceStatus {
  live: boolean;
  lastFetchedAt: string | null;
}

export interface PantauData {
  resident: ResidentView | null;
  volcanoes: VolcanoView[];
  dataSource?: DataSourceStatus;
  mode?: 'realtime' | 'simulasi';
  teas?: {
    id: string;
    name: string;
    lat: number;
    lng: number;
    capacity: number;
    pic: string | null;
    picPhone: string | null;
  }[];
  distToCraterKm?: number | null;
}

export interface RouteView {
  tea: {
    id: string;
    name: string;
    lat: number;
    lng: number;
    capacity: number;
    pic?: string | null;
    picPhone?: string | null;
  };
  distanceKm: number;
  durationMin: number;
  geometry: [number, number][];
  alternative: boolean;
  avoidedAsh: boolean;
  warning: boolean;
  rejectedRoutes: { teaName: string; reason: string; distanceKm: number }[];
}

export interface EvakuasiData {
  resident: ResidentView;
  volcano: { code: string; name: string; lat: number; lng: number; current_level: number };
  route: RouteView;
  stage: string;
  wind: { bearingDeg: number; speedKmh: number | null; source: string } | null;
  danger: { radiusKm: number | null; sectors: { dir: string; reachKm: number }[]; source: string } | null;
  posko?: {
    safe: {
      id: string;
      name: string;
      lat: number;
      lng: number;
      capacity: number;
      pic: string | null;
      picPhone: string | null;
    }[];
    rejected: {
      teaName: string;
      reason: string;
      distanceKm: number;
      lat: number | null;
      lng: number | null;
      capacity: number | null;
      pic: string | null;
      picPhone: string | null;
    }[];
  };
}

export interface TeaView {
  id: string;
  name: string;
  volcano_code: string;
  lat: number;
  lng: number;
  capacity: number;
  occupied: number;
  pic: string | null;
  pic_phone: string | null;
}

export interface AdminState {
  volcanoes: Array<Record<string, unknown> & { code: string; name: string; current_level: number }>;
  residents: ResidentView[];
  teas?: TeaView[];
  poskoCount?: number;
  mode?: 'realtime' | 'simulasi';
  notifications: Array<Record<string, unknown>>;
  events: Array<Record<string, unknown>>;
  deliveryLog: Array<Record<string, unknown>>;
  subscribers: { pantau: number; admin: number };
  dataSource?: DataSourceStatus;
}

export function sseUrl(channel: 'engine' | 'admin'): string {
  return `${BASE}/api/sse/${channel}`;
}
