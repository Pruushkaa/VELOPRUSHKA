import { Capacitor, registerPlugin } from '@capacitor/core';
import { Geolocation } from '@capacitor/geolocation';
import type {
  BackgroundGeolocationPlugin,
  CallbackError,
  Location as BgLocation,
} from '@capacitor-community/background-geolocation';
import { haversineKm } from './gpx';

const BackgroundGeolocation = registerPlugin<BackgroundGeolocationPlugin>(
  'BackgroundGeolocation'
);

export interface SimpleCoords {
  latitude: number;
  longitude: number;
  altitude: number | null;
  accuracy: number | null;
  speed: number | null;
  time?: number | null;
  simulated?: boolean;
}

export interface WatchOptions {
  backgroundTitle?: string;
  backgroundMessage?: string;
  distanceFilter?: number;
  requestPermissions?: boolean;
  stale?: boolean;
}

export async function ensureLocationPermission(): Promise<boolean> {
  try {
    if (Capacitor.isNativePlatform()) {
      const status = await Geolocation.checkPermissions();
      if (status.location === 'granted' || status.coarseLocation === 'granted') {
        return true;
      }
      const req = await Geolocation.requestPermissions({
        permissions: ['location', 'coarseLocation'],
      });
      return req.location === 'granted' || req.coarseLocation === 'granted';
    }
  } catch {
    // Fall back to web check
  }
  return typeof navigator !== 'undefined' && 'geolocation' in navigator;
}

export async function getCurrentLocationSafe(
  enableHighAccuracy = true,
  options: { timeout?: number; maximumAge?: number } = {}
): Promise<SimpleCoords> {
  const timeout = options.timeout ?? (enableHighAccuracy ? 12000 : 4000);
  const maximumAge = options.maximumAge ?? (enableHighAccuracy ? 2000 : 60000);

  if (Capacitor.isNativePlatform()) {
    await ensureLocationPermission();
    const pos = await Geolocation.getCurrentPosition({
      enableHighAccuracy,
      timeout,
      maximumAge,
    });
    return {
      latitude: pos.coords.latitude,
      longitude: pos.coords.longitude,
      altitude: pos.coords.altitude ?? null,
      accuracy: pos.coords.accuracy ?? null,
      speed: pos.coords.speed ?? null,
      time: pos.timestamp ?? Date.now(),
    };
  }

  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error('Геолокация не поддерживается'));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) =>
        resolve({
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
          altitude: pos.coords.altitude ?? null,
          accuracy: pos.coords.accuracy ?? null,
          speed: pos.coords.speed ?? null,
          time: pos.timestamp ?? Date.now(),
        }),
      (err) => reject(err),
      { enableHighAccuracy, timeout, maximumAge }
    );
  });
}

/**
 * Starts native background geolocation (Android Foreground Service / FusedLocationProviderClient)
 * when running on Capacitor native platforms, or falls back to browser watchPosition on web.
 * Returns an async stop() function.
 */
export async function startBackgroundLocationWatch(
  options: WatchOptions,
  onLocation: (coords: SimpleCoords) => void,
  onError: (err: CallbackError | GeolocationPositionError | Error) => void
): Promise<() => Promise<void>> {
  const backgroundTitle = options.backgroundTitle ?? 'VELOPRUSHKA — запись поездки';
  const backgroundMessage =
    options.backgroundMessage ?? 'Идёт точная запись маршрута по GPS/ГЛОНАСС/Galileo';
  const distanceFilter = options.distanceFilter ?? 3;
  const requestPermissions = options.requestPermissions ?? true;

  if (Capacitor.isNativePlatform()) {
    const watcherId = await BackgroundGeolocation.addWatcher(
      {
        backgroundTitle,
        backgroundMessage,
        requestPermissions,
        stale: options.stale ?? false,
        distanceFilter,
      },
      (position?: BgLocation, error?: CallbackError) => {
        if (error) {
          onError(error);
          return;
        }
        if (!position) return;
        onLocation({
          latitude: position.latitude,
          longitude: position.longitude,
          altitude: position.altitude ?? null,
          accuracy: Number.isFinite(position.accuracy) ? position.accuracy : null,
          speed: position.speed ?? null,
          time: position.time ?? Date.now(),
          simulated: Boolean(position.simulated),
        });
      }
    );

    return async () => {
      try {
        await BackgroundGeolocation.removeWatcher({ id: watcherId });
      } catch {
        // ignore if already removed
      }
    };
  }

  // Web / PWA fallback
  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    throw new Error('Геолокация не поддерживается этим устройством.');
  }

  const webWatchId = navigator.geolocation.watchPosition(
    (pos) => {
      onLocation({
        latitude: pos.coords.latitude,
        longitude: pos.coords.longitude,
        altitude: pos.coords.altitude ?? null,
        accuracy: Number.isFinite(pos.coords.accuracy) ? pos.coords.accuracy : null,
        speed: pos.coords.speed ?? null,
        time: pos.timestamp ?? Date.now(),
      });
    },
    (err) => onError(err),
    {
      enableHighAccuracy: true,
      maximumAge: 1000,
      timeout: 10000,
    }
  );

  return async () => {
    navigator.geolocation.clearWatch(webWatchId);
  };
}

