import { db, exportBackup, importBackup } from '../db';
import type { AuthSession, AuthUser, BackupData, FriendSummary } from '../types';

const STORAGE_KEY = 'veloprushka_auth_session_v2';
const LEGACY_STORAGE_KEY = 'veloprushka_auth_session_v1';
const SERVER_URL_KEY = 'veloprushka_server_url_v1';

export const DEFAULT_SERVER_URL = (
  (import.meta.env.VITE_API_URL as string | undefined) || 'https://velo.kdnfx.space'
).replace(/\/+$/, '');

export const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function normalizeServerUrl(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) return DEFAULT_SERVER_URL;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

export function getSavedServerUrl(): string {
  try {
    return localStorage.getItem(SERVER_URL_KEY) || DEFAULT_SERVER_URL;
  } catch {
    return DEFAULT_SERVER_URL;
  }
}

export function saveServerUrl(url: string): string {
  const normalized = normalizeServerUrl(url);
  try {
    localStorage.setItem(SERVER_URL_KEY, normalized);
  } catch {
    // ignore storage errors
  }
  return normalized;
}

function parseSession(raw: string | null): AuthSession | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as AuthSession;
    if (!parsed?.accessToken || !parsed?.refreshToken || !parsed?.user?.id || !parsed?.serverUrl) {
      return null;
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
    if (!session) return;
    const serialized = JSON.stringify(session);
    if (session.remember) {
      localStorage.setItem(STORAGE_KEY, serialized);
    } else {
      sessionStorage.setItem(STORAGE_KEY, serialized);
    }
    localStorage.setItem(SERVER_URL_KEY, session.serverUrl);
  } catch {
    // ignore storage errors
  }
}

interface TokenResponse {
  accessToken: string;
  refreshToken: string;
  remember?: boolean;
  user: AuthUser;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

function isRetryableStatus(status: number): boolean {
  return status === 408 || status === 429 || status === 502 || status === 503 || status === 504;
}

export async function rawRequest<T>(
  serverUrl: string,
  path: string,
  options: RequestInit = {},
  accessToken?: string,
  retries = 2
): Promise<{ ok: boolean; status: number; data: T & { error?: string; code?: string } }> {
  const base = normalizeServerUrl(serverUrl);
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options.headers as Record<string, string>) || {}),
  };
  if (accessToken) {
    headers.Authorization = `Bearer ${accessToken}`;
  }

  let res: Response | null = null;
  let lastError: Error | null = null;

  for (let attempt = 0; attempt <= retries; attempt++) {
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 12000);
    try {
      res = await fetch(`${base}${path}`, {
        ...options,
        headers,
        signal: options.signal ?? controller.signal,
      });
      if (isRetryableStatus(res.status) && attempt < retries && !options.signal?.aborted) {
        await sleep(500 * Math.pow(2, attempt));
        continue;
      }
      lastError = null;
      break;
    } catch (err) {
      if (options.signal?.aborted) {
        throw new Error('Запрос отменён.');
      }
      lastError =
        err instanceof DOMException && err.name === 'AbortError'
          ? new Error('Сервер не отвечает (таймаут 12 сек). Проверь, что бэкенд запущен и доступен.')
          : new Error('Нет связи с сервером. Проверь адрес и интернет.');
      if (attempt < retries) {
        await sleep(500 * Math.pow(2, attempt));
        continue;
      }
    } finally {
      window.clearTimeout(timeoutId);
    }
  }

  if (!res) {
    throw lastError ?? new Error('Нет связи с сервером. Проверь адрес и интернет.');
  }

  const text = await res.text();
  let json: Record<string, unknown> = {};
  try {
    json = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    // non-JSON response
  }

  return {
    ok: res.ok,
    status: res.status,
    data: json as T & { error?: string; code?: string },
  };
}

async function apiRequest<T>(
  serverUrl: string,
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const { ok, status, data } = await rawRequest<T>(serverUrl, path, options);
  if (!ok) {
    const message =
      typeof data.error === 'string' && data.error
        ? data.error
        : `Ошибка сервера (${status})`;
    throw new Error(message);
  }
  return data;
}

async function refreshSession(session: AuthSession): Promise<AuthSession> {
  const { ok, status, data } = await rawRequest<TokenResponse>(
    session.serverUrl,
    '/api/auth/refresh',
    {
      method: 'POST',
      body: JSON.stringify({ refreshToken: session.refreshToken }),
    }
  );
  if (!ok || !data.accessToken || !data.refreshToken) {
    saveAuthSession(null);
    const msg =
      typeof data.error === 'string' && data.error
        ? data.error
        : `Сессия истекла (${status}). Выполните вход снова.`;
    throw new Error(msg);
  }
  const updated: AuthSession = {
    serverUrl: session.serverUrl,
    accessToken: data.accessToken,
    refreshToken: data.refreshToken,
    remember: data.remember ?? session.remember,
    user: data.user,
  };
  saveAuthSession(updated);
  return updated;
}

export async function authedRequest<T>(
  session: AuthSession,
  path: string,
  options: RequestInit = {}
): Promise<{ data: T; session: AuthSession }> {
  let active = session;
  let res = await rawRequest<T>(active.serverUrl, path, options, active.accessToken);
  if (res.status === 401 && active.refreshToken) {
    active = await refreshSession(active);
    res = await rawRequest<T>(active.serverUrl, path, options, active.accessToken);
  }
  if (!res.ok) {
    const message =
      typeof res.data.error === 'string' && res.data.error
        ? res.data.error
        : `Ошибка сервера (${res.status})`;
    throw new Error(message);
  }
  return { data: res.data, session: active };
}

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
    body: JSON.stringify({
      email: params.email.trim().toLowerCase(),
      password: params.password,
      displayName: params.displayName?.trim() || undefined,
      inviteCode: params.inviteCode?.trim() || undefined,
      remember,
    }),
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
    body: JSON.stringify({
      email: params.email.trim().toLowerCase(),
      password: params.password,
      remember: params.remember,
    }),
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
  const { data, session: next } = await authedRequest<{ user: AuthUser }>(
    session,
    '/api/auth/me',
    { method: 'GET' }
  );
  const updated: AuthSession = { ...next, user: data.user };
  saveAuthSession(updated);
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
      body: JSON.stringify({
        currentPassword,
        newPassword,
        remember: session.remember,
      }),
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
      body: JSON.stringify({ email: email.trim().toLowerCase() }),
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
      body: JSON.stringify({ token: token.trim(), newPassword }),
    }
  );
  return { message: res.message };
}

export async function logoutAccount(session: AuthSession): Promise<void> {
  try {
    await authedRequest(session, '/api/auth/logout', { method: 'POST' });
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
    body: JSON.stringify({ data: backup }),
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
  }>(session, '/api/sync', { method: 'GET' });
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
  const { data, session: next } = await authedRequest<{ friends: FriendSummary[] }>(
    session,
    '/api/friends',
    { method: 'GET' }
  );
  return {
    friends: Array.isArray(data.friends) ? data.friends : [],
    session: next,
  };
}
