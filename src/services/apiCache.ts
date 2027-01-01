interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

const memoryCache = new Map<string, CacheEntry<unknown>>();
const STORAGE_PREFIX = 'vh_api_cache_v1:';

export function getCached<T>(key: string, allowStale = false): T | null {
  const now = Date.now();
  const mem = memoryCache.get(key) as CacheEntry<T> | undefined;
  if (mem) {
    if (mem.expiresAt > now || allowStale) return mem.value;
    if (!allowStale) memoryCache.delete(key);
  }
  try {
    const raw = localStorage.getItem(STORAGE_PREFIX + key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CacheEntry<T>;
    if (!parsed || typeof parsed.expiresAt !== 'number') {
      localStorage.removeItem(STORAGE_PREFIX + key);
      return null;
    }
    if (parsed.expiresAt <= now && !allowStale) {
      return null;
    }
    memoryCache.set(key, parsed);
    return parsed.value;
  } catch {
    return null;
  }
}

export function setCached<T>(key: string, value: T, ttlMs: number): void {
  const entry: CacheEntry<T> = {
    value,
    expiresAt: Date.now() + ttlMs,
  };
  memoryCache.set(key, entry);
  try {
    localStorage.setItem(STORAGE_PREFIX + key, JSON.stringify(entry));
  } catch {
    // ignore storage quota errors; in-memory cache still works
  }
}

export function invalidateCache(keyOrPrefix: string, isPrefix = false): void {
  if (!isPrefix) {
    memoryCache.delete(keyOrPrefix);
    try {
      localStorage.removeItem(STORAGE_PREFIX + keyOrPrefix);
    } catch {
      // ignore
    }
    return;
  }
  for (const key of Array.from(memoryCache.keys())) {
    if (key.startsWith(keyOrPrefix)) {
      memoryCache.delete(key);
    }
  }
  try {
    const fullPrefix = STORAGE_PREFIX + keyOrPrefix;
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const k = localStorage.key(i);
      if (k && k.startsWith(fullPrefix)) {
        localStorage.removeItem(k);
      }
    }
  } catch {
    // ignore
  }
}
