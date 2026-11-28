import { DatabaseSync, type StatementSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { env, resolvedDbPath } from '../env.js';

export type SqlValue = string | number | bigint | null | Uint8Array;

function normalize(value: unknown): SqlValue {
  if (value === undefined || value === null) return null;
  if (typeof value === 'boolean') return value ? 1 : 0;
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'bigint') return value;
  if (value instanceof Uint8Array) return value;
  return JSON.stringify(value);
}

export class Store {
  readonly db: DatabaseSync;
  private readonly statements = new Map<string, StatementSync>();

  constructor(readonly file: string) {
    if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
    this.db = new DatabaseSync(file);
    this.db.exec('PRAGMA foreign_keys = ON;');
    this.db.exec('PRAGMA journal_mode = WAL;');
    this.db.exec('PRAGMA busy_timeout = 5000;');
  }

  /** Apply the idempotent schema. Safe to run on every boot. */
  migrate(): void {
    const candidates: string[] = [];
    if (process.env.OPENBRANDS_SCHEMA_PATH) candidates.push(process.env.OPENBRANDS_SCHEMA_PATH);
    try {
      // tsx and the bundled desktop server keep schema.sql beside the module.
      candidates.push(path.join(path.dirname(fileURLToPath(import.meta.url)), 'schema.sql'));
    } catch {
      // A CommonJS bundle has no import.meta; fall through to the other paths.
    }
    candidates.push(path.join(process.cwd(), 'server', 'db', 'schema.sql'));
    const found = candidates.find((candidate) => fs.existsSync(candidate));
    if (!found) {
      throw new Error(`schema.sql could not be located. Looked in: ${candidates.join(', ')}`);
    }
    this.db.exec(fs.readFileSync(found, 'utf8'));
  }

  private stmt(sql: string): StatementSync {
    let statement = this.statements.get(sql);
    if (!statement) {
      statement = this.db.prepare(sql);
      this.statements.set(sql, statement);
    }
    return statement;
  }

  all<T>(sql: string, ...params: unknown[]): T[] {
    return this.stmt(sql).all(...params.map(normalize)) as T[];
  }

  get<T>(sql: string, ...params: unknown[]): T | undefined {
    return this.stmt(sql).get(...params.map(normalize)) as T | undefined;
  }

  run(sql: string, ...params: unknown[]): { changes: number; lastInsertRowid: number | bigint } {
    const result = this.stmt(sql).run(...params.map(normalize));
    return { changes: Number(result.changes), lastInsertRowid: result.lastInsertRowid };
  }

  exec(sql: string): void {
    this.db.exec(sql);
  }

  transaction<T>(fn: () => T): T {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const result = fn();
      this.db.exec('COMMIT');
      return result;
    } catch (error) {
      try {
        this.db.exec('ROLLBACK');
      } catch {
        // Rollback failure must not mask the original error.
      }
      throw error;
    }
  }

  close(): void {
    this.db.close();
  }
}

let singleton: Store | null = null;

export function store(): Store {
  if (!singleton) {
    singleton = new Store(resolvedDbPath());
    singleton.migrate();
  }
  return singleton;
}

export function createTestStore(): Store {
  const testStore = new Store(':memory:');
  testStore.migrate();
  return testStore;
}

export function resetForTests(): void {
  singleton = null;
}

export const nowIso = (): string => new Date().toISOString();

export function parseJson<T>(value: string | null | undefined, fallback: T): T {
  if (!value) return fallback;
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

export function dbFileLabel(): string {
  return env.dbPath ? path.basename(env.dbPath) : 'openbrands.db';
}
