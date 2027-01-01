import { App } from '@capacitor/app';
import { Capacitor, type PluginListenerHandle } from '@capacitor/core';
import { Network } from '@capacitor/network';
import type { AuthSession, ChatMessage, LiveFriend } from '../types';
import { getNetworkConfig, resolveWsEndpoint, subscribeNetworkConfig } from './config';
import {
  apiClient,
  markTransportReconnecting,
  reportTransportFailure,
  reportTransportSuccess,
  updatePlatformNetworkStatus,
} from './http';
import { syncQueue } from './syncQueue';

export type RealtimeConnectionState =
  | 'disconnected'
  | 'connecting'
  | 'connected'
  | 'reconnecting';

export type RealtimeEvent =
  | { type: 'welcome'; userId: string; time: string }
  | { type: 'presence'; userId: string; isOnline: boolean; lastSeenAt: string | null }
  | { type: 'live:update'; friend: LiveFriend }
  | { type: 'live:stop'; userId: string }
  | { type: 'chat:message'; conversationId: string; message: ChatMessage }
  | { type: 'chat:typing'; conversationId: string; userId: string; isTyping: boolean }
  | { type: 'chat:read'; conversationId: string; readerId: string; readAt: string }
  | { type: 'pong'; time: number }
  | { type: 'reconnected'; time: number };

type RealtimeEventListener = (event: RealtimeEvent) => void;
type RealtimeStateListener = (state: RealtimeConnectionState) => void;
type SessionTokenRefresher = (session: AuthSession) => Promise<AuthSession | null>;

const INITIAL_BACKOFF_MS = 800;
const MAX_BACKOFF_MS = 15_000;
const BACKOFF_JITTER_MS = 350;
const CONNECT_HANDSHAKE_TIMEOUT_MS = 8_000;
const HEARTBEAT_INTERVAL_MS = 20_000;
const HEARTBEAT_TIMEOUT_MS = 8_000;
const FAST_RESUME_PROBE_TIMEOUT_MS = 4_000;
/**
 * Maximum consecutive WebSocket handshake failures before disabling WS reconnect loop
 * (prevents infinite 'reconnecting' state when backend or Nginx reverse proxy doesn't expose /ws).
 */
const MAX_CONSECUTIVE_WS_FAILURES = 3;

class RealtimeManager {
  private ws: WebSocket | null = null;
  private state: RealtimeConnectionState = 'disconnected';
  private session: AuthSession | null = null;
  private tokenRefresher: SessionTokenRefresher | null = null;

  private eventListeners = new Set<RealtimeEventListener>();
  private stateListeners = new Set<RealtimeStateListener>();

  private reconnectTimer: number | null = null;
  private connectTimeoutTimer: number | null = null;
  private pingIntervalTimer: number | null = null;
  private pongTimeoutTimer: number | null = null;

  private manualClose = false;
  private backoffMs = INITIAL_BACKOFF_MS;
  private hasConnectedOnce = false;
  private consecutiveFailures = 0;
  private wsFallbackMode = false;
  private lastWsError: string | null = null;
  private lastActivityAt = 0;
  private refreshingToken = false;

  isFallbackHttpMode(): boolean {
    return this.wsFallbackMode;
  }

  getLastWsError(): string | null {
    return this.lastWsError;
  }

  setTokenRefresher(refresher: SessionTokenRefresher): void {
    this.tokenRefresher = refresher;
  }

  getState(): RealtimeConnectionState {
    return this.state;
  }

  subscribeState(listener: RealtimeStateListener): () => void {
    this.stateListeners.add(listener);
    listener(this.state);
    return () => {
      this.stateListeners.delete(listener);
    };
  }

  subscribe(listener: RealtimeEventListener): () => void {
    this.eventListeners.add(listener);
    return () => {
      this.eventListeners.delete(listener);
    };
  }

  isConnected(): boolean {
    return this.state === 'connected' && Boolean(this.ws && this.ws.readyState === WebSocket.OPEN);
  }

  getLastActivityAt(): number {
    return this.lastActivityAt;
  }

  private transitionState(next: RealtimeConnectionState): void {
    if (this.state === next) return;
    this.state = next;
    for (const fn of this.stateListeners) {
      try {
        fn(next);
      } catch {
        // ignore
      }
    }
  }

