import { getNetworkConfig, normalizeHttpUrl } from './config';
import { networkDb, type HttpCacheRecord } from './db';

export const JSON_TIMEOUT_MS = 10_000;
export const UPLOAD_TIMEOUT_MS = 20_000;
export const DEFAULT_MAX_RETRIES = 2; // 3 total attempts (initial + 2 retries)

const BASE_RETRY_DELAY_MS = 450;
const MAX_RETRY_DELAY_MS = 5_000;
const RETRY_JITTER_MS = 320;
const RETRYABLE_HTTP_STATUSES = new Set([502, 503, 504]);
const IDEMPOTENT_METHODS = new Set(['GET', 'HEAD', 'OPTIONS', 'PUT', 'DELETE']);

const DEFAULT_SWR_TTL_MS = 5 * 60 * 1000; // 5 min fresh
const DEFAULT_SWR_STALE_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days offline fallback

export type NetworkErrorCode =
  | 'OFFLINE'
  | 'TIMEOUT'
  | 'NETWORK_ERROR'
  | 'SERVER_ERROR'
  | 'AUTH_ERROR'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'VALIDATION_ERROR'
  | 'PAYLOAD_TOO_LARGE'
  | 'RATE_LIMIT'
  | 'ABORTED'
  | 'PARSE_ERROR'
  | 'UNKNOWN';

export interface NetworkErrorOptions {
  code: NetworkErrorCode;
  message: string;
  status?: number | null;
  isOffline?: boolean;
  isRetryable?: boolean;
  serverCode?: string;
  url?: string;
  method?: string;
  rawDetail?: string;
  cause?: unknown;
}

export class NetworkError extends Error {
  readonly code: NetworkErrorCode;
  readonly status: number | null;
  readonly isOffline: boolean;
  readonly isRetryable: boolean;
  readonly serverCode?: string;
  readonly url?: string;
  readonly method?: string;
  readonly rawDetail?: string;

  constructor(options: NetworkErrorOptions) {
    super(options.message);
    this.name = 'NetworkError';
    this.code = options.code;
    this.status = options.status ?? null;
    this.isOffline = Boolean(options.isOffline);
    this.isRetryable = Boolean(options.isRetryable);
    this.serverCode = options.serverCode;
    this.url = options.url;
    this.method = options.method;
    this.rawDetail = options.rawDetail;
    if (options.cause !== undefined) {
      this.cause = options.cause;
    }
  }
}

export function isNetworkError(err: unknown): err is NetworkError {
  return err instanceof NetworkError;
}

export function normalizeNetworkError(
  err: unknown,
  fallbackMessage = 'Нет связи с сервером. Проверьте интернет или настройки VPN.',
  context?: { url?: string; method?: string }
): NetworkError {
  if (err instanceof NetworkError) {
    if ((context?.url && !err.url) || (context?.method && !err.method)) {
      return new NetworkError({
        code: err.code,
        message: err.message,
        status: err.status,
        isOffline: err.isOffline,
        isRetryable: err.isRetryable,
        serverCode: err.serverCode,
        url: err.url ?? context?.url,
        method: err.method ?? context?.method,
        rawDetail: err.rawDetail,
        cause: err.cause,
      });
    }
    return err;
  }

  const rawDetail =
    err instanceof Error ? `${err.name}: ${err.message}` : err !== undefined ? String(err) : undefined;

  if (err instanceof DOMException && err.name === 'AbortError') {
    return new NetworkError({
      code: 'ABORTED',
      message: 'Запрос отменён.',
      status: null,
      isOffline: false,
      isRetryable: false,
      url: context?.url,
      method: context?.method,
      rawDetail,
      cause: err,
    });
  }

  const browserOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
  if (browserOffline) {
    return new NetworkError({
      code: 'OFFLINE',
      message: 'Устройство офлайн. Проверьте мобильный интернет, Wi-Fi или VPN.',
      status: null,
      isOffline: true,
      isRetryable: true,
      url: context?.url,
      method: context?.method,
      rawDetail: rawDetail || 'navigator.onLine === false',
      cause: err,
    });
  }

  if (err instanceof TypeError) {
    return new NetworkError({
      code: 'NETWORK_ERROR',
      message: fallbackMessage,
      status: null,
      isOffline: true,
      isRetryable: true,
      url: context?.url,
      method: context?.method,
      rawDetail,
      cause: err,
    });
  }

  if (err instanceof Error) {
    return new NetworkError({
      code: 'UNKNOWN',
      message: err.message || fallbackMessage,
      status: null,
      isOffline: false,
      isRetryable: false,
      url: context?.url,
      method: context?.method,
      rawDetail,
      cause: err,
    });
  }

  return new NetworkError({
    code: 'UNKNOWN',
    message: fallbackMessage,
    status: null,
    isOffline: true,
    isRetryable: false,
    url: context?.url,
    method: context?.method,
    rawDetail,
  });
}

