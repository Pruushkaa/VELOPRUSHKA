import { useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  Info,
  Mountain,
  Play,
  Radio,
  ShieldCheck,
  Upload,
  Users,
} from 'lucide-react';
import { useLiveQuery } from 'dexie-react-hooks';
import { addRideTransaction, db } from '../db';
import { hapticLight, hapticMedium, springSmooth, springSnappy, tapScale } from '../lib/motion';
import { syncQueue } from '../network';
import {
  buildElevationSvgPath,
  cleanSpoofedTrack,
  exportCleanedGpx,
  formatDuration,
  formatPace,
  parseGpx,
  SENSITIVITY_CONFIG,
  snapSpoofGapsToRoads,
  type CleanedWorkoutResult,
  type CleanSensitivity,
} from '../services/gpx';
import { computeSplits, downsampleTrack } from '../services/rideAnalytics';
import { saveRouteToLibrary } from '../services/routeLibrary';
import { THEMES } from '../themes';
import type { Bike, CityLocation, DesignTheme, LiveFriend, WeatherCondition } from '../types';
import { RainRadarMap } from './RainRadarMap';
import { RoutePlanner } from './RoutePlanner';
import { TracksHeatmap } from './TracksHeatmap';
import { WorkoutCleanMap } from './WorkoutCleanMap';

interface MapTabProps {
  theme: DesignTheme;
  bike?: Bike;
  location?: CityLocation | null;
  onOpenLiveHUD: () => void;
  isSignedIn?: boolean;
  serverUrl?: string;
  liveFriends?: LiveFriend[];
  isSharingLocation?: boolean;
  onToggleShareLocation?: () => void;
  focusFriendId?: string | null;
  onFocusHandled?: () => void;
  onMessageFriend?: (userId: string) => void;
}

interface SavedTrackSummary {
  id: string;
  name: string;
  date: string;
  distanceKm: number;
  avgSpeedKmh: number;
  elevationGainM: number;
  removedPoints: number;
}

const TRACK_LIB_KEY = 'veloprushka_gpx_library_v1';

