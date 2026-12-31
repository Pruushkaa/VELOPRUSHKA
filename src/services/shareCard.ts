import { CONDITION_LABELS } from '../db';
import type { Bike, Ride } from '../types';

export function downloadRideStoryPng(ride: Ride, bike?: Bike) {
  const W = 1080;
  const H = 1350;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  // Background (Black & Racing Red motorsport editorial)
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#0B0B0D');
  bg.addColorStop(1, '#191114');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // Accent radial glow
  const glow = ctx.createRadialGradient(W * 0.8, H * 0.2, 40, W * 0.8, H * 0.2, 520);
  glow.addColorStop(0, 'rgba(230, 57, 70, 0.28)');
  glow.addColorStop(1, 'rgba(230, 57, 70, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);

  // Crisp frame border
  ctx.strokeStyle = '#2C2C34';
  ctx.lineWidth = 4;
  ctx.strokeRect(56, 56, W - 112, H - 112);

  // Brand Header
  ctx.fillStyle = '#F4F4F5';
  ctx.font = '900 44px Inter, sans-serif';
  ctx.fillText('VELO', 100, 145);
  const veloW = ctx.measureText('VELO').width;
  ctx.fillStyle = '#E63946';
  ctx.fillText('PRUSHKA', 100 + veloW, 145);

  ctx.fillStyle = '#A1A1AA';
  ctx.font = '700 28px Inter, sans-serif';
  const dateStr = new Date(ride.date).toLocaleDateString('ru-RU', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  });
  ctx.fillText(dateStr.toUpperCase(), 100, 198);

  // Horizontal divider
  ctx.fillStyle = '#2C2C34';
  ctx.fillRect(100, 240, W - 200, 2);

  // Giant Distance Hero
  ctx.fillStyle = '#71717A';
  ctx.font = '800 26px Inter, sans-serif';
  ctx.fillText('ДИСТАНЦИЯ', 100, 420);

  ctx.fillStyle = '#FFFFFF';
  ctx.font = '900 220px Inter, sans-serif';
  ctx.fillText(ride.distanceKm.toFixed(1), 94, 625);

  ctx.fillStyle = '#E63946';
  ctx.font = '900 54px Inter, sans-serif';
  ctx.fillText('КИЛОМЕТРОВ', 100, 695);

  // Secondary Metrics Grid
  ctx.fillStyle = '#141418';
  ctx.fillRect(100, 790, W - 200, 220);
  ctx.strokeStyle = '#2C2C34';
  ctx.lineWidth = 2;
  ctx.strokeRect(100, 790, W - 200, 220);

  ctx.fillStyle = '#71717A';
  ctx.font = '800 24px Inter, sans-serif';
  ctx.fillText('СР. СКОРОСТЬ', 148, 860);
  ctx.fillText('УСЛОВИЯ', 560, 860);

  ctx.fillStyle = '#F4F4F5';
  ctx.font = '900 64px Inter, sans-serif';
  ctx.fillText(ride.avgSpeedKmh ? `${ride.avgSpeedKmh.toFixed(1)} км/ч` : '—', 148, 945);

  const cond = CONDITION_LABELS[ride.condition];
  ctx.fillStyle = '#4E9A6F';
  ctx.font = '900 56px Inter, sans-serif';
  ctx.fillText(`${cond.short.toUpperCase()} ${cond.multText}`, 560, 945);

  // Bike Footer
  ctx.fillStyle = '#E63946';
  ctx.fillRect(100, 1140, 80, 6);

  ctx.fillStyle = '#F4F4F5';
  ctx.font = '800 38px Inter, sans-serif';
  ctx.fillText(bike?.name ?? 'VELOPRUSHKA BIKE', 100, 1205);

  ctx.fillStyle = '#71717A';
  ctx.font = '600 26px Inter, sans-serif';
  ctx.fillText(`Общий пробег: ${Math.round(bike?.totalKm ?? 0).toLocaleString('ru-RU')} км`, 100, 1250);

  const link = document.createElement('a');
  link.download = `veloprushka-ride-${ride.distanceKm.toFixed(1)}km.png`;
  link.href = canvas.toDataURL('image/png');
  document.body.appendChild(link);
  link.click();
  link.remove();
}
