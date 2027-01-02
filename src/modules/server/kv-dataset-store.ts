import {
  JsonDatabase,
  createSqlJsDatabaseEngine,
  dumpTablesToObject,
  restoreTablesFromObject,
} from '../store/json-database';
import { LATEST_MIGRATION_VERSION, runTaskMigrations } from '../store/migrations';

export interface KvNamespaceLike {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  get(key: string, type?: string): Promise<any>;
  put(key: string, value: string | Uint8Array | ArrayBuffer): Promise<void>;
}

export const KV_DATASET_VERSION_KEY = 'celerova:dataset:version';
export const KV_DATASET_CURRENT_KEY = 'celerova:dataset:current';
export const KV_DATASET_BINARY_KEY = 'celerova:dataset:sqlite';

const kvGlobal = globalThis as unknown as {
  __celerovaKvDb?: JsonDatabase;
  __celerovaKvVersion?: string;
  __celerovaKvLoading?: Promise<JsonDatabase>;
  __celerovaKvFlushQueue?: Promise<void>;
};

export function getCurrentKvDatabase(): JsonDatabase | undefined {
  return kvGlobal.__celerovaKvDb;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function kvPutWithRetry(kv: KvNamespaceLike, key: string, value: string | Uint8Array): Promise<void> {
  const delays = [0, 350, 900, 1800];
  for (let i = 0; i < delays.length; i++) {
    if (delays[i] > 0) await sleep(delays[i]);
    try {
      await kv.put(key, value);
      return;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const retryable = i < delays.length - 1 && /429|too many|rate|timeout|503|502|network/i.test(msg);
      if (!retryable) throw err;
    }
  }
}

async function writeBinarySnapshotToKv(kv: KvNamespaceLike, db: JsonDatabase): Promise<string> {
  const nextVersion = crypto.randomUUID();
  if (!db.raw.exportData) throw new Error("KV binary snapshot requires binary-capable SQL engine");
  const bytes = db.raw.exportData();
  await kvPutWithRetry(kv, KV_DATASET_BINARY_KEY, bytes);
  await kvPutWithRetry(kv, KV_DATASET_VERSION_KEY, nextVersion);
  kvGlobal.__celerovaKvVersion = nextVersion;
  return nextVersion;
}

export function flushKvDatasetIfDirty(kv: KvNamespaceLike): Promise<void> {
  const prev = kvGlobal.__celerovaKvFlushQueue ?? Promise.resolve();
  const next = prev.then(
    () => doFlush(kv),
    () => doFlush(kv),
  );
  kvGlobal.__celerovaKvFlushQueue = next.then(
    () => undefined,
    () => undefined,
  );
  return next;
}

async function doFlush(kv: KvNamespaceLike): Promise<void> {
  const db = kvGlobal.__celerovaKvDb;
  if (!db || !db.hasPendingWrites()) return;
  db.clearPendingWrites();
  try {
    await writeBinarySnapshotToKv(kv, db);
  } catch (err) {
    db.allDirty = true;
    throw err;
  }
}

export async function ensureKvDatasetLoaded(kv: KvNamespaceLike): Promise<JsonDatabase> {
  const remoteVersion = (await kv.get(KV_DATASET_VERSION_KEY)) as string | null;
  const currentDb = kvGlobal.__celerovaKvDb;
  if (currentDb && remoteVersion && kvGlobal.__celerovaKvVersion === remoteVersion) {
    return currentDb;
  }
  if (currentDb && currentDb.hasPendingWrites()) {
    await flushKvDatasetIfDirty(kv);
    const afterFlush = kvGlobal.__celerovaKvDb;
    if (afterFlush) return afterFlush;
  }

  if (!kvGlobal.__celerovaKvLoading) {
    kvGlobal.__celerovaKvLoading = loadFromKv(kv).finally(() => {
      kvGlobal.__celerovaKvLoading = undefined;
    });
  }
  return kvGlobal.__celerovaKvLoading;
}

async function loadFromKv(kv: KvNamespaceLike): Promise<JsonDatabase> {
  const version = (await kv.get(KV_DATASET_VERSION_KEY)) as string | null;
  const binary = (await kv.get(KV_DATASET_BINARY_KEY, 'arrayBuffer')) as ArrayBuffer | null;

  if (binary && binary.byteLength > 0) {
    const engine = await createSqlJsDatabaseEngine(new Uint8Array(binary));
    const db = new JsonDatabase(engine, null);
    const row = db.raw.get('SELECT MAX(version) AS v FROM schema_migration', []) as { v?: number | null } | undefined;
    if ((row?.v ?? 0) < LATEST_MIGRATION_VERSION) {
      runTaskMigrations(db);
    }
    db.clearPendingWrites();
    kvGlobal.__celerovaKvDb = db;
    kvGlobal.__celerovaKvVersion = version ?? (await writeBinarySnapshotToKv(kv, db));
    return db;
  }

  if (version) {
    const raw = (await kv.get(KV_DATASET_CURRENT_KEY)) as string | null;
    if (!raw) throw new Error('KV version pointer exists but dataset payload is missing');
    const engine = await createSqlJsDatabaseEngine();
    const db = new JsonDatabase(engine, null);
    const parsed = JSON.parse(raw) as { tables?: Record<string, Array<Record<string, unknown>>> };
    restoreTablesFromObject(db, parsed.tables ?? {}, runTaskMigrations);
    db.clearPendingWrites();
    kvGlobal.__celerovaKvDb = db;
    await writeBinarySnapshotToKv(kv, db);
    db.clearPendingWrites();
    return db;
  }

  const engine = await createSqlJsDatabaseEngine();
  const db = new JsonDatabase(engine, null);
  runTaskMigrations(db);
  db.clearPendingWrites();
  await writeBinarySnapshotToKv(kv, db);
  db.clearPendingWrites();
  kvGlobal.__celerovaKvDb = db;
  return db;
}

export function __resetKvDatasetStoreForTests(): void {
  const db = kvGlobal.__celerovaKvDb;
  kvGlobal.__celerovaKvDb = undefined;
  kvGlobal.__celerovaKvVersion = undefined;
  kvGlobal.__celerovaKvLoading = undefined;
  kvGlobal.__celerovaKvFlushQueue = undefined;
  try {
    db?.close();
  } catch {
    // ignore
  }
}

export function __buildBinarySnapshotFromJson(tables: Record<string, Array<Record<string, unknown>>>): Promise<Uint8Array> {
  return (async () => {
    const engine = await createSqlJsDatabaseEngine();
    const db = new JsonDatabase(engine, null);
    restoreTablesFromObject(db, tables, runTaskMigrations);
    db.clearPendingWrites();
    const bytes = engine.exportData();
    db.close();
    return bytes;
  })();
}

export { dumpTablesToObject };
