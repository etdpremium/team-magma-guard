/**
 * Recommendation / wind / seismic parser.
 *
 * MAGMA publishes danger zones, wind direction and ash drift only as free-form
 * Indonesian prose (in `rekomendasi`, `klimatologi.deskripsi`, VONA `vas`).
 * This module turns that prose into structured numbers using three tiers:
 *   1. precise regex (fast, deterministic)
 *   2. Groq LLM extraction (handled by the caller via `llmExtract`)
 *   3. conservative default fallback
 *
 * It NEVER invents a bigger danger than the text supports: unknown → default.
 */

import { DEFAULT_RADIUS_BY_LEVEL, DIRECTION_TO_BEARING, type ParsedRecommendation } from '@magma-guard/shared';

const DIR_ALIASES: Record<string, string> = {
  utara: 'utara', u: 'utara',
  'timur laut': 'timur laut', tl: 'timur laut', timurlaut: 'timur laut',
  timur: 'timur', t: 'timur',
  tenggara: 'tenggara', tg: 'tenggara',
  selatan: 'selatan', s: 'selatan',
  'barat daya': 'barat daya', bd: 'barat daya', baratdaya: 'barat daya',
  barat: 'barat', b: 'barat',
  'barat laut': 'barat laut', bl: 'barat laut', baratlaut: 'barat laut',
};

/** Normalize a direction token to a canonical compass key. */
function normalizeDir(token: string): string | null {
  const t = token.toLowerCase().trim();
  if (DIR_ALIASES[t]) return DIR_ALIASES[t];
  // "tenggara – selatan" / "selatan-barat daya" → kata kompas pertama yang
  // cocok. Kata majemuk dicek lebih dulu agar tidak terpotong menjadi "barat".
  for (const key of ['timur laut', 'barat daya', 'barat laut', 'tenggara', 'utara', 'timur', 'selatan', 'barat']) {
    if (t.includes(key)) return key;
  }
  return null;
}

function dirToBearing(dir: string | null): number | null {
  if (!dir) return null;
  if (DIRECTION_TO_BEARING[dir] !== undefined) return DIRECTION_TO_BEARING[dir];
  return null;
}

/**
 * Extract ash/danger sector reach from a recommendation paragraph.
 * Matches PVMBG phrasings such as:
 *   "sektor tenggara ... sejauh 13 km dari puncak"
 *   "radius 5 Km dari kawah/puncak"
 *   "sejauh 13 km dari puncak (pusat erupsi)"
 */
export function parseRecommendationRegex(
  text: string | null | undefined,
  fallbackLevel = 3,
): ParsedRecommendation {
  const t = (text ?? '').toLowerCase();
  const sectors: { dir: string; reachKm: number }[] = [];
  const rivers: string[] = [];

  let radiusKm: number | null = null;
  const bump = (m: RegExpExecArray | null) => {
    if (!m) return;
    const n = Number(m[1].replace(/\./g, '').replace(',', '.'));
    if (Number.isFinite(n) && n > 0) {
      // Zona diambar pakai jangkauan terjauh yang disebut teks (konservatif,
      // 100% dari rekomendasi VAR — tidak ada angka tetap).
      radiusKm = radiusKm === null ? n : Math.max(radiusKm, n);
    }
  };

  // "radius 5 km" / "jarak 17 km" / "sejauh maksimal 7 km" — semua dari teks.
  const radiusGlobal = /(?:radius|jarak)\s+([\d.,]+)\s*(?:km|kilometer)/g;
  const sejauh = /sejauh\s+(?:maksimal\s+)?([\d.,]+)\s*(?:km|kilometer)/g;
  let kmMatch: RegExpExecArray | null;
  while ((kmMatch = radiusGlobal.exec(t)) !== null) bump(kmMatch);
  while ((kmMatch = sejauh.exec(t)) !== null) bump(kmMatch);

  // sector phrases: "sektor tenggara di sepanjang ..." / "sektor selatan-barat
  // daya meliputi ...". Hentian sebelum angka jarak agar match tidak gagal.
  const sectorRe = /sektor\s+([a-z\s\-]+?)(?:\s+meliputi|,|\.|\sdari|\ssepanjang|\sdi|seluas)/g;
  let sm: RegExpExecArray | null;
  while ((sm = sectorRe.exec(t)) !== null) {
    const dir = normalizeDir(sm[1]);
    if (!dir) continue;
    // look ahead in the same sentence for a km value — tanpa nilai, sektor
    // TIDAK dipakai (tidak ada jangkauan karangan).
    const rest = t.slice(sm.index, sm.index + 260);
    const kmMatch = /([\d.,]+)\s*(?:km|kilometer)/.exec(rest);
    const reach = kmMatch ? Number(kmMatch[1].replace(/\./g, '').replace(',', '.')) : null;
    if (reach !== null && Number.isFinite(reach) && reach > 0) sectors.push({ dir, reachKm: reach });
  }

  // rivers: "sepanjang Besuk Kobokan, Besuk Bang, ..." / "meliputi Sungai Boyong ..."
  const riverRe = /(?:sepanjang|meliputi)\s+([A-Z][A-Za-z\s,]+?)(?:\s+sejauh|\s+karena|\s+dapat|\.|,|$)/g;
  let rm: RegExpExecArray | null;
  if (text) {
    while ((rm = riverRe.exec(text)) !== null) {
      for (const part of rm[1].split(/,|dan/)) {
        const r = part.trim();
        if (r.length > 3 && !/^sektor|radius|jarak|km$/i.test(r)) rivers.push(r);
      }
    }
  }

  // Jika teks tidak menyebut jarak sama sekali → null. JANGAN karang radius
  // default; pemanggil bertanggung jawab menampilkan "tidak diketahui".
  return {
    radiusKm,
    sectors: dedupeSectors(sectors),
    rivers: [...new Set(rivers)].slice(0, 8),
    source: 'regex',
  };
}

