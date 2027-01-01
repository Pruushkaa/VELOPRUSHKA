import { db, exportBackup, importBackup } from '../db';
import {
  apiClient,
  buildHttpStatusError,
  getEnvDefaults,
  getNetworkConfig,
  getTransportStatus,
  normalizeHttpUrl,
  normalizeNetworkError,
  readSwrCacheEntry,
  realtimeClient,
  setCustomApiUrl,
  syncQueue,
  writeSwrCacheEntry,
  type ApiRequestOptions,
  type SwrResult,
} from '../network';
import type { AuthSession, AuthUser, BackupData, FriendSummary } from '../types';

const STORAGE_KEY = 'veloprushka_auth_session_v2';
const LEGACY_STORAGE_KEY = 'veloprushka_auth_session_v1';

export const DEFAULT_SERVER_URL = getEnvDefaults().API_URL;

export const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
export const LOGIN_REGEX = /^[^\s]{2,64}$/;

type AuthSessionListener = (session: AuthSession | null) => void;
const sessionListeners = new Set<AuthSessionListener>();

export function subscribeAuthSession(listener: AuthSessionListener): () => void {
  sessionListeners.add(listener);
  return () => {
    sessionListeners.delete(listener);
  };
}

function notifySessionListeners(session: AuthSession | null): void {
  for (const fn of sessionListeners) {
    try {
      fn(session);
    } catch {
      // ignore
    }
  }
}

export function normalizeServerUrl(raw: string): string {
  return normalizeHttpUrl(raw, getNetworkConfig().API_URL);
}

export function getSavedServerUrl(): string {
  return getNetworkConfig().API_URL;
}

export function saveServerUrl(url: string): string {
  return setCustomApiUrl(url);
}

function parseSession(raw: string | null): AuthSession | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as AuthSession;
    if (!parsed?.accessToken || !parsed?.refreshToken || !parsed?.user?.id || !parsed?.serverUrl) {
      return null;
    }
    const cleanUrl = normalizeServerUrl(parsed.serverUrl);
    if (cleanUrl !== parsed.serverUrl) {
      return { ...parsed, serverUrl: cleanUrl };
    }
    return parsed;
  } catch {
    return null;
  }
}

export function loadAuthSession(): AuthSession | null {
  try {
    const fromSession = parseSession(sessionStorage.getItem(STORAGE_KEY));
    if (fromSession) return fromSession;
    const fromLocal = parseSession(localStorage.getItem(STORAGE_KEY));
    if (fromLocal) return fromLocal;
    localStorage.removeItem(LEGACY_STORAGE_KEY);
    return null;
  } catch {
    return null;
  }
}

export function saveAuthSession(session: AuthSession | null): void {
  try {
    localStorage.removeItem(LEGACY_STORAGE_KEY);
    localStorage.removeItem(STORAGE_KEY);
    sessionStorage.removeItem(STORAGE_KEY);
    if (session) {
      const serialized = JSON.stringify(session);
      if (session.remember) {
        localStorage.setItem(STORAGE_KEY, serialized);
      } else {
        sessionStorage.setItem(STORAGE_KEY, serialized);
      }
      setCustomApiUrl(session.serverUrl);
    }
  } catch {
    // ignore storage errors
  }
  notifySessionListeners(session);
}

interface TokenResponse {
  accessToken: string;
  refreshToken: string;
  remember?: boolean;
  user: AuthUser;
}

export async function rawRequest<T>(
  serverUrl: string,
  path: string,
  options: ApiRequestOptions = {},
  accessToken?: string,
  retries?: number
): Promise<{
  ok: boolean;
  status: number;
  url: string;
  method: string;
  rawText: string;
  data: T & { error?: string; code?: string };
}> {
  const base = normalizeServerUrl(serverUrl);
  return apiClient.requestWithStatus<T>(path, {
    ...options,
    baseUrl: base,
    accessToken: accessToken ?? options.accessToken,
    ...(retries !== undefined ? { retries } : {}),
  });
}

