const viewCache = new Map<string, unknown>();

export function getCachedViewData<T>(key: string): T | undefined {
  return viewCache.get(key) as T | undefined;
}

export function setCachedViewData<T>(key: string, value: T): void {
  viewCache.set(key, value);
}

export function clearViewDataCacheForTests(): void {
  viewCache.clear();
}
