import L from 'leaflet';
import {
  apiClient,
  getActiveTileMirrorIndex,
  getActiveTileMirrorUrl,
  getThemeTileGroup,
  getTileMirrorsForGroup,
  getTileMirrorsForTheme,
  reportTileMirrorError,
  reportTileMirrorSuccess,
  resetTileMirrors,
  type TileMirrorGroup,
} from '../network';
import type { DesignTheme } from '../types';

export const MAP_TILE_CACHE_NAME = 'veloprushka-map-tiles-v2';

const TILE_TIMEOUT_MS = 7_000;

export { resetTileMirrors };

// Clean up legacy v1 cache if present
if (typeof caches !== 'undefined') {
  void caches.delete('veloprushka-map-tiles-v1').catch(() => {});
}

export function getTileMirrorList(theme: DesignTheme): string[] {
  return getTileMirrorsForTheme(theme);
}

export function getMapTileUrl(theme: DesignTheme): string {
  return getActiveTileMirrorUrl(theme);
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

/**
 * Leaflet TileLayer integrated with `src/network/config.ts`:
 * - Cache Storage persistence for instant offline rendering inside Android WebView / PWA
 * - Automatic failover across `TILES_URLS` mirrors after 3 consecutive errors/timeouts
 */
class CachedTileLayer extends L.TileLayer {
  private readonly themeGroup: TileMirrorGroup;

  constructor(theme: DesignTheme, options: L.TileLayerOptions = {}) {
    const group = getThemeTileGroup(theme);
    const initialUrl = getActiveTileMirrorUrl(group);
    super(initialUrl, options);
    this.themeGroup = group;
  }

  private getMirrors(): string[] {
    return getTileMirrorsForGroup(this.themeGroup);
  }

  private getCurrentMirrorUrl(coords: L.Coords): string {
    const mirrors = this.getMirrors();
    const idx = getActiveTileMirrorIndex(this.themeGroup) % mirrors.length;
    return buildTileUrlFromTemplate(mirrors[idx], coords);
  }

  private getNextFallbackUrl(coords: L.Coords, switchedToIndex?: number): string {
    const mirrors = this.getMirrors();
    const nextIdx =
      switchedToIndex !== undefined
        ? switchedToIndex % mirrors.length
        : (getActiveTileMirrorIndex(this.themeGroup) + 1) % mirrors.length;
    return buildTileUrlFromTemplate(mirrors[nextIdx], coords);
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
        reportTileMirrorSuccess(this.themeGroup);
        done(undefined, tile);
      };
      tile.onerror = () => {
        cleanupObjectUrl();
        const mirrors = this.getMirrors();
        const { switched, activeIndex } = reportTileMirrorError(this.themeGroup);
        if (!triedFallback && mirrors.length > 1) {
          triedFallback = true;
          tile.src = this.getNextFallbackUrl(coords, switched ? activeIndex : undefined);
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
      reportTileMirrorSuccess(this.themeGroup);
      done(undefined, tile);
    };
    tile.onerror = () => {
      cleanupObjectUrl();
      const mirrors = this.getMirrors();
      const { switched, activeIndex } = reportTileMirrorError(this.themeGroup);
      if (!triedFallback && mirrors.length > 1) {
        triedFallback = true;
        loadDirect(this.getNextFallbackUrl(coords, switched ? activeIndex : undefined));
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

        const res = await apiClient.raw(primaryUrl, {
          mode: 'cors',
          timeoutMs: TILE_TIMEOUT_MS,
          retries: 0,
          trackNetworkState: false,
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);

        reportTileMirrorSuccess(this.themeGroup);
        const clone = res.clone();
        const blob = await res.blob();
        objectUrl = URL.createObjectURL(blob);
        tile.src = objectUrl;
        void cache.put(primaryUrl, clone);
      })
      .catch(() => {
        const mirrors = this.getMirrors();
        const { switched, activeIndex } = reportTileMirrorError(this.themeGroup);
        if (mirrors.length > 1 && !triedFallback) {
          triedFallback = true;
          loadDirect(this.getNextFallbackUrl(coords, switched ? activeIndex : undefined));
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
    subdomains: 'abc',
    maxZoom: theme === 'heritage' ? 18 : 19,
    detectRetina: false,
    keepBuffer: 4,
    updateWhenZooming: false,
    className,
    ...options,
  });
}
