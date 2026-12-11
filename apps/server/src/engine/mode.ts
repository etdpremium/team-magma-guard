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

interface ModeState {
  mode: RuntimeMode;
}

const state: ModeState = { mode: 'realtime' };

/** Pasang listener perubahan mode (mis. SSE broadcast). */
const listeners = new Set<(m: RuntimeMode) => void>();

export function getMode(): RuntimeMode {
  return state.mode;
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
