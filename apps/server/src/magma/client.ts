/**
 * MAGMA API client (Badan Geologi / PVMBG — https://vsi.esdm.go.id).
 *
 * Endpoints verified live on 2026-12-11 against the official Postman collection.
 * The WAF in front of this host is aggressive: paths must match EXACTLY the
 * documented ones and polling must stay >= 60 s apart.
 */

import type { AppConfig } from '../env.js';

const BASE = 'https://vsi.esdm.go.id/data/api';

// ---------------- response shapes (from live captures) ----------------

export interface MagmaStatusBucket {
  level: number;
  status: string;
  jumlah: number;
  daftar_gunungapi: string[];
}
export interface MagmaStatusResponse {
  url?: string;
  latest: MagmaStatusBucket[];
}
export interface MagmaStatusDateItem {
  name: string;
  date: string;
}
export interface MagmaStatusDateResponse {
  latest: { level: number; status: string; jumlah: number; daftar_gunungapi: MagmaStatusDateItem[] }[];
}

export interface MagmaVen {
  id: string;
  code_ga: string;
  nama_gunung_api: string;
  latitude: number;
  longitude: number;
  elevation: number;
  local_date: string;
  local_time: string;
  local_datetime: string;
  iso_datetime: string;
  tingkat_aktivitas: string;
  rekomendasi: string;
  deskripsi: { visual: string; instrumental: string };
  pelapor: string;
  share: { url: string };
}
export interface MagmaVenResponse {
  success: boolean;
  data: MagmaVen;
}

export interface MagmaVona {
  uuid: string;
  noticenumber: string;
  issued: string;
  issued_utc: string;
  code_id: string;
  volcano: string;
  cu_code: 'GREEN' | 'YELLOW' | 'ORANGE' | 'RED';
  prev_code: 'GREEN' | 'YELLOW' | 'ORANGE' | 'RED';
  location: string;
  vas: string;
  vch_summit: number;
  vch_asl: number;
  description: string;
  share: { url: string; description: string };
}
export interface MagmaVonaResponse {
  success: boolean;
  data: MagmaVona;
}

export interface MagmaVarReport {
  gunung_api: {
    code: string;
    nama: string;
    deskripsi: string;
    status: number;
    koordinat: { latitude: number; longitude: number };
    elevation: number;
  };
  laporan_terakhir: {
    noticenumber: string;
    tanggal: string;
    dibuat_oleh: string;
    visual: { deskripsi: string; lainnya: string };
    klimatologi: { deskripsi: string };
    gempa: { deskripsi: string[] };
    rekomendasi: string;
  };
}
export interface MagmaVarResponse {
  data: MagmaVarReport[];
}

/** Penyimpanan token (persistensi opsional): token dipakai ulang sampai expiry. */
export interface MagmaTokenStore {
  load(): { token: string; expiresAt: number } | null;
  save(token: string, expiresAt: number): void;
}

// ---------------- client ----------------

export class MagmaClient {
  private token: string | null = null;
  private tokenExpiresAt = 0;
  private lastRequestAt = 0;
  private lastLoginAt = 0;
  /** Login diblok sampai waktu ini: batas 1 login/jam (§3) atau nilai header
   *  `Retry-After` dari response — mana yang lebih lama. */
  private blockedUntil = 0;
  private retryAfterAt = 0;
  /** Minimum spacing between upstream calls (Ketentuan Teknis §3.3: interval >= 3 detik). */
  private readonly minIntervalMs = 3200;

  constructor(
    private readonly cfg: Pick<AppConfig, 'magmaAppId' | 'magmaSecretKey'>,
    /** Penyimpanan token opsional (DB atau in-memory) agar token tetap dipakai
     *  sampai expiry meski proses restart. */
    private readonly store?: MagmaTokenStore,
  ) {
    const saved = store?.load();
    if (saved) {
      this.token = saved.token;
      this.tokenExpiresAt = saved.expiresAt;
      console.log(`[magma] token di-cache dipakai ulang (kedaluwarsa ${new Date(saved.expiresAt).toLocaleString('id-ID')})`);
    }
  }

  /** Login and cache the Bearer token until its stated expiry. */
  async login(): Promise<string> {
    // Hormati batas MAGMA §3: maksimal 1 percobaan login per jam, atau
    // header Retry-After bila server meminta menunggu lebih lama.
    const now = Date.now();
    if (now < this.blockedUntil) {
      const sisamenit = Math.ceil((this.blockedUntil - now) / 60_000);
      throw new Error(`MAGMA login diblok selama ${sisamenit} menit lagi (batas 1 login/jam + Retry-After)`);
    }
    this.lastLoginAt = now;
    const url = `${BASE}/login/stakeholder?app_id=${encodeURIComponent(
      this.cfg.magmaAppId,
    )}&secret_key=${encodeURIComponent(this.cfg.magmaSecretKey)}`;
    const res = await this.fetchJson<{ token?: string; expired_at?: string }>(url, {
      method: 'POST',
      auth: false,
    });
    if (!res.token) {
      this.blockedUntil = Math.max(now + 3_600_000, this.retryAfterAt);
      throw new Error('MAGMA login: no token in response');
    }
    this.token = res.token;
    this.tokenExpiresAt = res.expired_at ? Date.parse(res.expired_at) : Date.now() + 2 * 3600_000;
    this.store?.save(this.token, this.tokenExpiresAt);
    return this.token;
  }

