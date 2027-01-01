export const DEFAULT_API_TIMEOUT_MS = 10_000;
export const DEFAULT_UPLOAD_TIMEOUT_MS = 15_000;
export const DEFAULT_RETRY_COUNT = 2; // 3 total attempts (initial + 2 retries)
const RETRY_DELAYS_MS = [500, 1500, 3000];
const RETRYABLE_STATUS_CODES = new Set([502, 503, 504]);

const STALE_CACHE_PREFIX = 'vh_swr_cache_v1:';

export type NetworkConnectionState = 'online' | 'offline' | 'reconnecting';

export interface NetworkStatusSnapshot {
  state: NetworkConnectionState;
  connected: boolean;
  connectionType: string;
  consecutiveFailures: number;
  lastErrorAt: number | null;
  lastSuccessAt: number | null;
}

type NetworkListener = (snapshot: NetworkStatusSnapshot) => void;

const networkListeners = new Set<NetworkListener>();
const statusState: NetworkStatusSnapshot = {
  state: typeof navigator !== 'undefined' && navigator.onLine === false ? 'offline' : 'online',
  connected: typeof navigator !== 'undefined' ? navigator.onLine !== false : true,
  connectionType: 'unknown',
  consecutiveFailures: 0,
  lastErrorAt: null,
  lastSuccessAt: null,
};

function notifyNetworkListeners(): void {
  const snapshot: NetworkStatusSnapshot = { ...statusState };
  for (const fn of networkListeners) {
    try {
      fn(snapshot);
    } catch {
      // ignore listener errors
    }
  }
}

export function getNetworkStatus(): NetworkStatusSnapshot {
  return { ...statusState };
}

export function subscribeNetworkStatus(listener: NetworkListener): () => void {
  networkListeners.add(listener);
  listener(getNetworkStatus());
  return () => {
    networkListeners.delete(listener);
  };
}

export function updatePlatformNetworkStatus(connected: boolean, connectionType?: string): void {
  const changed =
    statusState.connected !== connected ||
    (connectionType !== undefined && statusState.connectionType !== connectionType);

  statusState.connected = connected;
  if (connectionType !== undefined) {
    statusState.connectionType = connectionType;
  }

  if (!connected) {
    statusState.state = 'offline';
  } else if (statusState.consecutiveFailures > 0) {
    statusState.state = 'reconnecting';
  } else {
    statusState.state = 'online';
  }

  if (changed) {
    notifyNetworkListeners();
  }
}

export function markNetworkReconnecting(): void {
  if (statusState.state === 'reconnecting') return;
  statusState.state = 'reconnecting';
  notifyNetworkListeners();
}

export function reportNetworkSuccess(): void {
  statusState.lastSuccessAt = Date.now();
  const prevState = statusState.state;
  const prevFailures = statusState.consecutiveFailures;
  statusState.consecutiveFailures = 0;
  statusState.connected = true;
  statusState.state = 'online';
  if (prevState !== 'online' || prevFailures > 0) {
    notifyNetworkListeners();
  }
}

export function reportNetworkFailure(): void {
  statusState.lastErrorAt = Date.now();
  statusState.consecutiveFailures += 1;
  const prevState = statusState.state;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    statusState.connected = false;
    statusState.state = 'offline';
  } else if (statusState.consecutiveFailures >= 2) {
    statusState.state = 'reconnecting';
  }
  if (prevState !== statusState.state) {
    notifyNetworkListeners();
  }
}

// --- Stale-while-revalidate local cache ---

interface StoredCacheEntry<T> {
  data: T;
  savedAt: number;
  expiresAt: number;
}

const memorySwrCache = new Map<string, StoredCacheEntry<unknown>>();