function dedupeSectors(sectors: { dir: string; reachKm: number }[]) {
  const map = new Map<string, number>();
  for (const s of sectors) {
    map.set(s.dir, Math.max(map.get(s.dir) ?? 0, s.reachKm));
  }
  return [...map.entries()].map(([dir, reachKm]) => ({ dir, reachKm }));
}

/**
 * Parse wind prose from a VAR `klimatologi.deskripsi`, e.g.
 *   "Cuaca cerah hingga berawan, angin lemah ke arah tenggara dan barat daya."
 * @returns bearing the wind blows TOWARDS (ash travel direction) or null.
 */
export function parseWindBearing(text: string | null | undefined): number | null {
  if (!text) return null;
  const t = text.toLowerCase();
  const m = /(?:angin|arah angin|wind)[^.]*?ke\s+arah\s+([a-z\s]+?)(?:\s+dengan|,|\.|$)/.exec(t)
    ?? /(?:angin|arah angin)[^.]*?arah\s+([a-z\s]+?)(?:\s+dengan|,|\.|$)/.exec(t);
  if (!m) return null;
  const first = m[1].split(' dan ')[0].split(' ke ')[0].trim();
  const dir = normalizeDir(first);
  return dirToBearing(dir);
}

/**
 * Count explosion-type earthquakes from a VAR `gempa.deskripsi` list, e.g.
 *   "15 kali gempa Letusan/Erupsi dengan amplitudo ..."
 */
export function countExplosionQuakes(deskripsi: string[] | null | undefined): number {
  if (!deskripsi) return 0;
  let total = 0;
  for (const line of deskripsi) {
    const isExplosion = /(letusan|erupsi|awan panas|hembusan|guguran)/i.test(line);
    if (!isExplosion) continue;
    const m = /([\d.,]+)\s*kali/i.exec(line);
    if (m) total += Number(m[1].replace(/\./g, '').replace(',', '.'));
  }
  return total;
}

/**
 * Tren 7 hari asli dari riwayat VAR MAGMA: jumlah gempa tipe letusan/guguran
 * hari ini dibanding rata-rata hari-hari sebelumnya (entri distink per tanggal).
 * @returns ratio 1.0 = netral; todayCount/baseCount untuk pembuktian.
 */
