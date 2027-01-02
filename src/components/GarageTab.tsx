import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  BarChart3,
  Camera,
  CheckCircle2,
  Droplets,
  History,
  IdCard,
  Pencil,
  Plus,
  Route,
  ScanLine,
  Share2,
  Trash2,
  Wrench,
  X,
} from 'lucide-react';
import {
  CONDITION_LABELS,
  db,
  DEFAULT_COMPONENTS,
  deleteRideTransaction,
  serviceComponent,
} from '../db';
import { compressPostPhoto } from '../services/imageUtils';
import { THEMES } from '../themes';
import type {
  Bike,
  ComponentItem,
  DesignTheme,
  DiagnosticRecord,
  Ride,
  ServiceLog,
} from '../types';
import { PhotoDiagnostics } from './PhotoDiagnostics';
import { RideDetailModal } from './RideDetailModal';
import { SeasonStats } from './SeasonStats';

interface GarageTabProps {
  bikes: Bike[];
  bike?: Bike;
  components: ComponentItem[];
  rides: Ride[];
  serviceLogs: ServiceLog[];
  diagnostics: DiagnosticRecord[];
  theme: DesignTheme;
  privacyTrimMeters?: number;
  onSelectBike: (bikeId: number) => void;
}

function getWearStyle(ratio: number) {
  if (ratio >= 0.85) {
    return {
      bar: 'var(--vh-danger)',
      text: 'var(--vh-danger)',
      bg: 'var(--vh-danger-soft)',
      label: ratio >= 1 ? 'Требует ТО!' : 'Пора обслужить',
    };
  }
  if (ratio >= 0.6) {
    return {
      bar: 'var(--vh-warn)',
      text: 'var(--vh-warn)',
      bg: 'var(--vh-warn-soft)',
      label: 'Скоро ТО',
    };
  }
  return {
    bar: 'var(--vh-ok)',
    text: 'var(--vh-ok)',
    bg: 'var(--vh-ok-soft)',
    label: 'Норма',
  };
}

const GARAGE_SUBTAB_STORAGE_KEY = 'veloprushka_garage_subtab_v1';
type GarageSubTab = 'components' | 'stats' | 'diagnostics' | 'rides' | 'history';
const VALID_GARAGE_SUBTABS: GarageSubTab[] = [
  'components',
  'stats',
  'diagnostics',
  'rides',
  'history',
];

function loadSavedGarageSubTab(): GarageSubTab {
  try {
    const raw = localStorage.getItem(GARAGE_SUBTAB_STORAGE_KEY);
    if (raw && VALID_GARAGE_SUBTABS.includes(raw as GarageSubTab)) {
      return raw as GarageSubTab;
    }
  } catch {
    // ignore
  }
  return 'components';
}

