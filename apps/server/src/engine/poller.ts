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
import { resolveRoot } from '../node-paths.js';

export class Poller {
  private source: LiveMagmaSource | ReplayMagmaSource;
  private engine: StateEngine;
  private timer: ReturnType<typeof setInterval> | null = null;
  private busy = false;

  constructor(
    private readonly cfg: AppConfig,
    private readonly repo: Repo,
    private readonly dispatcher: Dispatcher,
  ) {
    this.engine = new StateEngine(repo);
    this.source =
      cfg.dataSource === 'live'
        ? new LiveMagmaSource(cfg.magmaAppId, cfg.magmaSecretKey, repo.db)
        : new ReplayMagmaSource(
            repo.db,
            resolveRoot(cfg.snapshotDir.replace(/snapshots$/, 'magma-replay')),
          );
  }

  /** Start the interval loop (Node runtime). */
  start(): void {
    if (this.timer) return;
    const intervalMs = Math.max(60_000, cfgMsec(this.cfg));
    this.tick(); // immediate first run
    this.timer = setInterval(() => this.tick(), intervalMs);
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  private async tick(): Promise<void> {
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
    // Refresh the volcano roster from the status payload (keeps it in sync).
    const bundle: MagmaBundle = await this.source.fetch();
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

  /** Upsert watched volcanoes with fresh levels from the status payload. */
  private syncVolcanoTable(bundle: MagmaBundle): void {
    for (const v of VOLCANO_REGISTRY) {
      const bucket = bundle.status.latest.find((b) =>
        b.daftar_gunungapi.some((n) => n.toLowerCase() === v.name.toLowerCase()),
      );
      const statusCode = nameToCode(v.name);
      void statusCode;
      this.repo.upsertVolcano(
        {
          code: v.code,
          name: v.name,
          lat: v.lat,
          lng: v.lng,
          elevation_m: v.elevation,
          current_level: bucket?.level ?? 1,
          level_since: null,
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
