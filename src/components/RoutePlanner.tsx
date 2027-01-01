import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import { BookmarkPlus, Check, Download, MessageSquare, Navigation, Radio, RotateCcw, Trash2, X } from 'lucide-react';
import { exportCleanedGpx } from '../services/gpx';
import { apiClient, getNetworkConfig } from '../network';
import { createFastTileLayer } from '../services/mapTiles';
import { saveRouteToLibrary } from '../services/routeLibrary';
import { formatSecondsAgo, resolveMediaUrl } from '../services/social';
import { THEMES } from '../themes';
import type { CityLocation, DesignTheme, LiveFriend } from '../types';

interface RoutePlannerProps {
  theme: DesignTheme;
  location?: CityLocation | null;
  serverUrl?: string;
  liveFriends?: LiveFriend[];
  showLiveFriends?: boolean;
  focusFriendId?: string | null;
  onFocusHandled?: () => void;
  onMessageFriend?: (userId: string) => void;
}

interface Waypoint {
  id: number;
  lat: number;
  lon: number;
}

export function RoutePlanner({
  theme,
  location,
  serverUrl = '',
  liveFriends = [],
  showLiveFriends = true,
  focusFriendId = null,
  onFocusHandled,
  onMessageFriend,
}: RoutePlannerProps) {
  const cfg = THEMES[theme];
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markersRef = useRef<L.LayerGroup | null>(null);
  const liveLayerRef = useRef<L.LayerGroup | null>(null);
  const routeLayerRef = useRef<L.Polyline | null>(null);

  const [waypoints, setWaypoints] = useState<Waypoint[]>([]);
  const [routeCoords, setRouteCoords] = useState<{ lat: number; lon: number }[]>([]);
  const [distanceKm, setDistanceKm] = useState(0);
  const [durationMin, setDurationMin] = useState(0);
  const [routing, setRouting] = useState(false);
  const [savedForFollow, setSavedForFollow] = useState(false);
  const [selectedFriendId, setSelectedFriendId] = useState<string | null>(null);

  const selectedFriend =
    selectedFriendId ? liveFriends.find((f) => f.userId === selectedFriendId) || null : null;

  const centerLat = location?.latitude ?? 55.7558;
  const centerLon = location?.longitude ?? 37.6173;

  // Init Leaflet map with click-to-add-waypoint
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = L.map(containerRef.current, {
      center: [centerLat, centerLon],
      zoom: 12,
      zoomControl: false,
      attributionControl: false,
    });

    createFastTileLayer(theme).addTo(map);
    markersRef.current = L.layerGroup().addTo(map);
    liveLayerRef.current = L.layerGroup().addTo(map);
    routeLayerRef.current = L.polyline([], {
      color: cfg.accentHex,
      weight: 4.5,
      opacity: 0.94,
      lineCap: 'round',
      lineJoin: 'round',
    }).addTo(map);

    map.on('click', (e: L.LeafletMouseEvent) => {
      setWaypoints((prev) => [
        ...prev,
        { id: Date.now() + Math.random(), lat: e.latlng.lat, lon: e.latlng.lng },
      ]);
    });

    mapRef.current = map;
    setTimeout(() => map.invalidateSize(), 150);

    return () => {
      map.remove();
      mapRef.current = null;
      markersRef.current = null;
      liveLayerRef.current = null;
      routeLayerRef.current = null;
    };
  }, [theme, centerLat, centerLon, cfg.accentHex]);

  // Render Live Friends markers (with avatars) and breadcrumb tails
  useEffect(() => {
    const group = liveLayerRef.current;
    if (!group) return;
    group.clearLayers();
    if (!showLiveFriends || liveFriends.length === 0) return;

    liveFriends.forEach((friend) => {
      if (Array.isArray(friend.trail) && friend.trail.length > 1) {
        const coords: [number, number][] = friend.trail.map((pt) => [pt.lat, pt.lon]);
        L.polyline(coords, {
          color: '#10B981',
          weight: 3.5,
          opacity: 0.65,
          dashArray: '6, 6',
          lineCap: 'round',
        }).addTo(group);
      }

      const avatarUrl = serverUrl ? resolveMediaUrl(serverUrl, friend.avatarUrl) : null;
      const initial = (friend.displayName || '?').slice(0, 1).toUpperCase();
      const inner = avatarUrl
        ? `<img src="${avatarUrl}" style="width:100%;height:100%;object-fit:cover;border-radius:999px;" />`
        : `<span style="font-size:13px;font-weight:800;color:#fff;">${initial}</span>`;

      const icon = L.divIcon({
        className: 'vh-live-friend-pin',
        html: `<div style="position:relative;width:36px;height:36px;border-radius:999px;border:2.5px solid #10B981;background:${cfg.accentHex};display:flex;align-items:center;justify-content:center;box-shadow:0 4px 14px rgba(16,185,129,0.45);overflow:visible;">
          <div style="width:100%;height:100%;border-radius:999px;overflow:hidden;display:flex;align-items:center;justify-content:center;">${inner}</div>
          <span style="position:absolute;bottom:-2px;right:-2px;width:11px;height:11px;border-radius:999px;background:#10B981;border:2px solid #fff;"></span>
        </div>`,
        iconSize: [36, 36],
        iconAnchor: [18, 18],
      });

      L.marker([friend.lat, friend.lon], { icon })
        .on('click', (ev) => {
          L.DomEvent.stopPropagation(ev);
          setSelectedFriendId(friend.userId);
        })
        .addTo(group);
    });
  }, [liveFriends, showLiveFriends, serverUrl, cfg.accentHex]);

  // Center map on a specific friend when requested from Profile / Friends list
  useEffect(() => {
    if (!focusFriendId || !mapRef.current) return;
    const friend = liveFriends.find((f) => f.userId === focusFriendId);
    if (friend) {
      mapRef.current.setView([friend.lat, friend.lon], 15, { animate: true });
      setSelectedFriendId(friend.userId);
      onFocusHandled?.();
    }
  }, [focusFriendId, liveFriends, onFocusHandled]);

  // Render draggable A / Via / B markers
  useEffect(() => {
    const group = markersRef.current;
    if (!group) return;
    group.clearLayers();

    waypoints.forEach((wp, idx) => {
      const label =
        idx === 0 ? 'A' : idx === waypoints.length - 1 ? 'B' : String(idx);
      const bg =
        idx === 0 ? '#4E9A6F' : idx === waypoints.length - 1 ? cfg.accentHex : '#38BDF8';

      const icon = L.divIcon({
        className: 'vh-wp-icon',
        html: `<div style="width:24px;height:24px;border-radius:999px;background:${bg};color:#fff;font-weight:900;font-size:11px;display:flex;align-items:center;justify-content:center;border:2px solid #fff;box-shadow:0 2px 8px rgba(0,0,0,0.45);cursor:grab;">${label}</div>`,
        iconSize: [24, 24],
        iconAnchor: [12, 12],
      });

      const marker = L.marker([wp.lat, wp.lon], { icon, draggable: true }).addTo(group);
      marker.on('dragend', () => {
        const pos = marker.getLatLng();
        setWaypoints((prev) =>
          prev.map((item) =>
            item.id === wp.id ? { ...item, lat: pos.lat, lon: pos.lng } : item
          )
        );
      });
    });
  }, [waypoints, cfg.accentHex]);

  // Compute OSRM bicycle route whenever waypoints change
  useEffect(() => {
    if (waypoints.length < 2) {
      routeLayerRef.current?.setLatLngs([]);
      return;
    }

    const controller = new AbortController();
    const run = async () => {
      setRouting(true);
      try {
        const { ROUTING_URL } = getNetworkConfig();
        const coordStr = waypoints.map((w) => `${w.lon},${w.lat}`).join(';');
        const url = `${ROUTING_URL}/${coordStr}?overview=full&geometries=geojson`;
        const json = await apiClient.get<{
          routes?: Array<{ distance?: number; geometry?: { coordinates?: [number, number][] } }>;
        }>(url, {
          signal: controller.signal,
          timeoutMs: 10_000,
          retries: 2,
          trackNetworkState: false,
        });
        const route = json.routes?.[0];
        if (route?.geometry?.coordinates) {
          const pts = route.geometry.coordinates.map(([lon, lat]: [number, number]) => ({
            lat,
            lon,
          }));
          setRouteCoords(pts);
          routeLayerRef.current?.setLatLngs(pts.map((p: { lat: number; lon: number }) => [p.lat, p.lon]));
          const km = (route.distance ?? 0) / 1000;
          setDistanceKm(km);
          setDurationMin(Math.round((km / 18) * 60)); // ~18 km/h realistic city/gravel cycling pace
        }
      } catch {
        // Fallback if aborted or offline
      } finally {
        setRouting(false);
      }
    };
    run();
    return () => controller.abort();
  }, [waypoints]);

  const handleSaveForFollow = () => {
    if (routeCoords.length < 2) return;
    saveRouteToLibrary({
      name: `Маршрут A→B (${distanceKm.toFixed(1)} км)`,
      source: 'planned',
      distanceKm: Number(distanceKm.toFixed(2)),
      points: routeCoords,
    });
    setSavedForFollow(true);
    setTimeout(() => setSavedForFollow(false), 2500);
  };

  const handleExportGpx = () => {
    if (routeCoords.length < 2) return;
    const xml = exportCleanedGpx({
      name: `Маршрут A→B (${distanceKm.toFixed(1)} км)`,
      source: 'gpx',
      date: new Date().toISOString(),
      distanceKm,
      durationSec: durationMin * 60,
      avgSpeedKmh: 18,
      maxSpeedKmh: 0,
      paceMinPerKm: 60 / 18,
      elevationGainM: 0,
      elevationLossM: 0,
      minEleM: null,
      maxEleM: null,
      maxGradePct: 0,
      points: routeCoords.map((c) => ({ lat: c.lat, lon: c.lon, distKm: 0 })),
    });
    const blob = new Blob([xml], { type: 'application/gpx+xml' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `veloprushka-route-${distanceKm.toFixed(1)}km.gpx`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="vh-card p-4 space-y-3">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h3 className="text-sm font-extrabold flex items-center gap-1.5" style={{ color: 'var(--vh-text)' }}>
            <Navigation className="w-4 h-4" style={{ color: 'var(--vh-accent)' }} />
            Прокладчик маршрута A → B
          </h3>
          <p className="text-[11px] mt-0.5" style={{ color: 'var(--vh-text-muted)' }}>
            Нажмите на карту для точек A, B и объезда. Любую точку можно перетаскивать!
          </p>
        </div>
      </div>

      <div
        className="h-64 w-full rounded-2xl overflow-hidden border relative isolate"
        style={{ borderColor: 'var(--vh-border)' }}
      >
        <div ref={containerRef} className="w-full h-full z-0" />
        <div
          className="absolute top-2.5 left-2.5 z-[400] px-2.5 py-1 rounded-full text-[10px] font-bold backdrop-blur-md border pointer-events-none"
          style={{
            backgroundColor: 'var(--vh-nav-bg)',
            borderColor: 'var(--vh-border)',
            color: 'var(--vh-text)',
          }}
        >
          {waypoints.length === 0
            ? 'Тапните, чтобы поставить A'
            : waypoints.length === 1
            ? 'Тапните, чтобы поставить B'
            : routing
            ? 'Расчёт по дорогам...'
            : `${distanceKm.toFixed(1)} км · ~${durationMin} мин`}
        </div>

        {/* Selected Live Friend Popup Card */}
        {selectedFriend && (
          <div
            className="absolute bottom-2.5 inset-x-2.5 z-[450] rounded-2xl p-2.5 backdrop-blur-xl border shadow-lg flex items-center justify-between gap-2.5"
            style={{
              backgroundColor: 'var(--vh-surface)',
              borderColor: '#10B981',
            }}
          >
            <div className="flex items-center gap-2 min-w-0">
              <div
                className="w-8 h-8 rounded-full flex items-center justify-center shrink-0"
                style={{ backgroundColor: 'rgba(16,185,129,0.14)', color: '#10B981' }}
              >
                <Radio className="w-4 h-4 animate-pulse" />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-extrabold truncate" style={{ color: 'var(--vh-text)' }}>
                  {selectedFriend.displayName}
                </p>
                <p className="text-[10px] tabular-nums truncate" style={{ color: 'var(--vh-text-muted)' }}>
                  {selectedFriend.speedKmh.toFixed(1)} км/ч · обновлено {formatSecondsAgo(selectedFriend.updatedAt)}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              {onMessageFriend && (
                <button
                  type="button"
                  onClick={() => onMessageFriend(selectedFriend.userId)}
                  className="h-8 px-2.5 rounded-xl text-[11px] font-bold flex items-center gap-1"
                  style={{ backgroundColor: 'var(--vh-accent)', color: 'var(--vh-accent-fg)' }}
                >
                  <MessageSquare className="w-3.5 h-3.5" /> Написать
                </button>
              )}
              <button
                type="button"
                onClick={() => setSelectedFriendId(null)}
                aria-label="Закрыть"
                className="w-7 h-7 rounded-xl vh-surface-alt flex items-center justify-center"
                style={{ color: 'var(--vh-text-muted)' }}
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>

      <div className="flex items-center gap-2">
        <button
          onClick={() =>
            setWaypoints((prev) => {
              const next = prev.slice(0, -1);
              if (next.length < 2) {
                setRouteCoords([]);
                setDistanceKm(0);
                setDurationMin(0);
              }
              return next;
            })
          }
          disabled={waypoints.length === 0}
          className="h-10 px-3 rounded-xl vh-surface-alt text-xs font-bold flex items-center gap-1 disabled:opacity-35"
          style={{ color: 'var(--vh-text-muted)' }}
        >
          <RotateCcw className="w-3.5 h-3.5" />
          Назад
        </button>
        <button
          onClick={() => {
            setWaypoints([]);
            setRouteCoords([]);
            setDistanceKm(0);
            setDurationMin(0);
          }}
          disabled={waypoints.length === 0}
          className="h-10 px-3 rounded-xl vh-surface-alt text-xs font-bold flex items-center gap-1 disabled:opacity-35"
          style={{ color: 'var(--vh-danger)' }}
        >
          <Trash2 className="w-3.5 h-3.5" />
          Сброс
        </button>
        <button
          onClick={handleSaveForFollow}
          disabled={routeCoords.length < 2}
          className="h-10 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 disabled:opacity-35 transition"
          style={{
            backgroundColor: savedForFollow ? 'var(--vh-ok)' : 'var(--vh-surface-alt)',
            color: savedForFollow ? '#FFFFFF' : 'var(--vh-text)',
          }}
          title="Сохранить для ведения в велокомпьютере"
        >
          {savedForFollow ? <Check className="w-3.5 h-3.5" /> : <BookmarkPlus className="w-3.5 h-3.5" />}
          {savedForFollow ? 'Готово' : 'В трекер'}
        </button>
        <button
          onClick={handleExportGpx}
          disabled={routeCoords.length < 2}
          className="flex-1 h-10 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 disabled:opacity-35 transition"
          style={{ backgroundColor: 'var(--vh-accent)', color: 'var(--vh-accent-fg)' }}
        >
          <Download className="w-3.5 h-3.5" />
          GPX
        </button>
      </div>
    </div>
  );
}
