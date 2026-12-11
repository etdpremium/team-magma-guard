/**
 * Node runtime entry — wires platform adapters and starts the HTTP server.
 * (The Cloudflare Workers twin lives in worker-entry.ts.)
 */

import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { serve } from '@hono/node-server';
import { loadConfig, nodeEnv } from './env.js';
import { SqliteNodeDriver } from './db/driver.js';
import { NodeBlobStore } from './blobs.js';
import { Repo } from './db/repo.js';
import { GroqClient } from './notify/groq.js';
import { ElevenLabsClient } from './notify/tts.js';
import { WhatsAppProvider } from './notify/whatsapp.js';
import { TelegramProvider } from './notify/telegram.js';
import { MessageComposer } from './notify/composer.js';
import { Dispatcher } from './engine/dispatcher.js';
import type { NotifyProvider } from './engine/dispatcher.js';
import { Poller } from './engine/poller.js';
import { buildApp } from './http/app.js';
import { SseBus } from './engine/sse.js';
import { resolveRoot } from './node-paths.js';
import { resetStagesToOfficial } from './engine/mode.js';
import { fileURLToPath } from 'node:url';
import { dirname } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));

async function main(): Promise<void> {
  const cfg = loadConfig(nodeEnv);

  // ---- database ----
  const dbPath = resolveRoot(cfg.dbPath);
  const dbDir = path.dirname(dbPath);
  if (!existsSync(dbDir)) await mkdir(dbDir, { recursive: true });
  const db = new SqliteNodeDriver(dbPath);
  await db.open();

  const schemaSql = await readFile(path.join(__dirname, 'db', 'schema.sql'), 'utf8');
  const repo = new Repo(db);
  repo.migrate(schemaSql);

  // Mode default saat boot adalah realtime — pastikan tidak ada sisa skenario
  // tes (EVAKUASI palsu) yang bertahan setelah restart server.
  resetStagesToOfficial(repo);

  // ---- blob store (voice notes) ----
  const blobDir = resolveRoot(cfg.snapshotDir.replace(/snapshots$/, 'blobs'));
  if (!existsSync(blobDir)) await mkdir(blobDir, { recursive: true });
  const blobs = new NodeBlobStore(blobDir, cfg.publicBaseUrl, { mkdir, writeFile, readFile });

  // ---- services ----
  const groq = new GroqClient(cfg);
  const tts = new ElevenLabsClient(cfg);
  const wa = new WhatsAppProvider(cfg);
  const tg = new TelegramProvider(cfg);
  const composer = new MessageComposer(cfg, groq, tts, blobs);
  const channel: NotifyProvider = cfg.notifyProvider === 'telegram' ? tg : wa;
  const dispatcher = new Dispatcher(cfg, repo, composer, wa, blobs, SseBus, channel, cfg.notifyProvider);
  const poller = new Poller(cfg, repo, dispatcher);

  const app = buildApp({ cfg, repo, poller, dispatcher });

  // serve static web build
  const webDist = path.resolve(__dirname, '../../web/dist');
  app.get('/blobs/:key{.*}', async (c) => {
    const key = c.req.param('key');
    const buf = await blobs.get(key);
    if (!buf) return c.notFound();
    return new Response(buf, {
      headers: { 'Content-Type': inferContentType(key), 'Cache-Control': 'public, max-age=3600' },
    });
  });

  // SPA fallback (must be last)
  app.get('*', async (c) => {
    const rel = c.req.path === '/' ? 'index.html' : c.req.path.replace(/^\//, '');
    const candidate = path.join(webDist, rel);
    const file = existsSync(candidate) ? candidate : path.join(webDist, 'index.html');
    if (!existsSync(file)) return c.text('Web build not found — run npm run build:web', 404);
    const body = await readFile(file);
    return new Response(body, { headers: { 'Content-Type': inferContentType(file) } });
  });

  serve({ fetch: app.fetch, port: cfg.port }, (info) => {
    console.log(`🌋 MAGMA-Guard listening on http://localhost:${info.port}`);
  });

  poller.start();
  console.log(`🛰  Poller started (source=${cfg.dataSource}, interval=${cfg.magmaPollIntervalSec}s)`);
}

function inferContentType(filename: string): string {
  const ext = filename.split('.').pop()?.toLowerCase();
  const map: Record<string, string> = {
    html: 'text/html; charset=utf-8',
    js: 'application/javascript; charset=utf-8',
    css: 'text/css; charset=utf-8',
    json: 'application/json; charset=utf-8',
    png: 'image/png',
    svg: 'image/svg+xml',
    ico: 'image/x-icon',
    opus: 'audio/ogg',
    ogg: 'audio/ogg',
    mp3: 'audio/mpeg',
    wasm: 'application/wasm',
    webp: 'image/webp',
    webmanifest: 'application/manifest+json',
  };
  return map[ext ?? ''] ?? 'application/octet-stream';
}

main().catch((err) => {
  console.error('Fatal:', err);
  process.exit(1);
});
