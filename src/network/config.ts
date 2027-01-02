import { Capacitor } from '@capacitor/core';
import type { DesignTheme } from '../types';

export const NETWORK_CONFIG_STORAGE_KEY = 'veloprushka_network_config_v2';
export const LEGACY_CUSTOM_API_URL_KEY = 'veloprushka_server_url_v1';

export const TILE_MIRROR_FAIL_THRESHOLD = 3;

const SAFE_DEFAULT_PUBLIC_URL = 'https://velo.kdnfx.space';
const SAFE_DEFAULT_API_URL = 'https://velo.kdnfx.space';

const SAFE_DEFAULT_TILES_URLS: readonly string[] = [
  'https://{s}.tile.openstreetmap.fr/osmfr/{z}/{x}/{y}.png',
  'https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}.png',
  'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
  'https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png',
];

const SAFE_DEFAULT_DARK_TILES_URLS: readonly string[] = [
  'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}.png',
  'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}',
  'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
];

const SAFE_DEFAULT_WEATHER_URL = 'https://api.open-meteo.com/v1/forecast';
const SAFE_DEFAULT_GEOCODING_URL = 'https://geocoding-api.open-meteo.com/v1/search';
const SAFE_DEFAULT_ROUTING_URL = 'https://router.project-osrm.org/route/v1/bicycle';
const SAFE_DEFAULT_RAINVIEWER_URL = 'https://api.rainviewer.com/public/weather-maps.json';
const SAFE_DEFAULT_UPDATES_URL =
  'https://api.github.com/repos/Pruushkaa/VELOPRUSHKA/releases?per_page=10';

export interface NetworkConfigOverrides {
  publicUrl?: string;
  apiUrl?: string;
  wsUrl?: string;
  tilesUrls?: string[];
  darkTilesUrls?: string[];
  weatherUrl?: string;
  geocodingUrl?: string;
  routingUrl?: string;
  rainviewerUrl?: string;
  updatesUrl?: string;
}

export interface NetworkConfigSnapshot {
  PUBLIC_URL: string;
  API_URL: string;
  WS_URL: string;
  TILES_URLS: string[];
  DARK_TILES_URLS: string[];
  WEATHER_URL: string;
  GEOCODING_URL: string;
  ROUTING_URL: string;
  RAINVIEWER_URL: string;
  UPDATES_URL: string;
  hasCustomOverrides: boolean;
  overrides: NetworkConfigOverrides;
}

export type TileMirrorGroup = 'light' | 'dark';

export interface TileMirrorStateSnapshot {
  lightIndex: number;
  lightConsecutiveErrors: number;
  lightActiveUrl: string;
  lightTotalMirrors: number;
  darkIndex: number;
  darkConsecutiveErrors: number;
  darkActiveUrl: string;
  darkTotalMirrors: number;
}

type ConfigListener = (config: NetworkConfigSnapshot) => void;

const configListeners = new Set<ConfigListener>();

const tileMirrorState: Record<TileMirrorGroup, { index: number; consecutiveErrors: number }> = {
  light: { index: 0, consecutiveErrors: 0 },
  dark: { index: 0, consecutiveErrors: 0 },
};

function stripTrailingSlash(url: string): string {
  return url.trim().replace(/\/+$/, '');
}

export function normalizeHttpUrl(raw: string, fallback = SAFE_DEFAULT_API_URL): string {
  const trimmed = stripTrailingSlash(raw);
  if (!trimmed) return stripTrailingSlash(fallback);
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

export function normalizeWsUrl(raw: string, fallbackHttpUrl = SAFE_DEFAULT_API_URL): string {
  const trimmed = stripTrailingSlash(raw);
  if (!trimmed) return deriveWsUrlFromHttp(fallbackHttpUrl);
  if (/^wss?:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      if (!parsed.pathname || parsed.pathname === '/') {
        parsed.pathname = '/ws';
      }
      return stripTrailingSlash(parsed.toString());
    } catch {
      return trimmed;
    }
  }
  if (/^https?:\/\//i.test(trimmed)) {
    return deriveWsUrlFromHttp(trimmed);
  }
  return deriveWsUrlFromHttp(`https://${trimmed}`);
}

