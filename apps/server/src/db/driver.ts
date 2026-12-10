/**
 * Database driver abstraction.
 *
 * One SQL surface (SQLite flavour). The shipped driver is node:sqlite,
 * which runs the whole system on Node (box / VPS / laptop) behind a Cloudflare
 * Tunnel for public access — zero-cost, always-on, no inbound ports needed.
 */

export type SqlValue = null | number | string | bigint | Uint8Array;

export interface DBDriver {
  exec(sql: string): void;
  run(sql: string, ...params: SqlValue[]): { changes: number; lastInsertRowid: number | bigint };
  all<T = Record<string, unknown>>(sql: string, ...params: SqlValue[]): T[];
  get<T = Record<string, unknown>>(sql: string, ...params: SqlValue[]): T | null;
}

/** Minimal structural typing of the node:sqlite prepared statement. */
interface StatementSync {
  all(...params: unknown[]): unknown[];
  get(...params: unknown[]): unknown | undefined;
  run(...params: unknown[]): { changes: number; lastInsertRowid: number | bigint };
}

export class SqliteNodeDriver implements DBDriver {
  private handle: { exec: (s: string) => void; prepare: (s: string) => StatementSync } | null = null;

  constructor(private readonly path: string) {}

  async open(): Promise<void> {
    const { DatabaseSync } = await import('node:sqlite');
    const raw = new DatabaseSync(this.path);
    this.handle = raw as unknown as {
      exec: (s: string) => void;
      prepare: (s: string) => StatementSync;
    };
    this.handle.exec('PRAGMA journal_mode = WAL;');
    this.handle.exec('PRAGMA foreign_keys = ON;');
  }

  private require() {
    if (!this.handle) throw new Error('SqliteNodeDriver not opened yet');
    return this.handle;
  }

  exec(sql: string): void {
    this.require().exec(sql);
  }

  run(sql: string, ...params: SqlValue[]): { changes: number; lastInsertRowid: number | bigint } {
    return this.require().prepare(sql).run(...params);
  }

  all<T = Record<string, unknown>>(sql: string, ...params: SqlValue[]): T[] {
    return this.require().prepare(sql).all(...params) as T[];
  }

  get<T = Record<string, unknown>>(sql: string, ...params: SqlValue[]): T | null {
    return (this.require().prepare(sql).get(...params) as T) ?? null;
  }
}