export function buildHttpStatusError(
  status: number,
  bodyData?: { error?: unknown; code?: unknown } | null,
  context?: { url?: string; method?: string; rawText?: string }
): NetworkError {
  const serverMessage =
    bodyData && typeof bodyData.error === 'string' && bodyData.error.trim()
      ? bodyData.error.trim()
      : null;
  const serverCode =
    bodyData && typeof bodyData.code === 'string' ? bodyData.code : undefined;
  const rawDetail =
    serverMessage ||
    (context?.rawText ? context.rawText.slice(0, 180) : undefined) ||
    `HTTP ${status}`;
  const meta = {
    url: context?.url,
    method: context?.method,
    rawDetail,
  };

  if (status === 401) {
    return new NetworkError({
      code: 'AUTH_ERROR',
      status,
      serverCode,
      isOffline: false,
      isRetryable: false,
      message: serverMessage || 'Сессия истекла. Выполните вход снова.',
      ...meta,
    });
  }
  if (status === 403) {
    return new NetworkError({
      code: 'FORBIDDEN',
      status,
      serverCode,
      isOffline: false,
      isRetryable: false,
      message: serverMessage || 'Недостаточно прав для выполнения действия.',
      ...meta,
    });
  }
  if (status === 404) {
    return new NetworkError({
      code: 'NOT_FOUND',
      status,
      serverCode,
      isOffline: false,
      isRetryable: false,
      message: serverMessage || 'Запрашиваемый эндпоинт или ресурс не найден (404).',
      ...meta,
    });
  }
  if (status === 409) {
    return new NetworkError({
      code: 'CONFLICT',
      status,
      serverCode,
      isOffline: false,
      isRetryable: false,
      message: serverMessage || 'Конфликт данных на сервере (409).',
      ...meta,
    });
  }
  if (status === 413) {
    return new NetworkError({
      code: 'PAYLOAD_TOO_LARGE',
      status,
      serverCode,
      isOffline: false,
      isRetryable: false,
      message: serverMessage || 'Файл или запрос превышает допустимый размер (413).',
      ...meta,
    });
  }
  if (status === 429) {
    return new NetworkError({
      code: 'RATE_LIMIT',
      status,
      serverCode,
      isOffline: false,
      isRetryable: false,
      message: serverMessage || 'Слишком много запросов (429). Подождите немного.',
      ...meta,
    });
  }
  if (status >= 400 && status < 500) {
    return new NetworkError({
      code: 'VALIDATION_ERROR',
      status,
      serverCode,
      isOffline: false,
      isRetryable: false,
      message: serverMessage || `Некорректный запрос (${status}).`,
      ...meta,
    });
  }
  if (RETRYABLE_HTTP_STATUSES.has(status)) {
    return new NetworkError({
      code: 'SERVER_ERROR',
      status,
      serverCode,
      isOffline: false,
      isRetryable: true,
      message:
        serverMessage ||
        `Сервер или прокси временно недоступен (${status}). Проверьте VPN или повторите позже.`,
      ...meta,
    });
  }
  return new NetworkError({
    code: 'SERVER_ERROR',
    status,
    serverCode,
    isOffline: false,
    isRetryable: false,
    message: serverMessage || `Внутренняя ошибка сервера (${status}).`,
    ...meta,
  });
}

// ============================================================================
// Global HTTP Transport Connectivity State
// ============================================================================

export type TransportConnectionState = 'online' | 'offline' | 'reconnecting';

export interface TransportStatusSnapshot {
  state: TransportConnectionState;
  connected: boolean;
  connectionType: string;
  consecutiveFailures: number;
  lastErrorAt: number | null;
  lastSuccessAt: number | null;
}

type TransportListener = (snapshot: TransportStatusSnapshot) => void;

const transportListeners = new Set<TransportListener>();

