/**
 * HTTP app — single Hono tree shared by the Node server and the Worker entry.
 * All routes are declared here; platform glue lives in index.ts / worker-entry.ts.
 */

import { Hono, type Context } from 'hono';
import { cors } from 'hono/cors';
import { z, ZodError } from 'zod';
import { existsSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import type { AppConfig } from '../env.js';
import type { Repo } from '../db/repo.js';
import type { Poller } from '../engine/poller.js';
import type { Dispatcher } from '../engine/dispatcher.js';
import { SseBus } from '../engine/sse.js';
import { resolveRoot } from '../node-paths.js';
import { registerSchema, simulateSchema, adminResidentSchema, adminResidentUpdateSchema, adminTeaSchema, adminTeaUpdateSchema } from '@magma-guard/shared';
import { RoutingEngine } from '../routing/engine.js';
import { fetchOsrmRoute } from '../routing/osrm.js';
import { computeEscalationIndex } from '@magma-guard/shared';
import { LEVEL_NAMES } from '@magma-guard/shared';
import { haversineKm } from '@magma-guard/shared';
import { dangerFromParsed } from '../routing/engine.js';
import { getMode, setMode, resetStagesToOfficial } from '../engine/mode.js';

export interface AppContext {
  cfg: AppConfig;
  repo: Repo;
  poller: Poller;
  dispatcher: Dispatcher;
}

export function buildApp(ctx: AppContext): Hono {
  const app = new Hono();
  const { cfg, repo, poller } = ctx;

  app.use('*', cors({ origin: cfg.corsOrigin }));

  // ---------- health ----------
  app.get('/api/health', (c) =>
    c.json({ ok: true, service: 'magma-guard', at: new Date().toISOString(), dataSource: cfg.dataSource }),
  );

  // ---------- registration (/daftar) ----------
  app.post('/api/daftar', async (c) => {
    try {
      const input = registerSchema.parse(await c.req.json());
      const nearest = repo.nearestWatchedVolcano(input.lat, input.lng);
      const token = randomToken();
      const id = `res-${crypto.randomUUID()}`;
      repo.upsertResident({
        id,
        name: input.name,
        phone: input.phone,
        lat: input.lat,
        lng: input.lng,
        voice_language: input.voiceLanguage,
        volcano_code: nearest?.row.code ?? null,
        token,
        consent_at: new Date().toISOString(),
      });
      return c.json({ ok: true, token, volcano: nearest?.row.name ?? null, distKm: nearest?.distKm ?? null });
    } catch (err) {
      return zErrorResponse(c, err);
    }
  });

  // ---------- warga login by WhatsApp number (/masuk) ----------
  app.post('/api/masuk', async (c) => {
    try {
      const body = (await c.req.json().catch(() => ({}))) as { phone?: string };
      const phone = String(body.phone ?? '').replace(/[^0-9]/g, '');
      if (!/^6[0-9]{8,15}$/.test(phone)) {
        return c.json({ error: 'Nomor tidak valid. Format: 62xxxxxxxxxxx.' }, 400);
      }
      const r = repo.residentByPhone(phone);
      if (!r) return c.json({ error: 'Nomor Anda belum terdaftar. Silakan daftar terlebih dahulu.' }, 404);
      return c.json({ ok: true, token: r.token, name: r.name });
    } catch (err) {
      return zErrorResponse(c, err);
    }
  });

  app.get('/api/resident/:token', (c) => {
    const r = repo.residentByToken(c.req.param('token'));
    if (!r) return c.json({ error: 'Token tidak ditemukan' }, 404);
    const v = r.volcano_code ? repo.allVolcanoes().find((x) => x.code === r.volcano_code) : null;
    return c.json({ resident: r, volcano: v ?? null });
  });

  // ---------- /pantau (SIAGA heart) ----------
  app.get('/api/pantau', async (c) => {
    const token = c.req.query('t');
    const resident = token ? repo.residentByToken(token) : null;
    const volcanoes = repo.watchedVolcanoes();
    const view = volcanoes.map((v) => {
      const st = repo.state(v.code);
      const indexJson = st?.last_index_json ? JSON.parse(st.last_index_json) : null;
      return {
        code: v.code,
        name: v.name,
        lat: v.lat,
        lng: v.lng,
        level: v.current_level,
        levelLabel: LEVEL_NAMES[v.current_level as 1 | 2 | 3 | 4] ?? `Level ${v.current_level}`,
        levelSince: v.level_since,
        stage: st?.stage ?? 'NORMAL',
        since: st?.since ?? null,
        indexScore: st?.last_index_score ?? 0,
        indexFactors: indexJson?.factors ?? [],
        wind: st?.wind_json ? JSON.parse(st.wind_json) : null,
        danger: st?.danger_json ? JSON.parse(st.danger_json) : null,
      };
    });
    return c.json({
      resident,
      volcanoes: view,
      dataSource: poller.sourceStatus(),
      mode: getMode(),
      // Posko aman + jarak rumah-kawah untuk peta situasi warga
      teas: resident
        ? repo.teas(resident.volcano_code ?? '').map((t) => ({
            id: t.id,
            name: t.name,
            lat: t.lat,
            lng: t.lng,
            capacity: t.capacity,
            pic: t.pic,
            picPhone: t.pic_phone,
          }))
        : [],
      distToCraterKm: resident
        ? (() => {
            const v = volcanoes.find((x) => x.code === resident.volcano_code);
            return v ? haversineKm({ lat: resident.lat, lng: resident.lng }, { lat: v.lat, lng: v.lng }) : null;
          })()
        : null,
    });
  });

  // ---------- /evakuasi/<token> (wind-aware personal route) ----------
  const routing = new RoutingEngine({ osrmBaseUrl: cfg.osrmBaseUrl, fetchRoute: fetchOsrmRoute });

  app.get('/api/evakuasi/:token', async (c) => {
    const r = repo.residentByToken(c.req.param('token'));
    if (!r) return c.json({ error: 'Token tidak ditemukan' }, 404);
    const volcano = repo.allVolcanoes().find((v) => v.code === r.volcano_code);
    if (!volcano) return c.json({ error: 'Belum terpetakan ke gunung api' }, 400);
    const st = repo.state(volcano.code);
    const wind = st?.wind_json ? JSON.parse(st.wind_json) : null;
    const danger = st?.danger_json ? JSON.parse(st.danger_json) : null;
    const teas = repo.teas(volcano.code).map((t) => ({
      id: t.id,
      name: t.name,
      volcanoCode: t.volcano_code,
      lat: t.lat,
      lng: t.lng,
      capacity: t.capacity,
      occupied: t.occupied,
      pic: t.pic,
      picPhone: t.pic_phone,
    }));
    // Radius eksklusi rute = radius dari teks VAR; kalau tidak ada, pakai
    // jangkauan sektor terjauh; baru 0 bila teks tak sebut jarak sama sekali.
    // Tidak ada angka default karangan.
    const dangerRadiusKm = danger?.radiusKm
      ?? (danger?.sectors?.length ? Math.max(...danger.sectors.map((s: { reachKm: number }) => s.reachKm)) : null)
      ?? 0;
    const route = await routing.routeResident(
      { lat: r.lat, lng: r.lng },
      teas,
      dangerFromParsed(
        { lat: volcano.lat, lng: volcano.lng },
        dangerRadiusKm,
        wind,
      ),
    );
    // Pinjem koordinat untuk posko yang ditolak agar dapat dipetakan.
    const byName = new Map(teas.map((t) => [t.name, t]));
    const rejectedPosko = route.rejectedRoutes.map((x) => {
      const t = byName.get(x.teaName);
      return { ...x, lat: t?.lat ?? null, lng: t?.lng ?? null, capacity: t?.capacity ?? null, pic: t?.pic ?? null, picPhone: t?.picPhone ?? null };
    });
    const safePosko = teas
      .filter((t) => !rejectedPosko.some((x) => x.teaName === t.name))
      .map((t) => ({ id: t.id, name: t.name, lat: t.lat, lng: t.lng, capacity: t.capacity, pic: t.pic, picPhone: t.picPhone }));
    return c.json({
      resident: r,
      volcano,
      route,
      stage: st?.stage ?? 'NORMAL',
      wind,
      danger,
      posko: { safe: safePosko, rejected: rejectedPosko },
    });
  });

  app.post('/api/evakuasi/:token/status', async (c) => {
    const r = repo.residentByToken(c.req.param('token'));
    if (!r) return c.json({ error: 'Token tidak ditemukan' }, 404);
    const body = (await c.req.json().catch(() => ({}))) as { status?: string; teaId?: string };
    repo.setResidentStatus(r.id, ['ready', 'enroute', 'arrived'].includes(body.status ?? '') ? body.status! : 'idle', body.teaId ?? null);
    SseBus.broadcast('admin', { type: 'resident', residentId: r.id, status: body.status });
    return c.json({ ok: true });
  });

  // ---------- /admin ----------
  app.post('/api/admin/login', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as { password?: string };
    if (body.password !== cfg.adminPassword) return c.json({ error: 'Password salah' }, 401);
    return c.json({ ok: true, token: Buffer.from(`${cfg.sessionSecret}:${Date.now()}`).toString('base64') });
  });

  app.get('/api/admin/state', (c) => {
    const adminToken = c.req.header('x-admin-token') ?? '';
    if (!isAdmin(cfg, adminToken)) return c.json({ error: 'unauthorized' }, 401);
    return c.json({
      volcanoes: repo.watchedVolcanoes().map((v) => ({
        ...v,
        state: repo.state(v.code),
      })),
      residents: repo.allVolcanoes().flatMap((v) => repo.residentsForVolcano(v.code)),
      poskoCount: repo.allVolcanoes().reduce((n, v) => n + repo.teas(v.code).length, 0),
      teas: repo.allTeas(),
      notifications: repo.recentNotifications(30),
      events: repo.recentEvents(15),
      deliveryLog: repo.deliveryLog(40),
      subscribers: {
        pantau: SseBus.subscriberCount('engine'),
        admin: SseBus.subscriberCount('admin'),
      },
      dataSource: poller.sourceStatus(),
      mode: getMode(),
    });
  });

  app.post('/api/admin/simulate', async (c) => {
    const adminToken = c.req.header('x-admin-token') ?? '';
    if (!isAdmin(cfg, adminToken)) return c.json({ error: 'unauthorized' }, 401);
    if (getMode() === 'realtime') {
      return c.json(
        {
          error:
            'Mode REALTIME sedang aktif — tes skenario dikunci. Nonaktifkan realtime terlebih dahulu.',
        },
        409,
      );
    }
    try {
      const input = simulateSchema.parse(await c.req.json());
      await runSimulation(ctx, input);
      // Kirim notifikasi yang baru saja diantrekan (simulate tidak memompanya
      // sendiri — tanpa ini antrian baru kosong sampai siklus poller berikutnya,
      // yang tidak jalan saat mode simulasi).
      try {
        await ctx.dispatcher.pump();
      } catch (err) {
        console.error('[simulate] pump gagal:', err instanceof Error ? err.message : err);
      }
      return c.json({ ok: true, message: 'Simulasi dijalankan' });
    } catch (err) {
      return zErrorResponse(c, err);
    }
  });

  app.post('/api/admin/backfill', async (c) => {
    const adminToken = c.req.header('x-admin-token') ?? '';
    if (!isAdmin(cfg, adminToken)) return c.json({ error: 'unauthorized' }, 401);
    await poller.pollOnce();
    return c.json({ ok: true });
  });

  /**
   * Mode operasi command center — REALTIME vs SKENARIO TES (mutually exclusive).
   * GET  /api/admin/mode          → { mode }
   * POST /api/admin/mode { mode } → beralih mode + trigger aksi otomatisnya.
   *
   * - 'realtime' : poller live dijalankan ulang (data resmi MAGMA kembali
   *                menggerakkan engine). Tombol tes skenario dikunci.
   * - 'simulasi' : polling live dihentikan; engine_state tidak ditimpa,
   *                sehingga skenario demo stabil. Tombol tes aktif.
   */
  app.get('/api/admin/mode', (c) => {
    const adminToken = c.req.header('x-admin-token') ?? '';
    if (!isAdmin(cfg, adminToken)) return c.json({ error: 'unauthorized' }, 401);
    return c.json({ mode: getMode() });
  });

  app.post('/api/admin/mode', async (c) => {
    const adminToken = c.req.header('x-admin-token') ?? '';
    if (!isAdmin(cfg, adminToken)) return c.json({ error: 'unauthorized' }, 401);
    const body = (await c.req.json().catch(() => ({}))) as { mode?: string };
    if (body.mode !== 'realtime' && body.mode !== 'simulasi') {
      return c.json({ error: 'mode harus "realtime" atau "simulasi"' }, 400);
    }
    const prev = getMode();
    if (body.mode === prev) return c.json({ ok: true, mode: prev, changed: false });

    if (body.mode === 'simulasi') {
      poller.stopLive();
      setMode('simulasi');
      SseBus.broadcast('admin', { type: 'mode', mode: 'simulasi' });
      SseBus.broadcast('engine', { type: 'mode', mode: 'simulasi' });
      return c.json({
        ok: true, mode: 'simulasi', changed: true,
        message: 'Mode SKENARIO TES aktif — polling live dihentikan.',
      });
    }

    setMode('realtime');
    // Reset stage engine ke level resmi terkini — skenario tes tidak boleh
    // meninggalkan EVAKUASI palsu setelah admin kembali memakai data MAGMA.
    // (FSM sendiri hanya menurunkan tahap saat Level ≤ 2, lihat rule R6.)
    resetStagesToOfficial(repo);
    SseBus.broadcast('admin', { type: 'mode', mode: 'realtime' });
    SseBus.broadcast('engine', { type: 'mode', mode: 'realtime' });
    SseBus.broadcast('engine', { type: 'refresh' });
    try {
      poller.resumeLive();
    } catch (err) {
      console.error('[mode] resumeLive gagal:', err instanceof Error ? err.message : err);
    }
    return c.json({
      ok: true, mode: 'realtime', changed: true,
      message: 'Mode REALTIME aktif — data MAGMA kembali dipakai engine.',
    });
  });

  /**
   * Tes status REALTIME — tarik kondisi resmi terkini dari MAGMA API, lalu
   * kirim notifikasi yang sesuai (SIAGA / EVAKUASI / ALL_CLEAR). Menguji
   * integrasi end-to-end dengan data asli, persis seperti saat gunung benar-benar
   * berubah status. POST /api/admin/realtime-test { volcanoCode }
   */
  app.post('/api/admin/realtime-test', async (c) => {
    const adminToken = c.req.header('x-admin-token') ?? '';
    if (!isAdmin(cfg, adminToken)) return c.json({ error: 'unauthorized' }, 401);
    const body = (await c.req.json().catch(() => ({}))) as { volcanoCode?: string };
    const code = body.volcanoCode ?? 'MER';
    const volcano = repo.allVolcanoes().find((v) => v.code === code);
    if (!volcano) return c.json({ error: 'volcano not found' }, 400);

    try {
      if (getMode() !== 'simulasi') await poller.pollOnce();
    } catch (err) {
      console.error('[realtime-test] poll gagal:', err instanceof Error ? err.message : err);
    }
    // Tahap diturunkan dari LEVEL RESMI terkini (hasil poll), bukan dari
    // engine_state — agar pesan tes selalu konsisten dengan data MAGMA.
    const st = repo.state(code);
    const lvl = volcano.current_level;
    const stage: 'NORMAL' | 'SIAGA' | 'EVAKUASI' = lvl >= 4 ? 'EVAKUASI' : lvl === 3 ? 'SIAGA' : 'NORMAL';

    const decision = {
      volcanoCode: code,
      fromStage: stage,
      toStage: stage,
      reasonCode: 'R3' as const,
      reason: `Tes realtime: Level resmi ${lvl} (${stage}) dari MAGMA API`,
      eventKind: 'LEVEL_CHANGE' as const,
      externalId: `rt-test-${code}-${Date.now()}`,
      level: lvl,
      indexScore: st?.last_index_score ?? 0,
      indexFactors: [],
      wind: st?.wind_json ? JSON.parse(st.wind_json) : null,
      danger: st?.danger_json ? JSON.parse(st.danger_json) : null,
      sourceExcerpt: 'Status resmi ditarik dari API MAGMA untuk verifikasi notifikasi.',
      shareUrl: 'https://magma.esdm.go.id',
      notifyResidents: true,
      levelSince: null,
    };
    await ctx.dispatcher.dispatch(decision, volcano);
    await ctx.dispatcher.pump();
    return c.json({ ok: true, stage, indexScore: decision.indexScore });
  });

  // ---------- admin CRUD: warga & posko (panel Kelola Data) ----------
  app.post('/api/admin/resident', async (c) => {
    const adminToken = c.req.header('x-admin-token') ?? '';
    if (!isAdmin(cfg, adminToken)) return c.json({ error: 'unauthorized' }, 401);
    try {
      const input = adminResidentSchema.parse(await c.req.json().catch(() => ({})));
      const nearest = repo.nearestWatchedVolcano(input.lat, input.lng);
      const id = `res-${crypto.randomUUID()}`;
      const token = randomToken();
      repo.upsertResident({
        id,
        name: input.name,
        phone: input.phone,
        lat: input.lat,
        lng: input.lng,
        voice_language: input.voiceLanguage,
        volcano_code: nearest?.row.code ?? null,
        token,
        consent_at: new Date().toISOString(),
      });
      SseBus.broadcast('admin', { type: 'crud', entity: 'resident' });
      return c.json({ ok: true, id, token, volcano: nearest?.row.name ?? null });
    } catch (err) {
      return zErrorResponse(c, err);
    }
  });

  app.put('/api/admin/resident/:id', async (c) => {
    const adminToken = c.req.header('x-admin-token') ?? '';
    if (!isAdmin(cfg, adminToken)) return c.json({ error: 'unauthorized' }, 401);
    try {
      const input = adminResidentUpdateSchema.parse(await c.req.json().catch(() => ({})));
      if (input.volcanoCode && !repo.allVolcanoes().some((v) => v.code === input.volcanoCode)) {
        return c.json({ error: 'volcanoCode tidak dikenal' }, 400);
      }
      repo.updateResident(c.req.param('id'), {
        name: input.name,
        phone: input.phone,
        voice_language: input.voiceLanguage,
        volcano_code: input.volcanoCode,
        lat: input.lat,
        lng: input.lng,
      } as Record<string, import('../db/driver.js').SqlValue>);
      SseBus.broadcast('admin', { type: 'crud', entity: 'resident' });
      return c.json({ ok: true });
    } catch (err) {
      return zErrorResponse(c, err);
    }
  });

  app.delete('/api/admin/resident/:id', async (c) => {
    const adminToken = c.req.header('x-admin-token') ?? '';
    if (!isAdmin(cfg, adminToken)) return c.json({ error: 'unauthorized' }, 401);
    repo.deleteResident(c.req.param('id'));
    SseBus.broadcast('admin', { type: 'crud', entity: 'resident' });
    return c.json({ ok: true });
  });

  app.post('/api/admin/tea', async (c) => {
    const adminToken = c.req.header('x-admin-token') ?? '';
    if (!isAdmin(cfg, adminToken)) return c.json({ error: 'unauthorized' }, 401);
    try {
      const input = adminTeaSchema.parse(await c.req.json().catch(() => ({})));
      if (!repo.allVolcanoes().some((v) => v.code === input.volcanoCode)) {
        return c.json({ error: 'volcanoCode tidak dikenal' }, 400);
      }
      const id = `tea-${crypto.randomUUID()}`;
      repo.upsertTea({
        id,
        name: input.name,
        volcano_code: input.volcanoCode,
        lat: input.lat,
        lng: input.lng,
        capacity: input.capacity,
        pic: input.pic ?? null,
        pic_phone: input.picPhone ?? null,
      });
      SseBus.broadcast('admin', { type: 'crud', entity: 'tea' });
      return c.json({ ok: true, id });
    } catch (err) {
      return zErrorResponse(c, err);
    }
  });

  app.put('/api/admin/tea/:id', async (c) => {
    const adminToken = c.req.header('x-admin-token') ?? '';
    if (!isAdmin(cfg, adminToken)) return c.json({ error: 'unauthorized' }, 401);
    try {
      const input = adminTeaUpdateSchema.parse(await c.req.json().catch(() => ({})));
      if (input.volcanoCode && !repo.allVolcanoes().some((v) => v.code === input.volcanoCode)) {
        return c.json({ error: 'volcanoCode tidak dikenal' }, 400);
      }
      repo.updateTea(c.req.param('id'), {
        name: input.name,
        volcano_code: input.volcanoCode,
        lat: input.lat,
        lng: input.lng,
        capacity: input.capacity,
        pic: input.pic,
        pic_phone: input.picPhone,
      } as Record<string, import('../db/driver.js').SqlValue>);
      SseBus.broadcast('admin', { type: 'crud', entity: 'tea' });
      return c.json({ ok: true });
    } catch (err) {
      return zErrorResponse(c, err);
    }
  });

  app.delete('/api/admin/tea/:id', async (c) => {
    const adminToken = c.req.header('x-admin-token') ?? '';
    if (!isAdmin(cfg, adminToken)) return c.json({ error: 'unauthorized' }, 401);
    repo.deleteTea(c.req.param('id'));
    SseBus.broadcast('admin', { type: 'crud', entity: 'tea' });
    return c.json({ ok: true });
  });

  /**
   * Ekspor ringkasan dashboard Command Center ke file unduhan.
   * Format: json | csv | md (laporan naratif manusiawi).
   * GET /api/admin/export?format=csv
   */
  app.get('/api/admin/export', async (c) => {
    const adminToken = c.req.header('x-admin-token') ?? '';
    if (!isAdmin(cfg, adminToken)) return c.json({ error: 'unauthorized' }, 401);

    const pantauView = repo.watchedVolcanoes().map((v) => {
      const st = repo.state(v.code);
      const indexJson = st?.last_index_json ? JSON.parse(st.last_index_json) : null;
      return {
        code: v.code,
        name: v.name,
        level: v.current_level,
        levelLabel: LEVEL_NAMES[v.current_level as 1 | 2 | 3 | 4] ?? `Level ${v.current_level}`,
        stage: st?.stage ?? 'NORMAL',
        indexScore: st?.last_index_score ?? 0,
        wind: st?.wind_json ? JSON.parse(st.wind_json) : null,
        danger: st?.danger_json ? JSON.parse(st.danger_json) : null,
      };
    });
    const residents = repo.allVolcanoes().flatMap((v) => repo.residentsForVolcano(v.code));
    const source = poller.sourceStatus();
    const stamp = new Date();

    if (c.req.query('format') === 'json') {
      return c.json({
        generatedAt: stamp.toISOString(),
        source: { live: source.live, lastFetchedAt: source.lastFetchedAt },
        counters: {
          gunungTerpantau: pantauView.length,
          siaga: pantauView.filter((v) => v.stage === 'SIAGA').length,
          evakuasi: pantauView.filter((v) => v.stage === 'EVAKUASI').length,
          wargaTerdaftar: residents.length,
          notifikasi: repo.recentNotifications(200).length,
        },
        volcanoes: pantauView,
        residents: residents.map((r) => ({
          name: r.name,
          phone: r.phone,
          volcano_code: r.volcano_code,
          voice_language: r.voice_language,
        })),
        notifications: repo.recentNotifications(20),
        deliveryLog: repo.deliveryLog(20),
      });
    }

    // Daftar ringkas untuk CSV/MD: satu baris per gunung
    type Sector = { dir: string; reachKm: number };
    const rows = pantauView.map((v) => {
      const danger = v.danger as { radiusKm: number; sectors: Sector[] } | null;
      const wind = v.wind as { bearingDeg: number; speedKmh: number } | null;
      return {
        Gunung: v.name,
        Level: v.levelLabel,
        Tahap: v.stage,
        IndikatorEskalasi: v.indexScore,
        ArahAngin: wind ? compass2(wind.bearingDeg) : '-',
        RadiusBahayaKm: danger?.radiusKm ?? '-',
        SektorAbu: danger?.sectors?.length
          ? danger.sectors.map((s: Sector) => `${s.dir} ${s.reachKm}km`).join('; ')
          : '-',
        WargaTerdaftar: residents.filter((r) => r.volcano_code === v.code).length,
      };
    });

    if (c.req.query('format') === 'csv') {
      const cols = Object.keys(rows[0] ?? { info: 'belum ada gunung terpantau' });
      const escape = (val: unknown) => {
        const s = String(val).replace(/"/g, '""');
        return /[",\n]/.test(s) ? `"${s}"` : s;
      };
      const csv = [
        cols.join(','),
        ...rows.map((r) => cols.map((col) => escape((r as Record<string, unknown>)[col])).join(',')),
        '',
        `# Dihasilkan MAGMA-Guard ${stamp.toISOString()} | sumber: MAGMA Indonesia, PVMBG${
          source.lastFetchedAt ? ` | data ${source.lastFetchedAt}` : ''
        }`,
      ].join('\n');
      return new Response(csv, {
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="magma-guard-rangkuman-${stamp.toISOString().slice(0, 10)}.csv"`,
        },
      });
    }

    // default: markdown — laporan terbaca
    const lines: string[] = [];
    lines.push(`# Rangkuman MAGMA-Guard Command Center`, '');
    lines.push(`Dihasilkan: ${stamp.toLocaleString('id-ID')} WIB`);
    lines.push(
      `Sumber data: **MAGMA Indonesia, PVMBG** — ${source.live ? 'live API' : 'snapshot tercatat'}${
        source.lastFetchedAt ? ` (diambil ${new Date(source.lastFetchedAt).toLocaleString('id-ID')})` : ''
      }`,
    );
    lines.push('', '## Ringkasan', '');
    lines.push(`- Gunung api terpantau: **${pantauView.length}**`);
    lines.push(
      `- Tahap: **${pantauView.filter((v) => v.stage === 'SIAGA').length} SIAGA** · **${pantauView.filter((v) => v.stage === 'EVAKUASI').length} EVAKUASI**`,
    );
    lines.push(`- Warga terdaftar: **${residents.length}** (tersebar di ${pantauView.length} gunung api)`);
    lines.push('', '## Status per gunung api', '');
    for (const v of pantauView) {
      lines.push(`### ${v.name} — ${v.stage}`);
      lines.push(`- Tingkat aktivitas resmi: ${v.levelLabel}`);
      lines.push(`- Indikator Eskalasi: ${v.indexScore}/100 (indeks rule-based, bukan prediksi erupsi)`);
      if (v.wind) lines.push(`- Arah angin: ${compass2((v.wind as { bearingDeg: number }).bearingDeg)}`);
      if (v.danger) {
        const d = v.danger as { radiusKm: number | null; sectors: { dir: string; reachKm: number }[] };
        lines.push(
          d.radiusKm != null
            ? `- Radius bahaya: ${d.radiusKm} km (rekomendasi VAR)`
            : '- Radius bahaya: tidak disebutkan dalam rekomendasi VAR',
        );
        if (d.sectors?.length)
          lines.push(`- Sektor potensi hujan abu: ${d.sectors.map((s) => `${s.dir} ${s.reachKm} km`).join(', ')}`);
      }
      lines.push(`- Warga terdaftar: ${residents.filter((r) => r.volcano_code === v.code).length}`);
      lines.push('');
    }
    lines.push('---');
    lines.push('*Aplikasi ini bukan kanal peringatan resmi PVMBG. Keputusan evakuasi mengikuti otoritas setempat.*');
    return new Response(lines.join('\n'), {
      headers: {
        'Content-Type': 'text/markdown; charset=utf-8',
        'Content-Disposition': `attachment; filename="magma-guard-rangkuman-${stamp.toISOString().slice(0, 10)}.md"`,
      },
    });
  });

  // ---------- SSE ----------
  app.get('/api/sse/:channel', (c) => {
    const channel = c.req.param('channel') as 'engine' | 'admin';
    if (channel !== 'engine' && channel !== 'admin') return c.json({ error: 'channel tidak dikenal' }, 404);
    // `start()` dipanggil sinkron oleh konstruktor ReadableStream — jangan
    // merujuk `stream` di dalamnya (TDZ). Simpan cleanup di closure luar.
    let cleanup: (() => void) | undefined;
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        const unsubscribe = SseBus.add(channel, controller);
        const keepAlive = setInterval(() => {
          try {
            controller.enqueue(new TextEncoder().encode(`: keepalive\n\n`));
          } catch {
            clearInterval(keepAlive);
          }
        }, 30_000);
        cleanup = () => {
          clearInterval(keepAlive);
          unsubscribe();
        };
      },
      cancel() {
        cleanup?.();
      },
    });
    return new Response(stream, {
      headers: {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
      },
    });
  });

  // ---------- WMS passthrough (official MAGMA overlay; cached) ----------
  /**
   * Legenda layer WMS publik MAGMA (geohazard), diproksi & di-cache di disk.
   * Endpoint tile dirender langsung oleh Leaflet dari browser (publik, tanpa
   * proxy — sesuai arahan panitia); legenda di-cache server agar tidak
   * meminta berulang (Ketentuan Teknis §3.4) dan membawa waktu pengambilan (§8.1).
   * GET /api/wms/legend?layer=pmbgi:krb_gunungapi_indonesia
   */
  app.get('/api/wms/legend', async (c) => {
    const layer = c.req.query('layer') ?? '';
    if (!/^pmbgi:[a-zA-Z0-9_-]+$/.test(layer)) {
      return c.json({ error: 'nama layer tidak valid (format: pmbgi:nama_layer)' }, 400);
    }
    const slug = layer.replace(/[^a-zA-Z0-9_-]/g, '_');
    const dir = resolveRoot('data/wms-cache');
    const imgPath = `${dir}/legend_${slug}.png`;
    const metaPath = `${dir}/legend_${slug}.meta.json`;
    const TTL_MS = 24 * 3600_000;

    try {
      const meta = readMeta(metaPath);
      if (meta && Date.now() - meta.fetchedAtMs < TTL_MS && existsSync(imgPath)) {
        const buf = await readFile(imgPath);
        return new Response(buf, {
          headers: {
            'Content-Type': 'image/png',
            'Cache-Control': 'public, max-age=3600',
            'X-WMS-Fetched-At': new Date(meta.fetchedAtMs).toISOString(),
          },
        });
      }
    } catch {
      // cache miss / corrupt — lanjut ambil ulang
    }

    const url = new URL('https://vsi.esdm.go.id/data/api/public/geohazard/map-layer/wms');
    url.searchParams.set('service', 'WMS');
    url.searchParams.set('version', '1.1.1');
    url.searchParams.set('request', 'GetLegendGraphic');
    url.searchParams.set('layer', layer);
    url.searchParams.set('format', 'image/png');
    const res = await fetch(url, {
      signal: AbortSignal.timeout(20_000),
      headers: {
        Accept: 'image/png',
        'User-Agent':
          'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      },
    });
    if (!res.ok) return c.json({ error: `upstream WMS gagal (HTTP ${res.status})` }, 502);
    const buf = new Uint8Array(await res.arrayBuffer());
    try {
      mkdirSync(dir, { recursive: true });
      await writeFile(imgPath, buf);
      writeMeta(metaPath, { fetchedAtMs: Date.now() });
    } catch (e) {
      console.error('[wms] cache write failed:', e instanceof Error ? e.message : e);
    }
    return new Response(buf, {
      headers: {
        'Content-Type': 'image/png',
        'Cache-Control': 'public, max-age=3600',
        'X-WMS-Fetched-At': new Date().toISOString(),
      },
    });
  });

  return app;
}

// ---------- helpers ----------

function isAdmin(cfg: AppConfig, token: string): boolean {
  // §7: fungsi administrasi wajib autentikasi — tidak ada pintu belakang
  // untuk password kosong maupun mode development.
  if (!cfg.adminPassword || !token) return false;
  try {
    const decoded = Buffer.from(token, 'base64').toString('utf8');
    return decoded.startsWith(`${cfg.sessionSecret}:`);
  } catch {
    return false;
  }
}

function zErrorResponse(c: Context, err: unknown): Response {
  if (err instanceof ZodError) {
    return c.json({ error: 'Validasi gagal', issues: err.issues }, 400);
  }
  return c.json({ error: err instanceof Error ? err.message : 'kesalahan server' }, 500);
}

/** Baca/tulis metadata waktu pengambilan legenda WMS (Ketentuan Teknis §8.1). */
function readMeta(path: string): { fetchedAtMs: number } | null {
  try {
    const raw = readFileSync(path, 'utf8');
    const j = JSON.parse(raw) as { fetchedAtMs?: number };
    return typeof j.fetchedAtMs === 'number' ? { fetchedAtMs: j.fetchedAtMs } : null;
  } catch {
    return null;
  }
}
function writeMeta(path: string, meta: { fetchedAtMs: number }): void {
  try {
    writeFileSync(path, JSON.stringify(meta));
  } catch {
    /* best effort */
  }
}

function randomToken(): string {
  return crypto.randomUUID().replace(/-/g, '') + crypto.randomUUID().replace(/-/g, '').slice(0, 8);
}

function compass2(bearing: number): string {
  const dirs = ['utara', 'timur laut', 'timur', 'tenggara', 'selatan', 'barat daya', 'barat', 'barat laut'];
  return dirs[Math.round(((bearing % 360) / 45)) % 8];
}

/**
 * Simulator — used for the self-guided demo AND as the live demo driver.
 * It injects synthetic events into the same engine the live poller uses.
 */
async function runSimulation(ctx: AppContext, input: z.infer<typeof simulateSchema>): Promise<void> {
  const { repo, dispatcher } = ctx;
  const volcano = repo.allVolcanoes().find((v) => v.code === input.volcanoCode);
  if (!volcano) throw new Error('volcano not found');

  if (input.kind === 'level') {
    repo.setLevel(input.volcanoCode, input.level, new Date().toISOString());
    const st = repo.state(input.volcanoCode) ?? {
      volcano_code: input.volcanoCode, stage: 'NORMAL', since: new Date().toISOString(),
      wind_json: null, danger_json: null, last_index_score: 0, last_index_json: null,
    };
    const newStage = input.level >= 4 ? 'EVAKUASI' : input.level === 3 ? 'SIAGA' : 'NORMAL';
    const decision = {
      volcanoCode: input.volcanoCode,
      fromStage: st.stage,
      toStage: newStage,
      reasonCode: 'R3' as const,
      reason: `Simulasi: level diubah ke ${input.level}`,
      eventKind: 'SIMULATION' as const,
      externalId: `sim-lvl-${input.volcanoCode}-${input.level}-${Date.now()}`,
      level: input.level,
      indexScore: st.last_index_score ?? 40,
      indexFactors: [],
      wind: st.wind_json ? JSON.parse(st.wind_json) : null,
      danger: st.danger_json ? JSON.parse(st.danger_json) : null,
      sourceExcerpt: 'Skenario simulasi untuk demonstrasi (data nyata tersimpan dalam mode live).',
      shareUrl: 'https://magma.esdm.go.id',
      notifyResidents: true,
      levelSince: null,
    };
    await dispatcher.dispatch(decision, volcano);
    return;
  }

  if (input.kind === 'eruption') {
    const st = repo.state(input.volcanoCode);
    const storedBearing = st?.wind_json ? (JSON.parse(st.wind_json) as { bearingDeg?: number }).bearingDeg : undefined;
    const bearing = input.windBearing ?? storedBearing ?? 135;
    repo.upsertState({
      volcano_code: input.volcanoCode,
      stage: 'EVAKUASI',
      since: new Date().toISOString(),
      wind_json: JSON.stringify({ bearingDeg: bearing, speedKmh: 15, source: 'simulator', updatedAt: new Date().toISOString() }),
      danger_json: st?.danger_json ?? JSON.stringify({ radiusKm: 5, sectors: [{ dir: 'tenggara', reachKm: 13 }], source: 'default', updatedAt: new Date().toISOString() }),
      last_index_score: 85,
      last_index_json: JSON.stringify({ score: 85, factors: [] }),
    });
    const decision = {
      volcanoCode: input.volcanoCode,
      fromStage: st?.stage ?? 'NORMAL',
      toStage: 'EVAKUASI',
      reasonCode: 'R3' as const,
      reason: 'Simulasi: erupsi dengan arah angin disesuaikan',
      eventKind: 'SIMULATION' as const,
      externalId: `sim-ven-${input.volcanoCode}-${Date.now()}`,
      level: volcano.current_level,
      indexScore: 85,
      indexFactors: [],
      wind: { bearingDeg: bearing, speedKmh: 15, source: 'simulator' as const, updatedAt: new Date().toISOString() },
      danger: st?.danger_json ? JSON.parse(st.danger_json) : { radiusKm: 5, sectors: [], source: 'default' as const, updatedAt: new Date().toISOString() },
      sourceExcerpt: 'Skenario simulasi erupsi (mode live data: VEN nyata dari MAGMA digunakan).',
      shareUrl: 'https://magma.esdm.go.id',
      notifyResidents: true,
      levelSince: null,
    };
    await dispatcher.dispatch(decision, volcano);
    return;
  }

  if (input.kind === 'wind') {
    const st = repo.state(input.volcanoCode);
    repo.upsertState({
      volcano_code: input.volcanoCode,
      stage: st?.stage ?? 'NORMAL',
      since: st?.since ?? new Date().toISOString(),
      wind_json: JSON.stringify({ bearingDeg: input.bearing, speedKmh: 10, source: 'simulator', updatedAt: new Date().toISOString() }),
      danger_json: st?.danger_json ?? null,
      last_index_score: st?.last_index_score ?? 0,
      last_index_json: st?.last_index_json ?? null,
    });
    SseBus.broadcast('engine', { type: 'wind', volcanoCode: input.volcanoCode, bearing: input.bearing });
    return;
  }

  if (input.kind === 'decay') {
    const st = repo.state(input.volcanoCode);
    repo.upsertState({
      volcano_code: input.volcanoCode,
      stage: 'NORMAL',
      since: new Date().toISOString(),
      wind_json: st?.wind_json ?? null,
      danger_json: st?.danger_json ?? null,
      last_index_score: 20,
      last_index_json: JSON.stringify({ score: 20, factors: computeEscalationIndex({ level: 1, trendRatio: 0.5, vonaColor: 'GREEN', pressRecent: false, visualAnomaly: false }).factors }),
    });
    const decision = {
      volcanoCode: input.volcanoCode,
      fromStage: st?.stage ?? 'SIAGA',
      toStage: 'NORMAL',
      reasonCode: 'R6' as const,
      reason: 'Simulasi: status turun, semua aman',
      eventKind: 'SIMULATION' as const,
      externalId: `sim-decay-${input.volcanoCode}-${Date.now()}`,
      level: 2,
      indexScore: 20,
      indexFactors: [],
      wind: st?.wind_json ? JSON.parse(st.wind_json) : null,
      danger: st?.danger_json ? JSON.parse(st.danger_json) : null,
      sourceExcerpt: 'Skenario simulasi: kondisi menurun.',
      shareUrl: 'https://magma.esdm.go.id',
      notifyResidents: true,
      levelSince: null,
    };
    await dispatcher.dispatch(decision, volcano);
    return;
  }
}

// re-exports to keep app.ts self-contained
export { computeEscalationIndex, haversineKm };