export function explosionQuakeTrend(
  rows: { laporan_terakhir?: { tanggal?: string; gempa?: { deskripsi?: string[] } } }[],
): { ratio: number; todayCount: number; baseCount: number; days: number } {
  // rows terurut terbaru → lama; nilai pertahankan per tanggal adalah laporan
  // terakhir untuk hari itu.
  const byDate = new Map<string, number>();
  for (const r of rows) {
    const ll = r.laporan_terakhir;
    const d = ll?.tanggal;
    if (!d) continue;
    if (!byDate.has(d)) byDate.set(d, countExplosionQuakes(ll?.gempa?.deskripsi ?? null));
  }
  const dates = [...byDate.keys()].sort().slice(-7); // 7 hari terakhir
  if (dates.length < 2) {
    return { ratio: 1, todayCount: dates.length ? byDate.get(dates[0]) ?? 0 : 0, baseCount: 0, days: dates.length };
  }
  const today = byDate.get(dates[dates.length - 1]) ?? 0;
  const prev = dates.slice(0, -1).map((d) => byDate.get(d) ?? 0);
  const baseMean = prev.reduce((a, b) => a + b, 0) / prev.length;
  const ratio = baseMean > 0 ? today / baseMean : today > 0 ? 2 : 1;
  return {
    ratio: Math.min(2, Math.max(0, ratio)),
    todayCount: today,
    baseCount: Math.round(baseMean * 10) / 10,
    days: dates.length,
  };
}

/**
 * Faktor visual jujur dari teks VAR: baru diangkat bila halo asap kawah
 * disebut tebal atau berwarna abu/coklat/hitam, atau ada awan panas.
 * "asap putih tipis/sedang" (normal) TIDAK diangkat.
 */
export function parseVisualElevated(text: string | null | undefined): boolean {
  if (!text) return false;
  if (/awan\s*panas/i.test(text)) return true;
  const m = /asap[\s\S]{0,120}/i.exec(text);
  if (!m) return false;
  return /tebal|coklat|abu|hitam|kelabu|maroon/i.test(m[0]);
}

/** Kecepatan angin dari teks klimatologi VAR; null bila tidak dilaporkan. */
export function parseWindSpeed(text: string | null | undefined): number | null {
  if (!text) return null;
  const m = /([\d.,]+)\s*(?:km\/jam|km\/h)\b/i.exec(text);
  if (m) return Number(m[1].replace(/\./g, '').replace(',', '.'));
  if (/angin\s+(?:tenang|lemas|lemah)/i.test(text)) return 0;
  return null;
}

/** VONA colour code → normalized 0..1 contribution for the index. */
export function vonaToBearingFromVas(vas: string | null): number | null {
  if (!vas) return null;
  const m = /to\s+([A-Za-z\s]+?)(?:\s+(?:km|at|\.|,|$))/i.exec(vas);
  if (!m) return null;
  const dir = normalizeDir(m[1]);
  return dirToBearing(dir);
}

/** Merge a regex parse with an LLM parse; the LLM wins only when it is plausible. */
export function mergeParsed(
  regexParsed: ParsedRecommendation,
  llmParsed: ParsedRecommendation | null,
): ParsedRecommendation {
  if (!llmParsed) return regexParsed;
  // Plausibility guard: LLM radius must be positive and <= 30 km.
  const radiusOk = llmParsed.radiusKm !== null && llmParsed.radiusKm > 0 && llmParsed.radiusKm <= 30;
  return {
    radiusKm: radiusOk ? llmParsed.radiusKm : regexParsed.radiusKm,
    sectors: llmParsed.sectors.length > 0 ? llmParsed.sectors : regexParsed.sectors,
    rivers: llmParsed.rivers.length > 0 ? llmParsed.rivers : regexParsed.rivers,
    source: radiusOk || llmParsed.sectors.length ? 'llm' : regexParsed.source,
  };
}

/** Prompt for the Groq extraction tier. */
export function buildExtractionPrompt(recommendation: string, klimatologi: string): string {
  return `Anda adalah extractor presisi. Dari teks laporan resmi PVMBG di bawah ini, keluarkan JSON saja tanpa penjelasan.

Teks REKOMENDASI:
${recommendation}

Teks KLIMATOLOGI:
${klimatologi}

Format output JSON:
{"radiusKm": number|null, "sectors":[{"dir":"tenggara","reachKm":number}], "rivers":["..."]}

Aturan: "dir" hanya dari: utara, timur laut, timur, tenggara, selatan, barat daya, barat, barat laut. radiusKm adalah radius larangan dalam km. Hanya isi dari teks; jika tidak ada gunakan null/[];`; }
