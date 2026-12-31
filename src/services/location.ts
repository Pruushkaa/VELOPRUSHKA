import { Capacitor } from '@capacitor/core';
import { Geolocation } from '@capacitor/geolocation';

export interface SimpleCoords {
  latitude: number;
  longitude: number;
  altitude: number | null;
  accuracy: number | null;
  speed: number | null;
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

export async function getCurrentLocationSafe(enableHighAccuracy = true): Promise<SimpleCoords> {
  if (Capacitor.isNativePlatform()) {
    await ensureLocationPermission();
    const pos = await Geolocation.getCurrentPosition({
      enableHighAccuracy,
      timeout: 12000,
      maximumAge: 5000,
    });
    return {
      latitude: pos.coords.latitude,
      longitude: pos.coords.longitude,
      altitude: pos.coords.altitude ?? null,
      accuracy: pos.coords.accuracy ?? null,
      speed: pos.coords.speed ?? null,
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
        }),
      (err) => reject(err),
      { enableHighAccuracy, timeout: 10000, maximumAge: 5000 }
    );
  });
}