const transportStatus: TransportStatusSnapshot = {
  state: typeof navigator !== 'undefined' && navigator.onLine === false ? 'offline' : 'online',
  connected: typeof navigator !== 'undefined' ? navigator.onLine !== false : true,
  connectionType: 'unknown',
  consecutiveFailures: 0,
  lastErrorAt: null,
  lastSuccessAt: null,
};

function emitTransportStatus(): void {
  const snap: TransportStatusSnapshot = { ...transportStatus };
  for (const fn of transportListeners) {
    try {
      fn(snap);
    } catch {
      // ignore
    }
  }
}

export function getTransportStatus(): TransportStatusSnapshot {
  return { ...transportStatus };
}

export function subscribeTransportStatus(listener: TransportListener): () => void {
  transportListeners.add(listener);
  listener(getTransportStatus());
  return () => {
    transportListeners.delete(listener);
  };
}

export function updatePlatformNetworkStatus(connected: boolean, connectionType?: string): void {
  const prevState = transportStatus.state;
  const prevConnected = transportStatus.connected;
  const prevType = transportStatus.connectionType;

  transportStatus.connected = connected;
  if (connectionType !== undefined) {
    transportStatus.connectionType = connectionType;
  }

  if (!connected) {
    transportStatus.state = 'offline';
  } else if (transportStatus.consecutiveFailures > 0) {
    transportStatus.state = 'reconnecting';
  } else {
    transportStatus.state = 'online';
  }

  if (
    prevState !== transportStatus.state ||
    prevConnected !== transportStatus.connected ||
    prevType !== transportStatus.connectionType
  ) {
    emitTransportStatus();
  }
}

export function markTransportReconnecting(): void {
  if (!transportStatus.connected) return;
  if (transportStatus.state === 'reconnecting') return;
  transportStatus.state = 'reconnecting';
  emitTransportStatus();
}

export function reportTransportSuccess(): void {
  const prevState = transportStatus.state;
  const prevFailures = transportStatus.consecutiveFailures;
  transportStatus.lastSuccessAt = Date.now();
  transportStatus.consecutiveFailures = 0;
  transportStatus.connected = true;
  transportStatus.state = 'online';
  if (prevState !== 'online' || prevFailures > 0) {
    emitTransportStatus();
  }
}

export function reportTransportFailure(isOfflineError: boolean): void {
  const prevState = transportStatus.state;
  transportStatus.lastErrorAt = Date.now();
  transportStatus.consecutiveFailures += 1;

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    transportStatus.connected = false;
    transportStatus.state = 'offline';
  } else if (
    (isOfflineError && transportStatus.consecutiveFailures >= 2) ||
    transportStatus.consecutiveFailures >= 3
  ) {
    transportStatus.state = 'offline';
  } else if (transportStatus.consecutiveFailures >= 1) {
    transportStatus.state = 'reconnecting';
  }

  if (prevState !== transportStatus.state) {
    emitTransportStatus();
  }
}

// ============================================================================
// Stale-While-Revalidate (SWR) L1 (Memory) + L2 (IndexedDB) Cache
// ============================================================================

const memoryCache = new Map<string, HttpCacheRecord>();
const inFlightRevalidations = new Map<string, Promise<unknown>>();

export async function readSwrCacheEntry<T>(
  key: string
): Promise<{ data: T; stale: boolean; savedAt: number } | null> {
  const now = Date.now();
  let record = memoryCache.get(key);

  if (!record) {
    try {
      record = await networkDb.httpCache.get(key);
      if (record) {
        memoryCache.set(key, record);
      }
    } catch {
      // IndexedDB unavailable; rely on memory cache
    }
  }

  if (!record) return null;
  if (record.staleUntil <= now) {
    memoryCache.delete(key);
    void networkDb.httpCache.delete(key).catch(() => {});
    return null;
  }

  return {
    data: record.data as T,
    stale: record.expiresAt <= now,
    savedAt: record.savedAt,
  };
}

export function readSwrMemorySync<T>(
  key: string
): { data: T; stale: boolean; savedAt: number } | null {
  const record = memoryCache.get(key);
  if (!record) return null;
  const now = Date.now();
  if (record.staleUntil <= now) {
    memoryCache.delete(key);
    return null;
  }
  return {
    data: record.data as T,
    stale: record.expiresAt <= now,
    savedAt: record.savedAt,
  };
}

