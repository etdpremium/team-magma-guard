/**
 * db:migrate script — applies schema.sql to the configured SQLite file.
 */

import { mkdir, readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { loadConfig, nodeEnv } from '../env.js';
import { resolveRoot } from '../node-paths.js';
import { SqliteNodeDriver } from '../db/driver.js';
import { Repo } from '../db/repo.js';
import { fileURLToPath } from 'node:url';
import { dirname } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));

async function main(): Promise<void> {
  const cfg = loadConfig(nodeEnv);
  const dbPath = resolveRoot(cfg.dbPath);
  if (!existsSync(path.dirname(dbPath))) await mkdir(path.dirname(dbPath), { recursive: true });
  const db = new SqliteNodeDriver(dbPath);
  await db.open();
  const repo = new Repo(db);
  const schemaSql = await readFile(path.join(__dirname, '..', 'db', 'schema.sql'), 'utf8');
  repo.migrate(schemaSql);
  console.log('✅ Migrated', dbPath);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
