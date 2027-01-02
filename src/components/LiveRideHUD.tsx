import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Compass,
  Moon,
  Mountain,
  Navigation,
  Pause,
  Play,
  Radio,
  RotateCcw,
  Satellite,
  Square,
  Sun,
  Timer,
  TrendingUp,
  X,
} from 'lucide-react';
import { addRideTransaction } from '../db';
import { formatDuration, formatPace, haversineKm } from '../services/gpx';
import {
  ensureLocationPermission,
  getCurrentLocationSafe,
  GpsTrackFilter,
  startBackgroundLocationWatch,
} from '../services/location';
import { startGnssStatusWatch, type GnssStatusInfo } from '../services/gnssStatus';
import {
  ensureNotificationPermission,
  sendOffRouteAlert,
  sendSplitNotification,
  setKeepAwake,
} from '../services/nativeFeatures';
import { syncQueue } from '../network';
import {
  computeElevationTotals,
  computeSplits,
  distanceToPolylineM,
  downsampleTrack,
  medianSmoothElevation,
} from '../services/rideAnalytics';
import { loadSavedRoutes } from '../services/routeLibrary';
import { THEMES } from '../themes';
import type {
  Bike,
  DesignTheme,
  Ride,
  RideTrackPoint,
  SavedRoute,
  WeatherCondition,
} from '../types';
import { LiveMap, type LatLngPoint } from './LiveMap';
import { MusicSquareWidget } from './MusicSquareWidget';
import { RideDetailModal } from './RideDetailModal';
import { AnimatedNumber } from './ui/AnimatedNumber';
import { hapticMedium } from '../lib/motion';

const ACTIVE_TRACK_DRAFT_KEY = 'veloprushka_active_track_draft_v1';

interface LiveRideHUDProps {
  open: boolean;
  onClose: () => void;
  bike?: Bike;
  theme: DesignTheme;
  isSignedIn?: boolean;
  isSharingLocation?: boolean;
  onToggleShareLocation?: () => void;
  onLivePosition?: (pos: { lat: number; lon: number; speedKmh: number }) => void;
  onStopShareLocation?: () => void;
  onRideSaved?: (distanceKm: number) => void;
  splitNotifyKm?: 0 | 1 | 5;
  privacyTrimMeters?: 0 | 300 | 500;
  defaultAutoPause?: boolean;
  defaultKeepAwake?: boolean;
}

