/// <reference path="../../types/node-sqlite.d.ts" />
/// <reference path="../../types/sqljs.d.ts" />
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync, type StatementSync } from 'node:sqlite';

export interface JsonRunResult {
  changes: number;
  lastInsertRowid: number | bigint;
}

interface JsonStatement {
  run(...params: unknown[]): JsonRunResult;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  get(...params: unknown[]): any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  all(...params: unknown[]): any[];
}

export interface SqlEngine {
  exec(sql: string): void;
  run(sql: string, params: unknown[]): JsonRunResult;
  get(sql: string, params: unknown[]): Record<string, unknown> | undefined;
  all(sql: string, params: unknown[]): Array<Record<string, unknown>>;
  exportData?(): Uint8Array;
  close(): void;
}

const VALID_IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/;

export function resolveJsonDirForDbPath(dbPath: string): string | null {
  if (process.env.TASK_JSON_DIR && process.env.TASK_JSON_DIR.trim()) {
    return path.resolve(process.env.TASK_JSON_DIR.trim());
  }
  if (!dbPath || dbPath === ':memory:') return null;
  const abs = path.resolve(dbPath);
  const base = abs.replace(/\.(sqlite3?|db)$/i, '');
  return `${base}-json`;
}

function quoteIdent(name: string): string {
  if (!VALID_IDENTIFIER.test(name)) throw new Error(`Invalid table identifier: ${name}`);
  return `"${name}"`;
}

function normalizeValue(value: unknown): unknown {
  if (value === undefined) return null;
  if (typeof value === 'boolean') return value ? 1 : 0;
  return value;
}

function normalizeNodeParams(params: unknown[]): unknown[] {
  if (params.length === 1 && Array.isArray(params[0])) {
    return (params[0] as unknown[]).map(normalizeValue);
  }
  return params.map(normalizeValue);
}

function toPlainRow(row: unknown): Record<string, unknown> {
  return { ...(row as Record<string, unknown>) };
}

