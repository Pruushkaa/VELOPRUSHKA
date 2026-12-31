import { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { CloudRain, Droplets, Gauge, Route, Sun, X } from 'lucide-react';
import {
  addRideTransaction,
  CONDITION_LABELS,
  CONDITION_MULTIPLIERS,
} from '../db';
import type { Bike, ComponentItem, WeatherCondition } from '../types';

interface AddRideModalProps {
  open: boolean;
  onClose: () => void;
  bike?: Bike;
  chainLube?: ComponentItem;
}

const PRESETS = [10, 20, 35, 50, 75];

export function AddRideModal({ open, onClose, bike, chainLube }: AddRideModalProps) {
  const [distance, setDistance] = useState('25');
  const [avgSpeed, setAvgSpeed] = useState('');
  const [condition, setCondition] = useState<WeatherCondition>('dry');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const parsedDist = parseFloat(distance.replace(',', '.'));
  const validDist = Number.isFinite(parsedDist) && parsedDist > 0;
  const multiplier = CONDITION_MULTIPLIERS[condition];
  const lubeWearPreview = validDist ? parsedDist * multiplier : 0;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bike?.id) {
      setError('Сначала создайте велосипед в Гараже.');
      return;
    }
    if (!validDist) {
      setError('Введите дистанцию больше 0 км.');
      return;
    }

    const parsedSpeed = avgSpeed.trim() ? parseFloat(avgSpeed.replace(',', '.')) : undefined;
    if (
      parsedSpeed !== undefined &&
      (!Number.isFinite(parsedSpeed) || parsedSpeed <= 0 || parsedSpeed > 120)
    ) {
      setError('Проверьте значение средней скорости.');
      return;
    }

    setSaving(true);
    setError('');
    try {
      await addRideTransaction({
        bikeId: bike.id,
        distanceKm: parsedDist,
        avgSpeedKmh: parsedSpeed,
        condition,
      });
      setAvgSpeed('');
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось сохранить поездку.');
    } finally {
      setSaving(false);
    }
  };

  const previewColor =
    condition === 'dry'
      ? 'var(--vh-ok)'
      : condition === 'wet'
      ? 'var(--vh-warn)'
      : 'var(--vh-danger)';

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-50 flex items-end justify-center">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="absolute inset-0 bg-black/50 backdrop-blur-sm"
          />

          <motion.div
            initial={{ y: '100%' }}
            animate={{ y: 0 }}
            exit={{ y: '100%' }}
            transition={{ type: 'spring', damping: 28, stiffness: 320 }}
            className="relative w-full max-w-md rounded-t-3xl p-5 safe-pb shadow-2xl"
            style={{
              backgroundColor: 'var(--vh-surface)',
              borderTop: '1px solid var(--vh-border)',
              borderLeft: '1px solid var(--vh-border)',
              borderRight: '1px solid var(--vh-border)',
            }}
          >
            <div
              className="w-10 h-1 rounded-full mx-auto mb-4 opacity-40"
              style={{ backgroundColor: 'var(--vh-text-soft)' }}
            />

            <div className="flex items-center justify-between mb-4">
              <div>
                <h2 className="font-display text-2xl font-semibold" style={{ color: 'var(--vh-text)' }}>
                  Новая поездка
                </h2>
                <p className="text-xs" style={{ color: 'var(--vh-text-muted)' }}>
                  {bike ? bike.name : 'Велосипед'} · обновит пробег и износ
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="w-8 h-8 rounded-full vh-surface-alt flex items-center justify-center"
                style={{ color: 'var(--vh-text-muted)' }}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label
                  className="text-xs font-medium flex items-center gap-1.5 mb-2"
                  style={{ color: 'var(--vh-text-muted)' }}
                >
                  <Route className="w-3.5 h-3.5" style={{ color: 'var(--vh-accent)' }} />
                  Дистанция (км)
                </label>
                <div className="relative">
                  <input
                    type="number"
                    inputMode="decimal"
                    step="0.1"
                    min="0.1"
                    value={distance}
                    onChange={(e) => setDistance(e.target.value)}
                    placeholder="25"
                    className="w-full h-14 px-4 pr-12 rounded-2xl vh-surface-alt outline-none font-display text-3xl font-semibold tabular-nums"
                    style={{ color: 'var(--vh-text)' }}
                  />
                  <span
                    className="absolute right-4 top-1/2 -translate-y-1/2 text-sm font-medium"
                    style={{ color: 'var(--vh-text-soft)' }}
                  >
                    км
                  </span>
                </div>
                <div className="flex gap-2 mt-2 overflow-x-auto no-scrollbar">
                  {PRESETS.map((p) => {
                    const active = distance === String(p);
                    return (
                      <button
                        key={p}
                        type="button"
                        onClick={() => setDistance(String(p))}
                        className="px-3 py-1.5 rounded-full text-xs font-semibold tabular-nums border transition shrink-0"
                        style={{
                          backgroundColor: active ? 'var(--vh-accent-soft)' : 'var(--vh-surface-alt)',
                          borderColor: active ? 'var(--vh-accent)' : 'var(--vh-border)',
                          color: active ? 'var(--vh-accent)' : 'var(--vh-text-muted)',
                        }}
                      >
                        {p} км
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label
                  className="text-xs font-medium flex items-center gap-1.5 mb-2"
                  style={{ color: 'var(--vh-text-muted)' }}
                >
                  <Gauge className="w-3.5 h-3.5" style={{ color: 'var(--vh-text-soft)' }} />
                  Средняя скорость (опционально)
                </label>
                <div className="relative">
                  <input
                    type="number"
                    inputMode="decimal"
                    step="0.1"
                    min="1"
                    value={avgSpeed}
                    onChange={(e) => setAvgSpeed(e.target.value)}
                    placeholder="24.5"
                    className="w-full h-12 px-4 pr-14 rounded-2xl vh-surface-alt outline-none text-base font-semibold tabular-nums"
                    style={{ color: 'var(--vh-text)' }}
                  />
                  <span
                    className="absolute right-4 top-1/2 -translate-y-1/2 text-xs font-medium"
                    style={{ color: 'var(--vh-text-soft)' }}
                  >
                    км/ч
                  </span>
                </div>
              </div>

              <div>
                <label className="text-xs font-medium block mb-2" style={{ color: 'var(--vh-text-muted)' }}>
                  Условия поездки (влияет на смазку цепи)
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {(['dry', 'wet', 'mud'] as WeatherCondition[]).map((cond) => {
                    const active = condition === cond;
                    const Icon = cond === 'dry' ? Sun : cond === 'wet' ? Droplets : CloudRain;
                    const info = CONDITION_LABELS[cond];
                    const tone =
                      cond === 'dry'
                        ? { bg: 'var(--vh-ok-soft)', fg: 'var(--vh-ok)' }
                        : cond === 'wet'
                        ? { bg: 'var(--vh-warn-soft)', fg: 'var(--vh-warn)' }
                        : { bg: 'var(--vh-danger-soft)', fg: 'var(--vh-danger)' };

                    return (
                      <button
                        key={cond}
                        type="button"
                        onClick={() => setCondition(cond)}
                        className="p-3 rounded-2xl border flex flex-col items-center gap-1 transition active:scale-95"
                        style={{
                          backgroundColor: active ? tone.bg : 'var(--vh-surface-alt)',
                          borderColor: active ? tone.fg : 'var(--vh-border)',
                          color: active ? tone.fg : 'var(--vh-text-muted)',
                        }}
                      >
                        <Icon className="w-4.5 h-4.5" />
                        <span className="text-xs font-semibold">{info.short}</span>
                        <span className="text-[11px] opacity-85 tabular-nums font-bold">
                          {info.multText}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="rounded-2xl vh-surface-alt px-3.5 py-2.5 flex items-center justify-between text-xs">
                <span style={{ color: 'var(--vh-text-muted)' }}>
                  Износ {chainLube ? `«${chainLube.name}»` : 'смазки цепи'}
                </span>
                <span className="font-bold tabular-nums" style={{ color: previewColor }}>
                  +{lubeWearPreview.toFixed(1)} км (×{multiplier})
                </span>
              </div>

              {error && (
                <p className="text-xs text-center" style={{ color: 'var(--vh-danger)' }}>
                  {error}
                </p>
              )}

              <button
                type="submit"
                disabled={saving}
                className="w-full h-13 rounded-2xl font-semibold text-sm active:scale-[0.98] transition disabled:opacity-50"
                style={{ backgroundColor: 'var(--vh-accent)', color: 'var(--vh-accent-fg)' }}
              >
                {saving ? 'Сохраняем...' : 'Сохранить поездку'}
              </button>
            </form>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
