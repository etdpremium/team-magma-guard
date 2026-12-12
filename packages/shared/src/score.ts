/**
 * MAGMA-Guard — Indikator Eskalasi (Explainable Early-Warning Index).
 *
 * IMPORTANT: this is NOT an eruption prediction. It is a transparent,
 * rule-based synthesis of OFFICIAL PVMBG data (level, seismic trend, VONA,
 * press releases, visual reports). It may only raise a region to SIAGA
 * ("watch the web"), never trigger evacuation. Official levels always win.
 */

import type { IndexFactor } from './types.js';

export interface IndexInput {
  /** current official activity level 1..4 */
  level: number;
  /** today's explosion-type earthquake count vs 7-day average (1.0 = netral) */
  trendRatio: number; // e.g. 1.5 = 150% of weekly mean
  /** data mentah tren (untuk pembuktian ke juri) */
  trendData?: { todayCount: number; baseCount: number; days: number };
  /** aviation colour code */
  vonaColor: 'GREEN' | 'YELLOW' | 'ORANGE' | 'RED' | 'UNKNOWN';
  /** press release about this volcano in the last 7 days */
  pressRecent: boolean;
  /** unusual visual observation (smoke/ash visibly increasing) */
  visualAnomaly: boolean;
  /** cuplikan laporan visual MAGMA yang melandasi faktor visual */
  visualNote?: string;
}

export const INDEX_WEIGHTS = {
  level: 0.35,
  trend: 0.25,
  vona: 0.2,
  press: 0.1,
  visual: 0.1,
} as const;

const LEVEL_NORM: Record<number, number> = { 1: 0, 2: 0.25, 3: 0.6, 4: 1 };
const VONA_NORM: Record<string, number> = {
  GREEN: 0,
  YELLOW: 0.33,
  ORANGE: 0.66,
  RED: 1,
  // Tidak ada data VONA → tidak memberi kontribusi apa pun (tidak dikarang).
  UNKNOWN: 0,
};

export const INDEX_THRESHOLDS = {
  tenang: 35,
  waspada: 60,
} as const;

export function computeEscalationIndex(input: IndexInput): {
  score: number;
  factors: IndexFactor[];
} {
  const levelRaw = LEVEL_NORM[Math.min(4, Math.max(1, input.level))] ?? 0;
  const trendRaw = Math.min(2, Math.max(0, input.trendRatio)) / 2;
  const vonaRaw = VONA_NORM[input.vonaColor] ?? 0;
  const pressRaw = input.pressRecent ? 1 : 0;
  const visualRaw = input.visualAnomaly ? 1 : 0;

  const factors: IndexFactor[] = [
    { key: 'level', label: 'Tingkat Aktivitas resmi', weight: INDEX_WEIGHTS.level, raw: levelRaw, contribution: 0 },
    {
      key: 'trend',
      label: 'Tren gempa letusan/guguran (vs rata-rata 7 hari)',
      weight: INDEX_WEIGHTS.trend,
      raw: trendRaw,
      contribution: 0,
      detail: input.trendData
        ? input.trendData.days >= 2
          ? `${input.trendData.todayCount} kali hari ini vs rata-rata ${input.trendData.baseCount} kali (${input.trendData.days - 1} hari sebelumnya)`
          : `Hanya ${input.trendData.days} hari data VAR — dianggap netral (1,0)`
        : undefined,
    },
    { key: 'vona', label: 'VONA colour code', weight: INDEX_WEIGHTS.vona, raw: vonaRaw, contribution: 0 },
    { key: 'press', label: 'Rilis resmi < 7 hari', weight: INDEX_WEIGHTS.press, raw: pressRaw, contribution: 0 },
    {
      key: 'visual',
      label: 'Asap kawah tebal/berwarna (VAR)',
      weight: INDEX_WEIGHTS.visual,
      raw: visualRaw,
      contribution: 0,
      detail: input.visualNote,
    },
  ];
  for (const f of factors) f.contribution = f.raw * f.weight * 100;
  const score = Math.round(factors.reduce((s, f) => s + f.contribution, 0));
  return { score: Math.min(100, Math.max(0, score)), factors };
}

/** True when the index alone justifies an early SIAGA (watch) notification. */
export function indexTriggersEarlyWatch(input: IndexInput): boolean {
  return computeEscalationIndex(input).score > INDEX_THRESHOLDS.waspada;
}

export function indexLabel(score: number): 'Tenang' | 'Waspada' | 'Siaga Dini' {
  if (score > INDEX_THRESHOLDS.waspada) return 'Siaga Dini';
  if (score > INDEX_THRESHOLDS.tenang) return 'Waspada';
  return 'Tenang';
}
