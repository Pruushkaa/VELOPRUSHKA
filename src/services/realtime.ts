import { normalizeServerUrl } from './auth';
import type { AuthSession, ChatMessage, LiveFriend } from '../types';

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

type Listener = (event: RealtimeEvent) => void;

const INITIAL_BACKOFF_MS = 500;
const MAX_BACKOFF_MS = 15_000;
const HEARTBEAT_INTERVAL_MS = 20_000;
const HEARTBEAT_TIMEOUT_MS = 10_000;

class RealtimeClient {
  private ws: WebSocket | null = null;
  private listeners = new Set<Listener>();
  private session: AuthSession | null = null;
  private reconnectTimer: number | null = null;
  private pingTimer: number | null = null;
  private pongTimeoutTimer: number | null = null;
  private manualClose = false;
  private backoffMs = INITIAL_BACKOFF_MS;
  private hasConnectedOnce = false;
  private lastMessageAt = 0;

  connect(session: AuthSession | null) {
    if (!session) {
      this.disconnect();
      return;
    }
    const sameTarget =
      this.session?.user.id === session.user.id &&
      this.session?.accessToken === session.accessToken &&
      this.session?.serverUrl === session.serverUrl &&
      this.ws &&
      (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING);
    this.session = session;
    if (sameTarget) return;

    this.openSocket(session);
  }

  /**
   * Forces an immediate teardown and fresh WebSocket connection.
   * Ideal after VPN toggle, Wi-Fi ↔ 4G switch, or returning from background.
   */
  forceReconnect() {
    if (!this.session) return;
    this.backoffMs = INITIAL_BACKOFF_MS;
    this.manualClose = false;
    this.clearTimers();
    this.closeActiveSocket();
    this.openSocket(this.session);
  }

  disconnect() {
    this.manualClose = true;
    this.session = null;
    this.hasConnectedOnce = false;
    this.backoffMs = INITIAL_BACKOFF_MS;
    this.clearTimers();
    this.closeActiveSocket();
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

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }

  isConnected(): boolean {
    return Boolean(this.ws && this.ws.readyState === WebSocket.OPEN);
  }

  getLastMessageAt(): number {
    return this.lastMessageAt;
  }

  private openSocket(session: AuthSession) {
    this.manualClose = false;
    this.clearTimers();
    this.closeActiveSocket();

    const base = normalizeServerUrl(session.serverUrl);
    const wsBase = base.replace(/^http/i, 'ws');
    const url = `${wsBase}/ws?token=${encodeURIComponent(session.accessToken)}`;

    let socket: WebSocket;
    try {
      socket = new WebSocket(url);
    } catch {
      this.scheduleReconnect();
      return;
    }

    this.ws = socket;

    socket.onopen = () => {
      if (this.ws !== socket) return;
      this.backoffMs = INITIAL_BACKOFF_MS;
      this.lastMessageAt = Date.now();
      const wasReconnect = this.hasConnectedOnce;
      this.hasConnectedOnce = true;

      this.startHeartbeat(socket);

      if (wasReconnect) {
        this.emit({ type: 'reconnected', time: Date.now() });
      }
    };

    socket.onmessage = (ev) => {
      if (this.ws !== socket) return;
      this.lastMessageAt = Date.now();
      this.clearPongTimeout();

      if (typeof ev.data !== 'string') return;
      try {
        const parsed = JSON.parse(ev.data) as RealtimeEvent;
        if (!parsed?.type) return;
        this.emit(parsed);
      } catch {
        // ignore invalid frames
      }
    };

    socket.onclose = () => {
      if (this.ws !== socket) return;
      this.clearTimers();
      this.ws = null;
      if (!this.manualClose && this.session) {
        this.scheduleReconnect();
      }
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

  private startHeartbeat(socket: WebSocket) {
    this.clearHeartbeatTimers();
    this.pingTimer = window.setInterval(() => {
      if (this.ws !== socket || socket.readyState !== WebSocket.OPEN) {
        this.clearHeartbeatTimers();
        return;
      }

      const sent = this.send({ type: 'ping', ts: Date.now() });
      if (!sent) {
        this.forceReconnect();
        return;
      }

      // If no frame (pong or event) arrives before timeout, assume a zombie VPN socket
      this.clearPongTimeout();
      this.pongTimeoutTimer = window.setTimeout(() => {
        if (this.ws === socket) {
          this.forceReconnect();
        }
      }, HEARTBEAT_TIMEOUT_MS);
    }, HEARTBEAT_INTERVAL_MS);
  }

  private emit(event: RealtimeEvent) {
    for (const fn of this.listeners) {
      try {
        fn(event);
      } catch {
        // ignore listener errors
      }
    }
  }

  private closeActiveSocket() {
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

  private scheduleReconnect() {
    if (this.manualClose || this.reconnectTimer !== null) return;
    const delay = this.backoffMs;
    this.backoffMs = Math.min(MAX_BACKOFF_MS, Math.round(this.backoffMs * 1.8));
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      if (this.session && !this.manualClose) {
        this.openSocket(this.session);
      }
    }, delay);
  }

  private clearPongTimeout() {
    if (this.pongTimeoutTimer !== null) {
      clearTimeout(this.pongTimeoutTimer);
      this.pongTimeoutTimer = null;
    }
  }

  private clearHeartbeatTimers() {
    if (this.pingTimer !== null) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
    this.clearPongTimeout();
  }

  private clearTimers() {
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.clearHeartbeatTimers();
  }
}

export const realtimeClient = new RealtimeClient();