function extractDirtyTable(sql: string): string | null {
  const trimmed = sql.trimStart();
  if (/^WITH\b/i.test(trimmed)) return null;
  const patterns = [
    /^INSERT(?:\s+OR\s+(?:REPLACE|ROLLBACK|ABORT|FAIL|IGNORE))?\s+INTO\s+["`]?([A-Za-z_][A-Za-z0-9_]*)["`]?/i,
    /^REPLACE\s+INTO\s+["`]?([A-Za-z_][A-Za-z0-9_]*)["`]?/i,
    /^UPDATE\s+(?:OR\s+(?:ROLLBACK|ABORT|FAIL|IGNORE)\s+)?["`]?([A-Za-z_][A-Za-z0-9_]*)["`]?/i,
    /^DELETE\s+FROM\s+["`]?([A-Za-z_][A-Za-z0-9_]*)["`]?/i,
  ];
  for (const re of patterns) {
    const m = re.exec(trimmed);
    if (m) return m[1];
  }
  return null;
}

export class NodeSqliteEngine implements SqlEngine {
  private db: DatabaseSync;
  private stmtCache = new Map<string, StatementSync>();

  constructor() {
    this.db = new DatabaseSync(':memory:');
    this.rawExec('PRAGMA foreign_keys = OFF');
  }

  rawExec(sql: string): void {
    this.db.exec(sql);
  }

  exec(sql: string): void {
    this.db.exec(sql);
  }

  private statement(sql: string): StatementSync {
    let s = this.stmtCache.get(sql);
    if (!s) {
      s = this.db.prepare(sql);
      this.stmtCache.set(sql, s);
    }
    return s;
  }

  run(sql: string, params: unknown[]): JsonRunResult {
    const result = this.statement(sql).run(...(normalizeNodeParams(params) as never[])) as {
      changes: number | bigint;
      lastInsertRowid: number | bigint;
    };
    return { changes: Number(result.changes), lastInsertRowid: result.lastInsertRowid };
  }

  get(sql: string, params: unknown[]): Record<string, unknown> | undefined {
    const row = this.statement(sql).get(...(normalizeNodeParams(params) as never[]));
    return row === undefined ? undefined : toPlainRow(row);
  }

  all(sql: string, params: unknown[]): Array<Record<string, unknown>> {
    return this.statement(sql).all(...(normalizeNodeParams(params) as never[])).map(toPlainRow);
  }

  close(): void {
    this.stmtCache.clear();
    this.db.close();
  }
}

type SqlJsStatementLike = {
  bind(p?: unknown): void;
  step(): boolean;
  getAsObject(): Record<string, unknown>;
  free(): boolean;
};

type SqlJsDbLike = {
  export(): Uint8Array;
  run(sql: string, p?: unknown): void;
  exec(sql: string): Array<{ columns: string[]; values: unknown[][] }>;
  prepare(sql: string): SqlJsStatementLike;
  close(): void;
};

export class SqlJsEngine implements SqlEngine {
  private db: SqlJsDbLike;
  private closed = false;

  constructor(db: SqlJsDbLike) {
    this.db = db;
    this.db.run('PRAGMA foreign_keys = OFF');
  }

  private static normalizeSqlJsParams(params: unknown[]): unknown {
    if (params.length === 0) return undefined;
    if (params.length === 1 && Array.isArray(params[0])) {
      return (params[0] as unknown[]).map(normalizeSqlJsValue);
    }
    if (params.length === 1 && params[0] !== null && typeof params[0] === 'object' && !(params[0] instanceof Uint8Array)) {
      const src = params[0] as Record<string, unknown>;
      const out: Record<string, unknown> = {};
      for (const [rawKey, v] of Object.entries(src)) {
        const base = rawKey.replace(/^[@:$]/, '');
        out[`@${base}`] = normalizeSqlJsValue(v);
        out[`:${base}`] = normalizeSqlJsValue(v);
        out[`$${base}`] = normalizeSqlJsValue(v);
      }
      return Object.keys(out).length > 0 ? out : undefined;
    }
    return params.map(normalizeSqlJsValue);
  }

  private runQuery<T>(sql: string, params: unknown[], collect: (stmt: SqlJsStatementLike) => T): T {
    const stmt = this.db.prepare(sql);
    try {
      const bindArgs = SqlJsEngine.normalizeSqlJsParams(params);
      if (bindArgs !== undefined) stmt.bind(bindArgs);
      return collect(stmt);
    } finally {
      stmt.free();
    }
  }

  exec(sql: string): void {
    this.db.exec(sql);
  }

  run(sql: string, params: unknown[]): JsonRunResult {
    this.runQuery(sql, params, (stmt) => {
      while (stmt.step()) {
        // drain any returned rows (e.g. INSERT ... RETURNING / PRAGMA)
      }
    });
    const meta = this.db.exec('SELECT changes() AS c, last_insert_rowid() AS lid');
    const row = meta[0]?.values[0] ?? [0, 0];
    return { changes: Number(row[0] ?? 0), lastInsertRowid: Number(row[1] ?? 0) };
  }

  get(sql: string, params: unknown[]): Record<string, unknown> | undefined {
    return this.runQuery(sql, params, (stmt) => {
      if (!stmt.step()) return undefined;
      return { ...stmt.getAsObject() };
    });
  }

  all(sql: string, params: unknown[]): Array<Record<string, unknown>> {
    return this.runQuery(sql, params, (stmt) => {
      const rows: Array<Record<string, unknown>> = [];
      while (stmt.step()) rows.push({ ...stmt.getAsObject() });
      return rows;
    });
  }

  exportData(): Uint8Array {
    return this.db.export();
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.db.close();
  }
}

function normalizeSqlJsValue(value: unknown): unknown {
  if (value === undefined) return null;
  if (typeof value === 'boolean') return value ? 1 : 0;
  if (typeof value === 'bigint') return Number(value);
  return value;
}

type SqlJsModule = {
  Database: new (data?: Uint8Array) => SqlJsDbLike;
};

let sqlJsInitPromise: Promise<SqlJsModule> | null = null;

async function loadSqlJsModule(): Promise<SqlJsModule> {
  const g = globalThis as {
    __CELOVA_SQLJS_MODULE__?: SqlJsModule;
    __CELOVA_INIT_SQLJS__?: () => Promise<SqlJsModule>;
  };
  if (g.__CELOVA_SQLJS_MODULE__) return g.__CELOVA_SQLJS_MODULE__;
  if (typeof navigator !== 'undefined' && navigator.userAgent === 'Cloudflare-Workers' && g.__CELOVA_INIT_SQLJS__) {
    const mod = await g.__CELOVA_INIT_SQLJS__();
    g.__CELOVA_SQLJS_MODULE__ = mod;
    return mod;
  }
  if (!sqlJsInitPromise) {
    sqlJsInitPromise = import('sql.js/dist/sql-asm.js').then(async (mod) => {
      const init = mod.default as unknown as () => Promise<SqlJsModule>;
      return init();
    });
  }
  return sqlJsInitPromise;
}

export async function createSqlJsDatabaseEngine(initialData?: Uint8Array): Promise<SqlJsEngine> {
  const SQL = await loadSqlJsModule();
  return new SqlJsEngine(new SQL.Database(initialData));
}

export async function createSqlJsEngine(initialData?: Uint8Array): Promise<SqlEngine> {
  return createSqlJsDatabaseEngine(initialData);
}

export class JsonDatabase {
  readonly raw: SqlEngine;
  readonly jsonDir: string | null;
  private dirtyTables = new Set<string>();
  allDirty = false;
  private txDepth = 0;
  restoring = false;
  private closed = false;
  private flushTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly exitFlush = () => {
    try {
      this.flushSync();
    } catch {
      // best-effort flush on process exit
    }
  };

  constructor(engine: SqlEngine, jsonDir: string | null) {
    this.raw = engine;
    this.jsonDir = jsonDir;
    if (jsonDir) {
      fs.mkdirSync(jsonDir, { recursive: true });
      process.on('exit', this.exitFlush);
    }
  }

  prepare(sql: string): JsonStatement {
    this.assertOpen();
    const db = this;
    return {
      run(...params: unknown[]) {
        const result = db.raw.run(sql, params);
        const table = extractDirtyTable(sql);
        if (table) db.markDirty(table);
        else if (!/^\s*(SELECT|PRAGMA|EXPLAIN)\b/i.test(sql)) db.allDirty = true;
        db.scheduleFlush();
        return result;
      },
      get(...params: unknown[]) {
        return db.raw.get(sql, params);
      },
      all(...params: unknown[]) {
        return db.raw.all(sql, params);
      },
    };
  }

  exec(sql: string): void {
    this.assertOpen();
    this.raw.exec(sql);
    this.allDirty = true;
    this.scheduleFlush();
  }

  pragma(source: string): void {
    this.raw.exec(`PRAGMA ${source}`);
  }

  transaction<TArgs extends unknown[], TResult>(fn: (...args: TArgs) => TResult): (...args: TArgs) => TResult {
    return (...args: TArgs): TResult => {
      this.assertOpen();
      const isOuter = this.txDepth === 0;
      const sp = `sp_celerova_${this.txDepth}`;
      this.raw.exec(isOuter ? 'BEGIN' : `SAVEPOINT ${sp}`);
      this.txDepth += 1;
      try {
        const result = fn(...args);
        this.txDepth -= 1;
        this.raw.exec(isOuter ? 'COMMIT' : `RELEASE SAVEPOINT ${sp}`);
        if (isOuter) this.flushSync();
        return result;
      } catch (err) {
        this.txDepth -= 1;
        try {
          this.raw.exec(isOuter ? 'ROLLBACK' : `ROLLBACK TO SAVEPOINT ${sp}`);
          if (!isOuter) this.raw.exec(`RELEASE SAVEPOINT ${sp}`);
        } catch {
          // preserve original error
        }
        if (isOuter) this.flushSync();
        throw err;
      }
    };
  }

  hasPendingWrites(): boolean {
    return this.allDirty || this.dirtyTables.size > 0;
  }

  markDirty(table: string): void {
    this.dirtyTables.add(table);
  }

  clearPendingWrites(): void {
    this.dirtyTables.clear();
    this.allDirty = false;
  }

  private scheduleFlush(): void {
    if (!this.jsonDir || this.restoring || this.txDepth > 0 || this.closed) return;
    if (this.flushTimer) return;
    this.flushTimer = setTimeout(() => {
      this.flushTimer = null;
      try {
        this.flushSync();
      } catch {
        // surfaced on next explicit flush/close
      }
    }, 20);
    if (typeof this.flushTimer.unref === 'function') this.flushTimer.unref();
  }

  listTableNames(): string[] {
    return this.raw
      .all("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name", [])
      .map((r) => String(r.name));
  }

  flushSync(): void {
    if (!this.jsonDir || this.closed || this.restoring) return;
    if (!this.hasPendingWrites()) return;
    if (this.flushTimer) {
      clearTimeout(this.flushTimer);
      this.flushTimer = null;
    }
    const allTableNames = this.listTableNames();
    const targets = this.allDirty ? allTableNames : allTableNames.filter((t) => this.dirtyTables.has(t));
    for (const table of targets) {
      if (!VALID_IDENTIFIER.test(table)) continue;
      const rows = this.raw.all(`SELECT * FROM ${quoteIdent(table)}`, []);
      const file = path.join(this.jsonDir, `${table}.json`);
      const tmpFile = `${file}.tmp-${process.pid}`;
      fs.writeFileSync(tmpFile, `${JSON.stringify(rows, null, 2)}\n`, 'utf8');
      fs.renameSync(tmpFile, file);
    }
    this.clearPendingWrites();
  }

  close(): void {
    if (this.closed) return;
    try {
      this.flushSync();
    } finally {
      this.closed = true;
      if (this.flushTimer) {
        clearTimeout(this.flushTimer);
        this.flushTimer = null;
      }
      process.off('exit', this.exitFlush);
      this.raw.close();
    }
  }

  private assertOpen(): void {
    if (this.closed) throw new Error('JsonDatabase is closed');
  }
}

function tableColumns(raw: SqlEngine, table: string): string[] {
  return raw.all(`PRAGMA table_info(${quoteIdent(table)})`, []).map((c) => String(c.name));
}

function insertRowsIntoTable(db: JsonDatabase, table: string, rows: Array<Record<string, unknown>>, validColumns: Set<string>): void {
  if (!Array.isArray(rows) || rows.length === 0) return;
  let lastKey = '';
  let stmt: JsonStatement | null = null;
  for (const row of rows) {
    const cols = Object.keys(row).filter((c) => validColumns.has(c) && VALID_IDENTIFIER.test(c));
    if (cols.length === 0) continue;
    const key = cols.join(',');
    if (!stmt || key !== lastKey) {
      const placeholders = cols.map(() => '?').join(', ');
      stmt = db.prepare(`INSERT OR REPLACE INTO ${quoteIdent(table)} (${cols.map(quoteIdent).join(', ')}) VALUES (${placeholders})`);
      lastKey = key;
    }
    stmt.run(...cols.map((c) => normalizeValue(row[c])));
  }
}

export function jsonDirHasData(jsonDir: string): boolean {
  if (!fs.existsSync(jsonDir)) return false;
  return fs.readdirSync(jsonDir).some((f) => /^[A-Za-z_][A-Za-z0-9_]*\.json$/.test(f));
}

export function dumpTablesToObject(db: JsonDatabase): Record<string, Array<Record<string, unknown>>> {
  const out: Record<string, Array<Record<string, unknown>>> = {};
  for (const table of db.listTableNames()) {
    if (!VALID_IDENTIFIER.test(table)) continue;
    out[table] = db.raw.all(`SELECT * FROM ${quoteIdent(table)}`, []);
  }
  return out;
}

export function restoreTablesFromObject(
  db: JsonDatabase,
  tables: Record<string, Array<Record<string, unknown>>>,
  runMigrations: (db: JsonDatabase) => void,
): void {
  db.restoring = true;
  try {
    runMigrations(db);
    const destTables = new Set(db.listTableNames());
    db.raw.exec('PRAGMA foreign_keys = OFF');
    for (const [table, rows] of Object.entries(tables || {})) {
      if (!VALID_IDENTIFIER.test(table) || !destTables.has(table) || !Array.isArray(rows)) continue;
      db.raw.exec(`DELETE FROM ${quoteIdent(table)}`);
      insertRowsIntoTable(db, table, rows, new Set(tableColumns(db.raw, table)));
    }
    db.raw.exec('PRAGMA foreign_keys = OFF');
    runMigrations(db);
  } finally {
    db.restoring = false;
    db.clearPendingWrites();
  }
}

export function restoreJsonDirIntoDb(db: JsonDatabase, jsonDir: string, runMigrations: (db: JsonDatabase) => void): void {
  const tables: Record<string, Array<Record<string, unknown>>> = {};
  if (fs.existsSync(jsonDir)) {
    for (const file of fs.readdirSync(jsonDir)) {
      if (!/^[A-Za-z_][A-Za-z0-9_]*\.json$/.test(file)) continue;
      tables[file.replace(/\.json$/, '')] = JSON.parse(fs.readFileSync(path.join(jsonDir, file), 'utf8'));
    }
  }
  restoreTablesFromObject(db, tables, runMigrations);
  db.allDirty = true;
  db.flushSync();
}

export function importLegacySqliteIntoDb(db: JsonDatabase, sqlitePath: string, runMigrations: (db: JsonDatabase) => void): void {
  const tables: Record<string, Array<Record<string, unknown>>> = {};
  const legacy = new DatabaseSync(sqlitePath, { readOnly: true });
  try {
    const legacyTables = legacy.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all() as Array<{ name: string }>;
    for (const r of legacyTables) {
      const name = String(r.name);
      if (!VALID_IDENTIFIER.test(name)) continue;
      tables[name] = legacy.prepare(`SELECT * FROM ${quoteIdent(name)}`).all().map(toPlainRow);
    }
  } finally {
    legacy.close();
  }

  db.restoring = true;
  try {
    runMigrations(db);
    const destTables = new Set(db.listTableNames());
    db.raw.exec('PRAGMA foreign_keys = OFF');
    for (const [table, rows] of Object.entries(tables)) {
      if (!destTables.has(table)) continue;
      db.raw.exec(`DELETE FROM ${quoteIdent(table)}`);
      insertRowsIntoTable(db, table, rows, new Set(tableColumns(db.raw, table)));
    }
    if (!('schema_migration' in tables)) {
      db.raw.exec('DELETE FROM schema_migration');
    }
    db.raw.exec('PRAGMA foreign_keys = OFF');
    runMigrations(db);
  } finally {
    db.restoring = false;
  }
  db.allDirty = true;
  db.flushSync();
}
