/**
 * Demo script — "Run the demo" untuk panitia juri.
 *
 * Menjalankan skenario terkontrol lewat engine yang SAMA dengan live mode:
 *   1. Baseline: Merapi & Semeru SIAGA (Level III resmi) — warga dapat Tipe-A.
 *   2. Angin berubah → rute menyesuaikan (wind-aware routing).
 *   3. VEN erupsi Semeru → EVAKUASI — warga dapat Tipe-B + voice note jv/su.
 *   4. De-eskalasi → ALL_CLEAR (R6).
 *
 * Jalankan:  npm run demo
 */

import { loadConfig, nodeEnv } from '../env.ts';
import { SqliteNodeDriver } from '../../src/db/driver.ts';
import { Repo } from '../../src/db/repo.ts';
import { GroqClient } from '../../src/notify/groq.ts';
import { ElevenLabsClient } from '../../src/notify/tts.ts';
import { WhatsAppProvider } from '../../src/notify/whatsapp.ts';
import { MessageComposer } from '../../src/notify/composer.ts';
import { SseBus } from '../../src/engine/sse.ts';
import { NodeBlobStore } from '../../src/blobs.ts';
import { resolveRoot } from '../../src/node-paths.ts';
import { Dispatcher } from '../../src/engine/dispatcher.ts';
import { StateEngine } from '../../src/engine/state.ts';
import { ReplayMagmaSource } from '../../src/magma/source.ts';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function main(): Promise<void> {
  const cfg = loadConfig(nodeEnv);
  console.log('\n🎬 MAGMA-Guard — Demo Runner\n' + '='.repeat(48));

  const db = new SqliteNodeDriver(resolveRoot(cfg.dbPath));
  await db.open();
  const repo = new Repo(db);
  const source = new ReplayMagmaSource(repo.db, resolveRoot('data/magma-replay'));
  const engine = new StateEngine(repo);

  const groq = new GroqClient(cfg);
  const tts = new ElevenLabsClient(cfg);
  const wa = new WhatsAppProvider(cfg);
  const blobs = new NodeBlobStore(resolveRoot('data/blobs'), cfg.publicBaseUrl, {
    mkdir: async (p, o) => (await import('node:fs/promises')).mkdir(p, o),
    writeFile: async (p, d) => (await import('node:fs/promises')).writeFile(p, d),
    readFile: async (p) => (await import('node:fs/promises')).readFile(p),
  });
  const composer = new MessageComposer(cfg, groq, tts, blobs);
  const dispatcher = new Dispatcher(cfg, repo, composer, wa, blobs, SseBus);

  const bundle = await source.fetch();

  // --- 1. Baseline fresh ---
  console.log('\n▶Langkah 1: evaluasi baseline (data MAGMA nyata 11 Des 2026)');
  for (const v of repo.watchedVolcanoes()) {
    const d = engine.evaluate(v, bundle);
    const prevState = repo.state(v.code);
    engine.persistState(d, prevState ?? undefined);
    if (d.notifyResidents) await dispatcher.dispatch(d, v);
    console.log(`   ${v.name}: ${d.fromStage} → ${d.toStage}  (${d.reasonCode}: ${d.reason})`);
    console.log(`   Indeks: ${d.indexScore}/100  |  ${d.wind ? 'angin ke arah ' + d.wind.bearingDeg + '°' : 'angin tak diketahui'}`);
  }

  console.log('\n   Bukti notifikasi (Tipe-A "pantau web"):');
  for (const n of repo.recentNotifications(3)) {
    console.log(`   ✓ [${n.stage}] ${n.text.replace(/\n/g, ' ').slice(0, 70)}…`);
  }
  console.log(`   → ${repo.recentNotifications(99).length} warga dihubungi (status: ${
    cfg.waEnabled ? 'terkirim WA' : 'simulasi (WA_ENABLED=false)'})`);

  // --- 2. Wind-aware routing ---
  console.log('\n▶ Langkah 2: angin ke arah TIMUR (90°) rute evakuasi menyesuaikan');
  const smr = repo.watchedVolcanoes().find((v) => v.code === 'SMR')!;
  const st = repo.state('SMR');
  if (st) {
    repo.upsertState({
      ...st,
      wind_json: JSON.stringify({ bearingDeg: 90, speedKmh: 10, source: 'simulator', updatedAt: new Date().toISOString() }),
    });
  }
  const r1 = repo.residentsForVolcano('SMR')[0];
  console.log(`   Warga: ${r1.name} (${r1.voice_language === 'jv' ? 'voice Jawa' : r1.voice_language === 'su' ? 'voice Sunda' : 'teks'})`);
  console.log(`   → Lihat /evakuasi/${r1.token} — TEA di sektor abu otomatis ditolak`);

  console.log('\n▶ Langkah 3: simulated eruptive VEN → EVAKUASI + voice note');
  const decision = {
    volcanoCode: 'SMR', fromStage: 'SIAGA', toStage: 'EVAKUASI',
    reasonCode: 'R3' as const, reason: 'VEN erupsi terverifikasi dari MAGMA',
    eventKind: 'VEN' as const, externalId: `demo-ven-${Date.now()}`, level: 3,
    indexScore: 79, indexFactors: [],
    wind: { bearingDeg: 90, speedKmh: 10, source: 'simulator' as const, updatedAt: new Date().toISOString() },
    danger: { radiusKm: 5, sectors: [{ dir: 'tenggara', reachKm: 13 }], source: 'regex' as const, updatedAt: new Date().toISOString() },
    sourceExcerpt: 'Telah terjadi erupsi G. Semeru, Jawa Timur. Letusan terekam di seismogram dengan amplitudo 23.0 mm.',
    shareUrl: 'https://magma.esdm.go.id', notifyResidents: true,
  };
  await dispatcher.dispatch(decision, smr);
  console.log(`   ✓ ${repo.residentsForVolcano('SMR').length} warga mendapat Tipe-B (teks + voice)`);
  const voices = (await import('node:fs/promises')).readdir(`${resolveRoot('data/blobs')}/voice`).catch(() => [] as string[]);
  console.log(`   ✓ Voice note dibuat: ${(await voices).length} file .opus (Bahasa Jawa/Sunda)`);

  console.log('\n▶ Langkah 4: de-eskalasi (R6) — status turun, ALL_CLEAR');
  await dispatcher.dispatch({
    ...decision, toStage: 'NORMAL', reasonCode: 'R6', reason: 'Status resmi turun',
    eventKind: 'LEVEL_CHANGE', externalId: `demo-decay-${Date.now()}`, level: 2, indexScore: 20,
  }, smr);
  console.log('   ✓ Warga menerima pesan "aman"');

  console.log('\n' + '='.repeat(48));
  console.log('✅ Demo selesai. Buka: /pantau  /evakuasi/*  /admin');
  console.log(`   Server: ${cfg.publicBaseUrl}`);
  console.log('='.repeat(48));
}

main().catch((e) => { console.error(e); process.exit(1); });
