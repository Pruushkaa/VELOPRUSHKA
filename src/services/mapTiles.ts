import L from 'leaflet';
import type { DesignTheme } from '../types';

export const MAP_TILE_CACHE_NAME = 'veloprushka-map-tiles-v2';

// Fast free CDN without API key (supports CORS `*`, local Cyrillic street names & bike paths)
export const OSM_FR_TILE_URL = 'https://{s}.tile.openstreetmap.fr/osmfr/{z}/{x}/{y}.png';

// Fast Esri/ArcGIS CDN for dark theme (supports CORS `*`, no API key required)
export const ESRI_DARK_TILE_URL =
  'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}';

// Clean up legacy v1 cache (e.g. CartoDB API key placeholder tiles)
if (typeof caches !== 'undefined') {
  void caches.delete('veloprushka-map-tiles-v1').catch(() => {});
}

export function getMapTileUrl(theme: DesignTheme): string {
  return theme === 'heritage' ? ESRI_DARK_TILE_URL : OSM_FR_TILE_URL;
}

export function getMapTileClassName(theme: DesignTheme): string {
  if (theme === 'heritage') return '';
  if (theme === 'nordic') return 'vh-map-tiles-nordic';
  return 'vh-map-tiles-poster';
}

/**
 * Leaflet TileLayer with built-in Cache Storage persistence so visited map areas
 * load instantaneously and remain available offline inside Capacitor WebView and PWA.
 */
class CachedTileLayer extends L.TileLayer {
  createTile(coords: L.Coords, done: L.DoneCallback): HTMLElement {
    const tile = document.createElement('img');
    tile.alt = '';
    tile.setAttribute('role', 'presentation');
    tile.crossOrigin = 'anonymous';

    const size = this.getTileSize();
    tile.width = size.x;
    tile.height = size.y;

    const url = this.getTileUrl(coords);

    const finish = (err?: Error) => {
      if (err) {
        done(err, tile);
      } else {
        done(undefined, tile);
      }
    };

    if (typeof caches === 'undefined') {
      tile.onload = () => finish();
      tile.onerror = () => finish(new Error('Tile load error'));
      tile.src = url;
      return tile;
    }

    let objectUrl: string | null = null;
    tile.onload = () => {
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
        objectUrl = null;
      }
      finish();
    };
    tile.onerror = () => {
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
        objectUrl = null;
      }
      finish(new Error('Tile load error'));
    };

    caches
      .open(MAP_TILE_CACHE_NAME)
      .then(async (cache) => {
        const cached = await cache.match(url);
        if (cached) {
          const blob = await cached.blob();
          objectUrl = URL.createObjectURL(blob);
          tile.src = objectUrl;
          return;
        }
        const res = await fetch(url, { mode: 'cors' });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const clone = res.clone();
        const blob = await res.blob();
        objectUrl = URL.createObjectURL(blob);
        tile.src = objectUrl;
        void cache.put(url, clone);
      })
      .catch(() => {
        // Fallback to direct image URL if Cache Storage / CORS fetch fails
        tile.src = url;
      });

    return tile;
  }
}

export function createFastTileLayer(
  theme: DesignTheme,
  options: L.TileLayerOptions = {}
): L.TileLayer {
  const url = getMapTileUrl(theme);
  const className = getMapTileClassName(theme);
  return new CachedTileLayer(url, {
    subdomains: theme === 'heritage' ? undefined : 'abc',
    maxZoom: theme === 'heritage' ? 16 : 19,
    detectRetina: false,
    keepBuffer: 4,
    updateWhenZooming: false,
    className,
    ...options,
  });
}
