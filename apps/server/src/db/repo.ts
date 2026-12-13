/**
 * Thin repository layer: SQL lives here, the rest of the app stays declarative.
 */

import type { DBDriver, SqlValue } from './driver.js';

// ---------------- volcano / tea ----------------

export interface VolcanoRow {
  code: string;
  name: string;
  lat: number;
  lng: number;
  elevation_m: number;
  current_level: number;
  level_since: string | null;
  watched: number;
}
export interface TeaRow {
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
export interface ResidentRow {
  id: string;
  name: string;
  phone: string;
  lat: number;
  lng: number;
  voice_language: string;
  volcano_code: string | null;
  token: string;
  consent_at: string | null;
  created_at: string;
  status: string;
  tea_id: string | null;
}
export interface EngineStateRow {
  volcano_code: string;
  stage: string;
  since: string;
  wind_json: string | null;
  danger_json: string | null;
  last_index_score: number | null;
  last_index_json: string | null;
}
export interface AlertEventRow {
  id: string;
  volcano_code: string;
  kind: string;
  external_id: string;
  payload: string;
  created_at: string;
}
export interface AlertNotificationRow {
  id: string;
  event_id: string;
  resident_id: string;
  stage: string;
  text: string;
  voice_url: string | null;
  status: string;
  attempts: number;
  next_try_at: string | null;
  sent_at: string | null;
  created_at: string;
}

export class Repo {
  /** The underlying driver — exposed for modules that need the raw SQL surface. */
  readonly db: DBDriver;

  constructor(db: DBDriver) {
    this.db = db;
  }

  // --- schema lifecycle ---
  migrate(schemaSql: string): void {
    this.db.exec(schemaSql);
    // SKU lama: tambahkan kolom kind bila belum ada (idempoten).
    try {
      this.db.exec(`ALTER TABLE delivery_log ADD COLUMN kind TEXT NOT NULL DEFAULT 'teks'`);
    } catch {
      /* kolum sudah ada */
    }
  }

  // --- volcanoes ---
  upsertVolcano(v: Omit<VolcanoRow, 'watched'>, watched: boolean): void {
    this.db.run(
      `INSERT INTO volcano (code,name,lat,lng,elevation_m,current_level,level_since,watched)
       VALUES (?,?,?,?,?,?,?,?)
       ON CONFLICT(code) DO UPDATE SET
         name=excluded.name,lat=excluded.lat,lng=excluded.lng,
         elevation_m=excluded.elevation_m,current_level=excluded.current_level,
         level_since=excluded.level_since`,
      v.code, v.name, v.lat, v.lng, v.elevation_m, v.current_level, v.level_since, watched ? 1 : 0,
    );
  }

  watchedVolcanoes(): VolcanoRow[] {
    return this.db.all<VolcanoRow>(`SELECT * FROM volcano WHERE watched = 1 ORDER BY code`);
  }

  allVolcanoes(): VolcanoRow[] {
    return this.db.all<VolcanoRow>(`SELECT * FROM volcano ORDER BY code`);
  }

  setLevel(code: string, level: number, since: string | null): void {
    this.db.run(`UPDATE volcano SET current_level = ?, level_since = ? WHERE code = ?`, level, since, code);
  }