export function LiveRideHUD({
  open,
  onClose,
  bike,
  theme,
  isSignedIn = false,
  isSharingLocation = false,
  onToggleShareLocation,
  onLivePosition,
  onStopShareLocation,
  onRideSaved,
  splitNotifyKm = 5,
  privacyTrimMeters = 0,
  defaultAutoPause = true,
  defaultKeepAwake = true,
}: LiveRideHUDProps) {
  const cfg = THEMES[theme];
  const [running, setRunning] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [distanceKm, setDistanceKm] = useState(0);
  const [speedKmh, setSpeedKmh] = useState(0);
  const [maxSpeedKmh, setMaxSpeedKmh] = useState(0);
  const [elevationM, setElevationM] = useState<number | null>(null);
  const [climbM, setClimbM] = useState(0);
  const [gradePct, setGradePct] = useState(0);
  const [pitchDeg, setPitchDeg] = useState(0);
  const [rollDeg, setRollDeg] = useState(0);
  const [pitchOffset, setPitchOffset] = useState(0);
  const [sensorActive, setSensorActive] = useState(false);
  const [gpsError, setGpsError] = useState('');
  const [savedMsg, setSavedMsg] = useState('');
  const [condition, setCondition] = useState<WeatherCondition>('dry');
  const [audioCues, setAudioCues] = useState(true);
  const [amoledMode, setAmoledMode] = useState(false);
  const [autoPauseEnabled, setAutoPauseEnabled] = useState(defaultAutoPause);
  const [autoPaused, setAutoPaused] = useState(false);
  const [keepAwakeEnabled, setKeepAwakeEnabled] = useState(defaultKeepAwake);
  const [savedRoutes, setSavedRoutes] = useState<SavedRoute[]>([]);
  const [selectedRouteId, setSelectedRouteId] = useState<string>('');
  const [offRouteM, setOffRouteM] = useState<number | null>(null);
  const [completedRide, setCompletedRide] = useState<Ride | null>(null);
  const [accuracyM, setAccuracyM] = useState<number | null>(null);
  const [spoofAlerts, setSpoofAlerts] = useState(0);
  const [signalState, setSignalState] = useState<'ok' | 'weak' | 'spoof'>('ok');
  const [gnssStatus, setGnssStatus] = useState<GnssStatusInfo | null>(null);
  const [showSatBreakdown, setShowSatBreakdown] = useState(false);
  const lastCueKmRef = useRef(0);
  const lastSplitNotifKmRef = useRef(0);
  const slowSinceRef = useRef<number | null>(null);
  const lastOffRouteAlertRef = useRef(0);
  const speedRef = useRef(0);
  const distanceRef = useRef(0);
  const autoPausedRef = useRef(false);
  const richTrackRef = useRef<RideTrackPoint[]>([]);

  // Refresh saved routes whenever HUD opens
  useEffect(() => {
    if (open) {
      setSavedRoutes(loadSavedRoutes());
      setAutoPauseEnabled(defaultAutoPause);
      setKeepAwakeEnabled(defaultKeepAwake);
    }
  }, [open, defaultAutoPause, defaultKeepAwake]);

  const activeRoute = savedRoutes.find((r) => r.id === selectedRouteId) ?? null;
  const activeRouteRef = useRef<SavedRoute | null>(null);
  useEffect(() => {
    activeRouteRef.current = activeRoute;
  }, [activeRoute]);

  useEffect(() => {
    speedRef.current = speedKmh;
  }, [speedKmh]);

  useEffect(() => {
    distanceRef.current = distanceKm;
  }, [distanceKm]);

  useEffect(() => {
    autoPausedRef.current = autoPaused;
  }, [autoPaused]);

  const playCue = () => {
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = 784;
      gain.gain.value = 0.1;
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      setTimeout(() => {
        osc.stop();
        ctx.close().catch(() => {});
      }, 150);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    if (!running) return;
    const kmFloor = Math.floor(distanceKm);
    if (audioCues && kmFloor >= 5 && kmFloor % 5 === 0 && kmFloor > lastCueKmRef.current) {
      lastCueKmRef.current = kmFloor;
      playCue();
    }
    if (
      splitNotifyKm > 0 &&
      kmFloor >= splitNotifyKm &&
      kmFloor % splitNotifyKm === 0 &&
      kmFloor > lastSplitNotifKmRef.current
    ) {
      lastSplitNotifKmRef.current = kmFloor;
      const avg = elapsedRef.current > 0 ? distanceKm / (elapsedRef.current / 3600) : 0;
      void sendSplitNotification({
        km: kmFloor,
        avgSpeedKmh: avg,
        durationSec: elapsedRef.current,
      });
    }
  }, [distanceKm, audioCues, splitNotifyKm, running]);

  const filterRef = useRef(new GpsTrackFilter());
  const stopWatchRef = useRef<(() => Promise<void>) | null>(null);
  const speedHistoryRef = useRef<number[]>([]);
  const trackBufferRef = useRef<LatLngPoint[]>([]);
  const pendingFlushCountRef = useRef(0);
  const lastUiTrackFlushRef = useRef(0);
  const lastSparkFlushRef = useRef(0);
  const lastOrientFlushRef = useRef(0);
  const lastBroadcastPosRef = useRef<{ lat: number; lon: number; speedKmh: number } | null>(null);
  const elapsedRef = useRef(0);
  const [spark, setSpark] = useState<number[]>([]);
  const [track, setTrack] = useState<LatLngPoint[]>([]);
  const [currentPos, setCurrentPos] = useState<LatLngPoint | null>(null);

  const flushTrackDraft = () => {
    try {
      const pts = trackBufferRef.current;
      if (pts.length === 0) return;
      localStorage.setItem(
        ACTIVE_TRACK_DRAFT_KEY,
        JSON.stringify({
          points: pts.slice(-1000),
          distanceKm: Number(filterRef.current ? 0 : 0),
          updatedAt: Date.now(),
        })
      );
      pendingFlushCountRef.current = 0;
    } catch {
      // ignore quota errors
    }
  };

  const clearTrackDraft = () => {
    try {
      localStorage.removeItem(ACTIVE_TRACK_DRAFT_KEY);
    } catch {
      // ignore
    }
    pendingFlushCountRef.current = 0;
  };

  // Keep-Awake (native @capacitor-community/keep-awake or Screen Wake Lock API)
  useEffect(() => {
    if (!open || !keepAwakeEnabled) {
      void setKeepAwake(false);
      return;
    }
    void setKeepAwake(true);
    return () => {
      void setKeepAwake(false);
    };
  }, [open, keepAwakeEnabled]);

  // Native GNSS satellite count watch (Android GnssStatus.Callback)
  useEffect(() => {
    if (!open) {
      setGnssStatus(null);
      return;
    }
    let stopped = false;
    let stopFn: (() => Promise<void>) | null = null;
    startGnssStatusWatch((status) => {
      if (!stopped) setGnssStatus(status);
    }).then((stop) => {
      if (stopped) {
        void stop();
      } else {
        stopFn = stop;
      }
    });
    return () => {
      stopped = true;
      if (stopFn) void stopFn();
    };
  }, [open]);

  // Ask notification permission proactively when split notifications are enabled
  useEffect(() => {
    if (open && running && splitNotifyKm > 0) {
      void ensureNotificationPermission();
    }
  }, [open, running, splitNotifyKm]);

  // Timer tick (StrictMode-safe) + stationary zeroing + Auto-Pause (< 2 km/h for > 4s)
  useEffect(() => {
    if (!open || !running) {
      slowSinceRef.current = null;
      return;
    }
    const timer = setInterval(() => {
      const stationarySpd = filterRef.current.getStationaryAdjustedSpeed();
      const effectiveSpeed = stationarySpd === 0 ? 0 : speedRef.current;
      if (stationarySpd === 0) {
        setSpeedKmh(0);
      }

      if (autoPauseEnabled) {
        if (effectiveSpeed < 2) {
          if (slowSinceRef.current === null) {
            slowSinceRef.current = Date.now();
          } else if (Date.now() - slowSinceRef.current >= 4000) {
            if (!autoPausedRef.current) {
              setAutoPaused(true);
            }
          }
        } else {
          slowSinceRef.current = null;
          if (autoPausedRef.current) {
            setAutoPaused(false);
          }
        }
      } else {
        slowSinceRef.current = null;
        if (autoPausedRef.current) {
          setAutoPaused(false);
        }
      }

      if (!autoPauseEnabled || !autoPausedRef.current) {
        elapsedRef.current += 1;
        setElapsedSec(elapsedRef.current);
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [open, running, autoPauseEnabled]);

  // Two-stage instant location lock (OS fuses GPS + GLONASS + Galileo + Wi-Fi automatically):
  // 1) Fast cached fix (<0.5s)
  // 2) Seamless upgrade to high-accuracy FusedLocationProvider / GNSS fix
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    let gotAnyFix = false;

    const applyPos = (pos: {
      latitude: number;
      longitude: number;
      altitude: number | null;
      accuracy: number | null;
    }) => {
      if (cancelled) return;
      gotAnyFix = true;
      setCurrentPos({ lat: pos.latitude, lon: pos.longitude });
      if (pos.altitude !== null && Number.isFinite(pos.altitude)) {
        setElevationM(pos.altitude);
      }
      if (pos.accuracy !== null && Number.isFinite(pos.accuracy)) {
        setAccuracyM(Math.round(pos.accuracy));
        setSignalState(pos.accuracy > 25 ? 'weak' : 'ok');
      }
      setGpsError('');
    };

    (async () => {
      const ok = await ensureLocationPermission();
      if (!ok || cancelled) return;

      try {
        const fastPos = await getCurrentLocationSafe(false, {
          timeout: 3500,
          maximumAge: 120000,
        });
        applyPos(fastPos);
      } catch {
        // Proceed to fine GNSS attempt
      }

      if (!cancelled) {
        try {
          const finePos = await getCurrentLocationSafe(true, {
            timeout: 12000,
            maximumAge: 2000,
          });
          applyPos(finePos);
        } catch {
          if (!cancelled && !gotAnyFix) {
            setGpsError('Ожидаем точный сигнал GNSS (GPS/ГЛОНАСС/Galileo). Выйдите на открытое место.');
          }
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [open]);

  // Live background-capable GNSS tracking via @capacitor-community/background-geolocation
  // (Android Foreground Service + FusedLocationProviderClient; web watchPosition fallback)
  useEffect(() => {
    if (!open || !running) return;
    let cancelled = false;
    setGpsError('');

    startBackgroundLocationWatch(
      {
        backgroundTitle: 'VELOPRUSHKA — запись поездки',
        backgroundMessage: 'Идёт точная запись маршрута по GPS/ГЛОНАСС/Galileo',
        distanceFilter: 3,
        requestPermissions: true,
      },
      (coords) => {
        if (cancelled) return;
        const acc = coords.accuracy !== null ? Math.round(coords.accuracy) : null;
        setAccuracyM(acc);

        const res = filterRef.current.process(coords);
        if (!res.accepted) {
          if (res.reason === 'accuracy') {
            setSignalState('weak');
          } else if (res.reason === 'jump' || res.reason === 'simulated') {
            setSignalState('spoof');
            setSpoofAlerts((c) => c + 1);
          }
          return;
        }

        const nowMs = Date.now();
        setSignalState('ok');
        setGpsError('');
        const nextPt = { lat: res.lat, lon: res.lon };
        lastBroadcastPosRef.current = {
          lat: res.lat,
          lon: res.lon,
          speedKmh: res.smoothedSpeedKmh,
        };
        setCurrentPos(nextPt);

        if (res.altitude !== null) {
          setElevationM(res.altitude);
        }

        // Buffer track points in memory and throttle UI polyline updates (1 Hz or > 4m move)
        const buf = trackBufferRef.current;
        const lastPt = buf[buf.length - 1];
        const movedEnough = !lastPt || haversineKm(lastPt.lat, lastPt.lon, nextPt.lat, nextPt.lon) >= 0.004;

        let nextDistKm = distanceRef.current;
        if (res.segmentKm > 0) {
          nextDistKm = distanceRef.current + res.segmentKm;
          distanceRef.current = nextDistKm;
          setDistanceKm(nextDistKm);
        }
        if ((res.segmentKm > 0 && movedEnough) || buf.length === 0) {
          trackBufferRef.current = [...buf.slice(-999), nextPt];
          richTrackRef.current.push({
            lat: res.lat,
            lon: res.lon,
            ele: res.altitude !== null ? Number(res.altitude.toFixed(1)) : undefined,
            speedKmh: Number(res.smoothedSpeedKmh.toFixed(1)),
            time: nowMs,
            distKm: Number(nextDistKm.toFixed(4)),
          });
          if (richTrackRef.current.length > 4000) {
            richTrackRef.current = downsampleTrack(richTrackRef.current, 2000);
          }
          pendingFlushCountRef.current += 1;
          if (pendingFlushCountRef.current >= 10) {
            flushTrackDraft();
          }
        }
        if (nowMs - lastUiTrackFlushRef.current >= 1000 || (movedEnough && res.segmentKm > 0)) {
          lastUiTrackFlushRef.current = nowMs;
          setTrack(trackBufferRef.current);
        }

        // Follow-route off-track alert (> 45 m deviation, throttled every 20 s)
        const currentRoute = activeRouteRef.current;
        if (currentRoute && currentRoute.points.length >= 2) {
          const devM = distanceToPolylineM(res.lat, res.lon, currentRoute.points);
          if (devM > 45) {
            setOffRouteM(Math.round(devM));
            if (nowMs - lastOffRouteAlertRef.current > 20000) {
              lastOffRouteAlertRef.current = nowMs;
              void sendOffRouteAlert(devM);
            }
          } else {
            setOffRouteM(null);
          }
        } else {
          setOffRouteM(null);
        }

        // Instant resume from auto-pause on movement
        if (res.smoothedSpeedKmh >= 2 && autoPausedRef.current) {
          slowSinceRef.current = null;
          setAutoPaused(false);
        }

        setSpeedKmh(res.smoothedSpeedKmh);
        setMaxSpeedKmh((m) => Math.max(m, res.smoothedSpeedKmh));
        speedHistoryRef.current = [...speedHistoryRef.current.slice(-39), res.smoothedSpeedKmh];
        if (nowMs - lastSparkFlushRef.current >= 1000) {
          lastSparkFlushRef.current = nowMs;
          setSpark(speedHistoryRef.current);
        }

        if (res.climbDeltaM > 0) {
          setClimbM((c) => c + res.climbDeltaM);
        }
        if (res.gradePct !== null) {
          setGradePct(res.gradePct);
        }
      },
      (err) => {
        if (cancelled) return;
        const code = (err as { code?: string })?.code;
        if (code === 'NOT_AUTHORIZED') {
          setGpsError('Нет разрешения на геолокацию. Включите «Всегда» или «При использовании» в настройках Android.');
        } else {
          setGpsError('Слабый сигнал GNSS (GPS/ГЛОНАСС/Galileo). Проверьте, что геолокация включена.');
        }
      }
    )
      .then((stop) => {
        if (cancelled) {
          void stop();
        } else {
          stopWatchRef.current = stop;
        }
      })
      .catch(() => {
        if (!cancelled) {
          setGpsError('Геолокация не поддерживается этим устройством.');
        }
      });

    return () => {
      cancelled = true;
      const stop = stopWatchRef.current;
      stopWatchRef.current = null;
      if (stop) {
        void stop();
      }
    };
  }, [open, running]);

  // Batched disk persistence for active track every 20 seconds while recording
  useEffect(() => {
    if (!open || !running) return;
    const flushTimer = window.setInterval(() => {
      if (pendingFlushCountRef.current > 0) {
        flushTrackDraft();
      }
    }, 20000);
    return () => clearInterval(flushTimer);
  }, [open, running]);

  // DeviceOrientation for live bike angle / tilt (throttled to ~10 Hz to avoid 60Hz re-renders)
  useEffect(() => {
    if (!open) return;
    const onOrient = (e: DeviceOrientationEvent) => {
      const now = performance.now();
      if (now - lastOrientFlushRef.current < 100) return;
      lastOrientFlushRef.current = now;
      if (e.beta !== null) {
        setSensorActive(true);
        setPitchDeg(Number((e.beta - pitchOffset).toFixed(1)));
      }
      if (e.gamma !== null) {
        setRollDeg(Number(e.gamma.toFixed(1)));
      }
    };
    window.addEventListener('deviceorientation', onOrient, { passive: true });
    return () => window.removeEventListener('deviceorientation', onOrient);
  }, [open, pitchOffset]);

  const requestOrientationPermission = async () => {
    const dev = DeviceOrientationEvent as unknown as {
      requestPermission?: () => Promise<'granted' | 'denied'>;
    };
    if (typeof dev.requestPermission === 'function') {
      try {
        await dev.requestPermission();
      } catch {
        // ignored
      }
    }
    setPitchOffset((prev) => prev + pitchDeg);
  };

  const resetRide = () => {
    setRunning(false);
    setAutoPaused(false);
    slowSinceRef.current = null;
    elapsedRef.current = 0;
    lastCueKmRef.current = 0;
    lastSplitNotifKmRef.current = 0;
    lastOffRouteAlertRef.current = 0;
    distanceRef.current = 0;
    setElapsedSec(0);
    setDistanceKm(0);
    setSpeedKmh(0);
    setMaxSpeedKmh(0);
    setClimbM(0);
    setGradePct(0);
    setElevationM(null);
    setOffRouteM(null);
    setSavedMsg('');
    setSpark([]);
    setTrack([]);
    setCurrentPos(null);
    setAccuracyM(null);
    setSpoofAlerts(0);
    setSignalState('ok');
    speedHistoryRef.current = [];
    trackBufferRef.current = [];
    richTrackRef.current = [];
    lastBroadcastPosRef.current = null;
    clearTrackDraft();
    filterRef.current.reset();
  };

  const handleFinishAndSave = async () => {
    setRunning(false);
    setAutoPaused(false);
    if (!bike?.id || distanceKm < 0.05) {
      setSavedMsg('Поездка слишком короткая для сохранения (< 50 м).');
      return;
    }
    const avg = elapsedSec > 0 ? distanceKm / (elapsedSec / 3600) : undefined;
    const rawRich = richTrackRef.current;
    const smoothedRich = medianSmoothElevation(rawRich, 5);
    const eleTotals = computeElevationTotals(smoothedRich, 2.0);
    const splits = computeSplits(smoothedRich);
    const compactTrack = downsampleTrack(smoothedRich, 500);

    const savedRide = await addRideTransaction({
      bikeId: bike.id,
      distanceKm,
      durationSec: elapsedSec,
      avgSpeedKmh: avg,
      maxSpeedKmh: maxSpeedKmh > 0 ? maxSpeedKmh : undefined,
      elevationGainM: eleTotals.gainM > 0 ? eleTotals.gainM : Math.round(climbM),
      elevationLossM: eleTotals.lossM > 0 ? eleTotals.lossM : undefined,
      track: compactTrack.length >= 2 ? compactTrack : undefined,
      splits: splits.length > 0 ? splits : undefined,
      condition,
    });
    // Always record in persistent IndexedDB offline sync queue so rides are pushed once online
    if (isSignedIn) {
      await syncQueue.enqueueRideSync({
        clientId: savedRide.clientId,
        rideLocalId: savedRide.id,
        bikeId: bike.id,
        distanceKm,
        avgSpeedKmh: avg,
        condition,
      });
    }
    clearTrackDraft();
    setSavedMsg(`Сохранено в Гараж: +${distanceKm.toFixed(2)} км`);
    setCompletedRide(savedRide);
    onRideSaved?.(distanceKm);
    onStopShareLocation?.();
  };

  // Periodically send live GPS position to server every 6 seconds while sharing during a ride
  useEffect(() => {
    if (!open || !running || !isSharingLocation || !onLivePosition) return;
    if (lastBroadcastPosRef.current) {
      onLivePosition(lastBroadcastPosRef.current);
    }
    const interval = window.setInterval(() => {
      if (lastBroadcastPosRef.current) {
        onLivePosition(lastBroadcastPosRef.current);
      }
    }, 6000);
    return () => clearInterval(interval);
  }, [open, running, isSharingLocation, onLivePosition]);

  const avgSpeedKmh = elapsedSec > 0 ? distanceKm / (elapsedSec / 3600) : 0;
  const paceStr = formatPace(speedKmh > 0.8 ? speedKmh : avgSpeedKmh);

  // Build speed sparkline path
  const sparkPath = (() => {
    if (spark.length < 2) return '';
    const maxS = Math.max(25, ...spark);
    return spark
      .map((s, i) => {
        const x = (i / Math.max(1, spark.length - 1)) * 280;
        const y = 44 - (s / maxS) * 38;
        return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');
  })();

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0, y: 24 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 24 }}
          transition={{ duration: 0.25 }}
          className="fixed inset-0 z-[1000] flex flex-col safe-pt safe-pb overflow-y-auto"
          style={{
            backgroundColor: amoledMode ? '#000000' : 'var(--vh-bg)',
            color: amoledMode ? '#FFFFFF' : 'var(--vh-text)',
          }}
        >
          <div className="w-full max-w-md mx-auto px-4 py-3 flex-1 flex flex-col justify-between gap-3.5">
            {/* Top Bar */}
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 min-w-0">
                <span
                  className="w-2.5 h-2.5 rounded-full shrink-0"
                  style={{
                    backgroundColor: autoPaused
                      ? '#F59E0B'
                      : running
                      ? 'var(--vh-ok)'
                      : 'var(--vh-text-soft)',
                  }}
                />
                <span
                  className="text-[11px] font-bold uppercase tracking-[0.1em] truncate"
                  style={{ color: amoledMode ? '#A1A1AA' : 'var(--vh-text-muted)' }}
                >
                  {autoPaused ? 'Автопауза' : running ? 'Запись GPS' : 'Поездка'}
                </span>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setAmoledMode((m) => !m)}
                  aria-label="AMOLED-режим"
                  title={amoledMode ? 'Обычный режим' : 'AMOLED (чёрный фон)'}
                  className="w-8 h-8 rounded-full flex items-center justify-center border shrink-0 transition"
                  style={{
                    backgroundColor: amoledMode ? '#18181B' : 'var(--vh-surface)',
                    borderColor: amoledMode ? '#3F3F46' : 'var(--vh-border)',
                    color: amoledMode ? '#FACC15' : 'var(--vh-text-muted)',
                  }}
                >
                  {amoledMode ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
                </button>
                {isSignedIn && onToggleShareLocation && (
                  <button
                    type="button"
                    onClick={onToggleShareLocation}
                    className="px-2.5 h-8 rounded-full text-[11px] font-bold border whitespace-nowrap transition flex items-center gap-1"
                    style={{
                      backgroundColor: isSharingLocation ? 'rgba(16,185,129,0.16)' : amoledMode ? '#0A0A0A' : 'var(--vh-surface)',
                      borderColor: isSharingLocation ? '#10B981' : amoledMode ? '#27272A' : 'var(--vh-border)',
                      color: isSharingLocation ? '#10B981' : amoledMode ? '#D4D4D8' : 'var(--vh-text-muted)',
                    }}
                  >
                    <Radio className={`w-3 h-3 ${isSharingLocation ? 'animate-pulse' : ''}`} />
                    {isSharingLocation ? 'Live' : 'GPS'}
                  </button>
                )}
                <button
                  onClick={() => setAudioCues((a) => !a)}
                  className="px-2.5 h-8 rounded-full text-[11px] font-bold border whitespace-nowrap transition"
                  style={{
                    backgroundColor: audioCues ? 'var(--vh-ok-soft)' : amoledMode ? '#0A0A0A' : 'var(--vh-surface)',
                    borderColor: audioCues ? 'var(--vh-ok)' : amoledMode ? '#27272A' : 'var(--vh-border)',
                    color: audioCues ? 'var(--vh-ok)' : amoledMode ? '#D4D4D8' : 'var(--vh-text-muted)',
                  }}
                >
                  {splitNotifyKm > 0 ? `${splitNotifyKm}км ♪` : audioCues ? '5км ♪' : 'Тихо'}
                </button>
                <button
                  onClick={() => {
                    setRunning(false);
                    onClose();
                  }}
                  aria-label="Закрыть велокомпьютер"
                  className="w-8 h-8 rounded-full flex items-center justify-center shrink-0 border"
                  style={{
                    backgroundColor: amoledMode ? '#0A0A0A' : 'var(--vh-surface)',
                    borderColor: amoledMode ? '#27272A' : 'var(--vh-border)',
                    color: amoledMode ? '#A1A1AA' : 'var(--vh-text-muted)',
                  }}
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Bike Computer Quick Toggles: Auto-Pause / Keep Awake / Follow Route */}
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setAutoPauseEnabled((v) => !v)}
                className="h-9 px-3 rounded-xl text-[11px] font-bold border flex items-center justify-center gap-1.5 transition"
                style={{
                  backgroundColor: autoPauseEnabled
                    ? amoledMode
                      ? '#10241A'
                      : 'var(--vh-ok-soft)'
                    : amoledMode
                    ? '#09090B'
                    : 'var(--vh-surface)',
                  borderColor: autoPauseEnabled
                    ? 'var(--vh-ok)'
                    : amoledMode
                    ? '#27272A'
                    : 'var(--vh-border)',
                  color: autoPauseEnabled
                    ? 'var(--vh-ok)'
                    : amoledMode
                    ? '#A1A1AA'
                    : 'var(--vh-text-muted)',
                }}
              >
                <Pause className="w-3.5 h-3.5" />
                Автопауза {autoPauseEnabled ? 'вкл' : 'выкл'}
              </button>
              <button
                type="button"
                onClick={() => setKeepAwakeEnabled((v) => !v)}
                className="h-9 px-3 rounded-xl text-[11px] font-bold border flex items-center justify-center gap-1.5 transition"
                style={{
                  backgroundColor: keepAwakeEnabled
                    ? amoledMode
                      ? '#241B0A'
                      : 'var(--vh-accent-soft)'
                    : amoledMode
                    ? '#09090B'
                    : 'var(--vh-surface)',
                  borderColor: keepAwakeEnabled
                    ? 'var(--vh-accent)'
                    : amoledMode
                    ? '#27272A'
                    : 'var(--vh-border)',
                  color: keepAwakeEnabled
                    ? 'var(--vh-accent)'
                    : amoledMode
                    ? '#A1A1AA'
                    : 'var(--vh-text-muted)',
                }}
              >
                <Sun className="w-3.5 h-3.5" />
                Экран {keepAwakeEnabled ? 'не гасить' : 'обычный'}
              </button>
            </div>

            {/* Follow Route Picker (visible before start or while route selected) */}
            {savedRoutes.length > 0 && (
              <div
                className="rounded-2xl px-3 py-2 flex items-center gap-2 border"
                style={{
                  backgroundColor: amoledMode ? '#09090B' : 'var(--vh-surface-alt)',
                  borderColor: activeRoute ? '#38BDF8' : amoledMode ? '#27272A' : 'var(--vh-border)',
                }}
              >
                <Navigation className="w-4 h-4 shrink-0" style={{ color: '#38BDF8' }} />
                <select
                  value={selectedRouteId}
                  onChange={(e) => {
                    setSelectedRouteId(e.target.value);
                    setOffRouteM(null);
                  }}
                  aria-label="Выбрать маршрут для ведения"
                  className="flex-1 bg-transparent text-xs font-semibold outline-none min-w-0 truncate"
                  style={{ color: amoledMode ? '#FFFFFF' : 'var(--vh-text)' }}
                >
                  <option value="" style={{ color: '#000' }}>
                    Ведение по маршруту: нет
                  </option>
                  {savedRoutes.map((rt) => (
                    <option key={rt.id} value={rt.id} style={{ color: '#000' }}>
                      {rt.name} ({rt.distanceKm.toFixed(1)} км)
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* Off-Route Deviation Banner */}
            {offRouteM !== null && (
              <div
                className="rounded-2xl px-3.5 py-2.5 text-xs font-bold flex items-center gap-2 border animate-pulse"
                style={{
                  backgroundColor: 'rgba(239, 68, 68, 0.16)',
                  borderColor: '#EF4444',
                  color: '#EF4444',
                }}
              >
                <AlertTriangle className="w-4 h-4 shrink-0" />
                Отклонение от маршрута: {offRouteM} м
              </div>
            )}

            {/* AMOLED Pure-Black High-Contrast View */}
            {amoledMode ? (
              <div className="flex-1 flex flex-col justify-between gap-4 py-2">
                <div className="relative text-center py-4">
                  <p className="text-[11px] font-bold uppercase tracking-[0.22em] text-zinc-500">
                    {autoPaused ? 'АВТОПАУЗА' : 'СКОРОСТЬ'}
                  </p>
                  <p className="font-display text-[92px] leading-none font-black tabular-nums text-white mt-2">
                    {speedKmh.toFixed(1)}
                  </p>
                  <p className="text-sm font-bold text-zinc-400 mt-1">КМ/Ч</p>
                  <div className="absolute right-0 top-1/2 -translate-y-1/2">
                    <MusicSquareWidget active={open} amoled />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3 text-center">
                  <div className="border border-zinc-800 rounded-3xl p-4">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-zinc-500">
                      ДИСТАНЦИЯ
                    </p>
                    <p className="font-display text-4xl font-black tabular-nums text-white mt-1">
                      {distanceKm.toFixed(2)}
                    </p>
                    <p className="text-[11px] text-zinc-400">км</p>
                  </div>
                  <div className="border border-zinc-800 rounded-3xl p-4">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-zinc-500">
                      ВРЕМЯ
                    </p>
                    <p className="font-display text-4xl font-black tabular-nums text-white mt-1">
                      {formatDuration(elapsedSec)}
                    </p>
                    <p className="text-[11px] text-zinc-400">ср. {avgSpeedKmh.toFixed(1)}</p>
                  </div>
                </div>

                <LiveMap
                  track={track}
                  currentPos={currentPos}
                  theme={theme}
                  followRoute={activeRoute?.points}
                  amoled
                />
              </div>
            ) : (
            <>
            {gpsError && (
              <div
                className="rounded-2xl px-3.5 py-2.5 text-xs border"
                style={{
                  backgroundColor: 'var(--vh-warn-soft)',
                  borderColor: 'var(--vh-warn)',
                  color: 'var(--vh-warn)',
                }}
              >
                {gpsError}
              </div>
            )}

            {/* Unified GNSS / Fused Location Status Strip */}
            <div
              role="button"
              tabIndex={0}
              onClick={() => setShowSatBreakdown((v) => !v)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  setShowSatBreakdown((v) => !v);
                }
              }}
              className="vh-surface-alt rounded-2xl px-3 py-2 text-[10px] cursor-pointer active:opacity-80 transition"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-bold flex items-center gap-1.5 flex-wrap" style={{ color: 'var(--vh-text)' }}>
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{
                        backgroundColor:
                          signalState === 'spoof'
                            ? 'var(--vh-danger)'
                            : signalState === 'weak'
                            ? 'var(--vh-warn)'
                            : 'var(--vh-ok)',
                      }}
                    />
                    <span>
                      GNSS{accuracyM !== null ? ` · ±${accuracyM}м` : ''}
                    </span>
                    {gnssStatus ? (
                      <span
                        className="inline-flex items-center gap-1 font-bold tabular-nums"
                        style={{ color: 'var(--vh-text-muted)' }}
                      >
                        · <Satellite className="w-3 h-3" style={{ color: 'var(--vh-ok)' }} />
                        {gnssStatus.used}/{gnssStatus.total} сп.
                      </span>
                    ) : (
                      <span className="font-semibold" style={{ color: 'var(--vh-text-muted)' }}>
                        (GPS+ГЛОНАСС+Galileo)
                      </span>
                    )}
                  </p>
                  {spoofAlerts > 0 && (
                    <p className="font-semibold mt-0.5" style={{ color: 'var(--vh-danger)' }}>
                      Отсеяно выбросов спуффинга: {spoofAlerts}
                    </p>
                  )}
                </div>
                <span
                  className="px-2 py-0.5 rounded-lg font-bold shrink-0"
                  style={{
                    backgroundColor:
                      signalState === 'spoof'
                        ? 'var(--vh-danger-soft)'
                        : signalState === 'weak'
                        ? 'var(--vh-warn-soft)'
                        : 'var(--vh-ok-soft)',
                    color:
                      signalState === 'spoof'
                        ? 'var(--vh-danger)'
                        : signalState === 'weak'
                        ? 'var(--vh-warn)'
                        : 'var(--vh-ok)',
                  }}
                >
                  {signalState === 'spoof' ? 'Фильтр' : signalState === 'weak' ? 'Слабый' : 'Точно'}
                </span>
              </div>

              {showSatBreakdown && (
                <div
                  className="mt-2 pt-2 border-t flex items-center justify-between flex-wrap gap-x-2.5 gap-y-1 text-[10px] tabular-nums"
                  style={{ borderColor: 'var(--vh-border)', color: 'var(--vh-text-muted)' }}
                >
                  {gnssStatus ? (
                    <>
                      <span>
                        GPS <strong style={{ color: 'var(--vh-text)' }}>{gnssStatus.gps?.used ?? 0}/{gnssStatus.gps?.total ?? 0}</strong>
                      </span>
                      <span>
                        ГЛОНАСС <strong style={{ color: 'var(--vh-text)' }}>{gnssStatus.glonass?.used ?? 0}/{gnssStatus.glonass?.total ?? 0}</strong>
                      </span>
                      <span>
                        Galileo <strong style={{ color: 'var(--vh-text)' }}>{gnssStatus.galileo?.used ?? 0}/{gnssStatus.galileo?.total ?? 0}</strong>
                      </span>
                      <span>
                        BeiDou <strong style={{ color: 'var(--vh-text)' }}>{gnssStatus.beidou?.used ?? 0}/{gnssStatus.beidou?.total ?? 0}</strong>
                      </span>
                      {gnssStatus.avgCn0 > 0 && (
                        <span>
                          Сигнал <strong style={{ color: 'var(--vh-text)' }}>{gnssStatus.avgCn0.toFixed(0)} dBHz</strong>
                        </span>
                      )}
                    </>
                  ) : (
                    <span>Детализация спутников доступна в Android-приложении при активном GPS.</span>
                  )}
                </div>
              )}
            </div>

            {/* Live Interactive Route Map */}
            <LiveMap
              track={track}
              currentPos={currentPos}
              theme={theme}
              followRoute={activeRoute?.points}
            />

            {/* Main Speed Hero */}
            <div className="vh-card p-6 text-center relative overflow-hidden">
              <div className="flex items-center justify-center gap-4">
                <div className="flex-1 min-w-0">
                  <p
                    className="text-[11px] font-semibold uppercase tracking-[0.18em] mb-1"
                    style={{ color: 'var(--vh-text-muted)' }}
                  >
                    Скорость
                  </p>
                  <div className="flex items-baseline justify-center gap-2">
                    <AnimatedNumber
                      value={speedKmh}
                      decimals={1}
                      stiffness={220}
                      damping={28}
                      className="font-display text-7xl font-black tabular-nums leading-none tracking-tighter"
                    />
                    <span className="text-sm font-medium" style={{ color: 'var(--vh-text-muted)' }}>
                      км/ч
                    </span>
                  </div>
                </div>

                {/* Square Music Cover Widget (tap = play/pause, swipe = next/prev) */}
                <MusicSquareWidget active={open} />
              </div>

              {/* Speed Sparkline */}
              <div className="mt-4 h-12 flex items-center justify-center">
                {sparkPath ? (
                  <svg viewBox="0 0 280 48" className="w-full h-12 overflow-visible">
                    <path
                      d={sparkPath}
                      fill="none"
                      stroke={cfg.accentHex}
                      strokeWidth="2.2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                ) : (
                  <p className="text-[11px]" style={{ color: 'var(--vh-text-soft)' }}>
                    График скорости появится в движении
                  </p>
                )}
              </div>

              <div
                className="flex items-center justify-between pt-3 mt-1 border-t text-xs tabular-nums"
                style={{ borderColor: 'var(--vh-border)', color: 'var(--vh-text-muted)' }}
              >
                <span>
                  Ср.: <strong style={{ color: 'var(--vh-text)' }}>{avgSpeedKmh.toFixed(1)}</strong> км/ч
                </span>
                <span>
                  Макс.: <strong style={{ color: 'var(--vh-text)' }}>{maxSpeedKmh.toFixed(1)}</strong> км/ч
                </span>
              </div>
            </div>

            {/* Primary Telemetry Grid */}
            <div className="grid grid-cols-2 gap-3">
              <div className="vh-card p-4">
                <div className="flex items-center gap-1.5 text-[11px] uppercase tracking-wider font-semibold" style={{ color: 'var(--vh-text-muted)' }}>
                  <Timer className="w-3.5 h-3.5" style={{ color: 'var(--vh-accent)' }} />
                  Время
                </div>
                <p className="font-display text-3xl font-extrabold tabular-nums mt-1.5">
                  {formatDuration(elapsedSec)}
                </p>
              </div>

              <div className="vh-card p-4">
                <div className="flex items-center gap-1.5 text-[11px] uppercase tracking-wider font-semibold" style={{ color: 'var(--vh-text-muted)' }}>
                  <Activity className="w-3.5 h-3.5" style={{ color: 'var(--vh-accent)' }} />
                  Дистанция
                </div>
                <p className="font-display text-3xl font-extrabold tabular-nums mt-1.5">
                  {distanceKm.toFixed(2)} <span className="text-xs font-sans font-bold" style={{ color: 'var(--vh-text-muted)' }}>км</span>
                </p>
              </div>

              <div className="vh-card p-4">
                <div className="flex items-center gap-1.5 text-[11px] uppercase tracking-wider font-semibold" style={{ color: 'var(--vh-text-muted)' }}>
                  <Compass className="w-3.5 h-3.5" style={{ color: 'var(--vh-ok)' }} />
                  Темп
                </div>
                <p className="font-display text-3xl font-extrabold tabular-nums mt-1.5">
                  {paceStr} <span className="text-xs font-sans font-bold" style={{ color: 'var(--vh-text-muted)' }}>мин/км</span>
                </p>
              </div>

              <div className="vh-card p-4">
                <div className="flex items-center gap-1.5 text-[11px] uppercase tracking-wider font-semibold" style={{ color: 'var(--vh-text-muted)' }}>
                  <Mountain className="w-3.5 h-3.5" style={{ color: 'var(--vh-ok)' }} />
                  Подъём
                </div>
                <p className="font-display text-3xl font-extrabold tabular-nums mt-1.5">
                  +{Math.round(climbM)} <span className="text-xs font-sans font-bold" style={{ color: 'var(--vh-text-muted)' }}>м</span>
                </p>
                <p className="text-[11px] tabular-nums mt-0.5" style={{ color: 'var(--vh-text-soft)' }}>
                  Высота: {elevationM !== null ? `${Math.round(elevationM)} м` : '—'}
                </p>
              </div>
            </div>

            {/* Gradient & Live Bike Angle Card (auto Climb Mode > 3%) */}
            <div
              className="vh-card p-4 transition-colors"
              style={
                gradePct >= 3
                  ? {
                      borderColor: 'var(--vh-warn)',
                      boxShadow: '0 0 0 1px var(--vh-warn)',
                    }
                  : undefined
              }
            >
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-1.5 text-[11px] uppercase tracking-wider font-semibold" style={{ color: gradePct >= 3 ? 'var(--vh-warn)' : 'var(--vh-text-muted)' }}>
                  <TrendingUp className="w-3.5 h-3.5" style={{ color: gradePct >= 3 ? 'var(--vh-warn)' : 'var(--vh-accent)' }} />
                  {gradePct >= 3 ? 'РЕЖИМ ПОДЪЁМА' : 'Градиент и углы наклона'}
                </div>
                <button
                  onClick={requestOrientationPermission}
                  className="text-[10px] font-semibold px-2.5 py-1 rounded-full vh-surface-alt"
                  style={{ color: 'var(--vh-text-muted)' }}
                >
                  {sensorActive ? 'Сбросить 0°' : 'Калибровать'}
                </button>
              </div>

              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="vh-surface-alt rounded-2xl p-3">
                  <p className="text-[10px] uppercase tracking-wider" style={{ color: 'var(--vh-text-muted)' }}>
                    Уклон
                  </p>
                  <p
                    className="font-display text-2xl font-semibold tabular-nums mt-1"
                    style={{
                      color:
                        gradePct > 5
                          ? 'var(--vh-danger)'
                          : gradePct > 2
                          ? 'var(--vh-warn)'
                          : 'var(--vh-text)',
                    }}
                  >
                    {gradePct >= 0 ? '+' : ''}
                    {gradePct.toFixed(1)}%
                  </p>
                </div>

                <div className="vh-surface-alt rounded-2xl p-3">
                  <p className="text-[10px] uppercase tracking-wider" style={{ color: 'var(--vh-text-muted)' }}>
                    Тангаж
                  </p>
                  <p className="font-display text-2xl font-semibold tabular-nums mt-1">
                    {pitchDeg >= 0 ? '+' : ''}
                    {pitchDeg.toFixed(1)}°
                  </p>
                </div>

                <div className="vh-surface-alt rounded-2xl p-3">
                  <p className="text-[10px] uppercase tracking-wider" style={{ color: 'var(--vh-text-muted)' }}>
                    Крен
                  </p>
                  <p className="font-display text-2xl font-semibold tabular-nums mt-1">
                    {rollDeg >= 0 ? '+' : ''}
                    {rollDeg.toFixed(1)}°
                  </p>
                </div>
              </div>

              {/* Visual Horizon Inclinometer Bar */}
              <div className="mt-3 h-2 rounded-full vh-surface-alt overflow-hidden relative">
                <div
                  className="absolute top-0 bottom-0 w-1 rounded-full transition-transform duration-200"
                  style={{
                    left: '50%',
                    backgroundColor: cfg.accentHex,
                    transform: `translateX(${Math.max(-90, Math.min(90, rollDeg * 3))}px)`,
                  }}
                />
              </div>
            </div>

            </>
            )}

            {savedMsg && (
              <div
                className="rounded-2xl p-3 text-xs font-semibold flex items-center justify-between gap-2 border"
                style={{
                  backgroundColor: 'var(--vh-ok-soft)',
                  borderColor: 'var(--vh-ok)',
                  color: 'var(--vh-ok)',
                }}
              >
                <span className="flex items-center gap-2 min-w-0">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span className="truncate">{savedMsg}</span>
                </span>
                {completedRide && (
                  <button
                    type="button"
                    onClick={() => setCompletedRide({ ...completedRide })}
                    className="px-2.5 py-1 rounded-full text-[11px] font-bold shrink-0"
                    style={{ backgroundColor: 'var(--vh-ok)', color: '#FFFFFF' }}
                  >
                    Аналитика
                  </button>
                )}
              </div>
            )}

            {/* Condition quick selector + Controls */}
            <div className="space-y-2.5 pt-1">
              <div className="grid grid-cols-3 gap-1.5 vh-surface-alt p-1 rounded-2xl text-[11px] font-semibold">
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
                    className="h-8 rounded-xl transition"
                    style={{
                      backgroundColor: condition === c.id ? 'var(--vh-surface)' : 'transparent',
                      color: condition === c.id ? 'var(--vh-accent)' : 'var(--vh-text-muted)',
                    }}
                  >
                    {c.label}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2.5">
                <button
                  onClick={resetRide}
                  aria-label="Сбросить"
                  className="w-13 h-13 rounded-2xl vh-card flex items-center justify-center shrink-0"
                  style={{ color: 'var(--vh-text-muted)' }}
                >
                  <RotateCcw className="w-5 h-5" />
                </button>

                <button
                  onClick={() => {
                    hapticMedium();
                    setSavedMsg('');
                    setRunning((r) => !r);
                  }}
                  className="flex-1 h-13 rounded-2xl font-semibold text-sm flex items-center justify-center gap-2 active:scale-[0.98] transition"
                  style={{
                    backgroundColor: 'var(--vh-accent)',
                    color: 'var(--vh-accent-fg)',
                    boxShadow: 'var(--vh-shadow-fab)',
                  }}
                >
                  {running ? (
                    <>
                      <Pause className="w-5 h-5" /> Пауза
                    </>
                  ) : (
                    <>
                      <Play className="w-5 h-5" /> {elapsedSec > 0 ? 'Продолжить' : 'Старт'}
                    </>
                  )}
                </button>

                <button
                  onClick={handleFinishAndSave}
                  disabled={distanceKm < 0.05}
                  aria-label="Сохранить поездку"
                  className="h-13 px-4 rounded-2xl font-semibold text-xs flex items-center justify-center gap-1.5 disabled:opacity-35 transition"
                  style={{
                    backgroundColor: 'var(--vh-ok)',
                    color: '#FFFFFF',
                  }}
                >
                  <Square className="w-4 h-4 fill-current" />
                  Финиш
                </button>
              </div>
            </div>
          </div>
          <RideDetailModal
            open={Boolean(completedRide)}
            ride={completedRide}
            bike={bike}
            theme={theme}
            privacyTrimMeters={privacyTrimMeters}
            onClose={() => setCompletedRide(null)}
          />
        </motion.div>
      )}
    </AnimatePresence>
  );
}
