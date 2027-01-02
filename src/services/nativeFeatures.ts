import { Capacitor } from '@capacitor/core';
import { KeepAwake } from '@capacitor-community/keep-awake';
import { LocalNotifications } from '@capacitor/local-notifications';
import { Filesystem, Directory } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { formatDuration } from './gpx';

const SPLIT_CHANNEL_ID = 'veloprushka-splits';
let webWakeLock: { release: () => Promise<void> } | null = null;
let channelReady = false;
let notifCounter = 100;

/**
 * Keeps the screen awake via @capacitor-community/keep-awake on native
 * or Screen Wake Lock API in supported browsers.
 */
export async function setKeepAwake(enabled: boolean): Promise<void> {
  if (Capacitor.isNativePlatform()) {
    try {
      if (enabled) {
        await KeepAwake.keepAwake();
      } else {
        await KeepAwake.allowSleep();
      }
      return;
    } catch {
      // Fall through to web API
    }
  }

  try {
    const nav = navigator as Navigator & {
      wakeLock?: { request: (type: 'screen') => Promise<{ release: () => Promise<void> }> };
    };
    if (enabled) {
      if (!webWakeLock && nav.wakeLock) {
        webWakeLock = await nav.wakeLock.request('screen');
      }
    } else if (webWakeLock) {
      await webWakeLock.release();
      webWakeLock = null;
    }
  } catch {
    // Ignore unsupported / rejected wakeLock
  }
}

export async function ensureNotificationPermission(): Promise<boolean> {
  try {
    if (Capacitor.isNativePlatform()) {
      const check = await LocalNotifications.checkPermissions();
      if (check.display === 'granted') return true;
      const req = await LocalNotifications.requestPermissions();
      return req.display === 'granted';
    }
    if (typeof Notification !== 'undefined') {
      if (Notification.permission === 'granted') return true;
      if (Notification.permission !== 'denied') {
        const res = await Notification.requestPermission();
        return res === 'granted';
      }
    }
  } catch {
    // ignore
  }
  return false;
}

async function ensureSplitChannel(): Promise<void> {
  if (!Capacitor.isNativePlatform() || channelReady) return;
  try {
    await LocalNotifications.createChannel({
      id: SPLIT_CHANNEL_ID,
      name: 'Сплиты и оповещения поездки',
      description: 'Уведомления о пройденных километрах для смарт-часов и отклонении от маршрута',
      importance: 4,
      vibration: true,
    });
    channelReady = true;
  } catch {
    // ignore
  }
}

/**
 * Sends a compact split notification suitable for smartwatch mirroring.
 * Example body: "5 км · Ср. 22.4 км/ч · 13:20"
 */
export async function sendSplitNotification(params: {
  km: number;
  avgSpeedKmh: number;
  durationSec: number;
}): Promise<void> {
  const title = 'VELOPRUSHKA · Сплит';
  const body = `${params.km} км · Ср. ${params.avgSpeedKmh.toFixed(1)} км/ч · ${formatDuration(params.durationSec)}`;

  if (Capacitor.isNativePlatform()) {
    try {
      const ok = await ensureNotificationPermission();
      if (!ok) return;
      await ensureSplitChannel();
      notifCounter += 1;
      await LocalNotifications.schedule({
        notifications: [
          {
            id: notifCounter,
            title,
            body,
            channelId: SPLIT_CHANNEL_ID,
            smallIcon: 'ic_launcher',
            schedule: { at: new Date(Date.now() + 100) },
          },
        ],
      });
    } catch {
      // ignore
    }
    return;
  }

  try {
    if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
      new Notification(title, { body });
    }
  } catch {
    // ignore
  }
}

/**
 * Vibrates and notifies when rider deviates off the followed route (> 45 m).
 */
export async function sendOffRouteAlert(deviationM: number): Promise<void> {
  try {
    if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
      navigator.vibrate([250, 120, 250]);
    }
  } catch {
    // ignore
  }

  const title = 'Отклонение от маршрута';
  const body = `Вы ушли с трека на ${Math.round(deviationM)} м. Проверьте карту.`;

  if (Capacitor.isNativePlatform()) {
    try {
      const ok = await ensureNotificationPermission();
      if (!ok) return;
      await ensureSplitChannel();
      notifCounter += 1;
      await LocalNotifications.schedule({
        notifications: [
          {
            id: notifCounter,
            title,
            body,
            channelId: SPLIT_CHANNEL_ID,
            smallIcon: 'ic_launcher',
            schedule: { at: new Date(Date.now() + 100) },
          },
        ],
      });
    } catch {
      // ignore
    }
  }
}

/**
 * Shares a generated PNG dataUrl using @capacitor/share + @capacitor/filesystem on native,
 * Web Share API on mobile browsers, or PNG download fallback on desktop.
 */
export async function sharePngDataUrl(params: {
  dataUrl: string;
  filename: string;
  title?: string;
  text?: string;
}): Promise<'shared' | 'downloaded'> {
  const { dataUrl, filename, title = 'VELOPRUSHKA', text = '' } = params;

  if (Capacitor.isNativePlatform()) {
    const base64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
    const saved = await Filesystem.writeFile({
      path: filename,
      data: base64,
      directory: Directory.Cache,
    });
    await Share.share({
      title,
      text,
      files: [saved.uri],
      dialogTitle: 'Поделиться карточкой поездки',
    });
    return 'shared';
  }

  // Web Share API with file if supported
  try {
    const res = await fetch(dataUrl);
    const blob = await res.blob();
    const file = new File([blob], filename, { type: 'image/png' });
    const nav = navigator as Navigator & {
      canShare?: (data: ShareData) => boolean;
    };
    if (nav.share && (!nav.canShare || nav.canShare({ files: [file] }))) {
      await nav.share({ title, text, files: [file] });
      return 'shared';
    }
  } catch {
    // Fall through to anchor download
  }

  const link = document.createElement('a');
  link.download = filename;
  link.href = dataUrl;
  document.body.appendChild(link);
  link.click();
  link.remove();
  return 'downloaded';
}
