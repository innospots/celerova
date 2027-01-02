import { afterEach, describe, expect, it } from 'vitest';

import {
  KV_DATASET_BINARY_KEY,
  KV_DATASET_VERSION_KEY,
  __resetKvDatasetStoreForTests,
  ensureKvDatasetLoaded,
  flushKvDatasetIfDirty,
  type KvNamespaceLike,
} from '../src/modules/server/kv-dataset-store';
import { getDefaultTaskDatabase } from '../src/modules/server/default-handlers';

class FakeKv implements KvNamespaceLike {
  data = new Map<string, string | Uint8Array>();

  async get(key: string, type?: string): Promise<unknown> {
    const v = this.data.get(key);
    if (v === undefined) return null;
    if (type === "arrayBuffer") {
      if (typeof v === "string") return null;
      return v.buffer.slice(v.byteOffset, v.byteOffset + v.byteLength);
    }
    return typeof v === "string" ? v : null;
  }

  async put(key: string, value: string | Uint8Array): Promise<void> {
    this.data.set(key, value);
  }
}

afterEach(() => {
  __resetKvDatasetStoreForTests();
});

describe('KV JSON 数据集加载与落盘', () => {
  it('空 KV 初始化写入快照，写入变更后跨实例（模拟新 isolate）可从 KV 恢复', async () => {
    const kv = new FakeKv();
    const db1 = await ensureKvDatasetLoaded(kv);
    expect(kv.data.has(KV_DATASET_BINARY_KEY)).toBe(true);
    expect(kv.data.has(KV_DATASET_VERSION_KEY)).toBe(true);
    expect(db1.hasPendingWrites()).toBe(false);

    const handlersDb = getDefaultTaskDatabase();
    expect(handlersDb).toBe(db1);
    db1.prepare(
      "INSERT OR REPLACE INTO principal (id, kind, name, status, created_at, updated_at) VALUES (?, 'user', ?, 'active', ?, ?)",
    ).run('kv-test-user-1', 'KV 测试成员', new Date().toISOString(), new Date().toISOString());
    expect(db1.hasPendingWrites()).toBe(true);

    const versionBefore = kv.data.get(KV_DATASET_VERSION_KEY)!;
    await flushKvDatasetIfDirty(kv);
    expect(db1.hasPendingWrites()).toBe(false);
    expect(kv.data.get(KV_DATASET_VERSION_KEY)).not.toBe(versionBefore);

    const versionAfterFirst = kv.data.get(KV_DATASET_VERSION_KEY)!;
    await flushKvDatasetIfDirty(kv);
    expect(kv.data.get(KV_DATASET_VERSION_KEY)).toBe(versionAfterFirst);

    __resetKvDatasetStoreForTests();
    const db2 = await ensureKvDatasetLoaded(kv);
    const row = db2.prepare('SELECT name FROM principal WHERE id = ?').get('kv-test-user-1') as { name: string };
    expect(row.name).toBe('KV 测试成员');

    const dbCached = await ensureKvDatasetLoaded(kv);
    expect(dbCached).toBe(db2);
  });
});
