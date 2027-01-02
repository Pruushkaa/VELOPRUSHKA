import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';

export interface ConstellationCount {
  used: number;
  total: number;
}

export interface GnssStatusInfo {
  total: number;
  used: number;
  avgCn0: number;
  gps?: ConstellationCount;
  glonass?: ConstellationCount;
  galileo?: ConstellationCount;
  beidou?: ConstellationCount;
  other?: ConstellationCount;
  updatedAt?: number;
}

interface GnssStatusPluginInterface {
  start(): Promise<{ started: boolean; reason?: string; status?: GnssStatusInfo }>;
  stop(): Promise<void>;
  getLatest(): Promise<{ status: GnssStatusInfo | null }>;
  addListener(
    eventName: 'gnssStatus',
    listenerFunc: (status: GnssStatusInfo) => void
  ): Promise<PluginListenerHandle>;
}

const GnssStatusNative = registerPlugin<GnssStatusPluginInterface>('GnssStatus');

/**
 * Starts listening to native Android GnssStatus satellite updates.
 * Returns an async cleanup function. On web/PWA it safely becomes a no-op.
 */
export async function startGnssStatusWatch(
  onUpdate: (status: GnssStatusInfo) => void
): Promise<() => Promise<void>> {
  if (!Capacitor.isNativePlatform()) {
    return async () => {};
  }

  let listener: PluginListenerHandle | null = null;
  try {
    listener = await GnssStatusNative.addListener('gnssStatus', (data) => {
      onUpdate(data);
    });
    const res = await GnssStatusNative.start();
    if (res.status) {
      onUpdate(res.status);
    }
  } catch {
    // Ignore unsupported platform/permission error
  }

  return async () => {
    try {
      await listener?.remove();
    } catch {
      // ignore
    }
    try {
      await GnssStatusNative.stop();
    } catch {
      // ignore
    }
  };
}
