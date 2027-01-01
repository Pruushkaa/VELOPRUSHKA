import { useRef, useState } from 'react';
import { motion } from 'framer-motion';
import {
  ArrowLeft,
  ArrowRight,
  Bike as BikeIcon,
  Camera,
  Check,
  CloudSun,
  Map,
  Wrench,
  X,
} from 'lucide-react';
import { db } from '../db';
import { compressPostPhoto } from '../services/imageUtils';
import type { Bike } from '../types';

interface OnboardingModalProps {
  open: boolean;
  canClose?: boolean;
  onComplete: (bikeId?: number) => void;
  onClose?: () => void;
}

interface SetupComponent {
  id: string;
  name: string;
  category: 'drivetrain' | 'brakes' | 'wheels' | 'other';
  maxKm: number;
  isChainLube: boolean;
  enabled: boolean;
}

const DEFAULT_SETUP_COMPONENTS: SetupComponent[] = [
  { id: 'lube', name: 'Смазка цепи', category: 'drivetrain', maxKm: 200, isChainLube: true, enabled: true },
  { id: 'chain', name: 'Замена цепи', category: 'drivetrain', maxKm: 2000, isChainLube: false, enabled: true },
  { id: 'pads', name: 'Тормозные колодки', category: 'brakes', maxKm: 1500, isChainLube: false, enabled: true },
  { id: 'tires', name: 'Покрышки', category: 'wheels', maxKm: 4000, isChainLube: false, enabled: true },
  { id: 'cassette', name: 'Кассета', category: 'drivetrain', maxKm: 6000, isChainLube: false, enabled: true },
];

const GUIDE_ITEMS = [
  {
    icon: CloudSun,
    title: 'Выезд',
    desc: 'Погода, ветер «туда/обратно», подбор одежды и чек-лист перед стартом. Прямо отсюда — кнопка «Начать поездку».',
  },
  {
    icon: BikeIcon,
    title: 'Гараж',
    desc: 'Учёт пробега и износа деталей (смазка учитывает дождь и грязь ×1.5 / ×2), статистика сезона и паспорт байка.',
  },
  {
    icon: Map,
    title: 'Карта',
    desc: 'Построение маршрута A→B с точками объезда, живой радар дождя RainViewer и импорт GPX с очисткой от спуффинга.',
  },
  {
    icon: Wrench,
    title: 'Тулзы',
    desc: 'Калькуляторы давления в шинах, передач и каденса, длины цепи, окружности колеса, герметика, таймер и посадка.',
  },
];

