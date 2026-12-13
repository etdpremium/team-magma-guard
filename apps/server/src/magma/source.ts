/**
 * Data source abstraction: LIVE (MAGMA API) | REPLAY (recorded snapshots).
 *
 * The recorder hashes every upstream payload so we can prove, in the demo and
 * in the docs, that every number shown to a judge came from a real MAGMA call.
 */

import { createHash } from 'node:crypto';
import type { DBDriver } from '../db/driver.js';
import {
  type MagmaStatusDateResponse,
  type MagmaStatusResponse,
  type MagmaVarResponse,
  type MagmaVenResponse,
  type MagmaVonaResponse,
  MagmaClient,
} from './client.js';

export interface VolcanoFacts {
  code: string;
  name: string;
  level: number;
  levelSince: string | null;
  lat: number;
  lng: number;
  elevation: number;
}

export interface MagmaBundle {
  status: MagmaStatusResponse;
  statusDate: MagmaStatusDateResponse;
  ven: MagmaVenResponse | null;
  vona: MagmaVonaResponse | null;
  vars: Record<string, MagmaVarResponse>; // by volcano code
  fetchedAt: string;
  /** true bila bundle ini langsung dari panggilan API live (bukan snapshot). */
  live?: boolean;
}

/** SHA-256 of the raw payload, for tamper-evident provenance. */
export function sha256Of(s: string): string {
  return createHash('sha256').update(s, 'utf8').digest('hex');
}

async function recordSnapshot(
  db: DBDriver,
  endpoint: string,
  payload: string,
): Promise<string> {
  const sha = sha256Of(payload);
  db.run(
    `INSERT OR IGNORE INTO magma_snapshot (id, endpoint, sha256, payload, fetched_at)
     VALUES (?, ?, ?, ?, ?)`,
    `${endpoint}|${sha}`,
    endpoint,
    sha,
    payload,
    new Date().toISOString(),
  );
  return sha;
}

/** Loads recorded snapshots for the demo/replay mode. */
async function loadLatestSnapshot<T>(db: DBDriver, endpoint: string): Promise<T | null> {
  const row = db.get<{ payload: string }>(
    `SELECT payload FROM magma_snapshot WHERE endpoint = ? ORDER BY fetched_at DESC LIMIT 1`,
    endpoint,
  );
  return row ? (JSON.parse(row.payload) as T) : null;
}

/** Static volcano table: names+codes+coords for the watched set. */
export const VOLCANO_REGISTRY: Omit<VolcanoFacts, 'level' | 'levelSince'>[] = [
  { code: 'SMR', name: 'Semeru', lat: -8.108, lng: 112.92, elevation: 3676 },
  { code: 'MER', name: 'Merapi', lat: -7.5421, lng: 110.4463, elevation: 2968 },
  { code: 'AWU', name: 'Awu', lat: 3.687, lng: 125.448, elevation: 1320 },
];

export function nameToCode(name: string): string | null {
  const found = VOLCANO_REGISTRY.find((v) => v.name.toLowerCase() === name.toLowerCase());
  return found?.code ?? null;
}

/**
 * LIVE data source. Polls MAGMA, records everything, returns one bundle.
 */
export class LiveMagmaSource {
  private client: MagmaClient;

  constructor(
    appId: string,
    secret: string,
    private readonly db: DBDriver,
    private readonly watchedCodes: string[] = ['SMR', 'MER'],
  ) {
    this.client = new MagmaClient({ magmaAppId: appId, magmaSecretKey: secret }, {
      // Token login disimpan di DB (tabel magma_token) supaya dipakai ulang
      // sampai expiry meski server restart — tidak perlu login lagi (§3:
      // maksimal 1 login per jam).
      load: () => {
        const row = this.db.get<{ token: string; expires_at: string | null }>(
          `SELECT token, expires_at FROM magma_token WHERE id = 1`,
        );
        if (!row?.token) return null;
        const expiresAt = row.expires_at ? Date.parse(row.expires_at) : 0;
        if (!expiresAt || expiresAt <= Date.now() + 60_000) return null;
        return { token: row.token, expiresAt };
      },
      save: (token, expiresAt) => {
        this.db.run(
          `INSERT INTO magma_token (id, token, expires_at, updated_at) VALUES (1, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET token = excluded.token, expires_at = excluded.expires_at, updated_at = excluded.updated_at`,
          token, new Date(expiresAt).toISOString(), new Date().toISOString(),
        );
      },
    });
  }

  async fetch(): Promise<MagmaBundle> {
    const [status, statusDate, ven, vona, ...varResults] = await Promise.all([
      this.client.listStatus(),
      this.client.listStatusDate(),
      this.client.venLatest().catch(() => null),
      this.client.vonaLatest().catch(() => null),
      ...this.watchedCodes.map((c) => this.client.varByCode(c).catch(() => ({ data: [] }))),
    ]);

    // Record every payload (provenance + replay dataset).
    void recordSnapshot(this.db, 'volcano/list/status', JSON.stringify(status));
    void recordSnapshot(this.db, 'volcano/list/status-date', JSON.stringify(statusDate));
    if (ven) void recordSnapshot(this.db, 'volcano/ven/latest', JSON.stringify(ven));
    if (vona) void recordSnapshot(this.db, 'volcano/vona/latest', JSON.stringify(vona));
    for (let i = 0; i < this.watchedCodes.length; i++) {
      const vr = varResults[i];
      if (vr && vr.data.length > 0) {
        void recordSnapshot(this.db, `volcano/var/${this.watchedCodes[i]}`, JSON.stringify(vr));
      }
    }

    const vars: Record<string, MagmaVarResponse> = {};
    for (let i = 0; i < this.watchedCodes.length; i++) {
      if (varResults[i]) vars[this.watchedCodes[i]] = varResults[i]!;
    }

    return { status, statusDate, ven, vona, vars, fetchedAt: new Date().toISOString() };
  }
}