  private emitEvent(event: RealtimeEvent): void {
    for (const fn of this.eventListeners) {
      try {
        fn(event);
      } catch {
        // ignore
      }
    }
  }

  connect(session: AuthSession | null): void {
    if (!session) {
      this.disconnect();
      return;
    }

    const targetWsUrl = resolveWsEndpoint(session.serverUrl);
    const prevWsUrl = this.session ? resolveWsEndpoint(this.session.serverUrl) : null;

    const alreadyActiveForSameTarget =
      this.session?.user.id === session.user.id &&
      this.session?.accessToken === session.accessToken &&
      prevWsUrl === targetWsUrl &&
      this.ws !== null &&
      (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING);

    const targetChanged = prevWsUrl !== targetWsUrl || this.session?.user.id !== session.user.id;
    this.session = session;
    if (alreadyActiveForSameTarget) return;

    if (targetChanged) {
      this.wsFallbackMode = false;
      this.consecutiveFailures = 0;
      this.hasConnectedOnce = false;
    }

    if (this.wsFallbackMode) {
      return;
    }

    this.manualClose = false;
    this.backoffMs = INITIAL_BACKOFF_MS;
    this.openSocket(session, this.hasConnectedOnce ? 'reconnecting' : 'connecting');
  }

  /**
   * Forces immediate socket teardown and reconnect with backoff reset.
   * Called on interface handover (Wi-Fi <-> 4G, VPN toggle) or manual retry.
   */
  forceReconnect(useBackoff = false, resetFallback = false): void {
    if (!this.session) return;
    if (resetFallback) {
      this.wsFallbackMode = false;
      this.consecutiveFailures = 0;
    }
    if (this.wsFallbackMode) {
      this.transitionState('disconnected');
      return;
    }

    this.manualClose = false;
    this.clearAllTimers();
    this.teardownActiveSocket();

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      this.transitionState('disconnected');
      return;
    }

