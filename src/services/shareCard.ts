import { CONDITION_LABELS } from '../db';
import type { Bike, Ride } from '../types';
import { formatDuration } from './gpx';
import { sharePngDataUrl } from './nativeFeatures';
import { trimTrackForPrivacy } from './rideAnalytics';

export interface RideCardOptions {
  ride: Ride;
  bike?: Bike;
  photoDataUrl?: string | null;
  privacyTrimMeters?: number;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = (e) => reject(e);
    img.src = src;
  });
}

function drawTrackPath(
  ctx: CanvasRenderingContext2D,
  points: { lat: number; lon: number }[],
  boxX: number,
  boxY: number,
  boxW: number,
  boxH: number,
  strokeColor = '#E63946'
) {
  if (points.length < 2) return;

  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLon = Infinity;
  let maxLon = -Infinity;

  for (const p of points) {
    if (p.lat < minLat) minLat = p.lat;
    if (p.lat > maxLat) maxLat = p.lat;
    if (p.lon < minLon) minLon = p.lon;
    if (p.lon > maxLon) maxLon = p.lon;
  }

  const midLatRad = (((minLat + maxLat) / 2) * Math.PI) / 180;
  const lonScale = Math.cos(midLatRad);

  const rawW = Math.max(0.0001, (maxLon - minLon) * lonScale);
  const rawH = Math.max(0.0001, maxLat - minLat);
  const pad = 28;
  const scale = Math.min((boxW - pad * 2) / rawW, (boxH - pad * 2) / rawH);

  const drawW = rawW * scale;
  const drawH = rawH * scale;
  const offsetX = boxX + (boxW - drawW) / 2;
  const offsetY = boxY + (boxH - drawH) / 2;

  const toXY = (p: { lat: number; lon: number }): [number, number] => [
    offsetX + (p.lon - minLon) * lonScale * scale,
    offsetY + (maxLat - p.lat) * scale,
  ];

  // Soft outer glow
  ctx.save();
  ctx.beginPath();
  points.forEach((p, idx) => {
    const [x, y] = toXY(p);
    if (idx === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.strokeStyle = 'rgba(230, 57, 70, 0.35)';
  ctx.lineWidth = 18;
  ctx.stroke();

  // Crisp track line
  ctx.strokeStyle = strokeColor;
  ctx.lineWidth = 8;
  ctx.stroke();

  // Start & end markers
  const [sx, sy] = toXY(points[0]);
  const [ex, ey] = toXY(points[points.length - 1]);

  ctx.fillStyle = '#4E9A6F';
  ctx.beginPath();
  ctx.arc(sx, sy, 10, 0, Math.PI * 2);
  ctx.fill();
  ctx.lineWidth = 4;
  ctx.strokeStyle = '#FFFFFF';
  ctx.stroke();

  ctx.fillStyle = '#FFFFFF';
  ctx.beginPath();
  ctx.arc(ex, ey, 10, 0, Math.PI * 2);
  ctx.fill();
  ctx.lineWidth = 4;
  ctx.strokeStyle = strokeColor;
  ctx.stroke();
  ctx.restore();
}

/**
 * Generates a high-resolution PNG share card (1080×1350) via <canvas>
 * with optional photo background overlay, Privacy-Zone-trimmed track line,
 * distance, duration, average speed, and elevation gain.
 */
export async function generateRideCardDataUrl(opts: RideCardOptions): Promise<string> {
  const { ride, bike, photoDataUrl, privacyTrimMeters = 0 } = opts;
  const W = 1080;
  const H = 1350;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D недоступен');

  // Background
  if (photoDataUrl) {
    try {
      const img = await loadImage(photoDataUrl);
      const scale = Math.max(W / img.width, H / img.height);
      const drawW = img.width * scale;
      const drawH = img.height * scale;
      ctx.drawImage(img, (W - drawW) / 2, (H - drawH) / 2, drawW, drawH);

      // Gradient scrim so white text & red track remain crisp over any photo
      const scrim = ctx.createLinearGradient(0, 0, 0, H);
      scrim.addColorStop(0, 'rgba(0, 0, 0, 0.58)');
      scrim.addColorStop(0.45, 'rgba(0, 0, 0, 0.38)');
      scrim.addColorStop(1, 'rgba(0, 0, 0, 0.86)');
      ctx.fillStyle = scrim;
      ctx.fillRect(0, 0, W, H);
    } catch {
      const bg = ctx.createLinearGradient(0, 0, 0, H);
      bg.addColorStop(0, '#0B0B0D');
      bg.addColorStop(1, '#191114');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, W, H);
    }
  } else {
    const bg = ctx.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, '#09090B');
    bg.addColorStop(1, '#181014');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    const glow = ctx.createRadialGradient(W * 0.78, H * 0.28, 40, W * 0.78, H * 0.28, 520);
    glow.addColorStop(0, 'rgba(230, 57, 70, 0.26)');
    glow.addColorStop(1, 'rgba(230, 57, 70, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, W, H);
  }

  // Outer frame
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
  ctx.lineWidth = 3;
  ctx.strokeRect(48, 48, W - 96, H - 96);

  // Brand header
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '900 44px Inter, sans-serif';
  ctx.fillText('VELO', 92, 136);
  const veloW = ctx.measureText('VELO').width;
  ctx.fillStyle = '#E63946';
  ctx.fillText('PRUSHKA', 92 + veloW, 136);

  ctx.fillStyle = 'rgba(255, 255, 255, 0.78)';
  ctx.font = '700 26px Inter, sans-serif';
  const dateStr = new Date(ride.date).toLocaleDateString('ru-RU', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  });
  ctx.fillText(dateStr.toUpperCase(), 92, 184);

  // Divider
  ctx.fillStyle = 'rgba(255, 255, 255, 0.18)';
  ctx.fillRect(92, 218, W - 184, 2);

  // Track box (with Privacy Zone trimming)
  const rawTrack = ride.track ?? [];
  const displayTrack =
    privacyTrimMeters > 0 ? trimTrackForPrivacy(rawTrack, privacyTrimMeters) : rawTrack;

  if (displayTrack.length >= 2) {
    drawTrackPath(ctx, displayTrack, 92, 250, W - 184, 420, photoDataUrl ? '#FFFFFF' : '#E63946');
    if (privacyTrimMeters > 0) {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.65)';
      ctx.font = '600 20px Inter, sans-serif';
      ctx.fillText(`Старт и финиш скрыты (±${privacyTrimMeters} м)`, 92, 696);
    }
  } else {
    // Subtle decorative watermark if ride has no GPS track
    ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.font = '800 32px Inter, sans-serif';
    ctx.fillText('ЗАЕЗД БЕЗ GPS-ТРЕКА', 92, 460);
  }

  // Hero distance
  ctx.fillStyle = 'rgba(255, 255, 255, 0.68)';
  ctx.font = '800 24px Inter, sans-serif';
  ctx.fillText('ДИСТАНЦИЯ', 92, 768);

  ctx.fillStyle = '#FFFFFF';
  ctx.font = '900 170px Inter, sans-serif';
  ctx.fillText(ride.distanceKm.toFixed(1), 86, 922);

  const distW = ctx.measureText(ride.distanceKm.toFixed(1)).width;
  ctx.fillStyle = '#E63946';
  ctx.font = '900 48px Inter, sans-serif';
  ctx.fillText('КМ', 104 + distW, 922);

  // Metrics panel (Time, Avg Speed, Elevation Gain)
  ctx.fillStyle = photoDataUrl ? 'rgba(0, 0, 0, 0.56)' : '#141418';
  ctx.fillRect(92, 976, W - 184, 180);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.18)';
  ctx.lineWidth = 2;
  ctx.strokeRect(92, 976, W - 184, 180);

  const cols = [
    {
      label: 'ВРЕМЯ',
      value: ride.durationSec && ride.durationSec > 0 ? formatDuration(ride.durationSec) : '—',
      x: 132,
      color: '#FFFFFF',
    },
    {
      label: 'СР. СКОРОСТЬ',
      value: ride.avgSpeedKmh ? `${ride.avgSpeedKmh.toFixed(1)} км/ч` : '—',
      x: 422,
      color: '#FFFFFF',
    },
    {
      label: 'НАБОР ВЫСОТЫ',
      value:
        ride.elevationGainM !== undefined ? `+${Math.round(ride.elevationGainM)} м` : '—',
      x: 730,
      color: '#4E9A6F',
    },
  ];

  for (const col of cols) {
    ctx.fillStyle = 'rgba(255, 255, 255, 0.65)';
    ctx.font = '800 22px Inter, sans-serif';
    ctx.fillText(col.label, col.x, 1034);
    ctx.fillStyle = col.color;
    ctx.font = '900 48px Inter, sans-serif';
    ctx.fillText(col.value, col.x, 1106);
  }

  // Footer
  const cond = CONDITION_LABELS[ride.condition];
  ctx.fillStyle = '#E63946';
  ctx.fillRect(92, 1202, 72, 6);

  ctx.fillStyle = '#FFFFFF';
  ctx.font = '800 34px Inter, sans-serif';
  ctx.fillText(bike?.name ?? 'VELOPRUSHKA BIKE', 92, 1252);

  ctx.fillStyle = 'rgba(255, 255, 255, 0.68)';
  ctx.font = '600 24px Inter, sans-serif';
  ctx.fillText(
    `${cond.short} ${cond.multText} · Пробег: ${Math.round(bike?.totalKm ?? 0).toLocaleString('ru-RU')} км`,
    92,
    1292
  );

  return canvas.toDataURL('image/png');
}

export async function shareRideCardPng(opts: RideCardOptions): Promise<'shared' | 'downloaded'> {
  const dataUrl = await generateRideCardDataUrl(opts);
  const filename = `veloprushka-ride-${opts.ride.distanceKm.toFixed(1)}km.png`;
  return sharePngDataUrl({
    dataUrl,
    filename,
    title: `VELOPRUSHKA · ${opts.ride.distanceKm.toFixed(1)} км`,
    text: `Заезд на ${opts.ride.distanceKm.toFixed(1)} км${
      opts.ride.avgSpeedKmh ? ` · Ср. ${opts.ride.avgSpeedKmh.toFixed(1)} км/ч` : ''
    }${opts.ride.elevationGainM ? ` · +${Math.round(opts.ride.elevationGainM)} м` : ''}`,
  });
}

export async function downloadRideStoryPng(
  ride: Ride,
  bike?: Bike,
  privacyTrimMeters = 0
): Promise<void> {
  await shareRideCardPng({ ride, bike, privacyTrimMeters });
}
