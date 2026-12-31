import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Activity,
  CheckCircle2,
  Compass,
  Mountain,
  Pause,
  Play,
  Radio,
  RotateCcw,
  Square,
  Timer,
  TrendingUp,
  X,
} from 'lucide-react';
import { addRideTransaction } from '../db';
import { formatDuration, formatPace, haversineKm } from '../services/gpx';
import { ensureLocationPermission, getCurrentLocationSafe } from '../services/location';
import { THEMES } from '../themes';
import type { Bike, DesignTheme, WeatherCondition } from '../types';
import { LiveMap, type LatLngPoint } from './LiveMap';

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
  const [locSource, setLocSource] = useState<'gnss' | 'network'>('gnss');
  const [accuracyM, setAccuracyM] = useState<number | null>(null);
  const [spoofAlerts, setSpoofAlerts] = useState(0);
  const [signalState, setSignalState] = useState<'ok' | 'weak' | 'spoof'>('ok');
  const lastCueKmRef = useRef(0);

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
    if (!audioCues || !running) return;
    const kmStep = Math.floor(distanceKm);
    if (kmStep >= 5 && kmStep % 5 === 0 && kmStep > lastCueKmRef.current) {
      lastCueKmRef.current = kmStep;
      playCue();
    }
  }, [distanceKm, audioCues, running]);

  const lastPosRef = useRef<{ lat: number; lon: number; ele: number | null; time: number } | null>(
    null
  );
  const watchIdRef = useRef<number | null>(null);
  const wakeLockRef = useRef<{ release: () => Promise<void> } | null>(null);
  const speedHistoryRef = useRef<number[]>([]);
  const elapsedRef = useRef(0);
  const [spark, setSpark] = useState<number[]>([]);
  const [track, setTrack] = useState<LatLngPoint[]>([]);
  const [currentPos, setCurrentPos] = useState<LatLngPoint | null>(null);

  // Wake Lock when HUD is open and running
  useEffect(() => {
    if (!open || !running) return;
    const reqWakeLock = async () => {
      try {
        const nav = navigator as Navigator & {
          wakeLock?: { request: (type: 'screen') => Promise<{ release: () => Promise<void> }> };
        };
        if (nav.wakeLock) {
          wakeLockRef.current = await nav.wakeLock.request('screen');
        }
      } catch {
        // Ignore unsupported / rejected wakeLock
      }
    };
    reqWakeLock();
    return () => {
      wakeLockRef.current?.release().catch(() => {});
      wakeLockRef.current = null;
    };
  }, [open, running]);

  // Timer tick (StrictMode-safe)
  useEffect(() => {
    if (!open || !running) return;
    const timer = setInterval(() => {
      elapsedRef.current += 1;
      setElapsedSec(elapsedRef.current);
    }, 1000);
    return () => clearInterval(timer);
  }, [open, running]);

  // Two-stage instant location lock:
  // 1) Fast cached / Wi-Fi / cell fix (<0.5s even indoors)
  // 2) Seamless upgrade to high-accuracy GNSS (GPS+GLONASS+Galileo)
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
        setSignalState(pos.accuracy > 35 ? 'weak' : 'ok');
      }
      setGpsError('');
    };

    (async () => {
      const ok = await ensureLocationPermission();
      if (!ok || cancelled) return;

      // Stage 1: Instant coarse/cached fix so map snaps to you immediately indoors
      try {
        const fastPos = await getCurrentLocationSafe(false, {
          timeout: 3500,
          maximumAge: 120000,
        });
        applyPos(fastPos);
      } catch {
        // Proceed to fine GNSS attempt
      }

      // Stage 2: High-precision GNSS upgrade when in GNSS mode
      if (locSource === 'gnss' && !cancelled) {
        try {
          const finePos = await getCurrentLocationSafe(true, {
            timeout: 12000,
            maximumAge: 2000,
          });
          applyPos(finePos);
        } catch {
          if (!cancelled && !gotAnyFix) {
            setGpsError('В здании слабый GNSS. Переключите на «→ Сеть/Wi-Fi» или выйдите на улицу.');
          }
        }
      } else if (!cancelled && !gotAnyFix) {
        setGpsError('Не удалось получить координаты по сети/Wi-Fi.');
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [open, locSource]);

  // Live GPS / GNSS (GPS+GLONASS+Galileo) or Network/Wi-Fi fallback tracking
  useEffect(() => {
    if (!open || !running) return;
    if (!navigator.geolocation) {
      setGpsError('Геолокация не поддерживается этим устройством.');
      return;
    }
    setGpsError('');
    const useHighAccuracy = locSource === 'gnss';

    watchIdRef.current = navigator.geolocation.watchPosition(
      (pos) => {
        const { latitude, longitude, altitude, speed, accuracy } = pos.coords;
        const now = Date.now();
        const prev = lastPosRef.current;

        const acc = Number.isFinite(accuracy) ? Math.round(accuracy) : null;
        setAccuracyM(acc);

        // Ignore wildly inaccurate fixes when in GNSS mode
        if (useHighAccuracy && acc !== null && acc > 65) {
          setSignalState('weak');
          return;
        }

        const nextPt = { lat: latitude, lon: longitude };

        if (altitude !== null && Number.isFinite(altitude)) {
          setElevationM(altitude);
        }

        if (prev) {
          const segKm = haversineKm(prev.lat, prev.lon, latitude, longitude);
          const dtSec = (now - prev.time) / 1000;
          if (segKm >= 0.004 && dtSec > 0.4) {
            const rawSpd =
              speed !== null && Number.isFinite(speed) && speed >= 0
                ? speed * 3.6
                : segKm / (dtSec / 3600);

            // Real-time anti-spoofing / anti-jamming filter: reject teleport jumps
            if (rawSpd > 75 && segKm > 0.15) {
              setSignalState('spoof');
              setSpoofAlerts((c) => c + 1);
              return;
            }

            setSignalState(acc !== null && acc > 30 ? 'weak' : 'ok');
            setCurrentPos(nextPt);
            setDistanceKm((d) => d + segKm);
            setTrack((tr) => [...tr.slice(-500), nextPt]);

            if (rawSpd < 110) {
              setSpeedKmh(rawSpd);
              setMaxSpeedKmh((m) => Math.max(m, rawSpd));
              speedHistoryRef.current = [...speedHistoryRef.current.slice(-39), rawSpd];
              setSpark(speedHistoryRef.current);
            }
            if (altitude !== null && prev.ele !== null && Number.isFinite(altitude)) {
              const dEle = altitude - prev.ele;
              if (dEle > 1.2) setClimbM((c) => c + dEle);
              const g = (dEle / (segKm * 1000)) * 100;
              if (Math.abs(g) < 35) setGradePct(g);
            }
            lastPosRef.current = {
              lat: latitude,
              lon: longitude,
              ele: altitude !== null && Number.isFinite(altitude) ? altitude : prev.ele,
              time: now,
            };
          }
        } else {
          setSignalState(acc !== null && acc > 30 ? 'weak' : 'ok');
          setCurrentPos(nextPt);
          lastPosRef.current = {
            lat: latitude,
            lon: longitude,
            ele: altitude !== null && Number.isFinite(altitude) ? altitude : null,
            time: now,
          };
        }
      },
      () => {
        setGpsError(
          locSource === 'gnss'
            ? 'Сигнал GNSS (GPS+ГЛОНАСС) потерян. Попробуйте переключиться на «Сеть/Wi-Fi».'
            : 'Нет доступа к геопозиции по сети.'
        );
      },
      {
        enableHighAccuracy: useHighAccuracy,
        maximumAge: useHighAccuracy ? 1000 : 5000,
        timeout: 10000,
      }
    );

    return () => {
      if (watchIdRef.current !== null) {
        navigator.geolocation.clearWatch(watchIdRef.current);
        watchIdRef.current = null;
      }
    };
  }, [open, running, locSource]);

  // DeviceOrientation for live bike angle / tilt
  useEffect(() => {
    if (!open) return;
    const onOrient = (e: DeviceOrientationEvent) => {
      if (e.beta !== null) {
        setSensorActive(true);
        setPitchDeg(Number((e.beta - pitchOffset).toFixed(1)));
      }
      if (e.gamma !== null) {
        setRollDeg(Number(e.gamma.toFixed(1)));
      }
    };
    window.addEventListener('deviceorientation', onOrient);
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
    elapsedRef.current = 0;
    lastCueKmRef.current = 0;
    setElapsedSec(0);
    setDistanceKm(0);
    setSpeedKmh(0);
    setMaxSpeedKmh(0);
    setClimbM(0);
    setGradePct(0);
    setElevationM(null);
    setSavedMsg('');
    setSpark([]);
    setTrack([]);
    setCurrentPos(null);
    setAccuracyM(null);
    setSpoofAlerts(0);
    setSignalState('ok');
    speedHistoryRef.current = [];
    lastPosRef.current = null;
  };

  const handleFinishAndSave = async () => {
    setRunning(false);
    if (!bike?.id || distanceKm < 0.05) {
      setSavedMsg('Поездка слишком короткая для сохранения (< 50 м).');
      return;
    }
    const avg = elapsedSec > 0 ? distanceKm / (elapsedSec / 3600) : undefined;
    await addRideTransaction({
      bikeId: bike.id,
      distanceKm,
      avgSpeedKmh: avg,
      condition,
    });
    setSavedMsg(`Сохранено в Гараж: +${distanceKm.toFixed(2)} км`);
    onStopShareLocation?.();
  };

  // Periodically send live GPS position to server every 6 seconds while sharing during a ride
  useEffect(() => {
    if (!open || !running || !isSharingLocation || !currentPos || !onLivePosition) return;
    onLivePosition({ lat: currentPos.lat, lon: currentPos.lon, speedKmh });
    const interval = window.setInterval(() => {
      onLivePosition({ lat: currentPos.lat, lon: currentPos.lon, speedKmh });
    }, 6000);
    return () => clearInterval(interval);
  }, [open, running, isSharingLocation, currentPos, speedKmh, onLivePosition]);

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
          style={{ backgroundColor: 'var(--vh-bg)', color: 'var(--vh-text)' }}
        >
          <div className="w-full max-w-md mx-auto px-4 py-3 flex-1 flex flex-col justify-between gap-4">
            {/* Top Bar */}
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 min-w-0">
                <span
                  className="w-2.5 h-2.5 rounded-full shrink-0"
                  style={{
                    backgroundColor: running ? 'var(--vh-ok)' : 'var(--vh-text-soft)',
                  }}
                />
                <span
                  className="text-[11px] font-bold uppercase tracking-[0.1em] truncate"
                  style={{ color: 'var(--vh-text-muted)' }}
                >
                  {running ? 'Запись GPS' : 'Поездка'}
                </span>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {isSignedIn && onToggleShareLocation && (
                  <button
                    type="button"
                    onClick={onToggleShareLocation}
                    className="px-2.5 h-8 rounded-full text-[11px] font-bold border whitespace-nowrap transition flex items-center gap-1"
                    style={{
                      backgroundColor: isSharingLocation ? 'rgba(16,185,129,0.16)' : 'var(--vh-surface)',
                      borderColor: isSharingLocation ? '#10B981' : 'var(--vh-border)',
                      color: isSharingLocation ? '#059669' : 'var(--vh-text-muted)',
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
                    backgroundColor: audioCues ? 'var(--vh-ok-soft)' : 'var(--vh-surface)',
                    borderColor: audioCues ? 'var(--vh-ok)' : 'var(--vh-border)',
                    color: audioCues ? 'var(--vh-ok)' : 'var(--vh-text-muted)',
                  }}
                >
                  {audioCues ? '5км ♪' : 'Тихо'}
                </button>
                <button
                  onClick={() => {
                    setRunning(false);
                    onClose();
                  }}
                  aria-label="Закрыть велокомпьютер"
                  className="w-8 h-8 rounded-full vh-card flex items-center justify-center shrink-0"
                  style={{ color: 'var(--vh-text-muted)' }}
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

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

            {/* GNSS / Network Anti-Jamming Source Strip */}
            <div className="vh-surface-alt rounded-2xl px-3 py-2 flex items-center justify-between gap-2 text-[10px]">
                <div className="min-w-0">
                  <p className="font-bold flex items-center gap-1.5" style={{ color: 'var(--vh-text)' }}>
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
                    {locSource === 'gnss' ? 'GNSS (GPS+ГЛОНАСС+Galileo)' : 'Сеть / Wi-Fi'}
                    {accuracyM !== null ? ` · ±${accuracyM}м` : ''}
                  </p>
                  {spoofAlerts > 0 && (
                    <p className="font-semibold mt-0.5" style={{ color: 'var(--vh-danger)' }}>
                      Отсеяно выбросов спуффинга: {spoofAlerts}
                    </p>
                  )}
                </div>

                <button
                  onClick={() =>
                    setLocSource((s) => (s === 'gnss' ? 'network' : 'gnss'))
                  }
                  className="px-2.5 py-1 rounded-lg font-bold border shrink-0 transition"
                  style={{
                    backgroundColor: locSource === 'network' ? 'var(--vh-accent)' : 'var(--vh-surface)',
                    borderColor: locSource === 'network' ? 'var(--vh-accent)' : 'var(--vh-border)',
                    color: locSource === 'network' ? 'var(--vh-accent-fg)' : 'var(--vh-text)',
                  }}
                >
                  {locSource === 'gnss' ? '→ Сеть/Wi-Fi' : '→ GNSS'}
                </button>
              </div>

            {/* Live Interactive Route Map */}
            <LiveMap track={track} currentPos={currentPos} theme={theme} />

            {/* Main Speed Hero */}
            <div className="vh-card p-6 text-center relative overflow-hidden">
              <p
                className="text-[11px] font-semibold uppercase tracking-[0.18em] mb-1"
                style={{ color: 'var(--vh-text-muted)' }}
              >
                Скорость
              </p>
              <div className="flex items-baseline justify-center gap-2">
                <span className="font-display text-7xl font-black tabular-nums leading-none tracking-tighter">
                  {speedKmh.toFixed(1)}
                </span>
                <span className="text-sm font-medium" style={{ color: 'var(--vh-text-muted)' }}>
                  км/ч
                </span>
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

            {savedMsg && (
              <div
                className="rounded-2xl p-3 text-xs font-semibold flex items-center gap-2 border"
                style={{
                  backgroundColor: 'var(--vh-ok-soft)',
                  borderColor: 'var(--vh-ok)',
                  color: 'var(--vh-ok)',
                }}
              >
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                {savedMsg}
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
        </motion.div>
      )}
    </AnimatePresence>
  );
}
