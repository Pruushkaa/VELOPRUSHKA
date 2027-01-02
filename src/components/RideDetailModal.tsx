import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  CheckCircle2,
  ImagePlus,
  Mountain,
  Share2,
  ShieldCheck,
  Table2,
  Trash2,
  X,
} from 'lucide-react';
import { CONDITION_LABELS } from '../db';
import { hapticLight } from '../lib/motion';
import { formatDuration } from '../services/gpx';
import {
  buildSeriesSvgPath,
  computeSplits,
  medianSmoothElevation,
  trimTrackForPrivacy,
} from '../services/rideAnalytics';
import { generateRideCardDataUrl, shareRideCardPng } from '../services/shareCard';
import { THEMES } from '../themes';
import type { Bike, DesignTheme, Ride } from '../types';
import { BottomSheet } from './ui/BottomSheet';

interface RideDetailModalProps {
  open: boolean;
  ride: Ride | null;
  bike?: Bike;
  theme: DesignTheme;
  privacyTrimMeters?: number;
  onClose: () => void;
  onDelete?: (rideId: number) => void;
}

export function RideDetailModal({
  open,
  ride,
  bike,
  theme,
  privacyTrimMeters = 0,
  onClose,
  onDelete,
}: RideDetailModalProps) {
  const cfg = THEMES[theme];
  const photoInputRef = useRef<HTMLInputElement>(null);
  const cardSectionRef = useRef<HTMLDivElement>(null);

  const [showCardBuilder, setShowCardBuilder] = useState(false);
  const [cardPhoto, setCardPhoto] = useState<string | null>(null);
  const [cardPreview, setCardPreview] = useState<string | null>(null);
  const [sharing, setSharing] = useState(false);
  const [shareStatus, setShareStatus] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      setShowCardBuilder(false);
      setCardPhoto(null);
      setCardPreview(null);
      setShareStatus(null);
    }
  }, [open]);

  const smoothedTrack = useMemo(() => {
    if (!ride?.track || ride.track.length < 2) return [];
    return medianSmoothElevation(ride.track, 5);
  }, [ride]);

  const splits = useMemo(() => {
    if (!ride) return [];
    if (ride.splits && ride.splits.length > 0) return ride.splits;
    if (smoothedTrack.length >= 2) return computeSplits(smoothedTrack);
    return [];
  }, [ride, smoothedTrack]);

  const eleValues = useMemo(
    () =>
      smoothedTrack
        .map((p) => p.ele)
        .filter((v): v is number => v !== undefined && Number.isFinite(v)),
    [smoothedTrack]
  );

  const speedValues = useMemo(
    () =>
      smoothedTrack
        .map((p) => p.speedKmh)
        .filter((v): v is number => v !== undefined && Number.isFinite(v)),
    [smoothedTrack]
  );

  const eleChart = useMemo(() => buildSeriesSvgPath(eleValues, 220, 74, 6), [eleValues]);
  const speedChart = useMemo(() => buildSeriesSvgPath(speedValues, 220, 74, 6), [speedValues]);

  // Simple SVG track preview (trimmed by privacy zone in card builder)
  const previewTrackSvg = useMemo(() => {
    const pts =
      privacyTrimMeters > 0
        ? trimTrackForPrivacy(smoothedTrack, privacyTrimMeters)
        : smoothedTrack;
    if (pts.length < 2) return null;
    let minLat = Infinity,
      maxLat = -Infinity,
      minLon = Infinity,
      maxLon = -Infinity;
    for (const p of pts) {
      if (p.lat < minLat) minLat = p.lat;
      if (p.lat > maxLat) maxLat = p.lat;
      if (p.lon < minLon) minLon = p.lon;
      if (p.lon > maxLon) maxLon = p.lon;
    }
    const midLatRad = (((minLat + maxLat) / 2) * Math.PI) / 180;
    const lonScale = Math.cos(midLatRad);
    const rawW = Math.max(0.0001, (maxLon - minLon) * lonScale);
    const rawH = Math.max(0.0001, maxLat - minLat);
    const W = 320,
      H = 110,
      pad = 12;
    const scale = Math.min((W - pad * 2) / rawW, (H - pad * 2) / rawH);
    const ox = (W - rawW * scale) / 2;
    const oy = (H - rawH * scale) / 2;
    const d = pts
      .map((p, i) => {
        const x = ox + (p.lon - minLon) * lonScale * scale;
        const y = oy + (maxLat - p.lat) * scale;
        return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');
    return { d, count: pts.length };
  }, [smoothedTrack, privacyTrimMeters]);

  useEffect(() => {
    if (!showCardBuilder || !ride) return;
    let cancelled = false;
    generateRideCardDataUrl({
      ride,
      bike,
      photoDataUrl: cardPhoto,
      privacyTrimMeters,
    })
      .then((url) => {
        if (!cancelled) setCardPreview(url);
      })
      .catch(() => {});
    const scrollTimer = window.setTimeout(() => {
      cardSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }, 80);
    return () => {
      cancelled = true;
      window.clearTimeout(scrollTimer);
    };
  }, [showCardBuilder, ride, bike, cardPhoto, privacyTrimMeters]);

  const handlePhotoPick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setCardPhoto(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleShare = async () => {
    if (!ride) return;
    setSharing(true);
    setShareStatus(null);
    try {
      const res = await shareRideCardPng({
        ride,
        bike,
        photoDataUrl: cardPhoto,
        privacyTrimMeters,
      });
      setShareStatus(res === 'shared' ? 'Карточка отправлена!' : 'PNG скачан на устройство.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (/cancel/i.test(msg)) {
        setShareStatus(null);
      } else {
        setShareStatus('Не удалось поделиться карточкой.');
      }
    } finally {
      setSharing(false);
    }
  };

  const cond = ride ? CONDITION_LABELS[ride.condition] : null;

  return (
    <BottomSheet
      open={Boolean(open && ride)}
      onClose={onClose}
      zIndexClass="z-[1100]"
      className="space-y-4"
    >
      {ride && (
        <>
            {/* Header */}
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="font-display text-2xl font-extrabold" style={{ color: 'var(--vh-text)' }}>
                  {ride.distanceKm.toFixed(2)} км
                </h2>
                <p className="text-[11px] tabular-nums" style={{ color: 'var(--vh-text-muted)' }}>
                  {new Date(ride.date).toLocaleString('ru-RU', {
                    day: '2-digit',
                    month: 'long',
                    year: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                  {cond ? ` · ${cond.short} ${cond.multText}` : ''}
                </p>
              </div>
              <button
                onClick={onClose}
                className="w-8 h-8 rounded-full vh-surface-alt flex items-center justify-center shrink-0"
                style={{ color: 'var(--vh-text-muted)' }}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* KPI Summary */}
            <div className="grid grid-cols-4 gap-2 text-center">
              <div className="vh-surface-alt rounded-2xl p-2.5">
                <p className="text-[9px] font-bold uppercase" style={{ color: 'var(--vh-text-muted)' }}>
                  Время
                </p>
                <p className="text-xs font-black tabular-nums mt-0.5" style={{ color: 'var(--vh-text)' }}>
                  {ride.durationSec && ride.durationSec > 0 ? formatDuration(ride.durationSec) : '—'}
                </p>
              </div>
              <div className="vh-surface-alt rounded-2xl p-2.5">
                <p className="text-[9px] font-bold uppercase" style={{ color: 'var(--vh-text-muted)' }}>
                  Ср. скор.
                </p>
                <p className="text-xs font-black tabular-nums mt-0.5" style={{ color: 'var(--vh-text)' }}>
                  {ride.avgSpeedKmh ? `${ride.avgSpeedKmh.toFixed(1)}` : '—'}
                </p>
              </div>
              <div className="vh-surface-alt rounded-2xl p-2.5">
                <p className="text-[9px] font-bold uppercase" style={{ color: 'var(--vh-text-muted)' }}>
                  Макс.
                </p>
                <p className="text-xs font-black tabular-nums mt-0.5" style={{ color: 'var(--vh-accent)' }}>
                  {ride.maxSpeedKmh ? `${ride.maxSpeedKmh.toFixed(1)}` : '—'}
                </p>
              </div>
              <div className="vh-surface-alt rounded-2xl p-2.5">
                <p className="text-[9px] font-bold uppercase" style={{ color: 'var(--vh-text-muted)' }}>
                  Набор
                </p>
                <p className="text-xs font-black tabular-nums mt-0.5" style={{ color: 'var(--vh-ok)' }}>
                  {ride.elevationGainM !== undefined ? `+${Math.round(ride.elevationGainM)} м` : '—'}
                </p>
              </div>
            </div>

            {/* Track Preview */}
            {previewTrackSvg && (
              <div className="vh-surface-alt rounded-2xl p-3 space-y-1.5">
                <svg viewBox="0 0 320 110" className="w-full h-24">
                  <path
                    d={previewTrackSvg.d}
                    fill="none"
                    stroke={cfg.accentHex}
                    strokeWidth="3.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
                {privacyTrimMeters > 0 && (
                  <p
                    className="text-[10px] font-semibold flex items-center gap-1"
                    style={{ color: 'var(--vh-ok)' }}
                  >
                    <ShieldCheck className="w-3.5 h-3.5" />
                    Приватная зона: старт/финиш обрезаны на ±{privacyTrimMeters} м
                  </p>
                )}
              </div>
            )}

            {/* Side-by-side Elevation & Speed Charts */}
            {(eleChart || speedChart) && (
              <div className="grid grid-cols-2 gap-2.5">
                <div className="vh-surface-alt rounded-2xl p-2.5 space-y-1">
                  <div className="flex items-center justify-between text-[10px]" style={{ color: 'var(--vh-text-muted)' }}>
                    <span className="font-bold flex items-center gap-1">
                      <Mountain className="w-3 h-3" style={{ color: 'var(--vh-ok)' }} />
                      Высота
                    </span>
                    {eleChart && (
                      <span className="tabular-nums">
                        {Math.round(eleChart.min)}–{Math.round(eleChart.max)} м
                      </span>
                    )}
                  </div>
                  {eleChart ? (
                    <svg viewBox="0 0 220 74" className="w-full h-16">
                      <path d={eleChart.area} fill={cfg.okHex} opacity="0.18" />
                      <path
                        d={eleChart.line}
                        fill="none"
                        stroke={cfg.okHex}
                        strokeWidth="2"
                        strokeLinecap="round"
                      />
                    </svg>
                  ) : (
                    <div className="h-16 flex items-center justify-center text-[10px]" style={{ color: 'var(--vh-text-soft)' }}>
                      Нет данных GPS
                    </div>
                  )}
                  {ride.elevationLossM !== undefined && (
                    <p className="text-[9px] tabular-nums text-right" style={{ color: 'var(--vh-text-soft)' }}>
                      Сброс: −{Math.round(ride.elevationLossM)} м
                    </p>
                  )}
                </div>

                <div className="vh-surface-alt rounded-2xl p-2.5 space-y-1">
                  <div className="flex items-center justify-between text-[10px]" style={{ color: 'var(--vh-text-muted)' }}>
                    <span className="font-bold flex items-center gap-1">
                      <Activity className="w-3 h-3" style={{ color: 'var(--vh-accent)' }} />
                      Скорость
                    </span>
                    {speedChart && (
                      <span className="tabular-nums">{speedChart.max.toFixed(1)} макс</span>
                    )}
                  </div>
                  {speedChart ? (
                    <svg viewBox="0 0 220 74" className="w-full h-16">
                      <path d={speedChart.area} fill={cfg.accentHex} opacity="0.16" />
                      <path
                        d={speedChart.line}
                        fill="none"
                        stroke={cfg.accentHex}
                        strokeWidth="2"
                        strokeLinecap="round"
                      />
                    </svg>
                  ) : (
                    <div className="h-16 flex items-center justify-center text-[10px]" style={{ color: 'var(--vh-text-soft)' }}>
                      Нет данных скорости
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* 1 km Splits Table */}
            {splits.length > 0 && (
              <div className="vh-surface-alt rounded-2xl p-3 space-y-2">
                <p
                  className="text-[11px] font-bold uppercase tracking-wider flex items-center gap-1.5"
                  style={{ color: 'var(--vh-text-muted)' }}
                >
                  <Table2 className="w-3.5 h-3.5" style={{ color: 'var(--vh-accent)' }} />
                  Сплиты по 1 км
                </p>
                <div className="overflow-x-auto">
                  <table className="w-full text-[11px] tabular-nums">
                    <thead>
                      <tr style={{ color: 'var(--vh-text-soft)' }}>
                        <th className="text-left pb-1.5 font-semibold">Км</th>
                        <th className="text-right pb-1.5 font-semibold">Время</th>
                        <th className="text-right pb-1.5 font-semibold">Ср. скор.</th>
                        <th className="text-right pb-1.5 font-semibold">Δ Высота</th>
                      </tr>
                    </thead>
                    <tbody>
                      {splits.map((s) => (
                        <tr
                          key={s.km}
                          className="border-t"
                          style={{ borderColor: 'var(--vh-border)', color: 'var(--vh-text)' }}
                        >
                          <td className="py-1.5 font-bold">
                            {s.distanceKm && s.distanceKm < 0.95
                              ? `${s.km - 1 + s.distanceKm}`.slice(0, 4)
                              : s.km}
                          </td>
                          <td className="py-1.5 text-right">
                            {s.durationSec > 0 ? formatDuration(s.durationSec) : '—'}
                          </td>
                          <td className="py-1.5 text-right font-semibold">
                            {s.avgSpeedKmh > 0 ? `${s.avgSpeedKmh.toFixed(1)} км/ч` : '—'}
                          </td>
                          <td
                            className="py-1.5 text-right font-semibold"
                            style={{
                              color:
                                s.eleDeltaM > 2
                                  ? 'var(--vh-ok)'
                                  : s.eleDeltaM < -2
                                  ? 'var(--vh-accent)'
                                  : 'var(--vh-text-muted)',
                            }}
                          >
                            {s.eleDeltaM > 0 ? `+${s.eleDeltaM}` : s.eleDeltaM} м
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* Share Card Builder */}
            {showCardBuilder && (
              <div
                ref={cardSectionRef}
                className="vh-surface-alt rounded-2xl p-3 space-y-2.5 border"
                style={{ borderColor: 'var(--vh-accent-border)' }}
              >
                {cardPreview && (
                  <img
                    src={cardPreview}
                    alt="Превью карточки поездки"
                    className="w-full rounded-xl shadow-md"
                  />
                )}
                <input
                  ref={photoInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handlePhotoPick}
                  className="hidden"
                />
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => photoInputRef.current?.click()}
                    className="h-10 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 border"
                    style={{
                      backgroundColor: 'var(--vh-surface)',
                      borderColor: 'var(--vh-border)',
                      color: 'var(--vh-text)',
                    }}
                  >
                    <ImagePlus className="w-4 h-4" style={{ color: 'var(--vh-accent)' }} />
                    {cardPhoto ? 'Сменить фото' : 'Фото из галереи'}
                  </button>
                  <button
                    type="button"
                    disabled={sharing}
                    onClick={handleShare}
                    className="h-10 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 disabled:opacity-60"
                    style={{ backgroundColor: 'var(--vh-accent)', color: 'var(--vh-accent-fg)' }}
                  >
                    <Share2 className="w-4 h-4" />
                    {sharing ? 'Готовим...' : 'Поделиться'}
                  </button>
                </div>
                {cardPhoto && (
                  <button
                    type="button"
                    onClick={() => setCardPhoto(null)}
                    className="w-full text-[11px] font-semibold"
                    style={{ color: 'var(--vh-text-muted)' }}
                  >
                    Убрать фото (тёмный фон)
                  </button>
                )}
                {shareStatus && (
                  <p className="text-[11px] font-semibold flex items-center gap-1.5" style={{ color: 'var(--vh-ok)' }}>
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    {shareStatus}
                  </p>
                )}
              </div>
            )}

            {/* Action Buttons */}
            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  hapticLight();
                  setShowCardBuilder((v) => !v);
                }}
                className="h-11 px-4 rounded-2xl text-xs font-bold flex items-center justify-center gap-1.5 border transition active:scale-[0.98]"
                style={{
                  backgroundColor: 'var(--vh-surface-alt)',
                  borderColor: 'var(--vh-border)',
                  color: 'var(--vh-text)',
                }}
              >
                <ImagePlus className="w-4 h-4" style={{ color: 'var(--vh-accent)' }} />
                {showCardBuilder ? 'Скрыть' : 'Карточка'}
              </button>

              <button
                type="button"
                disabled={sharing}
                onClick={() => {
                  hapticLight();
                  void handleShare();
                }}
                className="flex-1 h-11 rounded-2xl text-xs font-bold flex items-center justify-center gap-2 transition active:scale-[0.98] disabled:opacity-60"
                style={{
                  backgroundColor: 'var(--vh-accent)',
                  color: 'var(--vh-accent-fg)',
                }}
              >
                <Share2 className="w-4 h-4" />
                {sharing ? 'Готовим...' : 'Поделиться'}
              </button>

              {onDelete && ride.id && (
                <button
                  type="button"
                  onClick={() => {
                    onDelete(ride.id!);
                    onClose();
                  }}
                  aria-label="Удалить поездку"
                  className="h-11 px-4 rounded-2xl vh-surface-alt text-xs font-bold flex items-center gap-1.5"
                  style={{ color: 'var(--vh-danger)' }}
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              )}
            </div>
            {shareStatus && !showCardBuilder && (
              <p className="text-[11px] font-semibold flex items-center gap-1.5" style={{ color: 'var(--vh-ok)' }}>
                <CheckCircle2 className="w-3.5 h-3.5" />
                {shareStatus}
              </p>
            )}
        </>
      )}
    </BottomSheet>
  );
}
