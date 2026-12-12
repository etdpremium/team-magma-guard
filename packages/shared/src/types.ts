/**
 * MAGMA-Guard — shared domain types.
 * Consumed by the API server and the web client.
 */

export type Stage = 'NORMAL' | 'SIAGA' | 'EVAKUASI';

export type VoiceLanguage = 'none' | 'jv' | 'su';

export interface LngLat {
  lng: number;
  lat: number;
}

/** Activity level (PVMBG scale). */
export type Level = 1 | 2 | 3 | 4;

export const LEVEL_NAMES: Record<Level, string> = {
  1: 'Level I (Normal)',
  2: 'Level II (Waspada)',
  3: 'Level III (Siaga)',
  4: 'Level IV (Awas)',
};

export const LEVEL_COLORS: Record<Level, string> = {
  1: '#16a34a', // green
  2: '#eab308', // yellow
  3: '#ea580c', // orange
  4: '#dc2626', // red
};

export interface Volcano {
  code: string;
  name: string;
  lat: number;
  lng: number;
  elevationM: number;
  currentLevel: Level;
  levelSince: string | null; // ISO date from magma status-date
  watched: boolean;
}

export interface Resident {
  id: string;
  name: string;
  phone: string; // E.164 without +
  lat: number;
  lng: number;
  voiceLanguage: VoiceLanguage;
  volcanoCode: string | null;
  token: string; // personal evacuation link token
  consentAt: string | null;
  createdAt: string;
}

export interface Tea {
  id: string;
  name: string;
  volcanoCode: string;
  lat: number;
  lng: number;
  capacity: number;
  occupied: number;
  /** Penanggung jawab posko (untuk verifikasi admin). */
  pic?: string | null;
  /** Nomor kontak penanggung jawab posko (nomor dinas, bisa dihubungi admin). */
  picPhone?: string | null;
}

export type AlertEventKind = 'LEVEL_CHANGE' | 'VEN' | 'VONA_ADVISORY' | 'INDEX_THRESHOLD' | 'SIMULATION';

export interface AlertEvent {
  id: string;
  volcanoCode: string;
  kind: AlertEventKind;
  externalId: string; // idempotency key (ven id / level-code / sim-id)
  payload: unknown;
  createdAt: string;
}

export type AlertStage = 'SIAGA' | 'EVAKUASI' | 'ALL_CLEAR';
export type DeliveryStatus = 'queued' | 'sent' | 'failed' | 'simulated';

export interface AlertNotification {
  id: string;
  eventId: string;
  residentId: string;
  stage: AlertStage;
  text: string;
  voiceUrl: string | null;
  status: DeliveryStatus;
  attempts: number;
  sentAt: string | null;
  createdAt: string;
}

export interface DeliveryLogItem {
  id: string;
  notificationId: string;
  provider: string;
  providerMessageId: string | null;
  status: DeliveryStatus;
  error: string | null;
  at: string;
}

export interface IndexFactor {
  key: 'level' | 'trend' | 'vona' | 'press' | 'visual';
  label: string;
  weight: number;
  raw: number; // normalized 0..1 input
  contribution: number; // raw * weight * 100
  /** Bukti data: nilai mentah dari MAGMA yang melandasi faktor ini. */
  detail?: string;
}

export interface IndexScore {
  volcanoCode: string;
  score: number; // 0..100
  factors: IndexFactor[];
  computedAt: string;
}

export interface MagmaSnapshot {
  id: string;
  endpoint: string;
  sha256: string;
  payload: string; // raw JSON
  fetchedAt: string;
}

/** Wind vector blowing ash FROM a bearing (direction the ash travels towards). */
export interface Wind {
  bearingDeg: number; // azimuth the ash moves toward
  /** null bila kecepatan tidak dilaporkan teks VAR — tidak boleh dikarang. */
  speedKmh: number | null;
  source: 'var' | 'vona' | 'simulator' | 'default';
  updatedAt: string;
}

/** Result of the wind-aware routing engine. */
export interface RouteResult {
  tea: Tea;
  distanceKm: number;
  durationMin: number;
  geometry: [number, number][]; // [lng,lat] polyline
  alternative: boolean;
  avoidedAsh: boolean;
  warning: boolean; // fallback path used
  rejectedRoutes: { teaName: string; reason: string; distanceKm: number }[];
}

export interface EngineState {
  volcanoCode: string;
  stage: Stage;
  since: string;
  wind: Wind | null;
  danger: {
    radiusKm: number;
    sectors: { dir: string; reachKm: number }[];
    source: 'parser' | 'default';
    updatedAt: string;
  } | null;
}
