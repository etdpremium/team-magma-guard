-- MAGMA-Guard database schema (SQLite-compatible: runs on node:sqlite AND Cloudflare D1)

PRAGMA journal_mode = WAL;

-- ============ reference data ============
CREATE TABLE IF NOT EXISTS volcano (
  code TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  lat REAL NOT NULL,
  lng REAL NOT NULL,
  elevation_m REAL NOT NULL,
  current_level INTEGER NOT NULL DEFAULT 1,
  level_since TEXT,
  watched INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS tea (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  volcano_code TEXT NOT NULL REFERENCES volcano(code),
  lat REAL NOT NULL,
  lng REAL NOT NULL,
  capacity INTEGER NOT NULL DEFAULT 500,
  occupied INTEGER NOT NULL DEFAULT 0,
  pic TEXT,
  pic_phone TEXT
);

-- ============ residents ============
CREATE TABLE IF NOT EXISTS resident (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  phone TEXT NOT NULL,
  lat REAL NOT NULL,
  lng REAL NOT NULL,
  voice_language TEXT NOT NULL DEFAULT 'none',
  volcano_code TEXT REFERENCES volcano(code),
  token TEXT NOT NULL UNIQUE,
  consent_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  status TEXT NOT NULL DEFAULT 'idle', -- idle | ready | enroute | arrived
  tea_id TEXT
);
CREATE INDEX IF NOT EXISTS idx_resident_volcano ON resident(volcano_code);

-- ============ raw MAGMA recorder ============
CREATE TABLE IF NOT EXISTS magma_snapshot (
  id TEXT PRIMARY KEY,
  endpoint TEXT NOT NULL,
  sha256 TEXT NOT NULL,
  payload TEXT NOT NULL,
  fetched_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_snapshot_endpoint ON magma_snapshot(endpoint, fetched_at);

CREATE TABLE IF NOT EXISTS magma_token (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  token TEXT NOT NULL,
  expires_at TEXT,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);

-- ============ engine ============
CREATE TABLE IF NOT EXISTS engine_state (
  volcano_code TEXT PRIMARY KEY REFERENCES volcano(code),
  stage TEXT NOT NULL DEFAULT 'NORMAL', -- NORMAL | SIAGA | EVAKUASI
  since TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  wind_json TEXT,
  danger_json TEXT,
  last_index_score INTEGER,
  last_index_json TEXT
);

CREATE TABLE IF NOT EXISTS alert_event (
  id TEXT PRIMARY KEY,
  volcano_code TEXT NOT NULL REFERENCES volcano(code),
  kind TEXT NOT NULL,           -- LEVEL_CHANGE | VEN | VONA_ADVISORY | INDEX_THRESHOLD | SIMULATION
  external_id TEXT NOT NULL,    -- idempotency key
  payload TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  UNIQUE (volcano_code, external_id)
);

CREATE TABLE IF NOT EXISTS alert_notification (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL REFERENCES alert_event(id),
  resident_id TEXT NOT NULL REFERENCES resident(id),
  stage TEXT NOT NULL,          -- SIAGA | EVAKUASI | ALL_CLEAR
  text TEXT NOT NULL,
  voice_url TEXT,
  status TEXT NOT NULL DEFAULT 'queued', -- queued | sent | failed | simulated
  attempts INTEGER NOT NULL DEFAULT 0,
  next_try_at TEXT,
  sent_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_notif_status ON alert_notification(status, next_try_at);

CREATE TABLE IF NOT EXISTS delivery_log (
  id TEXT PRIMARY KEY,
  notification_id TEXT NOT NULL REFERENCES alert_notification(id),
  provider TEXT NOT NULL,
  provider_message_id TEXT,
  status TEXT NOT NULL,
  error TEXT,
  kind TEXT NOT NULL DEFAULT 'teks',
  at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_delivery_notif ON delivery_log(notification_id);
-- Kolom `kind` ('teks' | 'voice') ditambahkan ke DB yang sudah ada.
-- ALTER ini idempoten: gagal diam-diam bila kolom sudah ada.

-- ============ readiness checklist ============
CREATE TABLE IF NOT EXISTS readiness_item (
  id TEXT PRIMARY KEY,
  resident_id TEXT NOT NULL REFERENCES resident(id),
  item TEXT NOT NULL,
  checked INTEGER NOT NULL DEFAULT 0,
  checked_at TEXT,
  UNIQUE (resident_id, item)
);