  // --- teas ---
  teas(volcanoCode: string): TeaRow[] {
    return this.db.all<TeaRow>(
      `SELECT * FROM tea WHERE volcano_code = ? ORDER BY capacity DESC`,
      volcanoCode,
    );
  }
  allTeas(): TeaRow[] {
    return this.db.all<TeaRow>(`SELECT * FROM tea ORDER BY volcano_code, name`);
  }
  upsertTea(t: Omit<TeaRow, 'occupied'> & { occupied?: number; pic?: string | null; pic_phone?: string | null }): void {
    this.db.run(
      `INSERT INTO tea (id,name,volcano_code,lat,lng,capacity,occupied,pic,pic_phone)
       VALUES (?,?,?,?,?,?,?,?,?)
       ON CONFLICT(id) DO UPDATE SET name=excluded.name,volcano_code=excluded.volcano_code,
         lat=excluded.lat,lng=excluded.lng,capacity=excluded.capacity,
         pic=excluded.pic,pic_phone=excluded.pic_phone`,
      t.id, t.name, t.volcano_code, t.lat, t.lng, t.capacity, t.occupied ?? 0,
      t.pic ?? null, t.pic_phone ?? null,
    );
  }
  setTeaContact(id: string, pic: string | null, picPhone: string | null): void {
    this.db.run(`UPDATE tea SET pic = ?, pic_phone = ? WHERE id = ?`, pic, picPhone, id);
  }
  updateTea(id: string, fields: Record<string, SqlValue>): void {
    const allowed = ['name', 'volcano_code', 'lat', 'lng', 'capacity', 'pic', 'pic_phone'];
    const sets = Object.keys(fields).filter((k) => allowed.includes(k) && fields[k] !== undefined);
    if (sets.length === 0) return;
    this.db.run(
      `UPDATE tea SET ${sets.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`,
      ...sets.map((k) => fields[k]),
      id,
    );
  }
  deleteTea(id: string): void {
    this.db.run(`DELETE FROM tea WHERE id = ?`, id);
  }

  // --- residents ---
  residentsForVolcano(volcanoCode: string): ResidentRow[] {
    return this.db.all<ResidentRow>(
      `SELECT * FROM resident WHERE volcano_code = ? ORDER BY created_at`,
      volcanoCode,
    );
  }
  residentByToken(token: string): ResidentRow | null {
    return this.db.get<ResidentRow>(`SELECT * FROM resident WHERE token = ?`, token);
  }
  residentByPhone(phone: string): ResidentRow | null {
    return this.db.get<ResidentRow>(`SELECT * FROM resident WHERE phone = ? ORDER BY created_at LIMIT 1`, phone);
  }
  upsertResident(r: Omit<ResidentRow, 'created_at' | 'status' | 'tea_id'>): void {
    this.db.run(
      `INSERT INTO resident (id,name,phone,lat,lng,voice_language,volcano_code,token,consent_at)
       VALUES (?,?,?,?,?,?,?,?,?)
       ON CONFLICT(id) DO UPDATE SET name=excluded.name,phone=excluded.phone,lat=excluded.lat,
         lng=excluded.lng,voice_language=excluded.voice_language,volcano_code=excluded.volcano_code`,
      r.id, r.name, r.phone, r.lat, r.lng, r.voice_language, r.volcano_code, r.token, r.consent_at,
    );
  }
  setResidentStatus(id: string, status: string, teaId: string | null): void {
    this.db.run(`UPDATE resident SET status = ?, tea_id = ? WHERE id = ?`, status, teaId, id);
  }
  updateResident(id: string, fields: Record<string, SqlValue>): void {
    const allowed = ['name', 'phone', 'voice_language', 'volcano_code', 'lat', 'lng'];
    const sets = Object.keys(fields).filter((k) => allowed.includes(k) && fields[k] !== undefined);
    if (sets.length === 0) return;
    this.db.run(
      `UPDATE resident SET ${sets.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`,
      ...sets.map((k) => fields[k]),
      id,
    );
  }
  deleteResident(id: string): void {
    // FK aktif: hapus baris anak dulu (delivery_log → alert_notification → resident).
    this.db.run(
      `DELETE FROM delivery_log WHERE notification_id IN (SELECT id FROM alert_notification WHERE resident_id = ?)`,
      id,
    );
    this.db.run(`DELETE FROM alert_notification WHERE resident_id = ?`, id);
    this.db.run(`DELETE FROM resident WHERE id = ?`, id);
  }