    if (useBackoff && this.hasConnectedOnce) {
      this.transitionState('reconnecting');
      this.scheduleReconnect(true);
    } else {
      this.backoffMs = INITIAL_BACKOFF_MS;
      this.openSocket(this.session, this.hasConnectedOnce ? 'reconnecting' : 'connecting');
    }
  }

  /**
   * Called when app returns from background:
   * - If WS endpoint previously proved unsupported (HTTP fallback mode), do not loop WS.
   * - If socket is closed/connecting, reconnects cleanly.
   * - If socket appears OPEN, sends an immediate fast ping probe (4s) to catch silent VPN drops.
   */
  verifyOrReconnectOnResume(): void {
    if (!this.session || this.wsFallbackMode) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      this.transitionState('disconnected');
      return;
    }

    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      this.forceReconnect(false);
      return;
    }

    // Active socket exists: send instant probe to verify the tunnel isn't silently dead
    const activeSocket = this.ws;
    const sent = this.send({ type: 'ping', ts: Date.now() });
    if (!sent) {
      this.forceReconnect(false);
      return;
    }

    this.clearPongTimeout();
    this.pongTimeoutTimer = window.setTimeout(() => {
      if (this.ws === activeSocket) {
        this.forceReconnect(true);
      }
    }, FAST_RESUME_PROBE_TIMEOUT_MS);
  }

  disconnect(): void {
    this.manualClose = true;
    this.session = null;
    this.hasConnectedOnce = false;
    this.consecutiveFailures = 0;
    this.wsFallbackMode = false;
    this.backoffMs = INITIAL_BACKOFF_MS;
    this.clearAllTimers();
    this.teardownActiveSocket();
    this.transitionState('disconnected');
  }

  send(payload: Record<string, unknown>): boolean {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return false;
    try {
      this.ws.send(JSON.stringify(payload));
      return true;
    } catch {
      return false;
    }
  }

  private openSocket(
    session: AuthSession,
    targetInitialState: 'connecting' | 'reconnecting'
  ): void {
    this.manualClose = false;
    this.clearAllTimers();
    this.teardownActiveSocket();

    this.transitionState(targetInitialState);

    const wsEndpoint = resolveWsEndpoint(session.serverUrl);
    const separator = wsEndpoint.includes('?') ? '&' : '?';
    const url = `${wsEndpoint}${separator}token=${encodeURIComponent(session.accessToken)}`;

    let socket: WebSocket;
    try {
      socket = new WebSocket(url);
    } catch (err) {
      this.handleHandshakeFailure(
        wsEndpoint,
        err instanceof Error ? err.message : 'WebSocket init error'
      );
      return;
    }

    this.ws = socket;

    // Guard against stuck TCP/TLS handshake when VPN tunnel freezes
    this.connectTimeoutTimer = window.setTimeout(() => {
      if (this.ws === socket && socket.readyState === WebSocket.CONNECTING) {
        this.teardownActiveSocket();
        if (!this.manualClose && this.session) {
          this.handleHandshakeFailure(wsEndpoint, 'WebSocket handshake timeout (8s)');
        }
      }
    }, CONNECT_HANDSHAKE_TIMEOUT_MS);

    socket.onopen = () => {
      if (this.ws !== socket) return;
      this.clearConnectTimeout();
      this.backoffMs = INITIAL_BACKOFF_MS;
      this.consecutiveFailures = 0;
      this.wsFallbackMode = false;
      this.lastWsError = null;
      this.lastActivityAt = Date.now();
      const wasReconnect = this.hasConnectedOnce;
      this.hasConnectedOnce = true;

      this.transitionState('connected');
      reportTransportSuccess();
      this.startHeartbeat(socket);

      if (wasReconnect) {
        this.emitEvent({ type: 'reconnected', time: Date.now() });
        void syncQueue.flush();
      }
    };

    socket.onmessage = (ev) => {
      if (this.ws !== socket) return;
      this.lastActivityAt = Date.now();
      this.clearPongTimeout();

      if (typeof ev.data !== 'string') return;
      try {
        const parsed = JSON.parse(ev.data) as RealtimeEvent;
        if (!parsed?.type) return;
        this.emitEvent(parsed);
      } catch {
        // ignore malformed frames
      }
    };

    socket.onclose = (ev) => {
      if (this.ws !== socket) return;
      this.clearAllTimers();
      this.ws = null;

      if (this.manualClose || !this.session) {
        this.transitionState('disconnected');
        return;
      }

      // Server closes with 4001 when access token expires (15m TTL)
      if (ev.code === 4001 && this.tokenRefresher && !this.refreshingToken) {
        this.refreshingToken = true;
        const currentSession = this.session;
        this.tokenRefresher(currentSession)
          .then((refreshed) => {
            if (this.manualClose) return;
            if (refreshed && refreshed.accessToken !== currentSession.accessToken) {
              this.session = refreshed;
              this.backoffMs = INITIAL_BACKOFF_MS;
              this.openSocket(refreshed, this.hasConnectedOnce ? 'reconnecting' : 'connecting');
            } else {
              this.handleHandshakeFailure(wsEndpoint, 'WS 4001 Unauthorized');
            }
          })
          .catch(() => {
            if (!this.manualClose && this.session) {
              this.handleHandshakeFailure(wsEndpoint, 'WS 4001 token refresh failed');
            }
          })
          .finally(() => {
            this.refreshingToken = false;
          });
        return;
      }

      this.handleHandshakeFailure(
        wsEndpoint,
        `WS closed (code ${ev.code}${ev.reason ? `: ${ev.reason}` : ''})`
      );
    };

    socket.onerror = () => {
      if (this.ws !== socket) return;
      try {
        socket.close();
      } catch {
        // ignore
      }
    };
  }

  private startHeartbeat(socket: WebSocket): void {
    this.clearHeartbeatTimers();
    this.pingIntervalTimer = window.setInterval(() => {
      if (this.ws !== socket || socket.readyState !== WebSocket.OPEN) {
        this.clearHeartbeatTimers();
        return;
      }

      const idleMs = Date.now() - this.lastActivityAt;
      if (idleMs > HEARTBEAT_INTERVAL_MS * 2 + HEARTBEAT_TIMEOUT_MS) {
        this.forceReconnect(true);
        return;
      }

      const sent = this.send({ type: 'ping', ts: Date.now() });
      if (!sent) {
        this.forceReconnect(true);
        return;
      }

      this.clearPongTimeout();
      this.pongTimeoutTimer = window.setTimeout(() => {
        if (this.ws === socket) {
          this.forceReconnect(true);
        }
      }, HEARTBEAT_TIMEOUT_MS);
    }, HEARTBEAT_INTERVAL_MS);
  }

  private handleHandshakeFailure(wsEndpoint: string, reason: string): void {
    this.consecutiveFailures += 1;
    this.lastWsError = `${wsEndpoint} — ${reason}`;

    // Stop infinite reconnect loop if WS endpoint fails 3 times in a row
    // (e.g. Nginx reverse proxy only proxies /api/* and doesn't upgrade /ws).
    if (this.consecutiveFailures >= MAX_CONSECUTIVE_WS_FAILURES) {
      this.wsFallbackMode = true;
      this.clearAllTimers();
      this.transitionState('disconnected');
      return;
    }

    this.transitionState(this.hasConnectedOnce ? 'reconnecting' : 'connecting');
    this.scheduleReconnect();
  }

  private scheduleReconnect(resetFirst = false): void {
    if (this.manualClose || !this.session || this.wsFallbackMode || this.reconnectTimer !== null) {
      return;
    }

    if (resetFirst) {
      this.backoffMs = INITIAL_BACKOFF_MS;
    }

    const jitter = Math.floor(Math.random() * BACKOFF_JITTER_MS);
    const delay = this.backoffMs + jitter;
    this.backoffMs = Math.min(MAX_BACKOFF_MS, Math.round(this.backoffMs * 1.8));

    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      if (this.session && !this.manualClose && !this.wsFallbackMode) {
        if (typeof navigator !== 'undefined' && navigator.onLine === false) {
          this.transitionState('disconnected');
          return;
        }
        this.openSocket(
          this.session,
          this.hasConnectedOnce ? 'reconnecting' : 'connecting'
        );
      }
    }, delay);
  }

  private teardownActiveSocket(): void {
    if (!this.ws) return;
    const old = this.ws;
    this.ws = null;
    try {
      old.onopen = null;
      old.onmessage = null;
      old.onclose = null;
      old.onerror = null;
      old.close();
    } catch {
      // ignore
    }
  }

  private clearConnectTimeout(): void {
    if (this.connectTimeoutTimer !== null) {
      window.clearTimeout(this.connectTimeoutTimer);
      this.connectTimeoutTimer = null;
    }
  }

  private clearPongTimeout(): void {
    if (this.pongTimeoutTimer !== null) {
      window.clearTimeout(this.pongTimeoutTimer);
      this.pongTimeoutTimer = null;
    }
  }

  private clearHeartbeatTimers(): void {
    if (this.pingIntervalTimer !== null) {
      window.clearInterval(this.pingIntervalTimer);
      this.pingIntervalTimer = null;
    }
    this.clearPongTimeout();
  }

  private clearAllTimers(): void {
    this.clearConnectTimeout();
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.clearHeartbeatTimers();
  }
}