async function apiRequest<T>(
  serverUrl: string,
  path: string,
  options: ApiRequestOptions = {}
): Promise<T> {
  const base = normalizeServerUrl(serverUrl);
  return apiClient.request<T>(path, {
    ...options,
    baseUrl: base,
  });
}

let inFlightRefresh: { refreshToken: string; promise: Promise<AuthSession> } | null = null;

function getFresherStoredSession(session: AuthSession): AuthSession {
  const stored = loadAuthSession();
  if (
    stored &&
    stored.user.id === session.user.id &&
    normalizeServerUrl(stored.serverUrl) === normalizeServerUrl(session.serverUrl) &&
    stored.accessToken !== session.accessToken
  ) {
    return stored;
  }
  return session;
}

export async function refreshSession(session: AuthSession): Promise<AuthSession> {
  const fresher = getFresherStoredSession(session);
  if (fresher !== session) {
    return fresher;
  }

  if (inFlightRefresh && inFlightRefresh.refreshToken === session.refreshToken) {
    return inFlightRefresh.promise;
  }

  const refreshToken = session.refreshToken;
  const targetServerUrl = getNetworkConfig().overrides.apiUrl
    ? getNetworkConfig().API_URL
    : normalizeServerUrl(session.serverUrl);

  const promise = (async () => {
    const { ok, status, url, method, rawText, data } = await rawRequest<TokenResponse>(
      targetServerUrl,
      '/api/auth/refresh',
      {
        method: 'POST',
        body: { refreshToken },
      },
      undefined,
      0
    );
    if (!ok || !data.accessToken || !data.refreshToken) {
      if (status === 401 || status === 403) {
        saveAuthSession(null);
      }
      throw buildHttpStatusError(status, data, { url, method, rawText });
    }
    const updated: AuthSession = {
      serverUrl: targetServerUrl,
      accessToken: data.accessToken,
      refreshToken: data.refreshToken,
      remember: data.remember ?? session.remember,
      user: data.user,
    };
    saveAuthSession(updated);
    return updated;
  })();

  inFlightRefresh = { refreshToken, promise };
  try {
    return await promise;
  } finally {
    if (inFlightRefresh?.promise === promise) {
      inFlightRefresh = null;
    }
  }
}

export async function authedRequest<T>(
  session: AuthSession,
  path: string,
  options: ApiRequestOptions = {}
): Promise<{ data: T; session: AuthSession }> {
  let active = getFresherStoredSession(session);
  const effectiveServerUrl = getNetworkConfig().overrides.apiUrl
    ? getNetworkConfig().API_URL
    : normalizeServerUrl(active.serverUrl);

  if (effectiveServerUrl !== active.serverUrl) {
    active = { ...active, serverUrl: effectiveServerUrl };
  }

  let res = await rawRequest<T>(active.serverUrl, path, options, active.accessToken);
  if (res.status === 401 && active.refreshToken) {
    active = await refreshSession(active);
    res = await rawRequest<T>(active.serverUrl, path, options, active.accessToken);
  }
  if (!res.ok) {
    throw buildHttpStatusError(res.status, res.data, {
      url: res.url,
      method: res.method,
      rawText: res.rawText,
    });
  }
  return { data: res.data, session: active };
}

/**
 * Authenticated GET with Stale-While-Revalidate (SWR) IndexedDB caching and automatic 401 token refresh.
 */
