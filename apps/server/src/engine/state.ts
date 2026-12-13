/**
 * State engine — the rule core of MAGMA-Guard.
 *
 * FSM:  NORMAL  →  SIAGA  →  EVAKUASI  (with de-escalation back down).
 *
 * Design rules (R1..R7) — these are the answers we give the judges:
 *   R1 Idempotency     — every trigger carries an external_id; processed once.
 *   R2 Cooldown        — a volcano cannot re-fire the same stage within 30 min.
 *   R3 Official wins   — an official PVMBG level/VEN always overrides the index.
 *   R4 Index is early  — the composite index may ONLY raise to SIAGA, never EVAKUASI.
 *   R5 We do not predict— wording always reflects observed official data.
 *   R6 De-escalation   — when status drops, residents get an ALL_CLEAR message.
 *   R7 Order           — text first, voice note second (never voice alone).
 */

import type { Wind } from '@magma-guard/shared';
import { computeEscalationIndex } from '@magma-guard/shared';
import type { Repo, VolcanoRow } from '../db/repo.js';
import type { MagmaBundle } from '../magma/source.js';
import {
  explosionQuakeTrend,
  parseRecommendationRegex,
  parseVisualElevated,
  parseWindBearing,
  parseWindSpeed,
} from '../magma/parser.js';
import { nameToCode } from '../magma/source.js';
import type { MagmaVarReport } from '../magma/client.js';

const COOLDOWN_MS = 30 * 60_000;

export interface EngineDecision {
  volcanoCode: string;
  fromStage: string;
  toStage: string;
  reasonCode: 'R1' | 'R2' | 'R3' | 'R4' | 'R6' | 'NOOP';
  reason: string;
  eventKind: 'LEVEL_CHANGE' | 'VEN' | 'VONA_ADVISORY' | 'INDEX_THRESHOLD' | 'SIMULATION' | null;
  externalId: string | null;
  level: number;
  indexScore: number;
  indexFactors: ReturnType<typeof computeEscalationIndex>['factors'];
  wind: Wind | null;
  danger: { radiusKm: number | null; sectors: { dir: string; reachKm: number }[]; source: 'regex' | 'llm' | 'default'; updatedAt: string } | null;
  sourceExcerpt: string;
  shareUrl: string | null;
  notifyResidents: boolean;
  /** Tanggal level resmi berlaku, dari endpoint MAGMA statusDate. */
  levelSince: string | null;
}

export class StateEngine {
  constructor(private readonly repo: Repo) {}