export function deriveWsUrlFromHttp(httpUrl: string): string {
  const normalized = normalizeHttpUrl(httpUrl, SAFE_DEFAULT_API_URL);
  const wsBase = normalized.replace(/^http/i, 'ws');
  if (/\/ws$/i.test(wsBase)) return wsBase;
  return `${wsBase}/ws`;
}

function isLocalhostOrWebViewOrigin(url: string): boolean {
  const trimmed = url.trim().toLowerCase();
  if (!trimmed) return true;
  if (trimmed.startsWith('capacitor://') || trimmed.startsWith('ionic://') || trimmed.startsWith('file://')) {
    return true;
  }
  try {
    const parsed = new URL(/^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
    const host = parsed.hostname.toLowerCase();
    return (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host === '10.0.2.2' ||
      host.endsWith('.localhost')
    );
  } catch {
    return true;
  }
}

function sanitizeApiUrlForPlatform(candidate: string, fallback: string): string {
  const normalized = normalizeHttpUrl(candidate, fallback);
  // On native Android/iOS WebView, "https://localhost" is Capacitor's internal static asset host,
  // never a real backend server. Automatically heal any legacy localhost URL to fallback.
  if (Capacitor.isNativePlatform() && isLocalhostOrWebViewOrigin(normalized)) {
    try {
      const parsed = new URL(normalized);
      if (parsed.hostname.toLowerCase() !== '10.0.2.2') {
        return fallback;
      }
    } catch {
      return fallback;
    }
  }
  return normalized;
}

function sanitizePublicUrl(candidate: string | undefined, fallback: string): string {
  if (!candidate || !candidate.trim()) return fallback;
  const normalized = normalizeHttpUrl(candidate, fallback);
  if (isLocalhostOrWebViewOrigin(normalized)) {
    return fallback;
  }
  return normalized;
}

export function parseUrlArray(raw: string | string[] | undefined, defaults: readonly string[]): string[] {
  if (Array.isArray(raw)) {
    const cleaned = raw.map((item) => item.trim()).filter(Boolean);
    return cleaned.length > 0 ? Array.from(new Set(cleaned)) : [...defaults];
  }
  if (!raw || !raw.trim()) return [...defaults];
  const parsed = raw
    .split(/[,;\n\s]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  return parsed.length > 0 ? Array.from(new Set(parsed)) : [...defaults];
}

function readEnvTileUrls(): string[] {
  const combined = (import.meta.env.VITE_TILES_URLS as string | undefined)?.trim();
  if (combined) {
    return parseUrlArray(combined, SAFE_DEFAULT_TILES_URLS);
  }
  const primary = (import.meta.env.VITE_TILES_URL as string | undefined)?.trim();
  const fallbacksRaw = (import.meta.env.VITE_TILES_FALLBACK_URLS as string | undefined)?.trim();
  if (primary || fallbacksRaw) {
    const list: string[] = [];
    if (primary) list.push(primary);
    if (fallbacksRaw) {
      list.push(...parseUrlArray(fallbacksRaw, []));
    }
    if (list.length > 0) {
      return Array.from(new Set(list));
    }
  }
  return [...SAFE_DEFAULT_TILES_URLS];
}

function readEnvDarkTileUrls(): string[] {
  const raw = (import.meta.env.VITE_DARK_TILES_URLS as string | undefined)?.trim();
  if (raw) {
    return parseUrlArray(raw, SAFE_DEFAULT_DARK_TILES_URLS);
  }
  return [...SAFE_DEFAULT_DARK_TILES_URLS];
}

export function getEnvDefaults() {
  const envApiRaw = (import.meta.env.VITE_API_URL as string | undefined)?.trim();
  const apiUrl = envApiRaw
    ? sanitizeApiUrlForPlatform(envApiRaw, SAFE_DEFAULT_API_URL)
    : SAFE_DEFAULT_API_URL;

  const publicFallback = isLocalhostOrWebViewOrigin(apiUrl) ? SAFE_DEFAULT_PUBLIC_URL : apiUrl;
  const envPublicRaw = (import.meta.env.VITE_PUBLIC_URL as string | undefined)?.trim();
  const publicUrl = sanitizePublicUrl(envPublicRaw, publicFallback);

  const envWsRaw = (import.meta.env.VITE_WS_URL as string | undefined)?.trim();
  const wsUrl = envWsRaw ? normalizeWsUrl(envWsRaw, apiUrl) : deriveWsUrlFromHttp(apiUrl);

  const tilesUrls = readEnvTileUrls();
  const darkTilesUrls = readEnvDarkTileUrls();

  const weatherRaw = (import.meta.env.VITE_WEATHER_URL as string | undefined)?.trim();
  const weatherUrl = weatherRaw
    ? normalizeHttpUrl(weatherRaw, SAFE_DEFAULT_WEATHER_URL)
    : SAFE_DEFAULT_WEATHER_URL;

  const geocodingRaw = (import.meta.env.VITE_GEOCODING_URL as string | undefined)?.trim();
  const geocodingUrl = geocodingRaw
    ? normalizeHttpUrl(geocodingRaw, SAFE_DEFAULT_GEOCODING_URL)
    : SAFE_DEFAULT_GEOCODING_URL;

  const routingRaw = (import.meta.env.VITE_ROUTING_URL as string | undefined)?.trim();
  const routingUrl = routingRaw
    ? normalizeHttpUrl(routingRaw, SAFE_DEFAULT_ROUTING_URL)
    : SAFE_DEFAULT_ROUTING_URL;

  const rainviewerRaw = (import.meta.env.VITE_RAINVIEWER_URL as string | undefined)?.trim();
  const rainviewerUrl = rainviewerRaw
    ? normalizeHttpUrl(rainviewerRaw, SAFE_DEFAULT_RAINVIEWER_URL)
    : SAFE_DEFAULT_RAINVIEWER_URL;

  const updatesRaw = (import.meta.env.VITE_UPDATES_URL as string | undefined)?.trim();
  const updatesUrl = updatesRaw
    ? normalizeHttpUrl(updatesRaw, SAFE_DEFAULT_UPDATES_URL)
    : SAFE_DEFAULT_UPDATES_URL;

  return {
    PUBLIC_URL: publicUrl,
    API_URL: apiUrl,
    WS_URL: wsUrl,
    TILES_URLS: tilesUrls,
    DARK_TILES_URLS: darkTilesUrls,
    WEATHER_URL: weatherUrl,
    GEOCODING_URL: geocodingUrl,
    ROUTING_URL: routingUrl,
    RAINVIEWER_URL: rainviewerUrl,
    UPDATES_URL: updatesUrl,
  };
}

export function readStoredOverrides(): NetworkConfigOverrides {
  if (typeof localStorage === 'undefined') return {};
  try {
    const raw = localStorage.getItem(NETWORK_CONFIG_STORAGE_KEY);
    const parsed: NetworkConfigOverrides = raw ? (JSON.parse(raw) as NetworkConfigOverrides) : {};
    const legacyApi = localStorage.getItem(LEGACY_CUSTOM_API_URL_KEY)?.trim();
    if (!parsed.apiUrl && legacyApi) {
      parsed.apiUrl = legacyApi;
    }
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    try {
      const legacyApi = localStorage.getItem(LEGACY_CUSTOM_API_URL_KEY)?.trim();
      return legacyApi ? { apiUrl: legacyApi } : {};
    } catch {
      return {};
    }
  }
}

function writeStoredOverrides(overrides: NetworkConfigOverrides): void {
  if (typeof localStorage === 'undefined') return;
  const cleaned: NetworkConfigOverrides = {};

  if (overrides.publicUrl?.trim()) cleaned.publicUrl = stripTrailingSlash(overrides.publicUrl);
  if (overrides.apiUrl?.trim()) cleaned.apiUrl = stripTrailingSlash(overrides.apiUrl);
  if (overrides.wsUrl?.trim()) cleaned.wsUrl = stripTrailingSlash(overrides.wsUrl);
  if (Array.isArray(overrides.tilesUrls) && overrides.tilesUrls.length > 0) {
    const list = overrides.tilesUrls.map((u) => u.trim()).filter(Boolean);
    if (list.length > 0) cleaned.tilesUrls = Array.from(new Set(list));
  }
  if (Array.isArray(overrides.darkTilesUrls) && overrides.darkTilesUrls.length > 0) {
    const list = overrides.darkTilesUrls.map((u) => u.trim()).filter(Boolean);
    if (list.length > 0) cleaned.darkTilesUrls = Array.from(new Set(list));
  }
  if (overrides.weatherUrl?.trim()) cleaned.weatherUrl = stripTrailingSlash(overrides.weatherUrl);
  if (overrides.geocodingUrl?.trim()) {
    cleaned.geocodingUrl = stripTrailingSlash(overrides.geocodingUrl);
  }
  if (overrides.routingUrl?.trim()) cleaned.routingUrl = stripTrailingSlash(overrides.routingUrl);
  if (overrides.rainviewerUrl?.trim()) {
    cleaned.rainviewerUrl = stripTrailingSlash(overrides.rainviewerUrl);
  }
  if (overrides.updatesUrl?.trim()) cleaned.updatesUrl = stripTrailingSlash(overrides.updatesUrl);

  try {
    if (Object.keys(cleaned).length === 0) {
      localStorage.removeItem(NETWORK_CONFIG_STORAGE_KEY);
    } else {
      localStorage.setItem(NETWORK_CONFIG_STORAGE_KEY, JSON.stringify(cleaned));
    }
    if (cleaned.apiUrl) {
      localStorage.setItem(LEGACY_CUSTOM_API_URL_KEY, normalizeHttpUrl(cleaned.apiUrl));
    } else {
      localStorage.removeItem(LEGACY_CUSTOM_API_URL_KEY);
    }
  } catch {
    // ignore WebView storage errors
  }
}

/**
 * Resolves all network endpoints using strict priority:
 * 1. localStorage (manual user proxy/mirror settings)
 * 2. import.meta.env (.env)
 * 3. Safe built-in defaults (never window.location.origin or localhost for PUBLIC_URL)
 */
export function getNetworkConfig(): NetworkConfigSnapshot {
  const defaults = getEnvDefaults();
  const overrides = readStoredOverrides();

  const apiUrl = overrides.apiUrl
    ? sanitizeApiUrlForPlatform(overrides.apiUrl, defaults.API_URL)
    : defaults.API_URL;

  const publicFallback = !isLocalhostOrWebViewOrigin(apiUrl) ? apiUrl : defaults.PUBLIC_URL;
  const publicUrl = overrides.publicUrl
    ? sanitizePublicUrl(overrides.publicUrl, publicFallback)
    : sanitizePublicUrl(defaults.PUBLIC_URL, publicFallback);

  // If user explicitly set wsUrl, honor it (unless it points to localhost on native);
  // otherwise if user overrode apiUrl, derive WS from custom apiUrl; otherwise use VITE_WS_URL / derived default.
  const rawWsUrl = overrides.wsUrl
    ? normalizeWsUrl(overrides.wsUrl, apiUrl)
    : overrides.apiUrl
    ? deriveWsUrlFromHttp(apiUrl)
    : defaults.WS_URL;
  const wsUrl =
    Capacitor.isNativePlatform() && isLocalhostOrWebViewOrigin(rawWsUrl.replace(/^ws/i, 'http'))
      ? deriveWsUrlFromHttp(apiUrl)
      : rawWsUrl;

  const tilesUrls =
    overrides.tilesUrls && overrides.tilesUrls.length > 0
      ? parseUrlArray(overrides.tilesUrls, defaults.TILES_URLS)
      : defaults.TILES_URLS;

  const darkTilesUrls =
    overrides.darkTilesUrls && overrides.darkTilesUrls.length > 0
      ? parseUrlArray(overrides.darkTilesUrls, defaults.DARK_TILES_URLS)
      : defaults.DARK_TILES_URLS;

  const weatherUrl = overrides.weatherUrl
    ? normalizeHttpUrl(overrides.weatherUrl, defaults.WEATHER_URL)
    : defaults.WEATHER_URL;

  const geocodingUrl = overrides.geocodingUrl
    ? normalizeHttpUrl(overrides.geocodingUrl, defaults.GEOCODING_URL)
    : defaults.GEOCODING_URL;

  const routingUrl = overrides.routingUrl
    ? normalizeHttpUrl(overrides.routingUrl, defaults.ROUTING_URL)
    : defaults.ROUTING_URL;

  const rainviewerUrl = overrides.rainviewerUrl
    ? normalizeHttpUrl(overrides.rainviewerUrl, defaults.RAINVIEWER_URL)
    : defaults.RAINVIEWER_URL;

  const updatesUrl = overrides.updatesUrl
    ? normalizeHttpUrl(overrides.updatesUrl, defaults.UPDATES_URL)
    : defaults.UPDATES_URL;

  const hasCustomOverrides = Object.keys(overrides).some((k) => {
    const val = overrides[k as keyof NetworkConfigOverrides];
    return Array.isArray(val) ? val.length > 0 : Boolean(val && String(val).trim());
  });

  return {
    PUBLIC_URL: publicUrl,
    API_URL: apiUrl,
    WS_URL: wsUrl,
    TILES_URLS: tilesUrls,
    DARK_TILES_URLS: darkTilesUrls,
    WEATHER_URL: weatherUrl,
    GEOCODING_URL: geocodingUrl,
    ROUTING_URL: routingUrl,
    RAINVIEWER_URL: rainviewerUrl,
    UPDATES_URL: updatesUrl,
    hasCustomOverrides,
    overrides,
  };
}

function notifyConfigListeners(): void {
  const snapshot = getNetworkConfig();
  for (const listener of configListeners) {
    try {
      listener(snapshot);
    } catch {
      // ignore listener errors
    }
  }
}

export function subscribeNetworkConfig(listener: ConfigListener): () => void {
  configListeners.add(listener);
  return () => {
    configListeners.delete(listener);
  };
}

export function updateNetworkOverrides(partial: Partial<NetworkConfigOverrides>): NetworkConfigSnapshot {
  const current = readStoredOverrides();
  const merged: NetworkConfigOverrides = { ...current, ...partial };
  writeStoredOverrides(merged);
  resetTileMirrors();
  notifyConfigListeners();
  return getNetworkConfig();
}

export function resetNetworkOverrides(): NetworkConfigSnapshot {
  writeStoredOverrides({});
  resetTileMirrors();
  notifyConfigListeners();
  return getNetworkConfig();
}

export function getCustomApiUrl(): string | null {
  const overrides = readStoredOverrides();
  return overrides.apiUrl?.trim() ? normalizeHttpUrl(overrides.apiUrl) : null;
}

export function setCustomApiUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  const defaults = getEnvDefaults();
  if (!trimmed || normalizeHttpUrl(trimmed, defaults.API_URL) === defaults.API_URL) {
    const current = readStoredOverrides();
    delete current.apiUrl;
    writeStoredOverrides(current);
    resetTileMirrors();
    notifyConfigListeners();
    return defaults.API_URL;
  }
  const normalized = normalizeHttpUrl(trimmed, defaults.API_URL);
  updateNetworkOverrides({ apiUrl: normalized });
  return normalized;
}

export function clearCustomApiUrl(): string {
  const current = readStoredOverrides();
  delete current.apiUrl;
  writeStoredOverrides(current);
  resetTileMirrors();
  notifyConfigListeners();
  return getNetworkConfig().API_URL;
}

/**
 * Resolves WebSocket URL for a given session serverUrl (respects custom WS_URL when matching active API_URL).
 */
export function resolveWsEndpoint(serverUrl?: string): string {
  const cfg = getNetworkConfig();
  if (!serverUrl) return cfg.WS_URL;
  const normalizedServer = sanitizeApiUrlForPlatform(serverUrl, cfg.API_URL);
  if (normalizedServer === cfg.API_URL) {
    return cfg.WS_URL;
  }
  return deriveWsUrlFromHttp(normalizedServer);
}

/**
 * Builds public invite URL strictly from configured PUBLIC_URL (never window.location.origin / localhost).
 */
export function buildPublicInviteUrl(inviteCode: string): string {
  const { PUBLIC_URL } = getNetworkConfig();
  return `${PUBLIC_URL}/invite/${encodeURIComponent(inviteCode.trim())}`;
}

export function resolveMediaEndpointUrl(
  pathOrUrl?: string | null,
  serverUrl?: string
): string | null {
  if (!pathOrUrl) return null;
  if (/^(https?:|data:|blob:)/i.test(pathOrUrl)) return pathOrUrl;
  const base = serverUrl
    ? normalizeHttpUrl(serverUrl, getNetworkConfig().API_URL)
    : getNetworkConfig().API_URL;
  return `${base}${pathOrUrl.startsWith('/') ? '' : '/'}${pathOrUrl}`;
}

// ============================================================================
// Map Tile Mirror Failover Controller (auto-switches after 3 consecutive errors)
// ============================================================================

export function getThemeTileGroup(theme: DesignTheme): TileMirrorGroup {
  return theme === 'heritage' ? 'dark' : 'light';
}

export function getTileMirrorsForGroup(group: TileMirrorGroup): string[] {
  const cfg = getNetworkConfig();
  return group === 'dark' ? cfg.DARK_TILES_URLS : cfg.TILES_URLS;
}

export function getTileMirrorsForTheme(theme: DesignTheme): string[] {
  return getTileMirrorsForGroup(getThemeTileGroup(theme));
}

export function getActiveTileMirrorIndex(themeOrGroup: DesignTheme | TileMirrorGroup = 'light'): number {
  const group: TileMirrorGroup =
    themeOrGroup === 'light' || themeOrGroup === 'dark'
      ? themeOrGroup
      : getThemeTileGroup(themeOrGroup);
  const mirrors = getTileMirrorsForGroup(group);
  return tileMirrorState[group].index % Math.max(1, mirrors.length);
}

export function getActiveTileMirrorUrl(themeOrGroup: DesignTheme | TileMirrorGroup = 'light'): string {
  const group: TileMirrorGroup =
    themeOrGroup === 'light' || themeOrGroup === 'dark'
      ? themeOrGroup
      : getThemeTileGroup(themeOrGroup);
  const mirrors = getTileMirrorsForGroup(group);
  const idx = tileMirrorState[group].index % mirrors.length;
  return mirrors[idx];
}

export function reportTileMirrorSuccess(group: TileMirrorGroup = 'light'): void {
  tileMirrorState[group].consecutiveErrors = 0;
}

/**
 * Increments consecutive error counter for the active tile mirror.
 * Automatically switches to the next mirror upon reaching 3 consecutive errors.
 */
export function reportTileMirrorError(group: TileMirrorGroup = 'light'): {
  switched: boolean;
  activeIndex: number;
  activeUrl: string;
} {
  const mirrors = getTileMirrorsForGroup(group);
  if (mirrors.length <= 1) {
    return {
      switched: false,
      activeIndex: 0,
      activeUrl: mirrors[0],
    };
  }

  const state = tileMirrorState[group];
  state.consecutiveErrors += 1;
  let switched = false;

  if (state.consecutiveErrors >= TILE_MIRROR_FAIL_THRESHOLD) {
    state.consecutiveErrors = 0;
    state.index = (state.index + 1) % mirrors.length;
    switched = true;
    notifyConfigListeners();
  }

  return {
    switched,
    activeIndex: state.index % mirrors.length,
    activeUrl: mirrors[state.index % mirrors.length],
  };
}

export function resetTileMirrors(): void {
  tileMirrorState.light.index = 0;
  tileMirrorState.light.consecutiveErrors = 0;
  tileMirrorState.dark.index = 0;
  tileMirrorState.dark.consecutiveErrors = 0;
}

export function getTileMirrorStateSnapshot(): TileMirrorStateSnapshot {
  const lightMirrors = getTileMirrorsForGroup('light');
  const darkMirrors = getTileMirrorsForGroup('dark');
  const lIdx = tileMirrorState.light.index % lightMirrors.length;
  const dIdx = tileMirrorState.dark.index % darkMirrors.length;
  return {
    lightIndex: lIdx,
    lightConsecutiveErrors: tileMirrorState.light.consecutiveErrors,
    lightActiveUrl: lightMirrors[lIdx],
    lightTotalMirrors: lightMirrors.length,
    darkIndex: dIdx,
    darkConsecutiveErrors: tileMirrorState.dark.consecutiveErrors,
    darkActiveUrl: darkMirrors[dIdx],
    darkTotalMirrors: darkMirrors.length,
  };
}

/**
 * Builds a sample concrete tile URL (Moscow z=10, x=619, y=320) for connectivity diagnostics.
 */
export function buildProbeTileUrl(template?: string, z = 10, x = 619, y = 320): string {
  const tpl = template || getActiveTileMirrorUrl('light');
  return tpl
    .replace('{s}', 'a')
    .replace('{z}', String(z))
    .replace('{x}', String(x))
    .replace('{y}', String(y));
}