  // --- engine state ---
  state(code: string): EngineStateRow | null {
    return this.db.get<EngineStateRow>(`SELECT * FROM engine_state WHERE volcano_code = ?`, code);
  }
  upsertState(s: EngineStateRow): void {
    this.db.run(
      `INSERT INTO engine_state (volcano_code,stage,since,wind_json,danger_json,last_index_score,last_index_json)
       VALUES (?,?,?,?,?,?,?)
       ON CONFLICT(volcano_code) DO UPDATE SET
         stage=excluded.stage, since=excluded.since, wind_json=excluded.wind_json,
         danger_json=excluded.danger_json, last_index_score=excluded.last_index_score,
         last_index_json=excluded.last_index_json`,
      s.volcano_code, s.stage, s.since, s.wind_json, s.danger_json, s.last_index_score, s.last_index_json,
    );
  }

  // --- events (idempotent) ---
  eventExists(volcanoCode: string, externalId: string): boolean {
    const row = this.db.get<{ c: number }>(
      `SELECT COUNT(*) AS c FROM alert_event WHERE volcano_code = ? AND external_id = ?`,
      volcanoCode, externalId,
    );
    return (row?.c ?? 0) > 0;
  }
  createEvent(e: Omit<AlertEventRow, 'created_at'>): AlertEventRow {
    // INSERT OR IGNORE + UNIQUE(volcano_code, external_id) = idempotency:
    // event yang sama (mis. poller ulang setelah fallback snapshot) tidak
    // dibuat dua kali. Baris hasil bisa ber-ID berbeda (event lama) — pemanggil
    // wajib membandingkan row.id dengan e.id untuk mendeteksi ulangan.
    this.db.run(
      `INSERT OR IGNORE INTO alert_event (id,volcano_code,kind,external_id,payload) VALUES (?,?,?,?,?)`,
      e.id, e.volcano_code, e.kind, e.external_id, e.payload,
    );
    const row =
      this.db.get<AlertEventRow>(`SELECT * FROM alert_event WHERE id = ?`, e.id) ??
      this.db.get<AlertEventRow>(
        `SELECT * FROM alert_event WHERE volcano_code = ? AND external_id = ?`,
        e.volcano_code,
        e.external_id,
      );
    if (!row) throw new Error(`alert_event tidak dapat dibuat/ditemukan (${e.volcano_code}/${e.external_id})`);
    return row;
  }
  recentEvents(limit = 20): AlertEventRow[] {
    return this.db.all<AlertEventRow>(
      `SELECT * FROM alert_event ORDER BY created_at DESC LIMIT ?`, limit,
    );
  }