export async function authedGetSwr<T>(
  session: AuthSession,
  path: string,
  options: {
    cacheKey: string;
    ttlMs?: number;
    staleTtlMs?: number;
    forceRefresh?: boolean;
    onRevalidate?: (fresh: T, nextSession: AuthSession) => void;
    signal?: AbortSignal;
  }
): Promise<SwrResult<T> & { session: AuthSession }> {
  const {
    cacheKey,
    ttlMs = 2 * 60 * 1000,
    staleTtlMs = 7 * 24 * 60 * 60 * 1000,
    forceRefresh = false,
    onRevalidate,
    signal,
  } = options;

  const cached = await readSwrCacheEntry<T>(cacheKey);

  if (cached && !cached.stale && !forceRefresh) {
    return {
      data: cached.data,
      fromCache: true,
      stale: false,
      savedAt: cached.savedAt,
      session,
    };
  }

  const transport = getTransportStatus();
  const isOffline =
    !forceRefresh &&
    (!transport.connected || (typeof navigator !== 'undefined' && navigator.onLine === false));

  if (cached && isOffline) {
    return {
      data: cached.data,
      fromCache: true,
      stale: true,
      savedAt: cached.savedAt,
      session,
    };
  }

  if (cached && cached.stale && !forceRefresh && onRevalidate) {
    void authedRequest<T>(session, path, { method: 'GET', signal })
      .then(async ({ data, session: next }) => {
        await writeSwrCacheEntry(cacheKey, data, ttlMs, staleTtlMs);
        onRevalidate(data, next);
      })
      .catch(() => {});

    return {
      data: cached.data,
      fromCache: true,
      stale: true,
      savedAt: cached.savedAt,
      session,
    };
  }

  try {
    const { data, session: next } = await authedRequest<T>(session, path, {
      method: 'GET',
      signal,
    });
    await writeSwrCacheEntry(cacheKey, data, ttlMs, staleTtlMs);
    return {
      data,
      fromCache: false,
      stale: false,
      savedAt: Date.now(),
      session: next,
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
        session,
      };
    }
    throw netErr;
  }
}

// Wire OfflineSyncQueue & Realtime WebSocket token refresher once at startup
syncQueue.configure({
  getSession: loadAuthSession,
  onSessionUpdated: (updated) => {
    saveAuthSession(updated);
  },
  authedRequest,
  exportLocalBackup: exportBackup,
});

realtimeClient.setTokenRefresher(async (expiredSession) => {
  try {
    return await refreshSession(expiredSession);
  } catch (err) {
    const netErr = normalizeNetworkError(err);
    if (netErr.code === 'AUTH_ERROR' || netErr.code === 'FORBIDDEN') {
      return null;
    }
    return loadAuthSession();
  }
});

export async function checkServerHealth(serverUrl: string): Promise<{
  ok: boolean;
  inviteRequired: boolean;
  usersCount: number;
}> {
  return apiRequest(serverUrl, '/api/health', { method: 'GET' });
}

export async function registerAccount(params: {
  serverUrl: string;
  email: string;
  password: string;
  displayName?: string;
  inviteCode?: string;
  remember?: boolean;
}): Promise<AuthSession> {
  const serverUrl = normalizeServerUrl(params.serverUrl);
  const remember = params.remember !== false;
  const res = await apiRequest<TokenResponse>(serverUrl, '/api/auth/register', {
    method: 'POST',
    body: {
      email: params.email.trim().toLowerCase(),
      password: params.password,
      displayName: params.displayName?.trim() || undefined,
      inviteCode: params.inviteCode?.trim() || undefined,
      remember,
    },
  });
  const session: AuthSession = {
    serverUrl,
    accessToken: res.accessToken,
    refreshToken: res.refreshToken,
    remember,
    user: res.user,
  };
  saveAuthSession(session);
  return session;
}

export async function loginAccount(params: {
  serverUrl: string;
  email: string;
  password: string;
  remember: boolean;
}): Promise<AuthSession> {
  const serverUrl = normalizeServerUrl(params.serverUrl);
  const res = await apiRequest<TokenResponse>(serverUrl, '/api/auth/login', {
    method: 'POST',
    body: {
      email: params.email.trim().toLowerCase(),
      password: params.password,
      remember: params.remember,
    },
  });
  const session: AuthSession = {
    serverUrl,
    accessToken: res.accessToken,
    refreshToken: res.refreshToken,
    remember: params.remember,
    user: res.user,
  };
  saveAuthSession(session);
  return session;
}

