import L from 'leaflet';
import {
  TILES_DARK_FALLBACK_URLS,
  TILES_DARK_PRIMARY_URL,
  TILES_FALLBACK_URLS,
  TILES_PRIMARY_URL,
} from '../config/endpoints';
import { resilientFetch } from '../lib/http';
import type { DesignTheme } from '../types';

export const MAP_TILE_CACHE_NAME = 'veloprushka-map-tiles-v2';

// Kept exported for backwards compatibility with existing imports
export const OSM_FR_TILE_URL = TILES_PRIMARY_URL;
export const ESRI_DARK_TILE_URL = TILES_DARK_PRIMARY_URL;

const TILE_TIMEOUT_MS = 7000;
const MIRROR_FAIL_THRESHOLD = 3;

// Active mirror index per theme group ('light' | 'dark')
const activeMirrorIndex: Record<'light' | 'dark', number> = {
  light: 0,
  dark: 0,
};
const consecutiveMirrorErrors: Record<'light' | 'dark', number> = {
  light: 0,
  dark: 0,
};

// Clean up legacy v1 cache (e.g. CartoDB API key placeholder tiles)
if (typeof caches !== 'undefined') {
  void caches.delete('veloprushka-map-tiles-v1').catch(() => {});
}

export function getTileMirrorList(theme: DesignTheme): string[] {
  if (theme === 'heritage') {
    return [TILES_DARK_PRIMARY_URL, ...TILES_DARK_FALLBACK_URLS];
  }
  return [TILES_PRIMARY_URL, ...TILES_FALLBACK_URLS];
}

export function getActiveTileMirrorIndex(theme: DesignTheme): number {
  return activeMirrorIndex[theme === 'heritage' ? 'dark' : 'light'];
}

export function resetTileMirrors(): void {
  activeMirrorIndex.light = 0;
  activeMirrorIndex.dark = 0;
  consecutiveMirrorErrors.light = 0;
  consecutiveMirrorErrors.dark = 0;
}

export function getMapTileUrl(theme: DesignTheme): string {
  const group = theme === 'heritage' ? 'dark' : 'light';
  const mirrors = getTileMirrorList(theme);
  const idx = activeMirrorIndex[group] % mirrors.length;
  return mirrors[idx];
}

export function getMapTileClassName(theme: DesignTheme): string {
  if (theme === 'heritage') return '';
  if (theme === 'nordic') return 'vh-map-tiles-nordic';
  return 'vh-map-tiles-poster';
}

function buildTileUrlFromTemplate(template: string, coords: L.Coords): string {
  const subdomains = ['a', 'b', 'c'];
  const s = subdomains[Math.abs(coords.x + coords.y) % subdomains.length];
  return template
    .replace('{s}', s)
    .replace('{z}', String(coords.z))
    .replace('{x}', String(coords.x))
    .replace('{y}', String(coords.y));
}

function recordTileSuccess(group: 'light' | 'dark'): void {
  consecutiveMirrorErrors[group] = 0;
}

function recordTileError(group: 'light' | 'dark', mirrorsCount: number): boolean {
  if (mirrorsCount <= 1) return false;
  consecutiveMirrorErrors[group] += 1;
  if (consecutiveMirrorErrors[group] >= MIRROR_FAIL_THRESHOLD) {
    consecutiveMirrorErrors[group] = 0;
    activeMirrorIndex[group] = (activeMirrorIndex[group] + 1) % mirrorsCount;
    return true;
  }
  return false;
}

/**
 * Leaflet TileLayer with:
 * - Cache Storage persistence for instant offline reloads inside Capacitor WebView / PWA
 * - Automatic failover to backup tile mirrors after 3 consecutive errors/timeouts
 */
class CachedTileLayer extends L.TileLayer {
  private readonly themeGroup: 'light' | 'dark';
  private readonly mirrors: string[];

  constructor(theme: DesignTheme, options: L.TileLayerOptions = {}) {
    const group = theme === 'heritage' ? 'dark' : 'light';
    const mirrors = getTileMirrorList(theme);
    const initialUrl = mirrors[activeMirrorIndex[group] % mirrors.length];
    super(initialUrl, options);
    this.themeGroup = group;
    this.mirrors = mirrors;
  }