export function OnboardingModal({
  open,
  canClose = false,
  onComplete,
  onClose,
}: OnboardingModalProps) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [step, setStep] = useState<0 | 1 | 2>(0);

  // Step 1: Bike setup
  const [bikeName, setBikeName] = useState('');
  const [bikeType, setBikeType] = useState<Bike['type']>('mtb');
  const [initialKm, setInitialKm] = useState('0');
  const [photoDataUrl, setPhotoDataUrl] = useState<string>('');

  // Step 2: Components setup
  const [comps, setComps] = useState<SetupComponent[]>(DEFAULT_SETUP_COMPONENTS);
  const [saving, setSaving] = useState(false);

  if (!open) return null;

  const handlePhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const compressed = await compressPostPhoto(file, 1280, 0.8);
      setPhotoDataUrl(compressed);
    } catch {
      // ignore invalid image
    }
  };

  const toggleComp = (id: string) => {
    setComps((prev) => prev.map((c) => (c.id === id ? { ...c, enabled: !c.enabled } : c)));
  };

  const updateCompLimit = (id: string, maxKm: number) => {
    setComps((prev) =>
      prev.map((c) => (c.id === id ? { ...c, maxKm: Math.max(50, maxKm || 100) } : c))
    );
  };

  const handleFinish = async () => {
    if (canClose && !bikeName.trim()) {
      onComplete();
      return;
    }

    setSaving(true);
    try {
      const now = new Date().toISOString();
      const odometer = Math.max(0, parseFloat(initialKm.replace(',', '.')) || 0);
      const bikeId = await db.bikes.add({
        name: bikeName.trim() || 'Мой велосипед',
        type: bikeType,
        totalKm: Number(odometer.toFixed(1)),
        photoDataUrl: photoDataUrl || undefined,
        createdAt: now,
      });

      const enabled = comps.filter((c) => c.enabled);
      if (enabled.length > 0) {
        await db.components.bulkAdd(
          enabled.map((c) => ({
            bikeId,
            name: c.name,
            category: c.category,
            usedKm: 0,
            maxKm: c.maxKm,
            isChainLube: c.isChainLube,
            lastServicedAt: now,
            lastServicedOdometer: odometer,
          }))
        );
      }

      await db.settings.update('default', { activeBikeId: bikeId });
      onComplete(bikeId);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[1100] flex flex-col safe-pt safe-pb overflow-y-auto"
      style={{ backgroundColor: 'var(--vh-bg)', color: 'var(--vh-text)' }}
    >
      <div className="w-full max-w-md mx-auto px-4 py-5 flex-1 flex flex-col justify-between gap-5">
        {/* Top Progress & Optional Close */}
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-1.5 flex-1">
            {[0, 1, 2].map((s) => (
              <span
                key={s}
                className="h-1.5 flex-1 rounded-full transition-colors"
                style={{
                  backgroundColor: s <= step ? 'var(--vh-accent)' : 'var(--vh-border)',
                }}
              />
            ))}
          </div>
          {canClose && (
            <button
              onClick={onClose}
              aria-label="Закрыть гайд"
              className="w-8 h-8 rounded-full vh-surface-alt flex items-center justify-center shrink-0"
              style={{ color: 'var(--vh-text-muted)' }}
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Step 0: App Guide */}
        {step === 0 && (
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            className="space-y-4 flex-1"
          >
            <div>
              <h1 className="font-display text-3xl font-black tracking-tight leading-tight">
                VELO<span style={{ color: 'var(--vh-accent)' }}>PRUSHKA</span>
              </h1>
              <p className="text-sm mt-1.5 leading-relaxed" style={{ color: 'var(--vh-text-muted)' }}>
                Личный велопомощник: всё хранится прямо на телефоне и работает даже без интернета.
              </p>
            </div>

            <div className="space-y-2.5">
              {GUIDE_ITEMS.map((item) => {
                const Icon = item.icon;
                return (
                  <div key={item.title} className="vh-card p-3.5 flex items-start gap-3">
                    <div
                      className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
                      style={{ backgroundColor: 'var(--vh-accent-soft)', color: 'var(--vh-accent)' }}
                    >
                      <Icon className="w-5 h-5" />
                    </div>
                    <div>
                      <p className="text-sm font-extrabold" style={{ color: 'var(--vh-text)' }}>
                        {item.title}
                      </p>
                      <p className="text-xs leading-relaxed mt-0.5" style={{ color: 'var(--vh-text-muted)' }}>
                        {item.desc}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          </motion.div>
        )}

        {/* Step 1: Add Your Bike */}
        {step === 1 && (
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            className="space-y-4 flex-1"
          >
            <div>
              <h2 className="font-display text-2xl font-black tracking-tight">
                Добавьте свой велосипед
              </h2>
              <p className="text-xs mt-1" style={{ color: 'var(--vh-text-muted)' }}>
                Все детали и пробег можно будет изменить в любой момент в «Гараже».
              </p>
            </div>

            <div className="vh-card p-4 space-y-4">
              {/* Optional photo */}
              <input ref={fileRef} type="file" accept="image/*" onChange={handlePhoto} className="hidden" />
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="w-full h-36 rounded-2xl border border-dashed overflow-hidden flex flex-col items-center justify-center gap-2 transition"
                style={{
                  borderColor: 'var(--vh-border)',
                  backgroundColor: 'var(--vh-surface-alt)',
                  color: 'var(--vh-text-muted)',
                }}
              >
                {photoDataUrl ? (
                  <img src={photoDataUrl} alt="Ваш велосипед" className="w-full h-full object-cover" />
                ) : (
                  <>
                    <Camera className="w-6 h-6" style={{ color: 'var(--vh-accent)' }} />
                    <span className="text-xs font-bold">Добавить фото (по желанию)</span>
                  </>
                )}
              </button>

              <div>
                <label className="text-xs font-semibold block mb-1.5" style={{ color: 'var(--vh-text-muted)' }}>
                  Название модели
                </label>
                <input
                  value={bikeName}
                  onChange={(e) => setBikeName(e.target.value)}
                  placeholder="Например: Giant Talon 27.5"
                  className="w-full h-11 px-3.5 rounded-xl vh-surface-alt outline-none text-sm font-semibold"
                  style={{ color: 'var(--vh-text)' }}
                />
              </div>

              <div>
                <label className="text-xs font-semibold block mb-1.5" style={{ color: 'var(--vh-text-muted)' }}>
                  Тип велосипеда
                </label>
                <div className="grid grid-cols-4 gap-1.5">
                  {(
                    [
                      { id: 'mtb', label: 'МТБ' },
                      { id: 'gravel', label: 'Грэвел' },
                      { id: 'road', label: 'Шоссе' },
                      { id: 'city', label: 'Город' },
                    ] as const
                  ).map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setBikeType(t.id)}
                      className="h-9 rounded-xl text-xs font-bold border transition"
                      style={{
                        backgroundColor: bikeType === t.id ? 'var(--vh-accent)' : 'var(--vh-surface-alt)',
                        borderColor: bikeType === t.id ? 'var(--vh-accent)' : 'var(--vh-border)',
                        color: bikeType === t.id ? 'var(--vh-accent-fg)' : 'var(--vh-text-muted)',
                      }}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="text-xs font-semibold block mb-1.5" style={{ color: 'var(--vh-text-muted)' }}>
                  Начальный пробег (км)
                </label>
                <input
                  type="number"
                  inputMode="decimal"
                  min="0"
                  value={initialKm}
                  onChange={(e) => setInitialKm(e.target.value)}
                  placeholder="0"
                  className="w-full h-11 px-3.5 rounded-xl vh-surface-alt outline-none text-sm font-bold tabular-nums"
                  style={{ color: 'var(--vh-text)' }}
                />
                <p className="text-[10px] mt-1" style={{ color: 'var(--vh-text-soft)' }}>
                  Если уже катались на нём — укажите примерный общий пробег.
                </p>
              </div>
            </div>
          </motion.div>
        )}

        {/* Step 2: Pick Components & Limits */}
        {step === 2 && (
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            className="space-y-4 flex-1"
          >
            <div>
              <h2 className="font-display text-2xl font-black tracking-tight">
                Комплектующие и ресурс
              </h2>
              <p className="text-xs mt-1" style={{ color: 'var(--vh-text-muted)' }}>
                Отметьте, за чем следить. Приложение будет предупреждать о ТО.
              </p>
            </div>

            <div className="space-y-2">
              {comps.map((c) => (
                <div
                  key={c.id}
                  className="vh-card p-3 flex items-center justify-between gap-3"
                  style={{ opacity: c.enabled ? 1 : 0.55 }}
                >
                  <button
                    type="button"
                    onClick={() => toggleComp(c.id)}
                    className="flex items-center gap-2.5 text-left min-w-0 flex-1"
                  >
                    <span
                      className="w-5 h-5 rounded-md border flex items-center justify-center shrink-0"
                      style={{
                        backgroundColor: c.enabled ? 'var(--vh-accent)' : 'transparent',
                        borderColor: c.enabled ? 'var(--vh-accent)' : 'var(--vh-text-soft)',
                        color: 'var(--vh-accent-fg)',
                      }}
                    >
                      {c.enabled && <Check className="w-3.5 h-3.5" strokeWidth={3} />}
                    </span>
                    <div className="min-w-0">
                      <p className="text-xs font-bold truncate" style={{ color: 'var(--vh-text)' }}>
                        {c.name}
                      </p>
                      {c.isChainLube && (
                        <p className="text-[10px]" style={{ color: 'var(--vh-accent)' }}>
                          Учитывает дождь/грязь
                        </p>
                      )}
                    </div>
                  </button>

                  <div className="flex items-center gap-1 shrink-0">
                    <input
                      type="number"
                      inputMode="numeric"
                      min="50"
                      disabled={!c.enabled}
                      value={c.maxKm}
                      onChange={(e) => updateCompLimit(c.id, parseInt(e.target.value, 10))}
                      className="w-18 h-8 px-2 rounded-lg vh-surface-alt outline-none text-xs font-bold text-right tabular-nums"
                      style={{ color: 'var(--vh-text)' }}
                    />
                    <span className="text-[10px] font-semibold" style={{ color: 'var(--vh-text-muted)' }}>
                      км
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </motion.div>
        )}

        {/* Navigation Buttons */}
        <div className="flex items-center gap-2 pt-2">
          {step > 0 && (
            <button
              type="button"
              onClick={() => setStep((s) => (s - 1) as 0 | 1 | 2)}
              className="h-12 px-4 rounded-2xl vh-card text-xs font-bold flex items-center gap-1.5"
              style={{ color: 'var(--vh-text)' }}
            >
              <ArrowLeft className="w-4 h-4" />
              Назад
            </button>
          )}

          {step < 2 ? (
            <button
              type="button"
              onClick={() => {
                if (canClose && step === 0) {
                  onClose?.();
                  return;
                }
                setStep((s) => (s + 1) as 0 | 1 | 2);
              }}
              className="flex-1 h-12 rounded-2xl text-sm font-extrabold flex items-center justify-center gap-2 active:scale-[0.98] transition"
              style={{ backgroundColor: 'var(--vh-accent)', color: 'var(--vh-accent-fg)' }}
            >
              {canClose && step === 0 ? 'Понятно' : 'Далее'}
              {!(canClose && step === 0) && <ArrowRight className="w-4 h-4" />}
            </button>
          ) : (
            <button
              type="button"
              disabled={saving}
              onClick={handleFinish}
              className="flex-1 h-12 rounded-2xl text-sm font-extrabold flex items-center justify-center gap-2 active:scale-[0.98] transition disabled:opacity-50"
              style={{ backgroundColor: 'var(--vh-accent)', color: 'var(--vh-accent-fg)' }}
            >
              {saving ? 'Создаём...' : 'Начать пользоваться'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
