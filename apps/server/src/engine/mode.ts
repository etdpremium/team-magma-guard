/**
 * Runtime mode — apakah command center sedang memakai data REALTIME dari
 * MAGMA API, atau menjalankan SKENARIO TES (simulasi).
 *
 * Kedua mode saling eksklusif:
 *  - mode 'realtime'  → poller live aktif, tombol tes skenario dikunci,
 *                       notifikasi otomatis mengikuti status resmi terkini.
 *  - mode 'simulasi'  → poller live dihentikan, admin bebas menjalankan
 *                       skenario (siaga / erupsi / aman) untuk demo.
 */

export type RuntimeMode = 'realtime' | 'simulasi';

import type { Repo } from '../db/repo.js';

interface ModeState {
  mode: RuntimeMode;
}

const state: ModeState = { mode: 'realtime' };

/** Pasang listener perubahan mode (mis. SSE broadcast). */
const listeners = new Set<(m: RuntimeMode) => void>();

export function getMode(): RuntimeMode {
  return state.mode;
}

/**
 * Reset stage engine ke level resmi terkini. Dipanggil saat kembali ke mode
 * realtime, Termasuk saat server boot (mode default = realtime), supaya sisa
 * skenario tes tidak meninggalkan EVAKUASI palsu setelah restart. (FSM sendiri
 * hanya menurunkan tahap saat Level ≤ 2, lihat rule R6.)
 */
export function resetStagesToOfficial(repo: Pick<Repo, 'allVolcanoes' | 'state' | 'upsertState'>): void {
  const nowIso = new Date().toISOString();
  for (const v of repo.allVolcanoes()) {
    const st = repo.state(v.code);
    const official = v.current_level >= 4 ? 'EVAKUASI' : v.current_level === 3 ? 'SIAGA' : 'NORMAL';
    if (st && st.stage !== official) {
      repo.upsertState({ ...st, stage: official, since: nowIso });
    }
  }
}

export function setMode(m: RuntimeMode): RuntimeMode {
  if (m !== 'realtime' && m !== 'simulasi') return state.mode;
  state.mode = m;
  for (const l of listeners) {
    try {
      l(m);
    } catch {
      /* listener tidak boleh mengganggu state */
    }
  }
  return state.mode;
}

export function onModeChange(l: (m: RuntimeMode) => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}
