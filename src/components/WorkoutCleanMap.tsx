import { useEffect, useRef } from 'react';
import L from 'leaflet';
import { THEMES } from '../themes';
import type { CleanedWorkoutResult } from '../services/gpx';
import type { DesignTheme } from '../types';

interface WorkoutCleanMapProps {
  result: CleanedWorkoutResult;
  showCleaned: boolean;
  theme: DesignTheme;
}

const OSM_TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';

export function WorkoutCleanMap({ result, showCleaned, theme }: WorkoutCleanMapProps) {
  const cfg = THEMES[theme];
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = L.map(containerRef.current, {
      zoomControl: false,
      attributionControl: false,
    });

    const tileClass =
      theme === 'heritage'
        ? 'vh-map-tiles-dark'
        : theme === 'nordic'
        ? 'vh-map-tiles-nordic'
        : 'vh-map-tiles-poster';

    L.tileLayer(OSM_TILE_URL, { maxZoom: 19, className: tileClass }).addTo(map);
    layerGroupRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
      layerGroupRef.current = null;
    };
  }, [theme]);

  useEffect(() => {
    const map = mapRef.current;
    const group = layerGroupRef.current;
    if (!map || !group) return;
    group.clearLayers();

    const boundsPoints: [number, number][] = [];

    if (showCleaned) {
      // 1. Removed spoofed spike (subtle red dashed)
      for (const seg of result.removedSegments) {
        const line: [number, number][] = [
          [seg.from.lat, seg.from.lon],
          [seg.to.lat, seg.to.lon],
        ];
        L.polyline(line, {
          color: '#E63946',
          weight: 2,
          opacity: 0.6,
          dashArray: '4 6',
        }).addTo(group);
        boundsPoints.push(line[0], line[1]);
      }

      // 2. Real untouched GPS track segments (solid green)
      const pts = result.cleaned.points;
      let run: [number, number][] = [];
      for (const pt of pts) {
        if (pt.synthetic) {
          if (run.length >= 2) {
            L.polyline(run, {
              color: cfg.okHex,
              weight: 4,
              opacity: 0.95,
              lineCap: 'round',
              lineJoin: 'round',
            }).addTo(group);
          }
          run = [];
        } else {
          const ll: [number, number] = [pt.lat, pt.lon];
          run.push(ll);
          boundsPoints.push(ll);
        }
      }
      if (run.length >= 2) {
        L.polyline(run, {
          color: cfg.okHex,
          weight: 4,
          opacity: 0.95,
          lineCap: 'round',
          lineJoin: 'round',
        }).addTo(group);
      }

      // 3. Road-snapped OSRM bridge segment(s) ONLY where spoofing gap was repaired
      for (const br of result.bridges) {
        const bCoords: [number, number][] = br.points.map((p) => [p.lat, p.lon]);
        if (bCoords.length >= 2) {
          L.polyline(bCoords, {
            color: br.viaRoad ? '#38BDF8' : '#F59E0B',
            weight: 4.5,
            opacity: 0.95,
            dashArray: br.viaRoad ? undefined : '6 5',
            lineCap: 'round',
            lineJoin: 'round',
          }).addTo(group);
          boundsPoints.push(...bCoords);
        }
      }

      if (pts.length >= 2) {
        L.circleMarker([pts[0].lat, pts[0].lon], {
          radius: 6,
          fillColor: '#A3E635',
          fillOpacity: 1,
          color: '#0B0B0D',
          weight: 2,
        }).addTo(group);
        L.circleMarker([pts[pts.length - 1].lat, pts[pts.length - 1].lon], {
          radius: 6,
          fillColor: cfg.accentHex,
          fillOpacity: 1,
          color: '#FFFFFF',
          weight: 2,
        }).addTo(group);
      }
    } else {
      const latLngs: [number, number][] = result.raw.points.map((p) => [p.lat, p.lon]);
      if (latLngs.length >= 2) {
        L.polyline(latLngs, {
          color: '#E63946',
          weight: 3.5,
          opacity: 0.92,
        }).addTo(group);
        boundsPoints.push(...latLngs);
      }
    }

    if (boundsPoints.length >= 2) {
      map.fitBounds(L.latLngBounds(boundsPoints), { padding: [18, 18] });
      setTimeout(() => map.invalidateSize(), 120);
    }
  }, [result, showCleaned, cfg.accentHex, cfg.okHex]);

  return (
    <div
      className="h-60 w-full rounded-2xl overflow-hidden border relative isolate"
      style={{ borderColor: 'var(--vh-border)' }}
    >
      <div ref={containerRef} className="w-full h-full z-0" />
      <div
        className="absolute bottom-2 left-2 right-2 z-[400] px-2.5 py-1 rounded-full text-[9px] font-bold backdrop-blur-md border flex items-center gap-2.5 flex-wrap pointer-events-none"
        style={{
          backgroundColor: 'var(--vh-nav-bg)',
          borderColor: 'var(--vh-border)',
          color: 'var(--vh-text)',
        }}
      >
        {showCleaned ? (
          <>
            <span className="inline-flex items-center gap-1">
              <span className="w-2 h-2 rounded-full" style={{ backgroundColor: cfg.okHex }} />
              Реальный GPS
            </span>
            {result.roadsSnapped && (
              <span className="inline-flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-[#38BDF8]" />
                По дорогам
              </span>
            )}
            {result.clusters.length > 0 && (
              <span className="inline-flex items-center gap-1 opacity-80">
                <span className="w-3 border-t-2 border-dashed border-[#E63946]" />
                Помехи
              </span>
            )}
          </>
        ) : (
          <span className="inline-flex items-center gap-1 text-[#E63946]">
            <span className="w-2 h-2 rounded-full bg-[#E63946]" />
            Исходный GPX
          </span>
        )}
      </div>
    </div>
  );
}