  // --- notifications ---
  enqueueNotification(n: Omit<AlertNotificationRow, 'created_at' | 'attempts' | 'status' | 'sent_at' | 'next_try_at'>): void {
    this.db.run(
      `INSERT INTO alert_notification (id,event_id,resident_id,stage,text,voice_url)
       VALUES (?,?,?,?,?,?)`,
      n.id, n.event_id, n.resident_id, n.stage, n.text, n.voice_url,
    );
    // Setiap notifikasi terdiri dari tepat 2 pesan: teks Bahasa Indonesia +
    // voice note bahasa daerah. Keduanya dicatat sebagai PENDING saat antri
    // agar admin bisa memantau: pending → terkirim/gagal per pesan.
    this.db.run(
      `INSERT INTO delivery_log (id,notification_id,provider,status,kind) VALUES (?,?,?,?,?)`,
      cryptoRandom(), n.id, 'telegram', 'pending', 'teks',
    );
    if (n.voice_url) {
      this.db.run(
        `INSERT INTO delivery_log (id,notification_id,provider,status,kind) VALUES (?,?,?,?,?)`,
        cryptoRandom(), n.id, 'telegram', 'pending', 'voice',
      );
    }
  }
  pendingNotifications(): AlertNotificationRow[] {
    return this.db.all<AlertNotificationRow>(
      `SELECT * FROM alert_notification WHERE status IN ('queued') AND (next_try_at IS NULL OR next_try_at <= ?)
       ORDER BY created_at LIMIT 100`,
      new Date().toISOString(),
    );
  }
  /** Update baris log untuk pesan TEKS (pending → terkirim/gagal). */
  private markDeliveryRow(
    notificationId: string,
    kind: 'teks' | 'voice',
    status: string,
    provider: string,
    providerMsgId: string | null,
    error: string | null,
  ): void {
    const now = new Date().toISOString();
    const upd = this.db.run(
      `UPDATE delivery_log SET status = ?, provider = ?, provider_message_id = ?, error = ?, at = ?
       WHERE notification_id = ? AND kind = ? AND status = 'pending'`,
      status, provider, providerMsgId, error, now, notificationId, kind,
    );
    if (upd.changes === 0) {
      this.db.run(
        `INSERT INTO delivery_log (id,notification_id,provider,provider_message_id,status,error,kind,at) VALUES (?,?,?,?,?,?,?,?)`,
        cryptoRandom(), notificationId, provider, providerMsgId, status, error, kind, now,
      );
    }
  }
  markNotification(
    n: AlertNotificationRow,
    status: string,
    error: string | null,
    providerMsgId: string | null,
    provider = 'whatsapp',
  ): void {
    const now = new Date().toISOString();
    this.db.run(
      `UPDATE alert_notification SET status = ?, attempts = ?, sent_at = ?, next_try_at = ? WHERE id = ?`,
      status, n.attempts + 1, status === 'sent' ? now : n.sent_at, null, n.id,
    );
    this.markDeliveryRow(n.id, 'teks', status, provider, providerMsgId, error);
  }
  /** Update baris log untuk pesan VOICE (pending → terkirim/gagal). */
  markVoiceDelivery(
    n: AlertNotificationRow,
    status: string,
    error: string | null,
    providerMsgId: string | null,
    provider = 'whatsapp',
  ): void {
    this.markDeliveryRow(n.id, 'voice', status, provider, providerMsgId, error);
  }
  failNotification(n: AlertNotificationRow, error: string, provider = 'whatsapp'): void {
    const backoffMin = Math.min(30, 2 ** n.attempts);
    const next = new Date(Date.now() + backoffMin * 60_000).toISOString();
    this.db.run(
      `UPDATE alert_notification SET status = 'queued', attempts = ?, next_try_at = ? WHERE id = ?`,
      n.attempts + 1, next, n.id,
    );
    this.markDeliveryRow(n.id, 'teks', 'failed', provider, null, error);
  }
  notificationsForEvent(eventId: string): AlertNotificationRow[] {
    return this.db.all<AlertNotificationRow>(
      `SELECT * FROM alert_notification WHERE event_id = ? ORDER BY created_at`, eventId,
    );
  }
  recentNotifications(limit = 50): AlertNotificationRow[] {
    return this.db.all<AlertNotificationRow>(
      `SELECT * FROM alert_notification ORDER BY created_at DESC LIMIT ?`, limit,
    );
  }
  deliveryLog(limit = 100): { id: string; notification_id: string; provider: string; provider_message_id: string | null; status: string; error: string | null; kind: string; at: string; resident_name: string | null; stage: string | null }[] {
    return this.db.all(
      `SELECT dl.*, r.name AS resident_name, an.stage
       FROM delivery_log dl
       LEFT JOIN alert_notification an ON an.id = dl.notification_id
       LEFT JOIN resident r ON r.id = an.resident_id
       ORDER BY dl.at DESC LIMIT ?`,
      limit,
    );
  }

  // --- my-location (nearest volcano) ---
  nearestWatchedVolcano(lat: number, lng: number): { row: VolcanoRow; distKm: number } | null {
    const rows = this.watchedVolcanoes();
    let best: { row: VolcanoRow; distKm: number } | null = null;
    for (const row of rows) {
      const distKm = haversineSimple(lat, lng, row.lat, row.lng);
      if (!best || distKm < best.distKm) best = { row, distKm };
    }
    return best;
  }

}

function haversineSimple(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371.0088;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}

function cryptoRandom(): string {
  return 'xxxxxxxxxxxx4xxx'.replace(/[x]/g, () => {
    const c = Math.floor(Math.random() * 16);
    return c.toString(16);
  });
}

/** Bind a raw value list for IN clauses. */
export function placeholders(n: number): string {
  return Array.from({ length: n }, () => '?').join(',');
}

export type { SqlValue };
