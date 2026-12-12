/**
 * Seed script — demo dataset.
 *
 * Residents are fictional but geographically plausible (villages on Semeru's
 * SE flank and Merapi's S flank). TEAs are the real gathering points used in
 * PVMBG practice. Volcano levels come from the official MAGMA roster.
 */

import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { loadConfig, nodeEnv } from '../env.js';
import { resolveRoot } from '../node-paths.js';
import { SqliteNodeDriver } from '../db/driver.js';
import { Repo } from '../db/repo.js';
import { fileURLToPath } from 'node:url';
import { dirname } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));

// Warga terdaftar untuk demo: persis 1 orang (data pendaftaran riil).
// Id & token tetap agar tautan /pantau?t=… stabil antar re-seed.
type ResidentSeed = [id: string, name: string, phone: string, lat: number, lng: number, voice: 'none' | 'jv' | 'su'];
const DEMO_RESIDENTS: ResidentSeed[] = [
  ['res-d516ba8d-7ba2-4523-88c1-d785287b7e11', 'muhammad wafiq zulfani naim', '62895404875251', -7.72048, 110.43814, 'jv'],
];

// Posko: (id, nama, lat, lng, kapasitas, penanggung jawab, nomor kontak dinas)
const SEMERU_TEAS: [string, string, number, number, number, string, string][] = [
  ['tea-smr-sumur', 'Balai Desa Sumber Wuluh', -8.0337, 112.9317, 2000, 'Hariyadi Kepala Desa Sumber Wuluh', '081246897811'],
  ['tea-smr-sidom', 'Lapangan Desa Sidomulyo', -8.0191, 112.9545, 1500, 'Sukarno Kepala Desa Sidomulyo', '081246897812'],
  ['tea-smr-jejer', 'Pendopo Desa Jejeran', -8.0791, 112.9121, 1200, 'Ngatiman Kepala Desa Jejeran', '081246897813'],
  ['tea-smr-amber', 'Gedung Desa Ambit', -8.0987, 112.8753, 800, 'Mariyem Kepala Desa Ambit', '081246897814'],
];

const MERAPI_TEAS: [string, string, number, number, number, string, string][] = [
  ['tea-mer-harjobin', 'Balerante (Klaten)', -7.6402, 110.4903, 3000, 'Suryanto Kepala Desa Balerante', '081244897801'],
  ['tea-mer-srumbung', 'Field Srumbung (Magelang)', -7.6022, 110.2876, 2500, 'Sudarwanto Kepala Desa Srumbung', '081244897802'],
  ['tea-mer-pakem', 'Pakem Binangun', -7.6684, 110.4176, 1800, 'Wahyudi Kepala Desa Pakem', '081244897803'],
  ['tea-mer-sleman', 'Sleman City Hall', -7.7167, 110.3548, 4000, 'BPBD Kabupaten Sleman Posko Pusat', '0274-8601234'],
];

function tokenFor(seed: string): string {
  // deterministic tokens keep the demo links stable across restarts
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  return seed.replace(/[^a-z0-9]/g, '').slice(0, 8).toLowerCase() + h.toString(16) + 'demo';
}

async function main(): Promise<void> {
  const cfg = loadConfig(nodeEnv);
  const db = new SqliteNodeDriver(resolveRoot(cfg.dbPath));
  await db.open();
  const repo = new Repo(db);
  repo.migrate(await readFile(path.join(__dirname, '..', 'db', 'schema.sql'), 'utf8'));

  // volcanoes (level from official MAGMA roster 2026-12-11)
  repo.upsertVolcano({ code: 'SMR', name: 'Semeru', lat: -8.108, lng: 112.92, elevation_m: 3676, current_level: 3, level_since: '2026-12-01' }, true);
  repo.upsertVolcano({ code: 'MER', name: 'Merapi', lat: -7.5421, lng: 110.4463, elevation_m: 2968, current_level: 3, level_since: '2026-12-04' }, true);
  repo.upsertVolcano({ code: 'AWU', name: 'Awu', lat: 3.687, lng: 125.448, elevation_m: 1320, current_level: 3, level_since: '2026-12-06' }, false);

  // TEAs
  for (const [id, name, lat, lng, cap, pic, picPhone] of SEMERU_TEAS) {
    repo.upsertTea({ id, name, volcano_code: 'SMR', lat, lng, capacity: cap, occupied: 0, pic, pic_phone: picPhone });
  }
  for (const [id, name, lat, lng, cap, pic, picPhone] of MERAPI_TEAS) {
    repo.upsertTea({ id, name, volcano_code: 'MER', lat, lng, capacity: cap, occupied: 0, pic, pic_phone: picPhone });
  }

  // residents — 1 warga terdaftar (data pendaftaran demo riil, Merapi, jv)
  for (const [id, name, phone, lat, lng, voice] of DEMO_RESIDENTS) {
    repo.upsertResident({
      id,
      name,
      phone,
      lat,
      lng,
      voice_language: voice,
      volcano_code: 'MER',
      token: 'bbb7eebd0eb74ad2813a1f44a76f35884401f3a4',
      consent_at: new Date().toISOString(),
    });
  }

  // readiness checklist defaults
  const checklistItems = [
    'KTP dan dokumen penting',
    'Masker N95',
    'Air minum 3 liter',
    'Senter + baterai',
    'Radio kecil',
  ];
  for (const [id] of DEMO_RESIDENTS) {
    checklistItems.forEach((item, i) => repo.setChecklist(id, item, i % 3 === 0));
  }

  console.log('✅ Seeded demo dataset:');
  console.log(`   3 volcanoes, ${SEMERU_TEAS.length + MERAPI_TEAS.length} TEAs, ${DEMO_RESIDENTS.length} residents`);
  console.log('   demo resident links:');
  for (const [, name, phone, , , voice] of DEMO_RESIDENTS) {
    console.log(`     ${name} (${phone}, ${voice}) -> /evakuasi/bbb7eebd0eb74ad2813a1f44a76f35884401f3a4`);
  }
  void tokenFor;
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