  /**
   * Evaluate the latest MAGMA bundle for one watched volcano.
   * Pure decision-making — notification dispatch lives in the dispatcher.
   */
  evaluate(volcano: VolcanoRow, bundle: MagmaBundle): EngineDecision {
    const code = volcano.code;
    const prev = this.repo.state(code);
    const fromStage = prev?.stage ?? 'NORMAL';
    const lastFiredAt = prev ? Date.parse(prev.since) : 0;

    // ---- observed official data ----
    const statusBucket = bundle.status.latest.find((b) =>
      b.daftar_gunungapi.some((n) => n.toLowerCase() === volcano.name.toLowerCase()),
    );
    const statusDateItem = bundle.statusDate.latest
      .flatMap((b) => b.daftar_gunungapi)
      .find((it) => it.name.toLowerCase() === volcano.name.toLowerCase());
    const observedLevel = statusBucket?.level ?? volcano.current_level;
    const levelSince = statusDateItem?.date ?? volcano.level_since ?? null;

    const varReport = bundle.vars[code]?.data?.[0] ?? null;
    const ven = bundle.ven?.data?.code_ga === code ? bundle.ven.data : null;
    const vona = bundle.vona?.data?.code_id === code ? bundle.vona.data : null;

    // ---- Indikator Eskalasi inputs (semua dari teks MAGMA, tidak ada karangan) ----
    const varRows = bundle.vars[code]?.data ?? [];
    const trend = explosionQuakeTrend(varRows);
    const visualText = varReport?.laporan_terakhir?.visual?.deskripsi ?? null;
    const klimatText = varReport?.laporan_terakhir?.klimatologi?.deskripsi ?? null;
    const windBearing = parseWindBearing(klimatText);
    const wind: Wind | null = windBearing === null
      ? null
      : { bearingDeg: windBearing, speedKmh: parseWindSpeed(klimatText), source: 'var', updatedAt: new Date().toISOString() };

    const indexInput = {
      level: observedLevel,
      trendRatio: trend.ratio,
      trendData: { todayCount: trend.todayCount, baseCount: trend.baseCount, days: trend.days },
      vonaColor: (vona?.cu_code ?? 'UNKNOWN') as 'GREEN' | 'YELLOW' | 'ORANGE' | 'RED' | 'UNKNOWN',
      pressRecent: ven !== null,
      visualAnomaly: parseVisualElevated(visualText),
      visualNote: visualText ? (visualText.length > 96 ? visualText.slice(0, 96).trim() + '…' : visualText.trim()) : undefined,
    };
    const { score: indexScore, factors: indexFactors } = computeEscalationIndex(indexInput);

    const danger = varReport
      ? (() => {
          const p = parseRecommendationRegex(varReport.laporan_terakhir?.rekomendasi ?? null, observedLevel);
          return {
            radiusKm: p.radiusKm as number,
            sectors: p.sectors,
            source: p.source as 'regex' | 'llm' | 'default',
            updatedAt: new Date().toISOString(),
          };
        })()
      : null;

    const sourceExcerpt = ven?.deskripsi?.visual
      ?? varReport?.laporan_terakhir?.visual?.deskripsi
      ?? 'Tidak ada laporan visual terbaru.';
    const shareUrl = ven?.share?.url ?? varReport?.laporan_terakhir ? `https://magma.esdm.go.id/volcano/var/${code}` : null;

    // ---- decision ----
    const noop = (reason: string, reasonCode: EngineDecision['reasonCode']): EngineDecision => ({
      volcanoCode: code, fromStage, toStage: fromStage, reasonCode, reason,
      eventKind: null, externalId: null, level: observedLevel, indexScore, indexFactors,
      wind, danger, sourceExcerpt, shareUrl, notifyResidents: false, levelSince,
    });

    // Rule R3 + evacuation: a NEW Volcano Event Notice (eruption) → EVAKUASI.
    if (ven && !this.repo.eventExists(code, ven.id)) {
      return this.decide(code, fromStage, 'EVAKUASI', 'R3', 'VEN erupsi baru terverifikasi dari MAGMA', 'VEN', ven.id, {
        observedLevel, indexScore, indexFactors, wind, danger, sourceExcerpt, shareUrl, lastFiredAt, levelSince,
      });
    }
    // Official level IV → EVAKUASI.
    if (observedLevel >= 4 && fromStage !== 'EVAKUASI') {
      return this.decide(code, fromStage, 'EVAKUASI', 'R3', 'Status resmi naik ke Level IV (Awas)', 'LEVEL_CHANGE', `lvl-${code}-4`, {
        observedLevel, indexScore, indexFactors, wind, danger, sourceExcerpt, shareUrl, lastFiredAt, levelSince,
      });
    }
    // Official level III → SIAGA.
    if (observedLevel === 3) {
      if (fromStage === 'NORMAL') {
        return this.decide(code, fromStage, 'SIAGA', 'R3', 'Status resmi Level III (Siaga)', 'LEVEL_CHANGE', `lvl-${code}-3`, {
          observedLevel, indexScore, indexFactors, wind, danger, sourceExcerpt, shareUrl, lastFiredAt, levelSince,
        });
      }
      return noop(`Tetap ${fromStage}, level resmi tidak berubah`, 'NOOP');
    }
    // VONA RED/ORANGE advisory → at least SIAGA (R3).
    if (vona && (vona.cu_code === 'RED' || vona.cu_code === 'ORANGE')) {
      if (!this.repo.eventExists(code, `vona-${vona.uuid}`) && fromStage === 'NORMAL') {
        return this.decide(code, fromStage, 'SIAGA', 'R3', `VONA ${vona.cu_code}`, 'VONA_ADVISORY', `vona-${vona.uuid}`, {
          observedLevel, indexScore, indexFactors, wind, danger, sourceExcerpt, shareUrl, lastFiredAt, levelSince,
        });
      }
    }
    // Rule R4: index may only raise NORMAL → SIAGA early, never EVAKUASI.
    if (fromStage === 'NORMAL' && indexScore > 60) {
      return this.decide(code, fromStage, 'SIAGA', 'R4', `Indikator Eskalasi ${indexScore}/100 (> 60) — himbauan dini`, 'INDEX_THRESHOLD', `idx-${code}-${Math.floor(Date.now() / 3_600_000)}`, {
        observedLevel, indexScore, indexFactors, wind, danger, sourceExcerpt, shareUrl, lastFiredAt, levelSince,
      });
    }
    // Rule R6: de-escalation — official level fell below current stage.
    if (observedLevel <= 2 && fromStage !== 'NORMAL') {
      return this.decide(code, fromStage, 'NORMAL', 'R6', 'Status resmi turun —All Clear', 'LEVEL_CHANGE', `lvl-${code}-${observedLevel}-${Math.floor(Date.now() / 60_000)}`, {
        observedLevel, indexScore, indexFactors, wind, danger, sourceExcerpt, shareUrl, lastFiredAt, levelSince,
      });
    }

    return noop('Tidak ada pemicu', 'NOOP');
  }