export async function fetchCurrentUser(session: AuthSession): Promise<AuthSession> {
  const { data, session: next, fromCache } = await authedGetSwr<{ user: AuthUser }>(
    session,
    '/api/auth/me',
    {
      cacheKey: `auth:me:${session.user.id}`,
      ttlMs: 60 * 1000,
    }
  );
  const updated: AuthSession = { ...next, user: data.user };
  if (!fromCache) {
    saveAuthSession(updated);
  }
  return updated;
}

export async function changePassword(
  session: AuthSession,
  currentPassword: string,
  newPassword: string
): Promise<AuthSession> {
  const { data, session: next } = await authedRequest<TokenResponse>(
    session,
    '/api/auth/password',
    {
      method: 'POST',
      body: {
        currentPassword,
        newPassword,
        remember: session.remember,
      },
    }
  );
  const updated: AuthSession = {
    serverUrl: next.serverUrl,
    accessToken: data.accessToken,
    refreshToken: data.refreshToken,
    remember: next.remember,
    user: data.user,
  };
  saveAuthSession(updated);
  return updated;
}

export async function requestPasswordReset(
  serverUrl: string,
  email: string
): Promise<{ message: string }> {
  const res = await apiRequest<{ ok: boolean; message: string }>(
    serverUrl,
    '/api/auth/forgot-password',
    {
      method: 'POST',
      body: { email: email.trim().toLowerCase() },
    }
  );
  return { message: res.message };
}

export async function confirmPasswordReset(
  serverUrl: string,
  token: string,
  newPassword: string
): Promise<{ message: string }> {
  const res = await apiRequest<{ ok: boolean; message: string }>(
    serverUrl,
    '/api/auth/reset-password',
    {
      method: 'POST',
      body: { token: token.trim(), newPassword },
    }
  );
  return { message: res.message };
}

export async function logoutAccount(session: AuthSession): Promise<void> {
  try {
    await authedRequest(session, '/api/auth/logout', { method: 'POST', retries: 0 });
  } catch {
    // Always clear local session even if server is unreachable
  }
  saveAuthSession(null);
}

export async function hasLocalUserData(): Promise<boolean> {
  const [bikesCount, ridesCount] = await Promise.all([db.bikes.count(), db.rides.count()]);
  return bikesCount > 0 || ridesCount > 0;
}

export async function pushSyncData(session: AuthSession): Promise<AuthSession> {
  const backup = await exportBackup();
  const { data, session: next } = await authedRequest<{
    ok: boolean;
    updatedAt: string;
    user: AuthUser;
  }>(session, '/api/sync', {
    method: 'PUT',
    body: { data: backup },
    isUpload: true,
  });
  const updated: AuthSession = { ...next, user: data.user };
  saveAuthSession(updated);
  return updated;
}

export async function pullSyncData(session: AuthSession): Promise<{
  session: AuthSession;
  updatedAt: string | null;
}> {
  const { data, session: next } = await authedRequest<{
    updatedAt: string | null;
    data: BackupData;
  }>(session, '/api/sync', { method: 'GET', isUpload: true });
  await importBackup(data.data);
  const updated: AuthSession = {
    ...next,
    user: {
      ...next.user,
      hasCloudData: true,
      lastSyncedAt: data.updatedAt ?? next.user.lastSyncedAt,
    },
  };
  saveAuthSession(updated);
  return { session: updated, updatedAt: data.updatedAt };
}

export async function fetchFriends(session: AuthSession): Promise<{
  friends: FriendSummary[];
  session: AuthSession;
}> {
  const { data, session: next } = await authedGetSwr<{ friends: FriendSummary[] }>(
    session,
    '/api/friends',
    {
      cacheKey: `friends:summary:${session.user.id}`,
      ttlMs: 2 * 60 * 1000,
    }
  );
  return {
    friends: Array.isArray(data.friends) ? data.friends : [],
    session: next,
  };
}
