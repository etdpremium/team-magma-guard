/**
 * Runtime configuration. On Node it comes from process.env (via --env-file),
 * on Cloudflare Workers from the bindings/env object. Either way we normalize
 * into this strongly typed record so the rest of the app is platform agnostic.
 */

export interface AppConfig {
  magmaAppId: string;
  magmaSecretKey: string;
  magmaBaseUrl: string;
  magmaPollIntervalSec: number;
  waAccessToken: string;
  waPhoneNumberId: string;
  waEnabled: boolean;
  /** Channel notifikasi: whatsapp (default) atau telegram (cadangan demo) */
  notifyProvider: 'whatsapp' | 'telegram';
  telegramBotToken: string;
  telegramChatId: string;
  groqApiKey: string;
  groqModel: string;
  groqModelFast: string;
  elevenApiKey: string;
  elevenModel: string;
  elevenVoiceId: string;
  osrmBaseUrl: string;
  port: number;
  nodeEnv: string;
  dataSource: 'live' | 'replay';
  dbPath: string;
  snapshotDir: string;
  /** Layer WMS MAGMA publik (geohazard) yang dirender di peta, mis. pmbgi:krb_gunungapi_indonesia */
  wmsLayers: string[];
  publicBaseUrl: string;
  adminPassword: string;
  sessionSecret: string;
  corsOrigin: string;
}

export type EnvLike = Record<string, string | undefined>;

/** Bangkitkan kata sandi/rahasia acak (globalThis.crypto: Node 22 & Workers). */
function randomPassword(): string {
  return globalThis.crypto.randomUUID().replace(/-/g, '') + globalThis.crypto.randomUUID().replace(/-/g, '');
}

function str(env: EnvLike, key: string, fallback = ''): string {
  const v = env[key];
  return v === undefined ? fallback : v;
}

function num(env: EnvLike, key: string, fallback: number): number {
  const v = Number(env[key]);
  return Number.isFinite(v) && env[key] !== undefined && env[key] !== '' ? v : fallback;
}

function bool(env: EnvLike, key: string, fallback = false): boolean {
  const v = env[key];
  if (v === undefined) return fallback;
  return v === '1' || v.toLowerCase() === 'true' || v.toLowerCase() === 'yes';
}

export function loadConfig(env: EnvLike): AppConfig {
  return {
    magmaAppId: str(env, 'MAGMA_APP_ID'),
    magmaSecretKey: str(env, 'MAGMA_SECRET_KEY'),
    magmaBaseUrl: str(env, 'MAGMA_BASE_URL', 'https://vsi.esdm.go.id/data/api'),
    magmaPollIntervalSec: num(env, 'MAGMA_POLL_INTERVAL_SEC', 60),
    waAccessToken: str(env, 'WA_ACCESS_TOKEN'),
    waPhoneNumberId: str(env, 'WA_PHONE_NUMBER_ID'),
    waEnabled: bool(env, 'WA_ENABLED', false),
    notifyProvider: (str(env, 'NOTIFY_PROVIDER', 'whatsapp') as 'whatsapp' | 'telegram'),
    telegramBotToken: str(env, 'TELEGRAM_BOT_TOKEN'),
    telegramChatId: str(env, 'TELEGRAM_CHAT_ID'),
    groqApiKey: str(env, 'GROQ_API_KEY'),
    groqModel: str(env, 'GROQ_MODEL', 'openai/gpt-oss-120b'),
    groqModelFast: str(env, 'GROQ_MODEL_FAST', 'qwen/qwen3.8-27b'),
    elevenApiKey: str(env, 'ELEVENLABS_API_KEY'),
    elevenModel: str(env, 'ELEVENLABS_MODEL', 'eleven_v4'),
    elevenVoiceId: str(env, 'ELEVENLABS_VOICE_ID', 'EXAVITQu4vr4xnSDxMaL'),
    osrmBaseUrl: str(env, 'OSRM_BASE_URL', 'https://router.project-osrm.org'),
    port: num(env, 'PORT', 3000),
    nodeEnv: str(env, 'NODE_ENV', 'development'),
    dataSource: (str(env, 'DATA_SOURCE', 'live') as 'live' | 'replay'),
    dbPath: str(env, 'DB_PATH', './data/magma-guard.sqlite'),
    snapshotDir: str(env, 'SNAPSHOT_DIR', './data/snapshots'),
    wmsLayers: str(env, 'MAGMA_WMS_LAYERS', 'pmbgi:krb_gunungapi_indonesia')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
    publicBaseUrl: str(env, 'PUBLIC_BASE_URL', 'http://localhost:3000'),
    // §7 Ketentuan Teknis: tidak ada kata sandi tetap di kode sumber. Bila
    // ADMIN_PASSWORD/SESSION_SECRET tidak di-set, nilai dibangkitan acak per
    // proses (dicetak sekali saat boot) agar aplikasi tetap berjalan.
    adminPassword: str(env, 'ADMIN_PASSWORD', randomPassword()),
    sessionSecret: str(env, 'SESSION_SECRET', randomPassword()),
    corsOrigin: str(env, 'CORS_ORIGIN', '*'),
  };
}

export const nodeEnv: EnvLike = process.env as unknown as EnvLike;