export async function writeSwrCacheEntry<T>(
  key: string,
  data: T,
  ttlMs = DEFAULT_SWR_TTL_MS,
  staleTtlMs = DEFAULT_SWR_STALE_TTL_MS
): Promise<void> {
  const now = Date.now();
  const record: HttpCacheRecord = {
    key,
    data,
    savedAt: now,
    expiresAt: now + ttlMs,
    staleUntil: now + Math.max(ttlMs, staleTtlMs),
  };
  memoryCache.set(key, record);
  try {
    await networkDb.httpCache.put(record);
  } catch {
    // ignore storage errors
  }
}

export async function invalidateSwrCache(keyOrPrefix: string, isPrefix = false): Promise<void> {
  if (!isPrefix) {
    memoryCache.delete(keyOrPrefix);
    try {
      await networkDb.httpCache.delete(keyOrPrefix);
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
    await networkDb.httpCache.where('key').startsWith(keyOrPrefix).delete();
  } catch {
    // ignore
  }
}

// ============================================================================
// Core Resilient Fetch & Unified apiClient
// ============================================================================

export interface ApiRequestOptions extends Omit<RequestInit, 'body'> {
  baseUrl?: string;
  body?: BodyInit | Record<string, unknown> | null;
  /** Hard timeout per attempt in ms. Defaults to 10s (JSON) or 20s (file/photo uploads). */
  timeoutMs?: number;
  /** Max retries after initial attempt (2-3). Defaults to 2 (3 total attempts) for idempotent calls, 0 otherwise. */
  retries?: number;
  /** Additional retryable HTTP status codes besides 502/503/504. */
  retryStatuses?: number[];
  /** Explicit idempotency flag allowing safe retries on POST mutations. */
  idempotent?: boolean;
  /** Unique client mutation ID (attaches X-Client-Id header and enables safe idempotent retries). */
  clientId?: string;
  /** Marks request as photo/file/backup upload (20s timeout). */
  isUpload?: boolean;
  /** Bearer access token. */
  accessToken?: string;
  /** Whether request outcome updates global connectivity banner state. Defaults to true. */
  trackNetworkState?: boolean;
}

export interface SwrGetOptions<T> extends Omit<ApiRequestOptions, 'method' | 'body'> {
  cacheKey?: string;
  ttlMs?: number;
  staleTtlMs?: number;
  forceRefresh?: boolean;
  /**
   * Optional callback invoked when stale cached data was returned immediately
   * and background network revalidation finishes with fresh data.
   */
  onRevalidate?: (freshData: T) => void;
}

export interface SwrResult<T> {
  data: T;
  fromCache: boolean;
  stale: boolean;
  savedAt: number;
}

export interface EndpointProbeResult {
  ok: boolean;
  latencyMs: number | null;
  status?: number;
  error?: string;
}

function computeBackoffWithJitter(attempt: number): number {
  const exp = Math.min(MAX_RETRY_DELAY_MS, BASE_RETRY_DELAY_MS * Math.pow(2, attempt));
  const jitter = Math.floor(Math.random() * RETRY_JITTER_MS);
  return exp + jitter;
}

function sleepWithAbort(ms: number, signal?: AbortSignal | null): Promise<void> {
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

function detectUploadPayload(url: string, body: unknown, explicit?: boolean): boolean {
  if (explicit !== undefined) return explicit;
  if (typeof FormData !== 'undefined' && body instanceof FormData) return true;
  if (typeof Blob !== 'undefined' && body instanceof Blob) return true;
  if (url.includes('/avatar') || url.includes('/upload') || url.includes('/sync')) return true;
  if (typeof body === 'string' && body.length > 64_000) return true;
  return false;
}

function resolveTargetUrl(urlOrPath: string | URL, baseUrl?: string): string {
  if (urlOrPath instanceof URL) return urlOrPath.toString();
  if (/^https?:\/\//i.test(urlOrPath)) return urlOrPath;
  const base = baseUrl ? normalizeHttpUrl(baseUrl) : getNetworkConfig().API_URL;
  const path = urlOrPath.startsWith('/') ? urlOrPath : `/${urlOrPath}`;
  return `${base}${path}`;
}

function prepareBodyAndHeaders(
  options: ApiRequestOptions
): { body: BodyInit | undefined; headers: Record<string, string> } {
  const headers: Record<string, string> = {};
  if (options.headers) {
    if (options.headers instanceof Headers) {
      options.headers.forEach((v, k) => {
        headers[k] = v;
      });
    } else if (Array.isArray(options.headers)) {
      for (const [k, v] of options.headers) {
        headers[k] = v;
      }
    } else {
      Object.assign(headers, options.headers);
    }
  }

  if (options.accessToken) {
    headers.Authorization = `Bearer ${options.accessToken}`;
  }
  // IMPORTANT: Do NOT attach non-standard headers (like X-Client-Id / X-Idempotency-Key) here!
  // Cross-origin requests from Android WebView (Origin: https://localhost) fail CORS preflight
  // against servers/proxies whose Access-Control-Allow-Headers only whitelist Content-Type & Authorization.
  // Idempotency clientId is passed inside the JSON request body instead.

  const rawBody = options.body;
  if (rawBody === undefined || rawBody === null) {
    return { body: undefined, headers };
  }

  if (
    typeof rawBody === 'string' ||
    (typeof FormData !== 'undefined' && rawBody instanceof FormData) ||
    (typeof Blob !== 'undefined' && rawBody instanceof Blob) ||
    (typeof URLSearchParams !== 'undefined' && rawBody instanceof URLSearchParams) ||
    rawBody instanceof ArrayBuffer ||
    ArrayBuffer.isView(rawBody)
  ) {
    if (typeof rawBody === 'string' && !headers['Content-Type'] && !headers['content-type']) {
      headers['Content-Type'] = 'application/json';
    }
    return { body: rawBody as BodyInit, headers };
  }

  if (!headers['Content-Type'] && !headers['content-type']) {
    headers['Content-Type'] = 'application/json';
  }
  return { body: JSON.stringify(rawBody), headers };
}

class ApiClient {
  /**
   * Low-level resilient fetch returning raw Response.
   * Enforces hard AbortController timeouts (10s JSON / 20s uploads) and
   * exponential backoff + jitter retries strictly for idempotent requests & transient errors.
   */
  async raw(urlOrPath: string | URL, options: ApiRequestOptions = {}): Promise<Response> {
    const url = resolveTargetUrl(urlOrPath, options.baseUrl);
    const method = (options.method || 'GET').toUpperCase();
    const { body, headers } = prepareBodyAndHeaders(options);

    const isUpload = detectUploadPayload(url, body, options.isUpload);
    const timeoutMs = options.timeoutMs ?? (isUpload ? UPLOAD_TIMEOUT_MS : JSON_TIMEOUT_MS);

    const isIdempotent =
      Boolean(options.idempotent) ||
      Boolean(options.clientId) ||
      IDEMPOTENT_METHODS.has(method);

    const maxRetries =
      options.retries !== undefined
        ? isIdempotent
          ? options.retries
          : 0
        : isIdempotent
        ? DEFAULT_MAX_RETRIES
        : 0;

    const trackNetworkState = options.trackNetworkState !== false;
    const externalSignal = options.signal;
    const extraRetrySet = options.retryStatuses ? new Set(options.retryStatuses) : null;

    const isRetryableStatus = (status: number) =>
      RETRYABLE_HTTP_STATUSES.has(status) || Boolean(extraRetrySet?.has(status));

    const {
      baseUrl: _baseUrl,
      timeoutMs: _timeoutMs,
      retries: _retries,
      retryStatuses: _retryStatuses,
      idempotent: _idempotent,
      clientId: _clientId,
      isUpload: _isUpload,
      accessToken: _accessToken,
      trackNetworkState: _trackNetworkState,
      signal: _signal,
      headers: _headers,
      body: _body,
      ...restInit
    } = options;

    let lastError: NetworkError | null = null;

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      if (externalSignal?.aborted) {
        throw normalizeNetworkError(new DOMException('Aborted', 'AbortError'));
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
        const response = await fetch(url, {
          ...restInit,
          method,
          headers: Object.keys(headers).length > 0 ? headers : undefined,
          body,
          signal: controller.signal,
        });

        if (isRetryableStatus(response.status) && attempt < maxRetries && !externalSignal?.aborted) {
          if (trackNetworkState) markTransportReconnecting();
          await sleepWithAbort(computeBackoffWithJitter(attempt), externalSignal);
          continue;
        }

        if (trackNetworkState) {
          if (RETRYABLE_HTTP_STATUSES.has(response.status)) {
            reportTransportFailure(false);
          } else {
            reportTransportSuccess();
          }
        }

        return response;
      } catch (rawErr) {
        if (externalSignal?.aborted) {
          throw normalizeNetworkError(new DOMException('Aborted', 'AbortError'));
        }

        if (timedOut) {
          const sec = Math.round(timeoutMs / 1000);
          lastError = new NetworkError({
            code: 'TIMEOUT',
            status: null,
            isOffline: true,
            isRetryable: true,
            url,
            method,
            rawDetail: `AbortController timeout (${timeoutMs} ms)`,
            message: `Сервер не отвечает (таймаут ${sec} сек). Проверьте интернет или переключите узел VPN.`,
            cause: rawErr,
          });
        } else {
          lastError = normalizeNetworkError(rawErr, undefined, { url, method });
        }

        if (lastError.isRetryable && attempt < maxRetries) {
          if (trackNetworkState) markTransportReconnecting();
          await sleepWithAbort(computeBackoffWithJitter(attempt), externalSignal);
          continue;
        }

        if (trackNetworkState && lastError.code !== 'ABORTED') {
          reportTransportFailure(lastError.isOffline);
        }
      } finally {
        window.clearTimeout(timeoutId);
        externalSignal?.removeEventListener('abort', onExternalAbort);
      }
    }

    throw (
      lastError ??
      new NetworkError({
        code: 'NETWORK_ERROR',
        status: null,
        isOffline: true,
        isRetryable: true,
        url,
        method,
        message: 'Нет связи с сервером. Проверьте подключение к интернету или VPN.',
      })
    );
  }

  /**
   * Executes an HTTP request and parses JSON response without throwing on non-2xx statuses
   * (useful for auth token rotation inspection). Throws NetworkError on transport/timeout failure.
   */
  async requestWithStatus<T>(
    urlOrPath: string | URL,
    options: ApiRequestOptions = {}
  ): Promise<{
    ok: boolean;
    status: number;
    url: string;
    method: string;
    rawText: string;
    data: T & { error?: string; code?: string };
  }> {
    const url = resolveTargetUrl(urlOrPath, options.baseUrl);
    const method = (options.method || 'GET').toUpperCase();
    const res = await this.raw(urlOrPath, options);
    const text = await res.text();
    let json: Record<string, unknown> = {};
    if (text) {
      try {
        json = JSON.parse(text) as Record<string, unknown>;
      } catch {
        if (res.ok) {
          throw new NetworkError({
            code: 'PARSE_ERROR',
            status: res.status,
            isOffline: false,
            isRetryable: false,
            url,
            method,
            rawDetail: `Non-JSON response (${res.status}): ${text.slice(0, 120)}`,
            message: 'Получен некорректный ответ от сервера (ожидался JSON). Проверьте адрес сервера.',
          });
        }
      }
    }
    return {
      ok: res.ok,
      status: res.status,
      url,
      method,
      rawText: text,
      data: json as T & { error?: string; code?: string },
    };
  }

  /**
   * Executes an HTTP request, parses JSON, and throws a normalized NetworkError on any non-2xx status.
   */
  async request<T>(urlOrPath: string | URL, options: ApiRequestOptions = {}): Promise<T> {
    const { ok, status, url, method, rawText, data } = await this.requestWithStatus<T>(
      urlOrPath,
      options
    );
    if (!ok) {
      throw buildHttpStatusError(status, data, { url, method, rawText });
    }
    return data;
  }

  /**
   * GET JSON with Stale-While-Revalidate (SWR) caching and automatic offline fallback.
   */
  async getSwr<T>(urlOrPath: string | URL, options: SwrGetOptions<T> = {}): Promise<SwrResult<T>> {
    const {
      cacheKey,
      ttlMs = DEFAULT_SWR_TTL_MS,
      staleTtlMs = DEFAULT_SWR_STALE_TTL_MS,
      forceRefresh = false,
      onRevalidate,
      ...reqOptions
    } = options;

    if (!cacheKey) {
      const data = await this.request<T>(urlOrPath, { ...reqOptions, method: 'GET' });
      return { data, fromCache: false, stale: false, savedAt: Date.now() };
    }

    const cached = await readSwrCacheEntry<T>(cacheKey);

    // 1. Fresh cache hit
    if (cached && !cached.stale && !forceRefresh) {
      return {
        data: cached.data,
        fromCache: true,
        stale: false,
        savedAt: cached.savedAt,
      };
    }

    // 2. Known offline fast-path: return cached data immediately without waiting 10s for timeout
    const isKnownOffline =
      !forceRefresh &&
      (!transportStatus.connected ||
        (typeof navigator !== 'undefined' && navigator.onLine === false));

    if (cached && isKnownOffline) {
      return {
        data: cached.data,
        fromCache: true,
        stale: true,
        savedAt: cached.savedAt,
      };
    }

    // 3. Stale cache hit + background revalidation callback (instant UI render + background refresh)
    if (cached && cached.stale && !forceRefresh && onRevalidate) {
      if (!inFlightRevalidations.has(cacheKey)) {
        const bgPromise = this.request<T>(urlOrPath, { ...reqOptions, method: 'GET' })
          .then(async (fresh) => {
            await writeSwrCacheEntry(cacheKey, fresh, ttlMs, staleTtlMs);
            try {
              onRevalidate(fresh);
            } catch {
              // ignore UI callback errors
            }
            return fresh;
          })
          .catch(() => null)
          .finally(() => {
            inFlightRevalidations.delete(cacheKey);
          });
        inFlightRevalidations.set(cacheKey, bgPromise);
      }

      return {
        data: cached.data,
        fromCache: true,
        stale: true,
        savedAt: cached.savedAt,
      };
    }

    // 4. Network-first fetch with automatic stale cache fallback on network/timeout/5xx failure
    try {
      const fresh = await this.request<T>(urlOrPath, { ...reqOptions, method: 'GET' });
      await writeSwrCacheEntry(cacheKey, fresh, ttlMs, staleTtlMs);
      return {
        data: fresh,
        fromCache: false,
        stale: false,
        savedAt: Date.now(),
      };
    } catch (err) {
      const netErr = normalizeNetworkError(err);
      if (
        cached &&
        netErr.code !== 'ABORTED' &&
        netErr.code !== 'AUTH_ERROR' &&
        (netErr.isOffline || netErr.code === 'TIMEOUT' || netErr.code === 'SERVER_ERROR')
      ) {
        return {
          data: cached.data,
          fromCache: true,
          stale: true,
          savedAt: cached.savedAt,
        };
      }
      throw netErr;
    }
  }

  async get<T>(urlOrPath: string | URL, options: SwrGetOptions<T> = {}): Promise<T> {
    const res = await this.getSwr<T>(urlOrPath, options);
    return res.data;
  }

  async post<T>(
    urlOrPath: string | URL,
    body?: ApiRequestOptions['body'],
    options: Omit<ApiRequestOptions, 'method' | 'body'> = {}
  ): Promise<T> {
    return this.request<T>(urlOrPath, { ...options, method: 'POST', body });
  }

  async put<T>(
    urlOrPath: string | URL,
    body?: ApiRequestOptions['body'],
    options: Omit<ApiRequestOptions, 'method' | 'body'> = {}
  ): Promise<T> {
    return this.request<T>(urlOrPath, { ...options, method: 'PUT', body });
  }

  async delete<T>(
    urlOrPath: string | URL,
    options: Omit<ApiRequestOptions, 'method' | 'body'> = {}
  ): Promise<T> {
    return this.request<T>(urlOrPath, { ...options, method: 'DELETE' });
  }

  async invalidateCache(keyOrPrefix: string, isPrefix = false): Promise<void> {
    await invalidateSwrCache(keyOrPrefix, isPrefix);
  }

  /**
   * Measures endpoint reachability and latency (ms) without polluting global network banner state.
   */
  async probe(
    url: string,
    options: { timeoutMs?: number; method?: string; mode?: RequestMode } = {}
  ): Promise<EndpointProbeResult> {
    const start = typeof performance !== 'undefined' ? performance.now() : Date.now();
    try {
      const res = await this.raw(url, {
        method: options.method ?? 'GET',
        mode: options.mode,
        cache: 'no-store',
        timeoutMs: options.timeoutMs ?? 6_000,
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
      const netErr = normalizeNetworkError(err);
      return {
        ok: false,
        latencyMs: null,
        status: netErr.status ?? undefined,
        error: netErr.code === 'TIMEOUT' ? 'Таймаут' : netErr.message,
      };
    }
  }
}

export const apiClient = new ApiClient();

export async function probeEndpoint(
  url: string,
  options?: { timeoutMs?: number; method?: string; mode?: RequestMode }
): Promise<EndpointProbeResult> {
  return apiClient.probe(url, options);
}
