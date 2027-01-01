import { useEffect, useMemo, useRef } from 'react';
import L from 'leaflet';
import { Flame } from 'lucide-react';
import { createFastTileLayer } from '../services/mapTiles';
import { THEMES } from '../themes';
import type { CityLocation, DesignTheme, Ride } from '../types';

interface TracksHeatmapProps {
  rides: Ride[];
  theme: DesignTheme;
  location?: CityLocation | null;
}

export function TracksHeatmap({ rides, theme, location }: TracksHeatmapProps) {
  const cfg = THEMES[theme];
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const tileRef = useRef<L.TileLayer | null>(null);
  const layerRef = useRef<L.LayerGroup | null>(null);

  const trackedRides = useMemo(
    () => rides.filter((r) => Array.isArray(r.track) && r.track.length >= 2),
    [rides]
  );

  const totalKm = useMemo(
    () => trackedRides.reduce((sum, r) => sum + r.distanceKm, 0),
    [trackedRides]
  );

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const center: [number, number] = [
      location?.latitude ?? 55.7558,
      location?.longitude ?? 37.6173,
    ];
    const map = L.map(containerRef.current, {
      center,
      zoom: 12,
      zoomControl: false,
      attributionControl: false,
    });
    tileRef.current = createFastTileLayer(theme).addTo(map);
    layerRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;
    const timer = window.setTimeout(() => map.invalidateSize(), 150);
    return () => {
      clearTimeout(timer);
      map.remove();
      mapRef.current = null;
      tileRef.current = null;
      layerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (tileRef.current) map.removeLayer(tileRef.current);
    tileRef.current = createFastTileLayer(theme).addTo(map);
  }, [theme]);

  useEffect(() => {
    const map = mapRef.current;
    const group = layerRef.current;
    if (!map || !group) return;
    group.clearLayers();

    if (trackedRides.length === 0) return;

    const bounds = L.latLngBounds([]);
    for (const ride of trackedRides) {
      const coords = ride.track!.map((p) => [p.lat, p.lon] as [number, number]);
      coords.forEach((c) => bounds.extend(c));
      // Soft outer glow layer for natural heatmap stacking effect
      L.polyline(coords, {
        color: cfg.accentHex,
        weight: 9,
        opacity: 0.14,
        lineCap: 'round',
        lineJoin: 'round',
        interactive: false,
      }).addTo(group);
      // Core semi-transparent track line
      L.polyline(coords, {
        color: cfg.accentHex,
        weight: 3.5,
        opacity: 0.42,
        lineCap: 'round',
        lineJoin: 'round',
        interactive: false,
      }).addTo(group);
    }

    if (bounds.isValid()) {
      map.fitBounds(bounds, { padding: [24, 24], maxZoom: 15 });
    }
  }, [trackedRides, cfg.accentHex]);

  return (
    <div className="vh-card p-4 space-y-3">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h3
            className="text-sm font-extrabold flex items-center gap-1.5"
            style={{ color: 'var(--vh-text)' }}
          >
            <Flame className="w-4 h-4" style={{ color: 'var(--vh-accent)' }} />
            Мои треки (Heatmap)
          </h3>
          <p className="text-[11px] mt-0.5" style={{ color: 'var(--vh-text-muted)' }}>
            Все сохранённые поездки с GPS отображаются полупрозрачными линиями — частые участки становятся ярче.
          </p>
        </div>
      </div>

      <div
        className="h-72 w-full rounded-2xl overflow-hidden border relative isolate"
        style={{ borderColor: 'var(--vh-border)' }}
      >
        <div ref={containerRef} className="w-full h-full z-0" />
        <div
          className="absolute top-2.5 left-2.5 z-[400] px-2.5 py-1 rounded-full text-[10px] font-bold backdrop-blur-md border pointer-events-none tabular-nums"
          style={{
            backgroundColor: 'var(--vh-nav-bg)',
            borderColor: 'var(--vh-border)',
            color: 'var(--vh-text)',
          }}
        >
          {trackedRides.length > 0
            ? `${trackedRides.length} трек. · ${totalKm.toFixed(1)} км`
            : 'Нет треков с GPS'}
        </div>
      </div>

      {trackedRides.length === 0 && (
        <p className="text-[11px] text-center" style={{ color: 'var(--vh-text-muted)' }}>
          Запишите поездку в велокомпьютере или импортируйте GPX — её маршрут появится здесь.
        </p>
      )}
    </div>
  );
}