  private decide(
    code: string,
    fromStage: string,
    toStage: string,
    reasonCode: EngineDecision['reasonCode'],
    reason: string,
    eventKind: EngineDecision['eventKind'],
    externalId: string,
    ctx: {
      observedLevel: number; indexScore: number; indexFactors: EngineDecision['indexFactors'];
      wind: Wind | null; danger: EngineDecision['danger']; sourceExcerpt: string;
      shareUrl: string | null; lastFiredAt: number; levelSince?: string | null;
    },
  ): EngineDecision {
    // Rule R2: cooldown between same-stage firings.
    if (fromStage === toStage && Date.now() - ctx.lastFiredAt < COOLDOWN_MS) {
      return {
        volcanoCode: code, fromStage, toStage, reasonCode: 'R2',
        reason: `Cooldown 30 menit (${reason})`, eventKind: null, externalId: null,
        level: ctx.observedLevel, indexScore: ctx.indexScore, indexFactors: ctx.indexFactors,
        wind: ctx.wind, danger: ctx.danger, sourceExcerpt: ctx.sourceExcerpt,
        shareUrl: ctx.shareUrl, notifyResidents: false, levelSince: ctx.levelSince ?? null,
      };
    }

    return {
      volcanoCode: code, fromStage, toStage, reasonCode, reason, eventKind, externalId,
      level: ctx.observedLevel, indexScore: ctx.indexScore, indexFactors: ctx.indexFactors,
      wind: ctx.wind, danger: ctx.danger, sourceExcerpt: ctx.sourceExcerpt,
      shareUrl: ctx.shareUrl, notifyResidents: true, levelSince: ctx.levelSince ?? null,
    };
  }

  /** Persist the new state of a volcano. */
  persistState(d: EngineDecision, previous?: { wind_json: string | null; danger_json: string | null }): void {
    this.repo.upsertState({
      volcano_code: d.volcanoCode,
      stage: d.toStage,
      since: new Date().toISOString(),
      wind_json: d.wind ? JSON.stringify(d.wind) : previous?.wind_json ?? null,
      danger_json: d.danger ? JSON.stringify(d.danger) : previous?.danger_json ?? null,
      last_index_score: d.indexScore,
      last_index_json: JSON.stringify({ score: d.indexScore, factors: d.indexFactors }),
    });
    // level_since pakai tanggal resmi dari MAGMA statusDate (d.levelSince), bukan
    // direset ke null — supaya label "Berlaku sejak" menampilkan data MAGMA.
    this.repo.setLevel(d.volcanoCode, d.level, d.levelSince ?? null);
  }
}
