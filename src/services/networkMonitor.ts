import { Capacitor, type PluginListenerHandle } from '@capacitor/core';
import { Network } from '@capacitor/network';
import { markNetworkReconnecting, updatePlatformNetworkStatus } from '../lib/http';
import { realtimeClient } from './realtime';

type FlushQueueCallback = () => void;

export interface NetworkMonitorHandle {
  stop: () => void;
}

/**
 * Monitors network transitions across:
 * - Capacitor Network plugin (Wi-Fi ↔ 4G, VPN toggle on Android)
 * - Browser online/offline events
 * - Page visibilitychange (returning from background)
 *
 * On any change or resume, forces WebSocket reconnect and triggers offline queue flush.
 */
export function startNetworkMonitor(onReconnectOrFlush: FlushQueueCallback): NetworkMonitorHandle {
  let disposed = false;
  let lastConnected = typeof navigator !== 'undefined' ? navigator.onLine !== false : true;
  let lastType = 'unknown';
  let capListener: PluginListenerHandle | null = null;
  let debounceTimer: number | null = null;

  const scheduleReconnectActions = (connected: boolean, connectionType?: string) => {
    updatePlatformNetworkStatus(connected, connectionType);
    if (!connected || disposed) return;

    if (debounceTimer !== null) {
      window.clearTimeout(debounceTimer);
    }
    markNetworkReconnecting();
    debounceTimer = window.setTimeout(() => {
      debounceTimer = null;
      if (disposed) return;
      realtimeClient.forceReconnect();
      onReconnectOrFlush();
    }, 350);
  };

  // 1. Capacitor native Network plugin
  if (Capacitor.isNativePlatform()) {
    Network.getStatus()
      .then((status) => {
        if (disposed) return;
        lastConnected = status.connected;
        lastType = status.connectionType;
        updatePlatformNetworkStatus(status.connected, status.connectionType);
      })
      .catch(() => {
        // ignore plugin error
      });

    Network.addListener('networkStatusChange', (status) => {
      if (disposed) return;
      const changed = status.connected !== lastConnected || status.connectionType !== lastType;
      lastConnected = status.connected;
      lastType = status.connectionType;
      if (changed) {
        scheduleReconnectActions(status.connected, status.connectionType);
      }
    })
      .then((handle) => {
        if (disposed) {
          void handle.remove().catch(() => {});
        } else {
          capListener = handle;
        }
      })
      .catch(() => {
        // ignore listener setup error
      });
  }

  // 2. Browser online / offline events
  const onOnline = () => {
    lastConnected = true;
    scheduleReconnectActions(true, lastType);
  };
  const onOffline = () => {
    lastConnected = false;
    updatePlatformNetworkStatus(false, lastType);
  };

  // 3. Returning from background (common moment when VPN switched or socket went stale)
  const onVisibilityChange = () => {
    if (document.visibilityState !== 'visible') return;
    const isOnline = typeof navigator !== 'undefined' ? navigator.onLine !== false : true;
    if (!isOnline) {
      updatePlatformNetworkStatus(false, lastType);
      return;
    }
    scheduleReconnectActions(true, lastType);
  };

  window.addEventListener('online', onOnline);
  window.addEventListener('offline', onOffline);
  document.addEventListener('visibilitychange', onVisibilityChange);

  return {
    stop: () => {
      disposed = true;
      if (debounceTimer !== null) {
        window.clearTimeout(debounceTimer);
        debounceTimer = null;
      }
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      if (capListener) {
        void capListener.remove().catch(() => {});
        capListener = null;
      }
    },
  };
}