export async function openLocationSettings(): Promise<void> {
  if (Capacitor.isNativePlatform()) {
    try {
      await BackgroundGeolocation.openSettings();
    } catch {
      // ignore
    }
  }
}

export const GPS_FILTER_DEFAULTS = {
  MAX_ACCURACY_M: 25,
  MAX_SPEED_KMH: 80,
  SPEED_WINDOW_SIZE: 4, // moving average over last 3-5 valid points
  STATIONARY_WINDOW_MS: 3000,
  STATIONARY_MIN_DIST_M: 1.5,
} as const;

export interface FilteredGpsResult {
  accepted: boolean;
  reason?: 'accuracy' | 'simulated' | 'jump';
  lat: number;
  lon: number;
  altitude: number | null;
  accuracy: number | null;
  segmentKm: number;
  smoothedSpeedKmh: number;
  climbDeltaM: number;
  gradePct: number | null;
}

interface ValidPointSample {
  lat: number;
  lon: number;
  ele: number | null;
  time: number;
  speedKmh: number;
}

/**
 * Stateful GPS point filter:
 * - Drops points with accuracy > 25 m
 * - Drops anomalous jumps where implied speed > 80 km/h
 * - Smooths current speed with a moving average over last 4 valid points
 * - Zeroes speed to 0.0 km/h when distance moved over the last 3 seconds < 1.5 m
 */
export class GpsTrackFilter {
  private lastValid: ValidPointSample | null = null;
  private recentPoints: ValidPointSample[] = [];
  private speedWindow: number[] = [];

  reset(): void {
    this.lastValid = null;
    this.recentPoints = [];
    this.speedWindow = [];
  }

  getStationaryAdjustedSpeed(now = Date.now()): number | null {
    if (this.recentPoints.length === 0) return 0;
    const last = this.recentPoints[this.recentPoints.length - 1];
    if (now - last.time > GPS_FILTER_DEFAULTS.STATIONARY_WINDOW_MS) {
      return 0;
    }
    return null;
  }