export const realtimeClient = new RealtimeManager();

// ============================================================================
// Unified Network & App Lifecycle Monitor (@capacitor/network + @capacitor/app)
// ============================================================================

export interface NetworkLifecycleHandle {
  stop: () => void;
}

/**
 * Monitors connectivity and lifecycle transitions across Android WebView & PWA:
 * - @capacitor/network (`networkStatusChange` for Wi-Fi <-> 4G & VPN switches)
 * - @capacitor/app (`appStateChange` on foreground resume)
 * - Browser `online` / `offline` & `document.visibilitychange`
 * - Custom proxy/endpoint config updates
 *
 * On any transition or resume: actively verifies connectivity, reconnects WebSocket
 * with backoff, and flushes the persistent IndexedDB syncQueue.
 */
export function startNetworkLifecycleMonitor(
  onTransition?: () => void
): NetworkLifecycleHandle {
  let disposed = false;
  let lastConnected = typeof navigator !== 'undefined' ? navigator.onLine !== false : true;
  let lastConnectionType = 'unknown';
  let netListener: PluginListenerHandle | null = null;
  let appListener: PluginListenerHandle | null = null;
  let debounceTimer: number | null = null;

  const verifyApiReachability = async () => {
    const { API_URL } = getNetworkConfig();
    const res = await apiClient.probe(`${API_URL}/api/health`, { timeoutMs: 5_000 });
    if (disposed) return;
    if (res.ok) {
      reportTransportSuccess();
    } else {
      reportTransportFailure(true);
    }
  };

  const triggerRecovery = (
    reason: 'network_change' | 'resume' | 'config_change',
    connected: boolean,
    connectionType?: string
  ) => {
    updatePlatformNetworkStatus(connected, connectionType);
    if (disposed) return;

    if (!connected) {
      if (debounceTimer !== null) {
        window.clearTimeout(debounceTimer);
        debounceTimer = null;
      }
      return;
    }

    if (debounceTimer !== null) {
      window.clearTimeout(debounceTimer);
    }

    if (reason === 'network_change') {
      markTransportReconnecting();
    }

    debounceTimer = window.setTimeout(() => {
      debounceTimer = null;
      if (disposed) return;

      if (reason === 'config_change') {
        realtimeClient.forceReconnect(false, true);
      } else if (reason === 'resume') {
        realtimeClient.verifyOrReconnectOnResume();
      } else {
        realtimeClient.forceReconnect(true, false);
      }

      void verifyApiReachability();
      void syncQueue.flush();
      onTransition?.();
    }, 320);
  };

  // 1. @capacitor/network (supports both Android native & Web fallback)
  Network.getStatus()
    .then((status) => {
      if (disposed) return;
      lastConnected = status.connected;
      lastConnectionType = status.connectionType;
      updatePlatformNetworkStatus(status.connected, status.connectionType);
    })
    .catch(() => {});

  Network.addListener('networkStatusChange', (status) => {
    if (disposed) return;
    const changed =
      status.connected !== lastConnected || status.connectionType !== lastConnectionType;
    lastConnected = status.connected;
    lastConnectionType = status.connectionType;
    if (changed) {
      triggerRecovery('network_change', status.connected, status.connectionType);
    }
  })
    .then((handle) => {
      if (disposed) {
        void handle.remove().catch(() => {});
      } else {
        netListener = handle;
      }
    })
    .catch(() => {});

  // 2. @capacitor/app foreground resume listener on native Android
  if (Capacitor.isNativePlatform()) {
    App.addListener('appStateChange', ({ isActive }) => {
      if (disposed || !isActive) return;
      Network.getStatus()
        .then((status) => {
          if (disposed) return;
          lastConnected = status.connected;
          lastConnectionType = status.connectionType;
          triggerRecovery('resume', status.connected, status.connectionType);
        })
        .catch(() => {
          const online = typeof navigator !== 'undefined' ? navigator.onLine !== false : true;
          triggerRecovery('resume', online, lastConnectionType);
        });
    })
      .then((handle) => {
        if (disposed) {
          void handle.remove().catch(() => {});
        } else {
          appListener = handle;
        }
      })
      .catch(() => {});
  }

  // 3. Browser online / offline & visibilitychange events
  const onOnline = () => {
    lastConnected = true;
    triggerRecovery('network_change', true, lastConnectionType);
  };

  const onOffline = () => {
    lastConnected = false;
    triggerRecovery('network_change', false, lastConnectionType);
  };

  const onVisibilityChange = () => {
    if (document.visibilityState !== 'visible') return;
    const online = typeof navigator !== 'undefined' ? navigator.onLine !== false : true;
    triggerRecovery('resume', online, lastConnectionType);
  };

  window.addEventListener('online', onOnline);
  window.addEventListener('offline', onOffline);
  document.addEventListener('visibilitychange', onVisibilityChange);

  // 4. React immediately when user updates server/proxy endpoints in Settings
  const unsubConfig = subscribeNetworkConfig(() => {
    const online = typeof navigator !== 'undefined' ? navigator.onLine !== false : true;
    triggerRecovery('config_change', online, lastConnectionType);
  });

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
      unsubConfig();
      if (netListener) {
        void netListener.remove().catch(() => {});
        netListener = null;
      }
      if (appListener) {
        void appListener.remove().catch(() => {});
        appListener = null;
      }
    },
  };
}
