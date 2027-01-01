export const CUSTOM_API_URL_STORAGE_KEY = 'veloprushka_server_url_v1';

const DEFAULT_API_URL = 'https://velo.kdnfx.space';
const DEFAULT_TILES_URL = 'https://{s}.tile.openstreetmap.fr/osmfr/{z}/{x}/{y}.png';
const DEFAULT_DARK_TILES_URL =
  'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}';
const DEFAULT_TILES_FALLBACKS = [
  'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
  'https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}.png',
  'https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png',
];
const DEFAULT_DARK_TILES_FALLBACKS = [
  'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}.png',
  'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
];
const DEFAULT_WEATHER_URL = 'https://api.open-meteo.com/v1/forecast';
const DEFAULT_GEOCODING_URL = 'https://geocoding-api.open-meteo.com/v1/search';
const DEFAULT_ROUTING_URL = 'https://router.project-osrm.org/route/v1/bicycle';
const DEFAULT_RAINVIEWER_URL = 'https://api.rainviewer.com/public/weather-maps.json';
const DEFAULT_UPDATES_URL = 'https://api.github.com/repos/Pruushkaa/VELOPRUSHKA/releases/latest';

function stripTrailingSlash(url: string): string {
  return url.trim().replace(/\/+$/, '');
}

function parseUrlList(raw: string | undefined, defaults: string[]): string[] {
  if (!raw || !raw.trim()) return defaults;
  const parsed = raw
    .split(/[,;\s]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  return parsed.length > 0 ? parsed : defaults;
}

export function normalizeBaseUrl(raw: string, fallback = DEFAULT_API_URL): string {
  const trimmed = stripTrailingSlash(raw);
  if (!trimmed) return stripTrailingSlash(fallback);
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

/**
 * Default API URL from Vite env (before any user override in localStorage).
 */
export const ENV_API_URL = stripTrailingSlash(
  (import.meta.env.VITE_API_URL as string | undefined) || DEFAULT_API_URL
);

/**
 * Primary and fallback map tile URL templates.
 */
export const TILES_PRIMARY_URL =
  ((import.meta.env.VITE_TILES_URL as string | undefined) || '').trim() || DEFAULT_TILES_URL;

export const TILES_FALLBACK_URLS: string[] = parseUrlList(
  import.meta.env.VITE_TILES_FALLBACK_URLS as string | undefined,
  DEFAULT_TILES_FALLBACKS
);

export const TILES_DARK_PRIMARY_URL = DEFAULT_DARK_TILES_URL;
export const TILES_DARK_FALLBACK_URLS: string[] = DEFAULT_DARK_TILES_FALLBACKS;

/**
 * Weather & geocoding endpoints (Open-Meteo or self-hosted proxy).
 */
export const WEATHER_API_URL = stripTrailingSlash(
  (import.meta.env.VITE_WEATHER_URL as string | undefined) || DEFAULT_WEATHER_URL
);

export const GEOCODING_API_URL = stripTrailingSlash(
  (import.meta.env.VITE_GEOCODING_URL as string | undefined) || DEFAULT_GEOCODING_URL
);

/**
 * Bicycle routing (OSRM) and rain radar endpoints.
 */
export const ROUTING_API_URL = stripTrailingSlash(
  (import.meta.env.VITE_ROUTING_URL as string | undefined) || DEFAULT_ROUTING_URL
);

export const RAINVIEWER_API_URL = stripTrailingSlash(
  (import.meta.env.VITE_RAINVIEWER_URL as string | undefined) || DEFAULT_RAINVIEWER_URL
);

/**
 * GitHub Releases update check endpoint (can point to a custom proxy if api.github.com is blocked).
 */
export const UPDATES_API_URL = stripTrailingSlash(
  (import.meta.env.VITE_UPDATES_URL as string | undefined) || DEFAULT_UPDATES_URL
);

export function getCustomApiUrl(): string | null {
  try {
    const val = localStorage.getItem(CUSTOM_API_URL_STORAGE_KEY)?.trim();
    return val ? normalizeBaseUrl(val, ENV_API_URL) : null;
  } catch {
    return null;
  }
}

export function getApiBaseUrl(): string {
  return getCustomApiUrl() ?? ENV_API_URL;
}

export function setCustomApiUrl(url: string): string {
  const trimmed = url.trim();
  if (!trimmed) {
    try {
      localStorage.removeItem(CUSTOM_API_URL_STORAGE_KEY);
    } catch {
      // ignore
    }
    return ENV_API_URL;
  }
  const normalized = normalizeBaseUrl(trimmed, ENV_API_URL);
  try {
    localStorage.setItem(CUSTOM_API_URL_STORAGE_KEY, normalized);
  } catch {
    // ignore
  }
  return normalized;
}

export function clearCustomApiUrl(): string {
  try {
    localStorage.removeItem(CUSTOM_API_URL_STORAGE_KEY);
  } catch {
    // ignore
  }
  return ENV_API_URL;
}

/**
 * Unified endpoints snapshot (reflects current localStorage override for API URL).
 */
export function getEndpoints() {
  return {
    apiUrl: getApiBaseUrl(),
    envApiUrl: ENV_API_URL,
    tilesPrimaryUrl: TILES_PRIMARY_URL,
    tilesFallbackUrls: TILES_FALLBACK_URLS,
    tilesDarkPrimaryUrl: TILES_DARK_PRIMARY_URL,
    tilesDarkFallbackUrls: TILES_DARK_FALLBACK_URLS,
    weatherUrl: WEATHER_API_URL,
    geocodingUrl: GEOCODING_API_URL,
    routingUrl: ROUTING_API_URL,
    rainviewerUrl: RAINVIEWER_API_URL,
    updatesUrl: UPDATES_API_URL,
  };
}

/**
 * Resolves a concrete sample tile URL from a template for connectivity checks.
 */
export function buildProbeTileUrl(template: string, z = 10, x = 619, y = 320): string {
  return template
    .replace('{s}', 'a')
    .replace('{z}', String(z))
    .replace('{x}', String(x))
    .replace('{y}', String(y));
}