  process(coords: SimpleCoords): FilteredGpsResult {
    const acc =
      coords.accuracy !== null && Number.isFinite(coords.accuracy)
        ? coords.accuracy
        : null;
    const alt =
      coords.altitude !== null && Number.isFinite(coords.altitude)
        ? coords.altitude
        : null;
    const now =
      coords.time !== null && coords.time !== undefined && Number.isFinite(coords.time)
        ? coords.time
        : Date.now();

    if (coords.simulated) {
      return {
        accepted: false,
        reason: 'simulated',
        lat: coords.latitude,
        lon: coords.longitude,
        altitude: alt,
        accuracy: acc,
        segmentKm: 0,
        smoothedSpeedKmh: 0,
        climbDeltaM: 0,
        gradePct: null,
      };
    }

    if (acc !== null && acc > GPS_FILTER_DEFAULTS.MAX_ACCURACY_M) {
      return {
        accepted: false,
        reason: 'accuracy',
        lat: coords.latitude,
        lon: coords.longitude,
        altitude: alt,
        accuracy: acc,
        segmentKm: 0,
        smoothedSpeedKmh: 0,
        climbDeltaM: 0,
        gradePct: null,
      };
    }

    const prev = this.lastValid;
    if (!prev) {
      const initialSample: ValidPointSample = {
        lat: coords.latitude,
        lon: coords.longitude,
        ele: alt,
        time: now,
        speedKmh: 0,
      };
      this.lastValid = initialSample;
      this.recentPoints = [initialSample];
      this.speedWindow = [0];
      return {
        accepted: true,
        lat: coords.latitude,
        lon: coords.longitude,
        altitude: alt,
        accuracy: acc,
        segmentKm: 0,
        smoothedSpeedKmh: 0,
        climbDeltaM: 0,
        gradePct: null,
      };
    }

    const segKm = haversineKm(prev.lat, prev.lon, coords.latitude, coords.longitude);
    const dtSec = Math.max(0.1, (now - prev.time) / 1000);
    const impliedSpeedKmh = segKm / (dtSec / 3600);

    // Reject anomalous teleport jumps (> 80 km/h between adjacent points)
    if (impliedSpeedKmh > GPS_FILTER_DEFAULTS.MAX_SPEED_KMH) {
      return {
        accepted: false,
        reason: 'jump',
        lat: coords.latitude,
        lon: coords.longitude,
        altitude: alt,
        accuracy: acc,
        segmentKm: 0,
        smoothedSpeedKmh: 0,
        climbDeltaM: 0,
        gradePct: null,
      };
    }

    const rawSpeedKmh =
      coords.speed !== null && Number.isFinite(coords.speed) && coords.speed >= 0
        ? Math.min(GPS_FILTER_DEFAULTS.MAX_SPEED_KMH, coords.speed * 3.6)
        : impliedSpeedKmh;

    const sample: ValidPointSample = {
      lat: coords.latitude,
      lon: coords.longitude,
      ele: alt ?? prev.ele,
      time: now,
      speedKmh: rawSpeedKmh,
    };

    // Maintain recent points covering at least the last 3 seconds
    this.recentPoints.push(sample);
    const cutoff = now - GPS_FILTER_DEFAULTS.STATIONARY_WINDOW_MS;
    while (this.recentPoints.length > 2 && this.recentPoints[0].time < cutoff) {
      this.recentPoints.shift();
    }

    // Distance covered over the last 3 seconds window
    let distLast3sM = 0;
    for (let i = 1; i < this.recentPoints.length; i++) {
      const a = this.recentPoints[i - 1];
      const b = this.recentPoints[i];
      distLast3sM += haversineKm(a.lat, a.lon, b.lat, b.lon) * 1000;
    }

    // Check if stationary (< 1.5 m over the last 3 s)
    let smoothedSpeedKmh: number;
    if (distLast3sM < GPS_FILTER_DEFAULTS.STATIONARY_MIN_DIST_M) {
      this.speedWindow = [0];
      smoothedSpeedKmh = 0;
    } else {
      this.speedWindow = [
        ...this.speedWindow.slice(-(GPS_FILTER_DEFAULTS.SPEED_WINDOW_SIZE - 1)),
        rawSpeedKmh,
      ];
      const sum = this.speedWindow.reduce((accSum, v) => accSum + v, 0);
      smoothedSpeedKmh = sum / this.speedWindow.length;
    }

    let climbDeltaM = 0;
    let gradePct: number | null = null;
    if (alt !== null && prev.ele !== null && segKm >= 0.002) {
      const dEle = alt - prev.ele;
      if (dEle > 1.2) climbDeltaM = dEle;
      const g = (dEle / (segKm * 1000)) * 100;
      if (Math.abs(g) < 35) gradePct = g;
    }

    this.lastValid = sample;

    return {
      accepted: true,
      lat: coords.latitude,
      lon: coords.longitude,
      altitude: alt,
      accuracy: acc,
      segmentKm: distLast3sM < GPS_FILTER_DEFAULTS.STATIONARY_MIN_DIST_M ? 0 : segKm,
      smoothedSpeedKmh,
      climbDeltaM,
      gradePct,
    };
  }
}
