import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';

export interface ActiveMediaInfo {
  title: string;
  artist: string;
  album: string;
  packageName: string;
  isPlaying: boolean;
  albumArt: string | null;
}

export interface MediaControlSnapshot {
  granted: boolean;
  media: ActiveMediaInfo | null;
}

interface MediaControlPluginInterface {
  checkPermission(): Promise<{ granted: boolean }>;
  openPermissionSettings(): Promise<void>;
  start(): Promise<MediaControlSnapshot>;
  stop(): Promise<void>;
  togglePlayPause(): Promise<{ ok: boolean; isPlaying?: boolean }>;
  next(): Promise<{ ok: boolean }>;
  previous(): Promise<{ ok: boolean }>;
  openPlayer(): Promise<void>;
  addListener(
    eventName: 'mediaUpdate',
    listenerFunc: (snapshot: MediaControlSnapshot) => void
  ): Promise<PluginListenerHandle>;
}

const MediaControlNative = registerPlugin<MediaControlPluginInterface>('MediaControl');

export function isNativeMediaSupported(): boolean {
  return Capacitor.isNativePlatform();
}

export async function openMediaPermissionSettings(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  try {
    await MediaControlNative.openPermissionSettings();
  } catch {
    // ignore
  }
}

export async function toggleMediaPlayPause(): Promise<{ ok: boolean; isPlaying?: boolean }> {
  if (!Capacitor.isNativePlatform()) return { ok: false };
  try {
    return await MediaControlNative.togglePlayPause();
  } catch {
    return { ok: false };
  }
}

export async function skipMediaNext(): Promise<boolean> {
  if (!Capacitor.isNativePlatform()) return false;
  try {
    const res = await MediaControlNative.next();
    return Boolean(res.ok);
  } catch {
    return false;
  }
}

export async function skipMediaPrevious(): Promise<boolean> {
  if (!Capacitor.isNativePlatform()) return false;
  try {
    const res = await MediaControlNative.previous();
    return Boolean(res.ok);
  } catch {
    return false;
  }
}

export async function openActiveMediaPlayer(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  try {
    await MediaControlNative.openPlayer();
  } catch {
    // ignore
  }
}

export async function startMediaControlWatch(
  onUpdate: (snapshot: MediaControlSnapshot) => void
): Promise<() => Promise<void>> {
  if (!Capacitor.isNativePlatform()) {
    return async () => {};
  }

  let listener: PluginListenerHandle | null = null;
  try {
    listener = await MediaControlNative.addListener('mediaUpdate', (snap) => {
      onUpdate(snap);
    });
    const initial = await MediaControlNative.start();
    onUpdate(initial);
  } catch {
    onUpdate({ granted: false, media: null });
  }

  return async () => {
    try {
      await listener?.remove();
    } catch {
      // ignore
    }
    try {
      await MediaControlNative.stop();
    } catch {
      // ignore
    }
  };
}