export function readSwrCache<T>(key: string, allowStale = true): { data: T; stale: boolean } | null {
  const now = Date.now();
  const mem = memorySwrCache.get(key) as StoredCacheEntry<T> | undefined;
  if (mem) {
    const stale = mem.expiresAt <= now;
    if (!stale || allowStale) {
      return { data: mem.data, stale };
    }
  }
  try {
    const raw = localStorage.getItem(STALE_CACHE_PREFIX + key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredCacheEntry<T>;
    if (!parsed || typeof parsed.savedAt !== 'number') return null;
    memorySwrCache.set(key, parsed);
    const stale = parsed.expiresAt <= now;
    if (!stale || allowStale) {
      return { data: parsed.data, stale };
    }
    return null;
  } catch {
    return null;
  }
}

export function writeSwrCache<T>(key: string, data: T, ttlMs: number): void {
  const now = Date.now();
  const entry: StoredCacheEntry<T> = {
    data,
    savedAt: now,
    expiresAt: now + ttlMs,
  };
  memorySwrCache.set(key, entry);
  try {
    localStorage.setItem(STALE_CACHE_PREFIX + key, JSON.stringify(entry));
  } catch {
    // ignore storage quota errors; memory cache still works
  }
}

// --- Core resilient fetch ---

export interface ResilientFetchOptions extends RequestInit {
  /** Hard timeout per attempt in ms. Defaults to 10000ms (API) or 15000ms (uploads). */
  timeoutMs?: number;
  /** Number of retry attempts after the initial request. Defaults to 2 (3 total tries). */
  retries?: number;
  /** Additional HTTP status codes to retry on besides 502/503/504. */
  retryStatuses?: number[];
  /** Custom retry delays in ms. Defaults to [500, 1500, 3000]. */
  retryDelaysMs?: number[];
  /** Whether failures/successes should update the global connectivity banner state. */
  trackNetworkState?: boolean;
  /** Mark this request as a file upload (increases default timeout to 15000ms). */
  isUpload?: boolean;
}

export class NetworkTimeoutError extends Error {
  readonly timeoutMs: number;
  constructor(timeoutMs: number) {
    super(`Таймаут запроса (${Math.round(timeoutMs / 1000)} сек).`);
    this.name = 'NetworkTimeoutError';
    this.timeoutMs = timeoutMs;
  }
}

function sleep(ms: number, signal?: AbortSignal | null): Promise<void> {
  if (signal?.aborted) {
    return Promise.reject(new DOMException('Aborted', 'AbortError'));
  }
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      window.clearTimeout(timer);
      reject(new DOMException('Aborted', 'AbortError'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function isAbortError(err: unknown): boolean {
  return err instanceof DOMException && err.name === 'AbortError';
}

export async function resilientFetch(
  input: string | URL,
  options: ResilientFetchOptions = {}
): Promise<Response> {
  const {
    timeoutMs = options.isUpload ? DEFAULT_UPLOAD_TIMEOUT_MS : DEFAULT_API_TIMEOUT_MS,
    retries = DEFAULT_RETRY_COUNT,
    retryStatuses,
    retryDelaysMs = RETRY_DELAYS_MS,
    trackNetworkState = true,
    isUpload: _isUpload,
    signal: externalSignal,
    ...fetchInit
  } = options;

  const extraRetrySet = retryStatuses ? new Set(retryStatuses) : null;
  const shouldRetryStatus = (status: number) =>
    RETRYABLE_STATUS_CODES.has(status) || Boolean(extraRetrySet?.has(status));

  let lastError: unknown = null;

  for (let attempt = 0; attempt <= retries; attempt++) {
    if (externalSignal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }

    const controller = new AbortController();
    let timedOut = false;

    const onExternalAbort = () => controller.abort();
    externalSignal?.addEventListener('abort', onExternalAbort, { once: true });

    const timeoutId = window.setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);

    try {
      const response = await fetch(input, {
        ...fetchInit,
        signal: controller.signal,
      });

      if (shouldRetryStatus(response.status) && attempt < retries && !externalSignal?.aborted) {
        const delay = retryDelaysMs[attempt] ?? retryDelaysMs[retryDelaysMs.length - 1] ?? 1500;
        await sleep(delay, externalSignal);
        continue;
      }

      if (trackNetworkState) {
        if (response.status >= 502 && response.status <= 504) {
          reportNetworkFailure();
        } else {
          reportNetworkSuccess();
        }
      }

      return response;
    } catch (err) {
      if (externalSignal?.aborted) {
        throw new DOMException('Aborted', 'AbortError');
      }

      lastError = timedOut ? new NetworkTimeoutError(timeoutMs) : err;

      if (attempt < retries) {
        const delay = retryDelaysMs[attempt] ?? retryDelaysMs[retryDelaysMs.length - 1] ?? 1500;
        try {
          await sleep(delay, externalSignal);
          continue;
        } catch (abortErr) {
          throw abortErr;
        }
      }

      if (trackNetworkState && !isAbortError(err)) {
        reportNetworkFailure();
      } else if (trackNetworkState && timedOut) {
        reportNetworkFailure();
      }
    } finally {
      window.clearTimeout(timeoutId);
      externalSignal?.removeEventListener('abort', onExternalAbort);
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error('Нет связи с сервером. Проверьте интернет или VPN.');
}

export interface ResilientJsonResult<T> {
  data: T;
  fromCache: boolean;
  stale: boolean;
}

/**
 * Fetches JSON via resilientFetch with optional stale-while-revalidate fallback.
 * When offline or when all retries fail, returns the last cached response instead of breaking UI.
 */
export async function resilientFetchJson<T>(
  input: string | URL,
  options: ResilientFetchOptions & {
    cacheKey?: string;
    cacheTtlMs?: number;
    forceRefresh?: boolean;
  } = {}
): Promise<ResilientJsonResult<T>> {
  const { cacheKey, cacheTtlMs = 10 * 60 * 1000, forceRefresh = false, ...fetchOpts } = options;

  if (cacheKey && !forceRefresh) {
    const fresh = readSwrCache<T>(cacheKey, false);
    if (fresh) {
      return { data: fresh.data, fromCache: true, stale: false };
    }
  }

  try {
    const res = await resilientFetch(input, fetchOpts);
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const data = (await res.json()) as T;
    if (cacheKey) {
      writeSwrCache(cacheKey, data, cacheTtlMs);
    }
    return { data, fromCache: false, stale: false };
  } catch (err) {
    if (cacheKey) {
      const stale = readSwrCache<T>(cacheKey, true);
      if (stale) {
        return { data: stale.data, fromCache: true, stale: true };
      }
    }
    throw err;
  }
}

export interface EndpointProbeResult {
  ok: boolean;
  latencyMs: number | null;
  status?: number;
  error?: string;
}

/**
 * Lightweight latency probe for the "Сеть и диагностика" screen.
 */
export async function probeEndpoint(
  url: string,
  options: { timeoutMs?: number; method?: string; mode?: RequestMode } = {}
): Promise<EndpointProbeResult> {
  const start = typeof performance !== 'undefined' ? performance.now() : Date.now();
  try {
    const res = await resilientFetch(url, {
      method: options.method ?? 'GET',
      mode: options.mode,
      cache: 'no-store',
      timeoutMs: options.timeoutMs ?? 6000,
      retries: 0,
      trackNetworkState: false,
    });
    const end = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const latencyMs = Math.max(1, Math.round(end - start));
    if (res.type === 'opaque') {
      return { ok: true, latencyMs };
    }
    return {
      ok: res.ok || res.status < 500,
      latencyMs,
      status: res.status,
      error: res.ok ? undefined : `HTTP ${res.status}`,
    };
  } catch (err) {
    return {
      ok: false,
      latencyMs: null,
      error: err instanceof Error ? err.message : 'Нет ответа',
    };
  }
}
