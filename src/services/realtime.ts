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
  | { type: 'pong'; time: number };

type Listener = (event: RealtimeEvent) => void;

class RealtimeClient {
  private ws: WebSocket | null = null;
  private listeners = new Set<Listener>();
  private session: AuthSession | null = null;
  private reconnectTimer: number | null = null;
  private pingTimer: number | null = null;
  private manualClose = false;
  private backoffMs = 1500;

  connect(session: AuthSession | null) {
    if (!session) {
      this.disconnect();
      return;
    }
    const sameTarget =
      this.session?.user.id === session.user.id &&
      this.session?.accessToken === session.accessToken &&
      this.ws &&
      (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING);
    this.session = session;
    if (sameTarget) return;

    this.manualClose = false;
    this.clearTimers();
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // ignore
      }
      this.ws = null;
    }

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
      this.backoffMs = 1500;
      this.pingTimer = window.setInterval(() => {
        this.send({ type: 'ping' });
      }, 25000);
    };

    socket.onmessage = (ev) => {
      if (typeof ev.data !== 'string') return;
      try {
        const parsed = JSON.parse(ev.data) as RealtimeEvent;
        if (!parsed?.type) return;
        for (const fn of this.listeners) {
          fn(parsed);
        }
      } catch {
        // ignore invalid frames
      }
    };

    socket.onclose = () => {
      this.clearTimers();
      this.ws = null;
      if (!this.manualClose && this.session) {
        this.scheduleReconnect();
      }
    };

    socket.onerror = () => {
      try {
        socket.close();
      } catch {
        // ignore
      }
    };
  }

  disconnect() {
    this.manualClose = true;
    this.session = null;
    this.clearTimers();
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // ignore
      }
      this.ws = null;
    }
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

  private scheduleReconnect() {
    if (this.manualClose || this.reconnectTimer !== null) return;
    const delay = this.backoffMs;
    this.backoffMs = Math.min(15000, this.backoffMs * 1.6);
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      if (this.session && !this.manualClose) {
        this.connect(this.session);
      }
    }, delay);
  }

  private clearTimers() {
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.pingTimer !== null) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }
}

export const realtimeClient = new RealtimeClient();