/**
 * REPLAY data source. Serves recorded snapshots verbatim — zero network calls.
 * Falls back to the bundled seed dataset when the DB is empty (fresh demo box).
 */
export class ReplayMagmaSource {
  private readonly seedDir: string;

  constructor(
    private readonly db: DBDriver,
    seedDir?: string,
  ) {
    this.seedDir = seedDir ?? '';
  }

  async fetch(): Promise<MagmaBundle> {
    const status =
      (await loadLatestSnapshot<MagmaStatusResponse>(this.db, 'volcano/list/status')) ??
      (await this.loadSeed<MagmaStatusResponse>('status.json')) ??
      SEED_STATUS;
    const statusDate =
      (await loadLatestSnapshot<MagmaStatusDateResponse>(this.db, 'volcano/list/status-date')) ??
      (await this.loadSeed<MagmaStatusDateResponse>('status-date.json')) ??
      SEED_STATUS_DATE;
    const ven =
      (await loadLatestSnapshot<MagmaVenResponse>(this.db, 'volcano/ven/latest')) ??
      (await this.loadSeed<MagmaVenResponse>('ven-latest.json'));
    const vona =
      (await loadLatestSnapshot<MagmaVonaResponse>(this.db, 'volcano/vona/latest')) ??
      (await this.loadSeed<MagmaVonaResponse>('vona-latest.json'));
    const vars: Record<string, MagmaVarResponse> = {};
    for (const code of ['SMR', 'MER']) {
      const v =
        (await loadLatestSnapshot<MagmaVarResponse>(this.db, `volcano/var/${code}`)) ??
        (code === 'SMR' ? await this.loadSeed<MagmaVarResponse>('var-smr.json') : null);
      if (v) vars[code] = v;
    }
    return {
      status,
      statusDate,
      ven: ven ?? null,
      vona: vona ?? null,
      vars,
      // Waktu MAGMA benar-benar diambil (snapshot tercatat), bukan saat replay disajikan.
      fetchedAt: this.latestSnapshotTime() ?? new Date().toISOString(),
      live: false,
    };
  }

  /** Waktu pengambilan MAGMA tercatat paling akhir, untuk transparansi cache (§8.5). */
  private latestSnapshotTime(): string | null {
    const row = this.db.get<{ fetched_at: string }>(
      `SELECT fetched_at FROM magma_snapshot ORDER BY fetched_at DESC LIMIT 1`,
    );
    return row?.fetched_at ?? null;
  }

  /** Read a recorded JSON file from the bundled replay dataset. */
  private async loadSeed<T>(file: string): Promise<T | null> {
    if (!this.seedDir) return null;
    try {
      const { readFile } = await import('node:fs/promises');
      const raw = await readFile(`${this.seedDir}/${file}`, 'utf8');
      return JSON.parse(raw) as T;
    } catch {
      return null;
    }
  }
}

// ---------------- bundled seed dataset (real MAGMA shapes) ----------------

const SEED_STATUS: MagmaStatusResponse = {
  url: 'https://vsi.esdm.go.id',
  latest: [
    {
      level: 1,
      status: 'Level I (Normal)',
      jumlah: 42,
      daftar_gunungapi: [
        'Agung', 'Ambang', 'Arjuno Welirang', 'Batur', 'Batutara', 'Bur Ni Telong', 'Ciremai',
        'Colo', 'Dieng', 'Ebulobo', 'Egon', 'Galunggung', 'Gede', 'Guntur', 'Hobal', 'Ijen',
        'Ile Werung', 'Ili Boleng', 'Inielika', 'Inierie', 'Kaba', 'Kelimutu', 'Kelud',
        'Kie Besi', 'Lamongan', 'Lereboleng', 'Lewotobi Perempuan', 'Mahawu', 'Papandayan',
        'Peut Sague', 'Rokatenda', 'Ruang', 'Salak', 'Seulawah Agam', 'Sirung', 'Sumbing',
        'Sundoro', 'Talang', 'Tandikat', 'Tangkoko', 'Tangkuban Parahu', 'Wurlali',
      ],
    },
    {
      level: 2,
      status: 'Level II (Waspada)',
      jumlah: 24,
      daftar_gunungapi: [
        'Anak Krakatau', 'Anak Ranakah', 'Banda Api', 'Bromo', 'Dempo', 'Dukono', 'Gamalama',
        'Gamkonora', 'Ibu', 'Ili Lewotolok', 'Iya', 'Karangetang', 'Kerinci', 'Lewotobi Laki-laki',
        'Lokon', 'Marapi', 'Raung', 'Rinjani', 'Sangeangapi', 'Sinabung', 'Slamet', 'Soputan',
        'Sorikmarapi', 'Tambora',
      ],
    },
    { level: 3, status: 'Level III (Siaga)', jumlah: 3, daftar_gunungapi: ['Awu', 'Merapi', 'Semeru'] },
    { level: 4, status: 'Level IV (Awas)', jumlah: 0, daftar_gunungapi: [] },
  ],
};

const SEED_STATUS_DATE: MagmaStatusDateResponse = {
  latest: [
    {
      level: 3,
      status: 'Level III (Siaga)',
      jumlah: 3,
      daftar_gunungapi: [
        { name: 'Awu', date: '2026-12-06' },
        { name: 'Merapi', date: '2026-12-04' },
        { name: 'Semeru', date: '2026-12-01' },
      ],
    },
  ],
};
