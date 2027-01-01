import { memo, useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import { Crosshair, Maximize2, Minimize2 } from 'lucide-react';
import { createFastTileLayer } from '../services/mapTiles';
import { THEMES } from '../themes';
import type { DesignTheme } from '../types';

export interface LatLngPoint {
  lat: number;
  lon: number;
}

interface LiveMapProps {
  track: LatLngPoint[];
  currentPos: LatLngPoint | null;
  theme: DesignTheme;
  followRoute?: LatLngPoint[];
  amoled?: boolean;
}

const DEFAULT_CENTER: [number, number] = [55.7512, 37.6184]; // Moscow fallback before GPS lock

export const LiveMap = memo(function LiveMap({
  track,
  currentPos,
  theme,
  followRoute,
  amoled = false,
}: LiveMapProps) {
  const cfg = THEMES[theme];
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const tileRef = useRef<L.TileLayer | null>(null);
  const guidePolyRef = useRef<L.Polyline | null>(null);
  const polyRef = useRef<L.Polyline | null>(null);
  const markerRef = useRef<L.CircleMarker | null>(null);
  const haloRef = useRef<L.CircleMarker | null>(null);

  const [follow, setFollow] = useState(true);
  const [expanded, setExpanded] = useState(false);

  // Initialize Leaflet map once
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const initialCenter: [number, number] = currentPos
      ? [currentPos.lat, currentPos.lon]
      : DEFAULT_CENTER;

    const map = L.map(containerRef.current, {
      center: initialCenter,
      zoom: 15,
      zoomControl: false,
      attributionControl: false,
    });

    tileRef.current = createFastTileLayer(theme).addTo(map);

    guidePolyRef.current = L.polyline([], {
      color: '#38BDF8',
      weight: 4,
      opacity: 0.78,
      dashArray: '8, 8',
      lineCap: 'round',
      lineJoin: 'round',
    }).addTo(map);

    polyRef.current = L.polyline([], {
      color: cfg.accentHex,
      weight: 4,
      opacity: 0.92,
      lineCap: 'round',
      lineJoin: 'round',
    }).addTo(map);

    haloRef.current = L.circleMarker(initialCenter, {
      radius: 14,
      fillColor: cfg.accentHex,
      fillOpacity: 0.22,
      stroke: false,
    }).addTo(map);

    markerRef.current = L.circleMarker(initialCenter, {
      radius: 6,
      fillColor: cfg.accentHex,
      fillOpacity: 1,
      color: '#FFFFFF',
      weight: 2.5,
    }).addTo(map);

    map.on('dragstart', () => setFollow(false));

    mapRef.current = map;

    const initResizeTimer = window.setTimeout(() => map.invalidateSize(), 150);

    return () => {
      clearTimeout(initResizeTimer);
      map.remove();
      mapRef.current = null;
      tileRef.current = null;
      guidePolyRef.current = null;
      polyRef.current = null;
      markerRef.current = null;
      haloRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Update tiles and accent colors on theme change
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (tileRef.current) {
      map.removeLayer(tileRef.current);
    }
    tileRef.current = createFastTileLayer(theme).addTo(map);

    polyRef.current?.setStyle({ color: cfg.accentHex });
    markerRef.current?.setStyle({ fillColor: cfg.accentHex });
    haloRef.current?.setStyle({ fillColor: cfg.accentHex });
  }, [theme, cfg.accentHex]);

  // Update guide route polyline (Follow Route)
  useEffect(() => {
    const guide = guidePolyRef.current;
    if (!guide) return;
    if (followRoute && followRoute.length >= 2) {
      guide.setLatLngs(followRoute.map((pt) => [pt.lat, pt.lon] as [number, number]));
    } else {
      guide.setLatLngs([]);
    }
  }, [followRoute]);

  // Update polyline & current position marker
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const latLngs: [number, number][] = track.map((pt) => [pt.lat, pt.lon]);
    polyRef.current?.setLatLngs(latLngs);

    if (currentPos) {
      const pos: [number, number] = [currentPos.lat, currentPos.lon];
      markerRef.current?.setLatLng(pos);
      haloRef.current?.setLatLng(pos);
      if (follow) {
        map.panTo(pos, { animate: true, duration: 0.45 });
      }
    }
  }, [track, currentPos, follow]);

  // Resize map cleanly when expanded/collapsed
  useEffect(() => {
    const timer = setTimeout(() => {
      mapRef.current?.invalidateSize();
    }, 220);
    return () => clearTimeout(timer);
  }, [expanded]);

  const handleRecenter = () => {
    setFollow(true);
    const map = mapRef.current;
    if (map && currentPos) {
      map.setView([currentPos.lat, currentPos.lon], Math.max(map.getZoom(), 15), {
        animate: true,
      });
    }
  };

  return (
    <div
      className={`overflow-hidden relative isolate transition-all duration-200 rounded-3xl ${
        amoled ? 'border border-white/15 bg-black' : 'vh-card'
      } ${expanded ? 'h-72' : 'h-44'}`}
    >
      <div ref={containerRef} className="w-full h-full z-0" />

      {/* Minimal map overlay badge */}
      <div
        className="absolute top-2.5 left-2.5 z-[400] px-2.5 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider backdrop-blur-md border pointer-events-none"
        style={{
          backgroundColor: 'var(--vh-nav-bg)',
          borderColor: 'var(--vh-border)',
          color: 'var(--vh-text)',
        }}
      >
        {currentPos ? `GPS · ${track.length} тчк` : 'Ожидание GPS'}
      </div>

      {/* Controls */}
      <div className="absolute top-2.5 right-2.5 z-[400] flex items-center gap-1.5">
        <button
          type="button"
          onClick={handleRecenter}
          aria-label="Центрировать на мне"
          className="w-8 h-8 rounded-full backdrop-blur-md border flex items-center justify-center transition active:scale-95"
          style={{
            backgroundColor: follow ? 'var(--vh-accent)' : 'var(--vh-nav-bg)',
            borderColor: follow ? 'var(--vh-accent)' : 'var(--vh-border)',
            color: follow ? 'var(--vh-accent-fg)' : 'var(--vh-text)',
          }}
        >
          <Crosshair className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => setExpanded((e) => !e)}
          aria-label={expanded ? 'Свернуть карту' : 'Развернуть карту'}
          className="w-8 h-8 rounded-full backdrop-blur-md border flex items-center justify-center transition active:scale-95"
          style={{
            backgroundColor: 'var(--vh-nav-bg)',
            borderColor: 'var(--vh-border)',
            color: 'var(--vh-text)',
          }}
        >
          {expanded ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
        </button>
      </div>
    </div>
  );
});
