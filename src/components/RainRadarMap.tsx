import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import { CloudRain, Pause, Play, RefreshCw } from 'lucide-react';
import { apiClient, getNetworkConfig } from '../network';
import { createFastTileLayer } from '../services/mapTiles';
import type { CityLocation, DesignTheme } from '../types';

interface RainRadarMapProps {
  theme: DesignTheme;
  location?: CityLocation | null;
}

interface RadarFrame {
  time: number;
  path: string;
}

interface RainViewerResponse {
  host?: string;
  radar?: {
    past?: RadarFrame[];
    nowcast?: RadarFrame[];
  };
}

export function RainRadarMap({ theme, location }: RainRadarMapProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const radarLayerRef = useRef<L.TileLayer | null>(null);

  const [host, setHost] = useState('https://tilecache.rainviewer.com');
  const [frames, setFrames] = useState<RadarFrame[]>([]);
  const [frameIdx, setFrameIdx] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const centerLat = location?.latitude ?? 55.7558;
  const centerLon = location?.longitude ?? 37.6173;

  const fetchFrames = async () => {
    setLoading(true);
    setError('');
    try {
      const { RAINVIEWER_URL } = getNetworkConfig();
      const data = await apiClient.get<RainViewerResponse>(RAINVIEWER_URL, {
        cacheKey: 'radar:rainviewer',
        ttlMs: 3 * 60 * 1000,
        timeoutMs: 10_000,
        retries: 2,
        trackNetworkState: false,
      });
      const past: RadarFrame[] = Array.isArray(data?.radar?.past) ? data.radar.past : [];
      const nowcast: RadarFrame[] = Array.isArray(data?.radar?.nowcast) ? data.radar.nowcast : [];
      const all = [...past.slice(-8), ...nowcast.slice(0, 3)];
      if (data?.host) setHost(data.host);
      setFrames(all);
      setFrameIdx(Math.max(0, all.length - 1 - nowcast.slice(0, 3).length));
    } catch {
      setError('Радар временно недоступен (проверьте интернет).');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchFrames();
  }, []);

  // Init Leaflet map
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = L.map(containerRef.current, {
      center: [centerLat, centerLon],
      zoom: 8,
      zoomControl: false,
      attributionControl: false,
    });

    createFastTileLayer(theme, { maxZoom: 18 }).addTo(map);
    L.circleMarker([centerLat, centerLon], {
      radius: 5,
      fillColor: '#E63946',
      fillOpacity: 1,
      color: '#FFFFFF',
      weight: 2,
    }).addTo(map);

    mapRef.current = map;
    const initResizeTimer = window.setTimeout(() => map.invalidateSize(), 150);

    return () => {
      clearTimeout(initResizeTimer);
      map.remove();
      mapRef.current = null;
      radarLayerRef.current = null;
    };
  }, [theme, centerLat, centerLon]);

  // Swap RainViewer overlay tile layer when frameIdx changes
  useEffect(() => {
    const map = mapRef.current;
    const frame = frames[frameIdx];
    if (!map || !frame) return;

    if (radarLayerRef.current) {
      map.removeLayer(radarLayerRef.current);
    }

    const tileUrl = `${host}${frame.path}/256/{z}/{x}/{y}/2/1_1.png`;
    radarLayerRef.current = L.tileLayer(tileUrl, {
      opacity: 0.62,
      zIndex: 300,
    }).addTo(map);
  }, [frames, frameIdx, host]);

  // Animation loop
  useEffect(() => {
    if (!playing || frames.length < 2) return;
    const id = window.setInterval(() => {
      setFrameIdx((idx) => (idx + 1) % frames.length);
    }, 650);
    return () => clearInterval(id);
  }, [playing, frames.length]);

  const currentFrame = frames[frameIdx];
  const timeLabel = currentFrame
    ? new Date(currentFrame.time * 1000).toLocaleTimeString('ru-RU', {
        hour: '2-digit',
        minute: '2-digit',
      })
    : '—';

  const isFuture = currentFrame ? currentFrame.time * 1000 > Date.now() + 60000 : false;

  return (
    <div className="vh-card p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-extrabold flex items-center gap-1.5" style={{ color: 'var(--vh-text)' }}>
            <CloudRain className="w-4 h-4" style={{ color: 'var(--vh-accent)' }} />
            Анти-дождь: радар осадков
          </h3>
          <p className="text-[11px] mt-0.5" style={{ color: 'var(--vh-text-muted)' }}>
            Живой слой RainViewer — смотрите, куда идёт туча
          </p>
        </div>
        <button
          onClick={fetchFrames}
          disabled={loading}
          aria-label="Обновить радар"
          className="w-8 h-8 rounded-full vh-surface-alt flex items-center justify-center shrink-0"
          style={{ color: 'var(--vh-text-muted)' }}
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
        </button>
      </div>

      {error && (
        <p className="text-xs rounded-xl p-2.5 vh-surface-alt" style={{ color: 'var(--vh-warn)' }}>
          {error}
        </p>
      )}

      <div
        className="h-56 w-full rounded-2xl overflow-hidden border relative isolate"
        style={{ borderColor: 'var(--vh-border)' }}
      >
        <div ref={containerRef} className="w-full h-full z-0" />
        <div
          className="absolute top-2.5 left-2.5 z-[400] px-2.5 py-1 rounded-full text-[10px] font-bold backdrop-blur-md border tabular-nums pointer-events-none"
          style={{
            backgroundColor: 'var(--vh-nav-bg)',
            borderColor: 'var(--vh-border)',
            color: isFuture ? 'var(--vh-accent)' : 'var(--vh-text)',
          }}
        >
          {currentFrame ? `${isFuture ? 'Прогноз' : 'Факт'} · ${timeLabel}` : 'Загрузка...'}
        </div>
      </div>

      {frames.length > 0 && (
        <div className="flex items-center gap-2.5">
          <button
            onClick={() => setPlaying((p) => !p)}
            className="w-9 h-9 rounded-full flex items-center justify-center shrink-0 transition active:scale-95"
            style={{ backgroundColor: 'var(--vh-accent)', color: 'var(--vh-accent-fg)' }}
            aria-label={playing ? 'Пауза' : 'Анимация'}
          >
            {playing ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 fill-current" />}
          </button>
          <input
            type="range"
            min={0}
            max={Math.max(0, frames.length - 1)}
            value={frameIdx}
            onChange={(e) => {
              setPlaying(false);
              setFrameIdx(Number(e.target.value));
            }}
            className="flex-1 accent-[var(--vh-accent)]"
          />
          <span className="text-[11px] font-bold tabular-nums w-11 text-right" style={{ color: 'var(--vh-text-muted)' }}>
            {timeLabel}
          </span>
        </div>
      )}
    </div>
  );
}