export function GarageTab({
  bikes,
  bike,
  components,
  rides,
  serviceLogs,
  diagnostics,
  theme,
  privacyTrimMeters = 0,
  onSelectBike,
}: GarageTabProps) {
  const cfg = THEMES[theme];
  const photoInputRef = useRef<HTMLInputElement>(null);
  const [subTab, setSubTab] = useState<GarageSubTab>(() => loadSavedGarageSubTab());

  useEffect(() => {
    try {
      localStorage.setItem(GARAGE_SUBTAB_STORAGE_KEY, subTab);
    } catch {
      // ignore
    }
  }, [subTab]);
  const [selectedRide, setSelectedRide] = useState<Ride | null>(null);
  const [visibleRidesCount, setVisibleRidesCount] = useState(12);
  const [visibleHistoryCount, setVisibleHistoryCount] = useState(12);
  const [showSpecs, setShowSpecs] = useState(false);
  const [showPassport, setShowPassport] = useState(false);
  const [newBikeOpen, setNewBikeOpen] = useState(false);
  const [newBikeName, setNewBikeName] = useState('');

  // Passport fields
  const [serial, setSerial] = useState(bike?.passport?.serialNumber ?? '');
  const [chainSpec, setChainSpec] = useState(bike?.passport?.chainSpec ?? '8-скоростная (1/2×3/32")');
  const [padsSpec, setPadsSpec] = useState(bike?.passport?.padsSpec ?? 'Shimano B01S / B05S');
  const [tubeSpec, setTubeSpec] = useState(bike?.passport?.tubeSpec ?? '27.5" × 1.9–2.3" (Presta/Schrader)');
  const [shopContact, setShopContact] = useState(bike?.passport?.shopContact ?? '');
  const [passportSaved, setPassportSaved] = useState(false);

  // Sync passport form fields when switching between bikes
  useEffect(() => {
    setSerial(bike?.passport?.serialNumber ?? '');
    setChainSpec(bike?.passport?.chainSpec ?? '');
    setPadsSpec(bike?.passport?.padsSpec ?? '');
    setTubeSpec(bike?.passport?.tubeSpec ?? '');
    setShopContact(bike?.passport?.shopContact ?? '');
  }, [bike?.id, bike?.passport?.serialNumber, bike?.passport?.chainSpec, bike?.passport?.padsSpec, bike?.passport?.tubeSpec, bike?.passport?.shopContact]);

  const handleSavePassport = async () => {
    if (!bike?.id) return;
    await db.bikes.update(bike.id, {
      passport: {
        serialNumber: serial.trim(),
        chainSpec: chainSpec.trim(),
        padsSpec: padsSpec.trim(),
        tubeSpec: tubeSpec.trim(),
        shopContact: shopContact.trim(),
      },
    });
    setPassportSaved(true);
    setTimeout(() => setPassportSaved(false), 1800);
  };

  const handleAddNewBike = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = newBikeName.trim();
    if (!name) return;
    const now = new Date().toISOString();
    const id = await db.bikes.add({
      name,
      type: 'gravel',
      totalKm: 0,
      createdAt: now,
    });
    await db.components.bulkAdd(
      DEFAULT_COMPONENTS.map((item) => ({
        ...item,
        bikeId: id,
        lastServicedAt: now,
        lastServicedOdometer: 0,
      }))
    );
    onSelectBike(id);
    setNewBikeName('');
    setNewBikeOpen(false);
  };

  const [editBikeOpen, setEditBikeOpen] = useState(false);
  const [bikeName, setBikeName] = useState('');
  const [bikeKm, setBikeKm] = useState('');

  const [compModalOpen, setCompModalOpen] = useState(false);
  const [editingComp, setEditingComp] = useState<ComponentItem | null>(null);
  const [compName, setCompName] = useState('');
  const [compMaxKm, setCompMaxKm] = useState('1000');
  const [compUsedKm, setCompUsedKm] = useState('0');
  const [compIsLube, setCompIsLube] = useState(false);

  const openEditBike = () => {
    if (!bike) return;
    setBikeName(bike.name);
    setBikeKm(String(bike.totalKm));
    setEditBikeOpen(true);
  };

  const handleSaveBike = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bike?.id) return;
    const km = parseFloat(bikeKm.replace(',', '.'));
    await db.bikes.update(bike.id, {
      name: bikeName.trim() || bike.name,
      totalKm: Number.isFinite(km) && km >= 0 ? Number(km.toFixed(2)) : bike.totalKm,
    });
    setEditBikeOpen(false);
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !bike?.id) return;
    try {
      const compressed = await compressPostPhoto(file, 1280, 0.8);
      await db.bikes.update(bike.id, { photoDataUrl: compressed });
    } catch {
      // Fallback ignored if invalid image
    }
  };

  const openAddComp = () => {
    setEditingComp(null);
    setCompName('');
    setCompMaxKm('1000');
    setCompUsedKm('0');
    setCompIsLube(false);
    setCompModalOpen(true);
  };

  const openEditComp = (comp: ComponentItem) => {
    setEditingComp(comp);
    setCompName(comp.name);
    setCompMaxKm(String(comp.maxKm));
    setCompUsedKm(String(Math.round(comp.usedKm)));
    setCompIsLube(comp.isChainLube);
    setCompModalOpen(true);
  };

  const handleSaveComp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bike?.id) return;
    const maxKm = Math.max(10, parseFloat(compMaxKm.replace(',', '.')) || 1000);
    const usedKm = Math.max(0, parseFloat(compUsedKm.replace(',', '.')) || 0);
    const name = compName.trim();
    if (!name) return;

    if (editingComp?.id) {
      await db.components.update(editingComp.id, {
        name,
        maxKm,
        usedKm,
        isChainLube: compIsLube,
      });
    } else {
      await db.components.add({
        bikeId: bike.id,
        name,
        category: compIsLube ? 'drivetrain' : 'other',
        maxKm,
        usedKm,
        isChainLube: compIsLube,
        lastServicedAt: new Date().toISOString(),
        lastServicedOdometer: bike.totalKm,
      });
    }
    setCompModalOpen(false);
  };

  const handleDeleteComp = async (id?: number) => {
    if (!id) return;
    await db.components.delete(id);
    setCompModalOpen(false);
  };

  const handleService = async (comp: ComponentItem) => {
    if (!comp.id) return;
    await serviceComponent(comp.id);
  };

  const warningCount = components.filter((c) => c.usedKm / Math.max(1, c.maxKm) >= 0.85).length;

  return (
    <div className="space-y-4">
      {/* Multi-Bike Switcher */}
      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
        {bikes.map((b) => {
          const active = b.id === bike?.id;
          return (
            <button
              key={b.id}
              onClick={() => b.id && onSelectBike(b.id)}
              className="px-3 py-1.5 rounded-full text-xs font-bold shrink-0 border transition"
              style={{
                backgroundColor: active ? 'var(--vh-accent)' : 'var(--vh-surface)',
                borderColor: active ? 'var(--vh-accent)' : 'var(--vh-border)',
                color: active ? 'var(--vh-accent-fg)' : 'var(--vh-text-muted)',
              }}
            >
              {b.name}
            </button>
          );
        })}
        <button
          onClick={() => setNewBikeOpen(true)}
          className="px-2.5 py-1.5 rounded-full text-xs font-bold shrink-0 border border-dashed flex items-center gap-1"
          style={{ borderColor: 'var(--vh-border)', color: 'var(--vh-text-muted)' }}
        >
          <Plus className="w-3.5 h-3.5" />
          Байк
        </button>
      </div>

      {/* Editorial Bike Lookbook Card */}
      {bike && (
        <div className="vh-card overflow-hidden">
          <div className="relative h-48 overflow-hidden">
            <img
              src={bike.photoDataUrl || cfg.bikeImage}
              alt={bike.name}
              className="w-full h-full object-cover transition-all duration-500"
              style={bike.photoDataUrl ? undefined : { filter: cfg.bikeImageFilter }}
              decoding="async"
            />
            <div
              className="absolute inset-0"
              style={{
                background:
                  'linear-gradient(180deg, rgba(16,14,12,0.06) 0%, rgba(16,14,12,0.58) 100%)',
              }}
            />

            <input
              ref={photoInputRef}
              type="file"
              accept="image/*"
              onChange={handlePhotoUpload}
              className="hidden"
            />
            <div className="absolute top-3 right-3 flex items-center gap-1.5">
              <button
                onClick={() => photoInputRef.current?.click()}
                aria-label="Загрузить фото велосипеда"
                className="w-8 h-8 rounded-full bg-black/35 backdrop-blur-md border border-white/25 flex items-center justify-center text-white hover:bg-black/50 transition"
              >
                <Camera className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={openEditBike}
                aria-label="Редактировать велосипед"
                className="w-8 h-8 rounded-full bg-black/35 backdrop-blur-md border border-white/25 flex items-center justify-center text-white hover:bg-black/50 transition"
              >
                <Pencil className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="absolute bottom-3 left-4 right-4 flex items-end justify-between text-white">
              <div>
                <p className="text-[10px] uppercase tracking-[0.14em] text-white/80 font-medium">
                  {cfg.name} Lookbook
                </p>
                <h2 className="font-display text-2xl font-extrabold leading-tight">
                  {bike.name}
                </h2>
              </div>
              <div className="text-right">
                <p className="font-display text-3xl font-black tabular-nums leading-none">
                  {bike.totalKm.toLocaleString('ru-RU', { maximumFractionDigits: 1 })}
                </p>
                <p className="text-[10px] uppercase tracking-wider text-white/80 mt-0.5">
                  км пробег
                </p>
              </div>
            </div>
          </div>

          <div
            className="px-4 py-3 flex items-center justify-between text-xs border-t"
            style={{ color: 'var(--vh-text-muted)', borderColor: 'var(--vh-border)' }}
          >
            <div className="flex items-center gap-3">
              <button
                onClick={openEditBike}
                className="font-bold underline underline-offset-4 transition"
                style={{ color: 'var(--vh-text)' }}
              >
                Пробег
              </button>
              <button
                onClick={() => {
                  setShowSpecs((s) => !s);
                  setShowPassport(false);
                }}
                className="font-bold underline underline-offset-4 transition"
                style={{ color: 'var(--vh-accent)' }}
              >
                {showSpecs ? 'Скрыть' : 'Хар-ки'}
              </button>
              <button
                onClick={() => {
                  setShowPassport((p) => !p);
                  setShowSpecs(false);
                }}
                className="font-bold flex items-center gap-1 transition"
                style={{ color: showPassport ? 'var(--vh-ok)' : 'var(--vh-text-muted)' }}
              >
                <IdCard className="w-3.5 h-3.5" />
                Паспорт
              </button>
            </div>
            <span
              className="font-semibold px-2.5 py-0.5 rounded-full text-[11px]"
              style={{
                backgroundColor: warningCount > 0 ? 'var(--vh-danger-soft)' : 'var(--vh-ok-soft)',
                color: warningCount > 0 ? 'var(--vh-danger)' : 'var(--vh-ok)',
              }}
            >
              {warningCount > 0 ? `ТО: ${warningCount}` : `${rides.length} заезд.`}
            </span>
          </div>

          {showPassport && (
            <div
              className="px-4 pb-4 pt-3 space-y-2.5 border-t"
              style={{ borderColor: 'var(--vh-border)' }}
            >
              <p className="text-[10px] font-bold uppercase tracking-wider" style={{ color: 'var(--vh-text-muted)' }}>
                Паспорт велосипеда (серийник, расходники, мастерская)
              </p>
              <input
                value={serial}
                onChange={(e) => setSerial(e.target.value)}
                placeholder="Серийный номер рамы"
                className="w-full h-9 px-3 rounded-xl vh-surface-alt outline-none text-xs font-medium"
                style={{ color: 'var(--vh-text)' }}
              />
              <input
                value={chainSpec}
                onChange={(e) => setChainSpec(e.target.value)}
                placeholder="Тип цепи"
                className="w-full h-9 px-3 rounded-xl vh-surface-alt outline-none text-xs font-medium"
                style={{ color: 'var(--vh-text)' }}
              />
              <input
                value={padsSpec}
                onChange={(e) => setPadsSpec(e.target.value)}
                placeholder="Модель колодок"
                className="w-full h-9 px-3 rounded-xl vh-surface-alt outline-none text-xs font-medium"
                style={{ color: 'var(--vh-text)' }}
              />
              <input
                value={tubeSpec}
                onChange={(e) => setTubeSpec(e.target.value)}
                placeholder="Размер камеры"
                className="w-full h-9 px-3 rounded-xl vh-surface-alt outline-none text-xs font-medium"
                style={{ color: 'var(--vh-text)' }}
              />
              <input
                value={shopContact}
                onChange={(e) => setShopContact(e.target.value)}
                placeholder="Контакт веломастерской"
                className="w-full h-9 px-3 rounded-xl vh-surface-alt outline-none text-xs font-medium"
                style={{ color: 'var(--vh-text)' }}
              />
              <button
                onClick={handleSavePassport}
                className="w-full h-9 rounded-xl text-xs font-bold"
                style={{ backgroundColor: 'var(--vh-ok)', color: '#FFFFFF' }}
              >
                {passportSaved ? 'Паспорт сохранён!' : 'Сохранить паспорт'}
              </button>
            </div>
          )}

          {showSpecs && bike.specs && bike.specs.length > 0 && (
            <div
              className="px-4 pb-4 pt-2 grid grid-cols-2 gap-2 border-t"
              style={{ borderColor: 'var(--vh-border)' }}
            >
              {bike.specs.map((spec) => (
                <div key={spec.label} className="vh-surface-alt rounded-xl p-2.5">
                  <p className="text-[9px] font-bold uppercase tracking-wider" style={{ color: 'var(--vh-text-soft)' }}>
                    {spec.label}
                  </p>
                  <p className="text-[11px] font-bold mt-0.5 leading-snug" style={{ color: 'var(--vh-text)' }}>
                    {spec.value}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Segmented Sub-tabs */}
      <div className="grid grid-cols-5 gap-1 vh-surface-alt p-1 rounded-2xl">
        {(
          [
            { id: 'components', label: 'Детали', icon: Wrench },
            { id: 'stats', label: 'Стат', icon: BarChart3 },
            { id: 'diagnostics', label: 'Осмотр', icon: ScanLine },
            { id: 'rides', label: 'Заезды', icon: Route },
            { id: 'history', label: 'ТО', icon: History },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = subTab === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => setSubTab(tab.id)}
              className="h-9 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition"
              style={{
                backgroundColor: active ? 'var(--vh-surface)' : 'transparent',
                color: active ? 'var(--vh-accent)' : 'var(--vh-text-muted)',
                border: active ? '1px solid var(--vh-border)' : '1px solid transparent',
              }}
            >
              <Icon className="w-3.5 h-3.5" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Components List */}
      {subTab === 'components' && (
        <div className="space-y-3">
          {components.map((comp) => {
            const ratio = comp.maxKm > 0 ? comp.usedKm / comp.maxKm : 0;
            const pct = Math.min(100, Math.round(ratio * 100));
            const remaining = Math.max(0, comp.maxKm - comp.usedKm);
            const style = getWearStyle(ratio);

            return (
              <div key={comp.id} className="vh-card p-4 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <h3 className="text-sm font-bold truncate" style={{ color: 'var(--vh-text)' }}>
                        {comp.name}
                      </h3>
                      {comp.isChainLube && (
                        <span
                          title="Учитывает коэффициент погоды (×1 / ×1.5 / ×2)"
                          className="inline-flex items-center gap-0.5 text-[10px] font-semibold px-1.5 py-0.5 rounded-full shrink-0"
                          style={{
                            backgroundColor: 'var(--vh-accent-soft)',
                            color: 'var(--vh-accent)',
                          }}
                        >
                          <Droplets className="w-2.5 h-2.5" />
                          погода
                        </span>
                      )}
                    </div>
                    <p
                      className="text-[11px] tabular-nums mt-0.5"
                      style={{ color: 'var(--vh-text-muted)' }}
                    >
                      Износ:{' '}
                      <span className="font-semibold" style={{ color: 'var(--vh-text)' }}>
                        {Math.round(comp.usedKm)}
                      </span>{' '}
                      / {comp.maxKm} км · осталось{' '}
                      <span className="font-semibold" style={{ color: style.text }}>
                        {Math.round(remaining)} км
                      </span>
                    </p>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <span
                      className="text-[11px] font-bold tabular-nums px-2 py-0.5 rounded-full"
                      style={{ backgroundColor: style.bg, color: style.text }}
                    >
                      {pct}%
                    </span>
                    <button
                      onClick={() => openEditComp(comp)}
                      aria-label="Редактировать деталь"
                      className="w-7 h-7 rounded-lg vh-surface-alt flex items-center justify-center"
                      style={{ color: 'var(--vh-text-muted)' }}
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div
                  className="h-2 rounded-full overflow-hidden"
                  style={{ backgroundColor: 'var(--vh-surface-alt)' }}
                >
                  <motion.div
                    initial={false}
                    animate={{ width: `${pct}%` }}
                    transition={{ type: 'spring', stiffness: 180, damping: 24 }}
                    className="h-full rounded-full"
                    style={{ backgroundColor: style.bar }}
                  />
                </div>

                <div className="flex items-center justify-between pt-0.5">
                  <span className="text-[11px]" style={{ color: 'var(--vh-text-soft)' }}>
                    {comp.lastServicedAt
                      ? `ТО: ${new Date(comp.lastServicedAt).toLocaleDateString('ru-RU')} (${Math.round(
                          comp.lastServicedOdometer ?? 0
                        )} км)`
                      : style.label}
                  </span>
                  <button
                    onClick={() => handleService(comp)}
                    className="px-3 py-1.5 rounded-full vh-surface-alt text-xs font-semibold flex items-center gap-1.5 active:scale-95 transition"
                    style={{ color: 'var(--vh-text)' }}
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" style={{ color: 'var(--vh-ok)' }} />
                    Обслужить / Сбросить
                  </button>
                </div>
              </div>
            );
          })}

          <button
            onClick={openAddComp}
            className="w-full h-12 rounded-2xl border border-dashed text-xs font-semibold flex items-center justify-center gap-2 transition"
            style={{
              borderColor: 'var(--vh-border)',
              color: 'var(--vh-text-muted)',
            }}
          >
            <Plus className="w-4 h-4" />
            Добавить деталь
          </button>
        </div>
      )}

      {/* Season Stats & Activity Heatmap */}
      {subTab === 'stats' && (
        <SeasonStats rides={rides} bike={bike} />
      )}

      {/* Photo Wear Diagnostics */}
      {subTab === 'diagnostics' && (
        <PhotoDiagnostics bike={bike} records={diagnostics} />
      )}

      {/* Rides Log */}
      {subTab === 'rides' && (
        <div className="space-y-2.5">
          {rides.length === 0 ? (
            <div className="vh-card p-6 text-center">
              <Route className="w-7 h-7 mx-auto mb-2 opacity-40" style={{ color: 'var(--vh-text-muted)' }} />
              <p className="text-sm font-semibold" style={{ color: 'var(--vh-text)' }}>
                Поездок пока нет
              </p>
              <p className="text-xs mt-1" style={{ color: 'var(--vh-text-muted)' }}>
                Нажмите «+» внизу экрана, чтобы записать первую поездку.
              </p>
            </div>
          ) : (
            rides.slice(0, visibleRidesCount).map((ride) => {
              const condInfo = CONDITION_LABELS[ride.condition];
              const badgeColor =
                ride.condition === 'dry'
                  ? { bg: 'var(--vh-ok-soft)', fg: 'var(--vh-ok)' }
                  : ride.condition === 'wet'
                  ? { bg: 'var(--vh-warn-soft)', fg: 'var(--vh-warn)' }
                  : { bg: 'var(--vh-danger-soft)', fg: 'var(--vh-danger)' };

              return (
                <div
                  key={ride.id}
                  onClick={() => setSelectedRide(ride)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') setSelectedRide(ride);
                  }}
                  className="vh-card p-3.5 flex items-center justify-between gap-3 cursor-pointer active:scale-[0.99] transition"
                >
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span
                        className="font-display text-xl font-semibold tabular-nums"
                        style={{ color: 'var(--vh-text)' }}
                      >
                        {ride.distanceKm.toFixed(1)} км
                      </span>
                      {ride.avgSpeedKmh && (
                        <span
                          className="text-xs tabular-nums"
                          style={{ color: 'var(--vh-text-muted)' }}
                        >
                          · {ride.avgSpeedKmh.toFixed(1)} км/ч
                        </span>
                      )}
                      {ride.elevationGainM !== undefined && ride.elevationGainM > 0 && (
                        <span
                          className="text-[11px] font-semibold tabular-nums"
                          style={{ color: 'var(--vh-ok)' }}
                        >
                          · +{Math.round(ride.elevationGainM)} м
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2 mt-1 text-[11px]" style={{ color: 'var(--vh-text-soft)' }}>
                      <span className="tabular-nums">
                        {new Date(ride.date).toLocaleDateString('ru-RU', {
                          day: '2-digit',
                          month: 'short',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                      <span
                        className="px-2 py-0.5 rounded-full font-bold tabular-nums"
                        style={{ backgroundColor: badgeColor.bg, color: badgeColor.fg }}
                      >
                        {condInfo.short} {condInfo.multText}
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedRide(ride);
                      }}
                      aria-label="Открыть карточку и сплиты заезда"
                      className="w-8 h-8 rounded-full vh-surface-alt flex items-center justify-center"
                      style={{ color: 'var(--vh-accent)' }}
                    >
                      <Share2 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        if (ride.id) void deleteRideTransaction(ride.id);
                      }}
                      aria-label="Удалить поездку"
                      className="w-8 h-8 rounded-full vh-surface-alt flex items-center justify-center"
                      style={{ color: 'var(--vh-text-soft)' }}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })
          )}
          {rides.length > visibleRidesCount && (
            <button
              type="button"
              onClick={() => setVisibleRidesCount((n) => n + 12)}
              className="w-full h-11 rounded-2xl vh-surface-alt text-xs font-semibold transition"
              style={{ color: 'var(--vh-text-muted)' }}
            >
              Показать ещё ({rides.length - visibleRidesCount})
            </button>
          )}
        </div>
      )}

      {/* Service History */}
      {subTab === 'history' && (
        <div className="space-y-2.5">
          {serviceLogs.length === 0 ? (
            <div className="vh-card p-6 text-center">
              <History className="w-7 h-7 mx-auto mb-2 opacity-40" style={{ color: 'var(--vh-text-muted)' }} />
              <p className="text-sm font-semibold" style={{ color: 'var(--vh-text)' }}>
                История ТО пуста
              </p>
              <p className="text-xs mt-1" style={{ color: 'var(--vh-text-muted)' }}>
                Нажмите «Обслужить / Сбросить» на любой детали, чтобы записать обслуживание.
              </p>
            </div>
          ) : (
            serviceLogs.slice(0, visibleHistoryCount).map((log) => (
              <div key={log.id} className="vh-card p-3.5 flex items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-bold" style={{ color: 'var(--vh-text)' }}>
                    {log.componentName}
                  </p>
                  <p className="text-[11px] mt-0.5" style={{ color: 'var(--vh-text-muted)' }}>
                    {log.note || 'Обслуживание'}
                  </p>
                </div>
                <div className="text-right shrink-0">
                  <p className="text-xs font-bold tabular-nums" style={{ color: 'var(--vh-ok)' }}>
                    {Math.round(log.odometerKm).toLocaleString('ru-RU')} км
                  </p>
                  <p className="text-[11px] tabular-nums mt-0.5" style={{ color: 'var(--vh-text-soft)' }}>
                    {new Date(log.date).toLocaleDateString('ru-RU')}
                  </p>
                </div>
              </div>
            ))
          )}
          {serviceLogs.length > visibleHistoryCount && (
            <button
              type="button"
              onClick={() => setVisibleHistoryCount((n) => n + 12)}
              className="w-full h-11 rounded-2xl vh-surface-alt text-xs font-semibold transition"
              style={{ color: 'var(--vh-text-muted)' }}
            >
              Показать ещё ({serviceLogs.length - visibleHistoryCount})
            </button>
          )}
        </div>
      )}

      {/* Ride Analytics, Splits & Share Card Modal */}
      <RideDetailModal
        open={Boolean(selectedRide)}
        ride={selectedRide}
        bike={bike}
        theme={theme}
        privacyTrimMeters={privacyTrimMeters}
        onClose={() => setSelectedRide(null)}
        onDelete={(id) => {
          void deleteRideTransaction(id);
        }}
      />

      {/* Add New Bike Modal */}
      <AnimatePresence>
        {newBikeOpen && (
          <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setNewBikeOpen(false)}
              className="absolute inset-0 bg-black/50 backdrop-blur-sm"
            />
            <motion.form
              initial={{ y: '100%' }}
              animate={{ y: 0 }}
              exit={{ y: '100%' }}
              onSubmit={handleAddNewBike}
              className="relative w-full max-w-md rounded-t-3xl sm:rounded-3xl p-5 safe-pb space-y-4"
              style={{ backgroundColor: 'var(--vh-surface)', border: '1px solid var(--vh-border)' }}
            >
              <div className="flex items-center justify-between">
                <h3 className="font-display text-xl font-extrabold" style={{ color: 'var(--vh-text)' }}>
                  Новый велосипед
                </h3>
                <button
                  type="button"
                  onClick={() => setNewBikeOpen(false)}
                  className="w-8 h-8 rounded-full vh-surface-alt flex items-center justify-center"
                  style={{ color: 'var(--vh-text-muted)' }}
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <input
                required
                autoFocus
                value={newBikeName}
                onChange={(e) => setNewBikeName(e.target.value)}
                placeholder="Например: Грэвел / Вилсет для асфальта"
                className="w-full h-11 px-3.5 rounded-2xl vh-surface-alt outline-none text-sm"
                style={{ color: 'var(--vh-text)' }}
              />
              <button
                type="submit"
                className="w-full h-12 rounded-2xl font-bold text-sm"
                style={{ backgroundColor: 'var(--vh-accent)', color: 'var(--vh-accent-fg)' }}
              >
                Добавить в Гараж
              </button>
            </motion.form>
          </div>
        )}
      </AnimatePresence>

      {/* Edit Bike Modal */}
      <AnimatePresence>
        {editBikeOpen && (
          <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setEditBikeOpen(false)}
              className="absolute inset-0 bg-black/50 backdrop-blur-sm"
            />
            <motion.form
              initial={{ y: '100%' }}
              animate={{ y: 0 }}
              exit={{ y: '100%' }}
              onSubmit={handleSaveBike}
              className="relative w-full max-w-md rounded-t-3xl sm:rounded-3xl p-5 safe-pb space-y-4"
              style={{ backgroundColor: 'var(--vh-surface)', border: '1px solid var(--vh-border)' }}
            >
              <div className="flex items-center justify-between">
                <h3 className="font-display text-xl font-semibold" style={{ color: 'var(--vh-text)' }}>
                  Профиль велосипеда
                </h3>
                <button
                  type="button"
                  onClick={() => setEditBikeOpen(false)}
                  className="w-8 h-8 rounded-full vh-surface-alt flex items-center justify-center"
                  style={{ color: 'var(--vh-text-muted)' }}
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div>
                <label className="text-xs block mb-1.5" style={{ color: 'var(--vh-text-muted)' }}>
                  Название
                </label>
                <input
                  value={bikeName}
                  onChange={(e) => setBikeName(e.target.value)}
                  className="w-full h-11 px-3.5 rounded-2xl vh-surface-alt outline-none text-sm"
                  style={{ color: 'var(--vh-text)' }}
                />
              </div>
              <div>
                <label className="text-xs block mb-1.5" style={{ color: 'var(--vh-text-muted)' }}>
                  Общий / начальный пробег (км)
                </label>
                <input
                  type="number"
                  step="0.1"
                  min="0"
                  inputMode="decimal"
                  value={bikeKm}
                  onChange={(e) => setBikeKm(e.target.value)}
                  placeholder="Например: 2200"
                  className="w-full h-11 px-3.5 rounded-2xl vh-surface-alt outline-none text-sm font-bold tabular-nums"
                  style={{ color: 'var(--vh-text)' }}
                />
                <p className="text-[11px] mt-1.5 leading-snug" style={{ color: 'var(--vh-text-soft)' }}>
                  Меняет одометр велосипеда напрямую — не создаёт ложный заезд и не портит статистику.
                </p>
              </div>
              <button
                type="submit"
                className="w-full h-12 rounded-2xl font-semibold text-sm"
                style={{ backgroundColor: 'var(--vh-accent)', color: 'var(--vh-accent-fg)' }}
              >
                Сохранить
              </button>
            </motion.form>
          </div>
        )}
      </AnimatePresence>

      {/* Add / Edit Component Modal */}
      <AnimatePresence>
        {compModalOpen && (
          <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setCompModalOpen(false)}
              className="absolute inset-0 bg-black/50 backdrop-blur-sm"
            />
            <motion.form
              initial={{ y: '100%' }}
              animate={{ y: 0 }}
              exit={{ y: '100%' }}
              onSubmit={handleSaveComp}
              className="relative w-full max-w-md rounded-t-3xl sm:rounded-3xl p-5 safe-pb space-y-4"
              style={{ backgroundColor: 'var(--vh-surface)', border: '1px solid var(--vh-border)' }}
            >
              <div className="flex items-center justify-between">
                <h3 className="font-display text-xl font-semibold" style={{ color: 'var(--vh-text)' }}>
                  {editingComp ? 'Редактировать деталь' : 'Новая деталь'}
                </h3>
                <button
                  type="button"
                  onClick={() => setCompModalOpen(false)}
                  className="w-8 h-8 rounded-full vh-surface-alt flex items-center justify-center"
                  style={{ color: 'var(--vh-text-muted)' }}
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div>
                <label className="text-xs block mb-1.5" style={{ color: 'var(--vh-text-muted)' }}>
                  Название
                </label>
                <input
                  required
                  value={compName}
                  onChange={(e) => setCompName(e.target.value)}
                  placeholder="Например: Герметик в покрышках"
                  className="w-full h-11 px-3.5 rounded-2xl vh-surface-alt outline-none text-sm"
                  style={{ color: 'var(--vh-text)' }}
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs block mb-1.5" style={{ color: 'var(--vh-text-muted)' }}>
                    Лимит (км)
                  </label>
                  <input
                    type="number"
                    min="10"
                    inputMode="numeric"
                    value={compMaxKm}
                    onChange={(e) => setCompMaxKm(e.target.value)}
                    className="w-full h-11 px-3.5 rounded-2xl vh-surface-alt outline-none text-sm tabular-nums"
                    style={{ color: 'var(--vh-text)' }}
                  />
                </div>
                <div>
                  <label className="text-xs block mb-1.5" style={{ color: 'var(--vh-text-muted)' }}>
                    Текущий износ (км)
                  </label>
                  <input
                    type="number"
                    min="0"
                    inputMode="decimal"
                    value={compUsedKm}
                    onChange={(e) => setCompUsedKm(e.target.value)}
                    className="w-full h-11 px-3.5 rounded-2xl vh-surface-alt outline-none text-sm tabular-nums"
                    style={{ color: 'var(--vh-text)' }}
                  />
                </div>
              </div>
              <label className="flex items-center gap-2.5 p-3 rounded-2xl vh-surface-alt cursor-pointer">
                <input
                  type="checkbox"
                  checked={compIsLube}
                  onChange={(e) => setCompIsLube(e.target.checked)}
                  className="w-4 h-4"
                  style={{ accentColor: cfg.accentHex }}
                />
                <div>
                  <p className="text-xs font-semibold" style={{ color: 'var(--vh-text)' }}>
                    Коэффициент погоды
                  </p>
                  <p className="text-[11px]" style={{ color: 'var(--vh-text-muted)' }}>
                    Умножать износ на ×1.5 (влажно) и ×2 (грязь)
                  </p>
                </div>
              </label>

              <div className="flex gap-2">
                {editingComp && (
                  <button
                    type="button"
                    onClick={() => handleDeleteComp(editingComp.id)}
                    className="w-12 h-12 rounded-2xl flex items-center justify-center shrink-0"
                    style={{ backgroundColor: 'var(--vh-danger-soft)', color: 'var(--vh-danger)' }}
                    aria-label="Удалить деталь"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
                <button
                  type="submit"
                  className="flex-1 h-12 rounded-2xl font-semibold text-sm"
                  style={{ backgroundColor: 'var(--vh-accent)', color: 'var(--vh-accent-fg)' }}
                >
                  {editingComp ? 'Сохранить' : 'Добавить'}
                </button>
              </div>
            </motion.form>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
