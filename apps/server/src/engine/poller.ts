/**
 * Poller — the always-on loop that pulls MAGMA and drives the engine.
 * In Node it is a setInterval; on Cloudflare Workers it maps to a Cron Trigger
 * (see worker-entry.ts) calling pollOnce().
 */

import type { AppConfig } from '../env.js';
import type { Repo } from '../db/repo.js';
import { LiveMagmaSource, ReplayMagmaSource, nameToCode, VOLCANO_REGISTRY, type MagmaBundle } from '../magma/source.js';
import { parseLevel } from '../magma/client.js';
import { StateEngine } from './state.js';
import { Dispatcher } from './dispatcher.js';
import { SseBus } from './sse.js';
import { getMode, setMode } from './mode.js';
import { resolveRoot } from '../node-paths.js';

export class Poller {
  private source: LiveMagmaSource | ReplayMagmaSource;
  private fallback: ReplayMagmaSource | null = null;
  private engine: StateEngine;
  private timer: ReturnType<typeof setInterval> | null = null;
  private busy = false;
  /** False sampai siklus live pertama benar-benar berhasil. */
  liveOk = false;

  constructor(
    private readonly cfg: AppConfig,
    private readonly repo: Repo,
    private readonly dispatcher: Dispatcher,
  ) {
    this.engine = new StateEngine(repo);
    if (cfg.dataSource === 'live') {
      this.source = new LiveMagmaSource(cfg.magmaAppId, cfg.magmaSecretKey, repo.db);
      // Cadangan: bila kredensial kedaluwarsa/WAF memblok, jatuh ke snapshot tercatat.
      this.fallback = new ReplayMagmaSource(
        repo.db,
        resolveRoot(cfg.snapshotDir.replace(/snapshots$/, 'magma-replay')),
      );
    } else {
      this.source = new ReplayMagmaSource(
        repo.db,
        resolveRoot(cfg.snapshotDir.replace(/snapshots$/, 'magma-replay')),
      );
    }
  }

  /** Start the interval loop (Node runtime). */
  start(): void {
    if (this.timer) return;
    const intervalMs = Math.max(60_000, cfgMsec(this.cfg));
    this.tick(); // immediate first run
    this.timer = setInterval(() => this.tick(), intervalMs);
  }

  /**
   * Hentikan polling live (mode SKENARIO TES). engine_state tidak ditimpa,
   * sehingga hasil skenario demo stabil selama mode simulasi aktif.
   */
  stopLive(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  /** Lanjutkan polling live (mode REALTIME kembali diaktifkan admin). */
  resumeLive(): void {
    this.start();
  }

  /** Status sumber data untuk transparansi UI (Ketentuan Teknis §8). */
  sourceStatus(): { live: boolean; lastFetchedAt: string | null } {
    return { live: this.cfg.dataSource === 'live' && this.liveOk, lastFetchedAt: this.lastBundleAt };
  }
  private lastBundleAt: string | null = null;
  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  private async tick(): Promise<void> {
    // Mode SKENARIO TES: polling live dihentikan total (lihat stopLive()).
    if (getMode() === 'simulasi') return;
    if (this.busy) return;
    this.busy = true;
    try {
      await this.pollOnce();
    } catch (err) {
      console.error('[poller] cycle failed:', err instanceof Error ? err.stack : err);
    } finally {
      this.busy = false;
    }
  }

  /** One full poll cycle. Callable from Cron Trigger on Workers. */
  async pollOnce(): Promise<void> {
    // Jangan pernah menimpa engine_state saat admin sedang menjalankan skenario.
    if (getMode() === 'simulasi') return;
    // Refresh the volcano roster from the status payload (keeps it in sync).
    let bundle: MagmaBundle;
    try {
      bundle = await this.source.fetch();
      this.liveOk = this.cfg.dataSource === 'live';
    } catch (err) {
      if (this.fallback) {
        console.error('[poller] live gagal, jatuh ke snapshot tercatat:', err instanceof Error ? err.message : err);
        bundle = await this.fallback.fetch();
        this.liveOk = false;
      } else {
        throw err;
      }
    }
    bundle.live = this.cfg.dataSource === 'live' && this.liveOk;
    this.lastBundleAt = bundle.fetchedAt;
    this.syncVolcanoTable(bundle);

    for (const volcano of this.repo.watchedVolcanoes()) {
      const decision = this.engine.evaluate(volcano, bundle);
      if (decision.notifyResidents) {
        await this.dispatcher.dispatch(decision, volcano);
      }
      const prevState = this.repo.state(volcano.code);
      this.engine.persistState(decision, prevState ?? undefined);
    }
    await this.dispatcher.pump();
  }

  /** Upsert watched volcanoes with fresh levels AND coordinates from MAGMA. */
  private syncVolcanoTable(bundle: MagmaBundle): void {
    for (const v of VOLCANO_REGISTRY) {
      const bucket = bundle.status.latest.find((b) =>
        b.daftar_gunungapi.some((n) => n.toLowerCase() === v.name.toLowerCase()),
      );
      // "Berlaku sejak" resmi: tanggal dari endpoint statusDate MAGMA (bukan jam
      // sistem kami) — lihat juga StateEngine.evaluate yang memakai sumber sama.
      const statusDateItem = bundle.statusDate.latest
        .flatMap((b) => b.daftar_gunungapi)
        .find((it) => it.name.toLowerCase() === v.name.toLowerCase());
      // Koordinat & elevasi selalu di-refresh dari VAR terbaru (gunung_api)
      // — angka lama di registry hanya untuk bootstrap sebelum fetch pertama.
      const ga = bundle.vars[v.code]?.data?.[0]?.gunung_api;
      this.repo.upsertVolcano(
        {
          code: v.code,
          name: v.name,
          lat: ga?.koordinat?.latitude ?? v.lat,
          lng: ga?.koordinat?.longitude ?? v.lng,
          elevation_m: ga?.elevation ?? v.elevation,
          current_level: bucket?.level ?? 1,
          level_since: statusDateItem?.date ?? null,
        },
        v.code === 'SMR' || v.code === 'MER',
      );
    }
    SseBus.broadcast('admin', { type: 'poll', at: new Date().toISOString() });
  }
}

function cfgMsec(cfg: AppConfig): number {
  return Math.max(60, cfg.magmaPollIntervalSec) * 1000;
}