function loadTrackLibrary(): SavedTrackSummary[] {
  try {
    const raw = localStorage.getItem(TRACK_LIB_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export function MapTab({
  theme,
  bike,
  location,
  onOpenLiveHUD,
  isSignedIn = false,
  serverUrl = '',
  liveFriends = [],
  isSharingLocation = false,
  onToggleShareLocation,
  focusFriendId = null,
  onFocusHandled,
  onMessageFriend,
}: MapTabProps) {
  const cfg = THEMES[theme];
  const fileRef = useRef<HTMLInputElement>(null);
  const [mode, setMode] = useState<'route' | 'heatmap' | 'radar' | 'gpx'>('route');
  const allRides = useLiveQuery(() => db.rides.toArray(), []) ?? [];
  const [showLiveFriends, setShowLiveFriends] = useState(true);
  const [result, setResult] = useState<CleanedWorkoutResult | null>(null);
  const [sensitivity, setSensitivity] = useState<CleanSensitivity>('balanced');
  const [snapping, setSnapping] = useState(false);
  const [useCleaned, setUseCleaned] = useState(true);
  const [condition, setCondition] = useState<WeatherCondition>('dry');
  const [error, setError] = useState('');
  const [imported, setImported] = useState(false);
  const [library, setLibrary] = useState<SavedTrackSummary[]>(() => loadTrackLibrary());

  const runCleanAndSnap = async (
    rawWorkout: CleanedWorkoutResult['raw'],
    sens: CleanSensitivity
  ) => {
    const initial = cleanSpoofedTrack(rawWorkout, sens);
    setResult(initial);
    setUseCleaned(true);
    if (initial.clusters.length > 0) {
      setSnapping(true);
      try {
        const snapped = await snapSpoofGapsToRoads(initial);
        setResult(snapped);
      } finally {
        setSnapping(false);
      }
    }
  };

  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    setImported(false);
    try {
      const text = await file.text();
      const lower = text.toLowerCase();
      if (
        file.name.toLowerCase().endsWith('.gpx') ||
        lower.includes('<gpx') ||
        lower.includes('trkpt') ||
        lower.includes('rtept')
      ) {
        const parsed = parseGpx(text, file.name);
        await runCleanAndSnap(parsed, sensitivity);
      } else {
        throw new Error(
          'Файл не похож на GPX (нужен экспорт из Samsung Health / Strava: меню → Экспорт в GPX).'
        );
      }
    } catch (err) {
      setResult(null);
      setError(err instanceof Error ? err.message : 'Не удалось прочитать файл.');
    } finally {
      e.target.value = '';
    }
  };

  const handleChangeSensitivity = async (next: CleanSensitivity) => {
    setSensitivity(next);
    if (result) {
      await runCleanAndSnap(result.raw, next);
    }
  };

  const activeWorkout = result ? (useCleaned ? result.cleaned : result.raw) : null;

  const handleImportToGarage = async () => {
    if (!activeWorkout || !bike?.id) return;
    const compactTrack = downsampleTrack(
      activeWorkout.points.map((p) => ({
        lat: p.lat,
        lon: p.lon,
        ele: p.ele,
        speedKmh: p.speedKmh,
        time: p.time,
        distKm: p.distKm,
      })),
      500
    );
    const splits = computeSplits(compactTrack);

    const savedRide = await addRideTransaction({
      bikeId: bike.id,
      distanceKm: activeWorkout.distanceKm,
      durationSec: activeWorkout.durationSec > 0 ? activeWorkout.durationSec : undefined,
      avgSpeedKmh: activeWorkout.avgSpeedKmh > 0 ? activeWorkout.avgSpeedKmh : undefined,
      maxSpeedKmh: activeWorkout.maxSpeedKmh > 0 ? activeWorkout.maxSpeedKmh : undefined,
      elevationGainM: activeWorkout.elevationGainM,
      elevationLossM: activeWorkout.elevationLossM,
      track: compactTrack.length >= 2 ? compactTrack : undefined,
      splits: splits.length > 0 ? splits : undefined,
      condition,
    });
    if (isSignedIn) {
      await syncQueue.enqueueRideSync({
        clientId: savedRide.clientId,
        rideLocalId: savedRide.id,
        bikeId: bike.id,
        distanceKm: savedRide.distanceKm,
        avgSpeedKmh: savedRide.avgSpeedKmh,
        condition,
      });
    }

    if (compactTrack.length >= 2) {
      saveRouteToLibrary({
        name: activeWorkout.name,
        source: 'gpx',
        distanceKm: activeWorkout.distanceKm,
        points: compactTrack.map((p) => ({ lat: p.lat, lon: p.lon, ele: p.ele })),
      });
    }
    const entry: SavedTrackSummary = {
      id: `${Date.now()}`,
      name: activeWorkout.name,
      date: activeWorkout.date,
      distanceKm: activeWorkout.distanceKm,
      avgSpeedKmh: activeWorkout.avgSpeedKmh,
      elevationGainM: activeWorkout.elevationGainM,
      removedPoints: result?.removedPoints ?? 0,
    };
    const nextLib = [entry, ...library].slice(0, 20);
    setLibrary(nextLib);
    try {
      localStorage.setItem(TRACK_LIB_KEY, JSON.stringify(nextLib));
    } catch {
      // ignore
    }
    setImported(true);
  };

  const handleDownloadCleanedGpx = () => {
    if (!result) return;
    const xml = exportCleanedGpx(result.cleaned);
    const blob = new Blob([xml], { type: 'application/gpx+xml' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${result.cleaned.name.replace(/[^\wа-яА-ЯёЁ-]+/g, '_')}_clean.gpx`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const eleChart = activeWorkout ? buildElevationSvgPath(activeWorkout.points) : null;

  return (
    <div className="space-y-4">
      {/* Primary Start Ride Button (Samsung Health simplicity) */}
      <motion.button
        whileTap={tapScale}
        onClick={() => {
          hapticMedium();
          onOpenLiveHUD();
        }}
        className="w-full h-14 rounded-2xl font-extrabold text-sm flex items-center justify-center gap-2.5 transition"
        style={{
          backgroundColor: 'var(--vh-accent)',
          color: 'var(--vh-accent-fg)',
          boxShadow: 'var(--vh-shadow-fab)',
        }}
      >
        <Play className="w-5 h-5 fill-current" />
        Начать поездку (GPS)
      </motion.button>

      {/* Clean Single-Purpose Mode Switcher — one map at a time */}
      <div className="grid grid-cols-4 gap-1 vh-surface-alt p-1 rounded-2xl">
        {(
          [
            { id: 'route', label: 'Маршрут' },
            { id: 'heatmap', label: 'Мои треки' },
            { id: 'radar', label: 'Радар' },
            { id: 'gpx', label: 'GPX' },
          ] as const
        ).map((tab) => {
          const active = mode === tab.id;
          return (
            <motion.button
              key={tab.id}
              whileTap={tapScale}
              onClick={() => {
                if (mode !== tab.id) hapticLight();
                setMode(tab.id);
              }}
              className="relative h-10 rounded-xl text-[11px] font-extrabold transition-colors"
              style={{
                color: active ? 'var(--vh-accent)' : 'var(--vh-text-muted)',
              }}
            >
              {active && (
                <motion.span
                  layoutId="map-mode-indicator"
                  transition={springSnappy}
                  className="absolute inset-0 rounded-xl border"
                  style={{
                    backgroundColor: 'var(--vh-surface)',
                    borderColor: 'var(--vh-border)',
                  }}
                />
              )}
              <span className="relative z-10">{tab.label}</span>
            </motion.button>
          );
        })}
      </div>

      {/* Live GPS Controls (on shared Map tab, only when signed in) */}
      {isSignedIn && (
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => setShowLiveFriends((v) => !v)}
            className="h-10 px-3 rounded-2xl text-[11px] font-bold flex items-center justify-center gap-1.5 border transition"
            style={{
              backgroundColor: showLiveFriends ? 'rgba(16,185,129,0.12)' : 'var(--vh-surface)',
              borderColor: showLiveFriends ? '#10B981' : 'var(--vh-border)',
              color: showLiveFriends ? '#059669' : 'var(--vh-text-muted)',
            }}
          >
            <Users className="w-3.5 h-3.5" />
            Друзья Live ({liveFriends.length})
          </button>
          <button
            type="button"
            onClick={onToggleShareLocation}
            className="h-10 px-3 rounded-2xl text-[11px] font-bold flex items-center justify-center gap-1.5 border transition"
            style={{
              backgroundColor: isSharingLocation ? 'var(--vh-accent-soft)' : 'var(--vh-surface)',
              borderColor: isSharingLocation ? 'var(--vh-accent)' : 'var(--vh-border)',
              color: isSharingLocation ? 'var(--vh-accent)' : 'var(--vh-text-muted)',
            }}
          >
            <Radio className={`w-3.5 h-3.5 ${isSharingLocation ? 'animate-pulse' : ''}`} />
            {isSharingLocation ? 'Трансляция вкл' : 'Делиться GPS'}
          </button>
        </div>
      )}

      {/* Mode 1: Interactive A -> B Route Planner (+ Live Friends Layer) */}
      <AnimatePresence mode="wait">
        <motion.div
          key={mode}
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -6 }}
          transition={springSmooth}
          style={{ willChange: 'transform, opacity' }}
        >
      {mode === 'route' && (
        <RoutePlanner
          theme={theme}
          location={location}
          serverUrl={serverUrl}
          liveFriends={liveFriends}
          showLiveFriends={showLiveFriends}
          focusFriendId={focusFriendId}
          onFocusHandled={onFocusHandled}
          onMessageFriend={onMessageFriend}
        />
      )}

      {/* Mode 1b: All Saved Rides Heatmap */}
      {mode === 'heatmap' && (
        <TracksHeatmap rides={allRides} theme={theme} location={location} />
      )}

      {/* Mode 2: Live RainViewer Precipitation Radar */}
      {mode === 'radar' && <RainRadarMap theme={theme} location={location} />}

      {/* Mode 3: Samsung Health / GPX Import + Spoofing Cleaner */}
      {mode === 'gpx' && (
      <>
      <div className="vh-card p-4 space-y-3.5">
        <div>
          <h3 className="font-display text-lg font-extrabold flex items-center gap-1.5" style={{ color: 'var(--vh-text)' }}>
            <ShieldCheck className="w-5 h-5" style={{ color: 'var(--vh-accent)' }} />
            Загрузка GPX + анти-спуффинг
          </h3>
          <p className="text-xs mt-0.5 leading-relaxed" style={{ color: 'var(--vh-text-muted)' }}>
            Встроенный чекер помех находит GPS-выбросы и петли (например, у аэропортов) и
            перерисовывает чистый маршрут.
          </p>
        </div>

        {/* Android WebView often greys out .gpx with strict accept filters, so allow selecting any file */}
        <input
          ref={fileRef}
          type="file"
          onChange={handleFile}
          className="hidden"
        />
        <button
          onClick={() => fileRef.current?.click()}
          className="w-full h-12 rounded-2xl border border-dashed text-xs font-bold flex items-center justify-center gap-2 active:scale-[0.99] transition"
          style={{
            borderColor: 'var(--vh-accent-border)',
            backgroundColor: 'var(--vh-accent-soft)',
            color: 'var(--vh-accent)',
          }}
        >
          <Upload className="w-4 h-4" />
          Выбрать GPX-файл тренировки
        </button>

        {error && (
          <div
            className="flex items-start gap-2 rounded-2xl p-3 text-xs border"
            style={{
              backgroundColor: 'var(--vh-danger-soft)',
              borderColor: 'var(--vh-danger)',
              color: 'var(--vh-danger)',
            }}
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {/* Parsed + Cleaned GPX Preview */}
        {result && activeWorkout && (
          <div className="vh-surface-alt rounded-2xl p-3.5 space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="text-sm font-bold truncate" style={{ color: 'var(--vh-text)' }}>
                  {activeWorkout.name}
                </p>
                <p className="text-[11px] tabular-nums" style={{ color: 'var(--vh-text-muted)' }}>
                  {new Date(activeWorkout.date).toLocaleDateString('ru-RU', {
                    day: '2-digit',
                    month: 'long',
                    year: 'numeric',
                  })}
                </p>
              </div>
              <span
                className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full shrink-0"
                style={{
                  backgroundColor:
                    result.clusters.length > 0 ? 'var(--vh-ok-soft)' : 'var(--vh-surface)',
                  color: result.clusters.length > 0 ? 'var(--vh-ok)' : 'var(--vh-text-muted)',
                }}
              >
                {result.clusters.length > 0 ? `Исправлено: ${result.clusters.length}` : 'Трек чистый'}
              </span>
            </div>

            {/* Always-visible Sensitivity Mode Selector */}
            <div className="grid grid-cols-3 gap-1">
              {(['gentle', 'balanced', 'strict'] as CleanSensitivity[]).map((mode) => (
                <button
                  key={mode}
                  onClick={() => handleChangeSensitivity(mode)}
                  className="h-7 rounded-lg text-[10px] font-bold border transition"
                  style={{
                    backgroundColor:
                      sensitivity === mode ? 'var(--vh-accent)' : 'var(--vh-surface)',
                    borderColor:
                      sensitivity === mode ? 'var(--vh-accent)' : 'var(--vh-border)',
                    color:
                      sensitivity === mode ? 'var(--vh-accent-fg)' : 'var(--vh-text-muted)',
                  }}
                >
                  {SENSITIVITY_CONFIG[mode].label} ({SENSITIVITY_CONFIG[mode].maxSpeedKmh})
                </button>
              ))}
            </div>

            {/* Spoofing / GPS Gap Report Banner */}
            {result.clusters.length > 0 && (
              <div
                className="rounded-xl p-3 border space-y-2"
                style={{
                  backgroundColor: 'var(--vh-ok-soft)',
                  borderColor: 'var(--vh-ok)',
                }}
              >
                <div className="flex items-center justify-between text-xs font-bold" style={{ color: 'var(--vh-ok)' }}>
                  <span className="flex items-center gap-1.5">
                    <ShieldCheck className="w-4 h-4" />
                    Помехи / разрывы: {result.clusters.length} уч.
                  </span>
                  {result.removedDistanceKm > 0 && (
                    <span className="tabular-nums">−{result.removedDistanceKm.toFixed(1)} км</span>
                  )}
                </div>
                <p className="text-[11px]" style={{ color: 'var(--vh-text)' }}>
                  {result.removedPoints > 0 ? (
                    <>
                      Удалено <strong className="tabular-nums">{result.removedPoints}</strong> ложных
                      точек (макс. скачок{' '}
                      <strong className="tabular-nums">
                        {Math.max(...result.clusters.map((c) => c.maxJumpKm)).toFixed(1)} км
                      </strong>
                      ).{' '}
                    </>
                  ) : (
                    <>
                      Найдены длинные прямые прострелы (до{' '}
                      <strong className="tabular-nums">
                        {Math.max(...result.clusters.map((c) => c.maxJumpKm)).toFixed(1)} км
                      </strong>
                      ).{' '}
                    </>
                  )}
                  {snapping
                    ? 'Прокладываем по дорогам...'
                    : result.roadsSnapped
                    ? 'Участки проложены по реальным дорогам (OSRM).'
                    : 'Точки соединены напрямую.'}
                </p>

                {/* Before / After Toggle */}
                <div className="grid grid-cols-2 gap-1.5 pt-0.5">
                  <button
                    onClick={() => setUseCleaned(true)}
                    className="h-8 rounded-lg text-[11px] font-bold border transition"
                    style={{
                      backgroundColor: useCleaned ? 'var(--vh-ok)' : 'var(--vh-surface)',
                      borderColor: useCleaned ? 'var(--vh-ok)' : 'var(--vh-border)',
                      color: useCleaned ? '#FFFFFF' : 'var(--vh-text-muted)',
                    }}
                  >
                    Очищенный ({result.cleaned.distanceKm.toFixed(1)} км)
                  </button>
                  <button
                    onClick={() => setUseCleaned(false)}
                    className="h-8 rounded-lg text-[11px] font-bold border transition"
                    style={{
                      backgroundColor: !useCleaned ? 'var(--vh-danger)' : 'var(--vh-surface)',
                      borderColor: !useCleaned ? 'var(--vh-danger)' : 'var(--vh-border)',
                      color: !useCleaned ? '#FFFFFF' : 'var(--vh-text-muted)',
                    }}
                  >
                    Исходный ({result.raw.distanceKm.toFixed(1)} км)
                  </button>
                </div>
              </div>
            )}

            {/* Real OpenStreetMap Before/After Comparison */}
            <WorkoutCleanMap result={result} showCleaned={useCleaned} theme={theme} />

            {/* Metrics Grid */}
            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="rounded-xl p-2" style={{ backgroundColor: 'var(--vh-surface)' }}>
                <p className="text-[10px] uppercase" style={{ color: 'var(--vh-text-muted)' }}>
                  Дистанция
                </p>
                <p className="text-sm font-black tabular-nums" style={{ color: 'var(--vh-text)' }}>
                  {activeWorkout.distanceKm.toFixed(1)} км
                </p>
              </div>
              <div className="rounded-xl p-2" style={{ backgroundColor: 'var(--vh-surface)' }}>
                <p className="text-[10px] uppercase" style={{ color: 'var(--vh-text-muted)' }}>
                  Время
                </p>
                <p className="text-sm font-black tabular-nums" style={{ color: 'var(--vh-text)' }}>
                  {activeWorkout.durationSec > 0 ? formatDuration(activeWorkout.durationSec) : '—'}
                </p>
              </div>
              <div className="rounded-xl p-2" style={{ backgroundColor: 'var(--vh-surface)' }}>
                <p className="text-[10px] uppercase" style={{ color: 'var(--vh-text-muted)' }}>
                  Ср. скор.
                </p>
                <p className="text-sm font-black tabular-nums" style={{ color: 'var(--vh-text)' }}>
                  {activeWorkout.avgSpeedKmh > 0 ? `${activeWorkout.avgSpeedKmh} км/ч` : '—'}
                </p>
              </div>
              <div className="rounded-xl p-2" style={{ backgroundColor: 'var(--vh-surface)' }}>
                <p className="text-[10px] uppercase" style={{ color: 'var(--vh-text-muted)' }}>
                  Темп
                </p>
                <p className="text-sm font-black tabular-nums" style={{ color: 'var(--vh-text)' }}>
                  {formatPace(activeWorkout.avgSpeedKmh)}
                </p>
              </div>
              <div className="rounded-xl p-2" style={{ backgroundColor: 'var(--vh-surface)' }}>
                <p className="text-[10px] uppercase" style={{ color: 'var(--vh-text-muted)' }}>
                  Набор
                </p>
                <p className="text-sm font-black tabular-nums" style={{ color: 'var(--vh-ok)' }}>
                  +{activeWorkout.elevationGainM} м
                </p>
              </div>
              <div className="rounded-xl p-2" style={{ backgroundColor: 'var(--vh-surface)' }}>
                <p className="text-[10px] uppercase" style={{ color: 'var(--vh-text-muted)' }}>
                  Макс. уклон
                </p>
                <p className="text-sm font-black tabular-nums" style={{ color: 'var(--vh-warn)' }}>
                  {activeWorkout.maxGradePct > 0 ? `+${activeWorkout.maxGradePct}%` : '—'}
                </p>
              </div>
            </div>

            {/* Elevation Profile */}
            {eleChart && (
              <div
                className="rounded-xl p-2.5"
                style={{ backgroundColor: 'var(--vh-surface)', border: '1px solid var(--vh-border)' }}
              >
                <div className="flex items-center justify-between text-[10px] mb-1" style={{ color: 'var(--vh-text-muted)' }}>
                  <span className="flex items-center gap-1 font-semibold uppercase">
                    <Mountain className="w-3 h-3" style={{ color: 'var(--vh-ok)' }} />
                    Профиль высот
                  </span>
                  <span className="tabular-nums">
                    {activeWorkout.minEleM}–{activeWorkout.maxEleM} м
                  </span>
                </div>
                <svg viewBox="0 0 320 80" className="w-full h-18">
                  <path d={eleChart.area} fill={cfg.okHex} opacity="0.16" />
                  <path d={eleChart.line} fill="none" stroke={cfg.okHex} strokeWidth="2" strokeLinecap="round" />
                </svg>
              </div>
            )}

            <div className="grid grid-cols-3 gap-1.5 text-[11px] font-semibold">
              {(
                [
                  { id: 'dry', label: 'Сухо ×1' },
                  { id: 'wet', label: 'Влажно ×1.5' },
                  { id: 'mud', label: 'Грязь ×2' },
                ] as const
              ).map((c) => (
                <button
                  key={c.id}
                  onClick={() => setCondition(c.id)}
                  className="h-8 rounded-xl border transition"
                  style={{
                    backgroundColor: condition === c.id ? 'var(--vh-accent-soft)' : 'var(--vh-surface)',
                    borderColor: condition === c.id ? 'var(--vh-accent)' : 'var(--vh-border)',
                    color: condition === c.id ? 'var(--vh-accent)' : 'var(--vh-text-muted)',
                  }}
                >
                  {c.label}
                </button>
              ))}
            </div>

            <div className="flex gap-2">
              {result.clusters.length > 0 && (
                <button
                  onClick={handleDownloadCleanedGpx}
                  className="h-11 px-3.5 rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 shrink-0"
                  style={{
                    backgroundColor: 'var(--vh-surface)',
                    border: '1px solid var(--vh-border)',
                    color: 'var(--vh-text)',
                  }}
                  title="Скачать очищенный GPX"
                >
                  <Download className="w-4 h-4" />
                  GPX
                </button>
              )}

              {imported ? (
                <div
                  className="flex-1 rounded-xl p-3 text-xs font-semibold flex items-center gap-2"
                  style={{ backgroundColor: 'var(--vh-ok-soft)', color: 'var(--vh-ok)' }}
                >
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  Сохранено в Гараж!
                </div>
              ) : (
                <button
                  onClick={handleImportToGarage}
                  className="flex-1 h-11 rounded-xl font-bold text-xs active:scale-[0.98] transition"
                  style={{ backgroundColor: 'var(--vh-accent)', color: 'var(--vh-accent-fg)' }}
                >
                  Сохранить в Гараж (+{activeWorkout.distanceKm.toFixed(1)} км)
                </button>
              )}
            </div>
          </div>
        )}

        {/* Export tip */}
        <div
          className="rounded-2xl p-3.5 flex items-start gap-2.5 text-[11px] leading-relaxed"
          style={{
            backgroundColor: 'var(--vh-surface-alt)',
            border: '1px solid var(--vh-border)',
            color: 'var(--vh-text-muted)',
          }}
        >
          <Info className="w-4 h-4 shrink-0 mt-0.5" style={{ color: 'var(--vh-accent)' }} />
          <div>
            <p className="font-semibold mb-1" style={{ color: 'var(--vh-text)' }}>
              Как выгрузить из Samsung Health?
            </p>
            <span style={{ color: 'var(--vh-text)' }}>
              Тренировка → ⋮ (меню) → Экспорт в GPX
            </span>
            , затем загрузите файл выше — чекер автоматически вырежет телепорты и петли спуффинга.
          </div>
        </div>
      </div>

      {/* Saved GPX Library */}
      {library.length > 0 && (
        <div className="vh-card p-4 space-y-2.5">
          <h3 className="text-sm font-extrabold" style={{ color: 'var(--vh-text)' }}>
            Библиотека маршрутов ({library.length})
          </h3>
          <div className="space-y-2">
            {library.map((tr) => (
              <div
                key={tr.id}
                className="vh-surface-alt rounded-xl p-3 flex items-center justify-between gap-2 text-xs"
              >
                <div className="min-w-0">
                  <p className="font-bold truncate" style={{ color: 'var(--vh-text)' }}>
                    {tr.name}
                  </p>
                  <p className="text-[10px] tabular-nums mt-0.5" style={{ color: 'var(--vh-text-muted)' }}>
                    {new Date(tr.date).toLocaleDateString('ru-RU')} · +{tr.elevationGainM} м
                    {tr.removedPoints > 0 ? ` · очищ. ${tr.removedPoints} тчк` : ''}
                  </p>
                </div>
                <div className="text-right shrink-0">
                  <p className="font-black tabular-nums" style={{ color: 'var(--vh-accent)' }}>
                    {tr.distanceKm.toFixed(1)} км
                  </p>
                  <p className="text-[10px] tabular-nums" style={{ color: 'var(--vh-text-muted)' }}>
                    {tr.avgSpeedKmh > 0 ? `${tr.avgSpeedKmh} км/ч` : ''}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
      </>
      )}
        </motion.div>
      </AnimatePresence>
    </div>
  );
}
