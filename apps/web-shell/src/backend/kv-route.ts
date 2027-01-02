import {
  ensureKvDatasetLoaded,
  flushKvDatasetIfDirty,
  type KvNamespaceLike,
} from "../../../../src/modules/server/kv-dataset-store";

async function resolveKvNamespace(): Promise<KvNamespaceLike | null> {
  if (typeof navigator === "undefined" || navigator.userAgent !== "Cloudflare-Workers") return null;
  try {
    const mod = await import("@opennextjs/cloudflare");
    const ctx = mod.getCloudflareContext({ async: false });
    const env = (ctx?.env ?? {}) as Record<string, unknown>;
    const kv = env.TASK_KV as KvNamespaceLike | undefined;
    if (kv && typeof kv.get === "function" && typeof kv.put === "function") return kv;
    return null;
  } catch {
    return null;
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function withKvRoute<H extends (...args: any[]) => any>(handler: H): H {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return (async (...args: any[]) => {
    const kv = await resolveKvNamespace();
    if (!kv) return handler(...args);
    await ensureKvDatasetLoaded(kv);
    const result = await handler(...args);
    await flushKvDatasetIfDirty(kv);
    return result;
  }) as unknown as H;
}
