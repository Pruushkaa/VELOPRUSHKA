import { useEffect, useState } from 'react';
import {
  getNetworkConfig,
  subscribeNetworkConfig,
  type NetworkConfigSnapshot,
} from './config';
import {
  getTransportStatus,
  subscribeTransportStatus,
  type TransportStatusSnapshot,
} from './http';
import {
  realtimeClient,
  type RealtimeConnectionState,
} from './realtime';
import {
  syncQueue,
  type SyncQueueSnapshot,
} from './syncQueue';

export * from './config';
export * from './db';
export * from './http';
export * from './syncQueue';
export * from './realtime';

export interface UnifiedNetworkUiState {
  transport: TransportStatusSnapshot;
  wsState: RealtimeConnectionState;
  queue: SyncQueueSnapshot;
  isOffline: boolean;
  isReconnecting: boolean;
  hasPendingSync: boolean;
}

function buildUnifiedState(
  transport: TransportStatusSnapshot,
  wsState: RealtimeConnectionState,
  queue: SyncQueueSnapshot
): UnifiedNetworkUiState {
  const isOffline = !transport.connected || transport.state === 'offline';
  // Decouple global reconnecting banner from WebSocket state so backends/proxies without /ws
  // never hang the UI in an endless "Переподключение..." banner when HTTP API works normally.
  const isReconnecting = !isOffline && transport.state === 'reconnecting';
  const hasPendingSync = queue.activeCount > 0 || queue.isFlushing;
  return {
    transport,
    wsState,
    queue,
    isOffline,
    isReconnecting,
    hasPendingSync,
  };
}

/**
 * Reactive hook combining HTTP transport status, WebSocket FSM state, and IndexedDB syncQueue status.
 */
export function useNetworkUiState(): UnifiedNetworkUiState {
  const [transport, setTransport] = useState<TransportStatusSnapshot>(() => getTransportStatus());
  const [wsState, setWsState] = useState<RealtimeConnectionState>(() => realtimeClient.getState());
  const [queue, setQueue] = useState<SyncQueueSnapshot>(() => syncQueue.getStatus());

  useEffect(() => {
    const unsubTransport = subscribeTransportStatus(setTransport);
    const unsubWs = realtimeClient.subscribeState(setWsState);
    const unsubQueue = syncQueue.subscribeStatus(setQueue);
    return () => {
      unsubTransport();
      unsubWs();
      unsubQueue();
    };
  }, []);

  return buildUnifiedState(transport, wsState, queue);
}

/**
 * Reactive hook returning current resolved network endpoints and user proxy overrides.
 */
export function useNetworkConfig(): NetworkConfigSnapshot {
  const [cfg, setCfg] = useState<NetworkConfigSnapshot>(() => getNetworkConfig());
  useEffect(() => subscribeNetworkConfig(setCfg), []);
  return cfg;
}