  private getCurrentMirrorUrl(coords: L.Coords): string {
    const idx = activeMirrorIndex[this.themeGroup] % this.mirrors.length;
    return buildTileUrlFromTemplate(this.mirrors[idx], coords);
  }

  createTile(coords: L.Coords, done: L.DoneCallback): HTMLElement {
    const tile = document.createElement('img');
    tile.alt = '';
    tile.setAttribute('role', 'presentation');
    tile.crossOrigin = 'anonymous';

    const size = this.getTileSize();
    tile.width = size.x;
    tile.height = size.y;

    let objectUrl: string | null = null;
    let triedFallback = false;

    const cleanupObjectUrl = () => {
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
        objectUrl = null;
      }
    };

    const loadDirect = (url: string) => {
      tile.onload = () => {
        cleanupObjectUrl();
        recordTileSuccess(this.themeGroup);
        done(undefined, tile);
      };
      tile.onerror = () => {
        cleanupObjectUrl();
        const switched = recordTileError(this.themeGroup, this.mirrors.length);
        if (!triedFallback && this.mirrors.length > 1) {
          triedFallback = true;
          const nextIdx = switched
            ? activeMirrorIndex[this.themeGroup]
            : (activeMirrorIndex[this.themeGroup] + 1) % this.mirrors.length;
          const fallbackUrl = buildTileUrlFromTemplate(this.mirrors[nextIdx], coords);
          tile.src = fallbackUrl;
          return;
        }
        done(new Error('Tile load error'), tile);
      };
      tile.src = url;
    };

    const primaryUrl = this.getCurrentMirrorUrl(coords);

    if (typeof caches === 'undefined') {
      loadDirect(primaryUrl);
      return tile;
    }

    tile.onload = () => {
      cleanupObjectUrl();
      recordTileSuccess(this.themeGroup);
      done(undefined, tile);
    };
    tile.onerror = () => {
      cleanupObjectUrl();
      const switched = recordTileError(this.themeGroup, this.mirrors.length);
      if (!triedFallback && this.mirrors.length > 1) {
        triedFallback = true;
        const nextIdx = switched
          ? activeMirrorIndex[this.themeGroup]
          : (activeMirrorIndex[this.themeGroup] + 1) % this.mirrors.length;
        loadDirect(buildTileUrlFromTemplate(this.mirrors[nextIdx], coords));
        return;
      }
      done(new Error('Tile load error'), tile);
    };

    caches
      .open(MAP_TILE_CACHE_NAME)
      .then(async (cache) => {
        const cached = await cache.match(primaryUrl);
        if (cached) {
          const blob = await cached.blob();
          objectUrl = URL.createObjectURL(blob);
          tile.src = objectUrl;
          return;
        }

        const res = await resilientFetch(primaryUrl, {
          mode: 'cors',
          timeoutMs: TILE_TIMEOUT_MS,
          retries: 0,
          trackNetworkState: false,
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);

        recordTileSuccess(this.themeGroup);
        const clone = res.clone();
        const blob = await res.blob();
        objectUrl = URL.createObjectURL(blob);
        tile.src = objectUrl;
        void cache.put(primaryUrl, clone);
      })
      .catch(() => {
        const switched = recordTileError(this.themeGroup, this.mirrors.length);
        if (this.mirrors.length > 1 && !triedFallback) {
          triedFallback = true;
          const nextIdx = switched
            ? activeMirrorIndex[this.themeGroup]
            : (activeMirrorIndex[this.themeGroup] + 1) % this.mirrors.length;
          const fallbackUrl = buildTileUrlFromTemplate(this.mirrors[nextIdx], coords);
          loadDirect(fallbackUrl);
        } else {
          loadDirect(primaryUrl);
        }
      });

    return tile;
  }
}

export function createFastTileLayer(
  theme: DesignTheme,
  options: L.TileLayerOptions = {}
): L.TileLayer {
  const className = getMapTileClassName(theme);
  return new CachedTileLayer(theme, {
    subdomains: theme === 'heritage' ? undefined : 'abc',
    maxZoom: theme === 'heritage' ? 16 : 19,
    detectRetina: false,
    keepBuffer: 4,
    updateWhenZooming: false,
    className,
    ...options,
  });
}