  private async ensureToken(): Promise<string> {
    if (this.token && Date.now() < this.tokenExpiresAt - 60_000) return this.token;
    return this.login();
  }

  /** Baca header Retry-After (detik atau HTTP-date) → jadwal retry paling awal. */
  private applyRetryAfter(res: Response): void {
    const header = res.headers.get('retry-after');
    if (!header) return;
    let waitMs = 0;
    if (/^\d+$/.test(header.trim())) {
      waitMs = Number(header.trim()) * 1000;
    } else {
      const target = Date.parse(header);
      if (!Number.isNaN(target)) waitMs = target - Date.now();
    }
    if (waitMs > 0) this.retryAfterAt = Math.max(this.retryAfterAt, Date.now() + waitMs);
  }

  /** Throttle + single-flight helper for upstream GETs. */
  private async fetchJson<T>(
    url: string,
    opts: { method?: string; auth?: boolean } = {},
  ): Promise<T> {
    const wait = this.lastRequestAt + this.minIntervalMs - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    this.lastRequestAt = Date.now();

    const headers: Record<string, string> = {
      Accept: 'application/json',
      // WAF MAGMA menolak User-Agent default Node/undici ("aktivitas mencurigakan").
      // UA berbasis browser lolos; wajib pada setiap request.
      'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    };
    if (opts.auth !== false) {
      headers.Authorization = `Bearer ${await this.ensureToken()}`;
    }

    let lastErr: unknown;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const res = await fetch(url, { method: opts.method ?? 'GET', headers, signal: AbortSignal.timeout(30_000) });
        if (!res.ok) this.applyRetryAfter(res);
        if (res.status === 401 || res.status === 403) {
          // Login sendiri yang ditolak (WAF/kredensial) → gagal cepat, jangan re-login rekursif.
          if (opts.auth === false) {
            // Login ditolak: blok 1 jam, atau Retry-After bila lebih lama (permintaan panitia).
            this.blockedUntil = Math.max(Date.now() + 3_600_000, this.retryAfterAt);
            throw new Error(`MAGMA HTTP ${res.status} (permintaan ditolak)`);
          }
          this.token = null; // force re-login then retry
          if (attempt === 0) {
            await this.login();
            headers.Authorization = `Bearer ${this.token!}`;
            continue;
          }
        }
        if (!res.ok) throw new Error(`MAGMA HTTP ${res.status}`);
        return (await res.json()) as T;
      } catch (err) {
        lastErr = err;
        await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
      }
    }
    throw new Error(`MAGMA request failed: ${String(lastErr)}`);
  }

  /** Activity level roster: which volcanoes sit at which level right now. */
  async listStatus(): Promise<MagmaStatusResponse> {
    return this.fetchJson<MagmaStatusResponse>(`${BASE}/v2/volcano/list/status`);
  }

  /** Same roster, but each volcano carries the date its level was last set. */
  async listStatusDate(): Promise<MagmaStatusDateResponse> {
    return this.fetchJson<MagmaStatusDateResponse>(`${BASE}/v2/volcano/list/status-date`);
  }

  /** Latest Volcano Event Notice (eruption report) — the trigger for EVAKUASI. */
  async venLatest(): Promise<MagmaVenResponse> {
    return this.fetchJson<MagmaVenResponse>(`${BASE}/v2/volcano/ven/latest`);
  }

  /** Latest Volcano Observatory Notice for Aviation (colour code). */
  async vonaLatest(): Promise<MagmaVonaResponse> {
    return this.fetchJson<MagmaVonaResponse>(`${BASE}/v2/volcano/vona/latest`);
  }

  /** Volcano Activity Reports for one volcano (seismic counts, wind, recommendation). */
  async varByCode(code: string): Promise<MagmaVarResponse> {
    return this.fetchJson<MagmaVarResponse>(`${BASE}/v2/volcano/var/${encodeURIComponent(code)}`);
  }
}

/** Map a level string like "Level III (Siaga)" to the numeric level. */
export function parseLevel(s: string | undefined | null): number {
  if (!s) return 1;
  const m = /Level\s+(I{1,4}V?|IV|V?I{0,3})\b/i.exec(s) || /level\s+(\d)/i.exec(s);
  if (!m) return 1;
  const roman = m[1].toUpperCase();
  const map: Record<string, number> = { I: 1, II: 2, III: 3, IV: 4 };
  return map[roman] ?? 1;
}
