import { useEffect, useState } from 'react';
import { Bookmark, Gauge } from 'lucide-react';
import {
  calcTirePressure,
  loadSavedToolState,
  saveToolState,
  WHEEL_LABELS,
  type SurfaceType,
  type TubeSetup,
  type WheelDiameter,
} from '../../services/tools';

interface PressureState {
  riderKg: number;
  bikeKg: number;
  tireWidthMm: number;
  diameter: WheelDiameter;
  setup: TubeSetup;
  surface: SurfaceType;
}

const DEFAULT_STATE: PressureState = {
  riderKg: 70,
  bikeKg: 13.8,
  tireWidthMm: 53, // 2.1" Schwalbe Smart Sam on user's Cube 2018
  diameter: '27.5',
  setup: 'tubes',
  surface: 'rough',
};

const STORAGE_KEY = 'veloprushka_tool_pressure_v1';
const PROFILE_KEY = 'veloprushka_tool_pressure_profile_v1';

const PRESETS: { id: string; label: string; patch: Partial<PressureState> }[] = [
  { id: 'road', label: 'Шоссе', patch: { tireWidthMm: 28, diameter: '700c', surface: 'smooth', bikeKg: 8.5 } },
  { id: 'gravel', label: 'Грэвел', patch: { tireWidthMm: 40, diameter: '700c', surface: 'gravel', bikeKg: 10.2 } },
  { id: 'mtb', label: 'МТБ', patch: { tireWidthMm: 53, diameter: '27.5', surface: 'rough', bikeKg: 13.8 } },
];

export function PressureTool() {
  const [state, setState] = useState<PressureState>(() =>
    loadSavedToolState(STORAGE_KEY, DEFAULT_STATE)
  );
  const [savedNotice, setSavedNotice] = useState('');

  useEffect(() => {
    saveToolState(STORAGE_KEY, state);
  }, [state]);

  const update = (patch: Partial<PressureState>) => {
    setState((prev) => ({ ...prev, ...patch }));
  };

  const handleSaveProfile = () => {
    saveToolState(PROFILE_KEY, state);
    setSavedNotice('Профиль сохранён');
    setTimeout(() => setSavedNotice(''), 2000);
  };

  const handleLoadProfile = () => {
    const prof = loadSavedToolState<PressureState | null>(PROFILE_KEY, null);
    if (prof) {
      setState(prof);
      setSavedNotice('Загружен свой профиль');
      setTimeout(() => setSavedNotice(''), 2000);
    }
  };

  const res = calcTirePressure(state);

  return (
    <div className="space-y-3.5">
      {/* Quick Presets */}
      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
        {PRESETS.map((p) => (
          <button
            key={p.id}
            onClick={() => update(p.patch)}
            className="px-3.5 py-2 rounded-full vh-surface-alt text-xs font-bold shrink-0 hover:opacity-85 transition"
            style={{ color: 'var(--vh-text)' }}
          >
            {p.label}
          </button>
        ))}
        <button
          onClick={handleLoadProfile}
          className="px-3.5 py-2 rounded-full text-xs font-bold shrink-0 border flex items-center gap-1 transition"
          style={{
            backgroundColor: 'var(--vh-accent-soft)',
            borderColor: 'var(--vh-accent-border)',
            color: 'var(--vh-accent)',
          }}
        >
          <Bookmark className="w-3 h-3" />
          Мой профиль
        </button>
      </div>

      {/* Big Result Cards */}
      <div className="grid grid-cols-2 gap-3">
        <div className="vh-card p-4 text-center">
          <p className="text-[10px] font-bold uppercase tracking-wider" style={{ color: 'var(--vh-text-muted)' }}>
            Переднее (~43%)
          </p>
          <div className="flex items-baseline justify-center gap-1 mt-1.5">
            <span className="font-display text-4xl font-black tabular-nums leading-none" style={{ color: 'var(--vh-text)' }}>
              {res.frontBar.toFixed(1)}
            </span>
            <span className="text-xs font-bold" style={{ color: 'var(--vh-text-muted)' }}>bar</span>
          </div>
          <p className="text-sm font-extrabold tabular-nums mt-1" style={{ color: 'var(--vh-accent)' }}>
            {res.frontPsi} PSI
          </p>
          <p className="text-[10px] tabular-nums mt-1" style={{ color: 'var(--vh-text-soft)' }}>
            нагрузка {res.frontLoadKg} кг
          </p>
        </div>

        <div className="vh-card p-4 text-center">
          <p className="text-[10px] font-bold uppercase tracking-wider" style={{ color: 'var(--vh-text-muted)' }}>
            Заднее (~57%)
          </p>
          <div className="flex items-baseline justify-center gap-1 mt-1.5">
            <span className="font-display text-4xl font-black tabular-nums leading-none" style={{ color: 'var(--vh-text)' }}>
              {res.rearBar.toFixed(1)}
            </span>
            <span className="text-xs font-bold" style={{ color: 'var(--vh-text-muted)' }}>bar</span>
          </div>
          <p className="text-sm font-extrabold tabular-nums mt-1" style={{ color: 'var(--vh-accent)' }}>
            {res.rearPsi} PSI
          </p>
          <p className="text-[10px] tabular-nums mt-1" style={{ color: 'var(--vh-text-soft)' }}>
            нагрузка {res.rearLoadKg} кг
          </p>
        </div>
      </div>

      {/* Inputs Card */}
      <div className="vh-card p-4 space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="text-[11px] font-semibold block mb-1.5" style={{ color: 'var(--vh-text-muted)' }}>
              Вес райдера (кг)
            </label>
            <input
              type="number"
              inputMode="decimal"
              min={30}
              max={180}
              value={state.riderKg}
              onChange={(e) => update({ riderKg: Math.max(0, parseFloat(e.target.value) || 0) })}
              className="w-full h-11 px-3 rounded-xl vh-surface-alt outline-none text-base font-bold tabular-nums"
              style={{ color: 'var(--vh-text)' }}
            />
          </div>
          <div>
            <label className="text-[11px] font-semibold block mb-1.5" style={{ color: 'var(--vh-text-muted)' }}>
              Вес велика (кг)
            </label>
            <input
              type="number"
              inputMode="decimal"
              step="0.1"
              min={4}
              max={40}
              value={state.bikeKg}
              onChange={(e) => update({ bikeKg: Math.max(0, parseFloat(e.target.value) || 0) })}
              className="w-full h-11 px-3 rounded-xl vh-surface-alt outline-none text-base font-bold tabular-nums"
              style={{ color: 'var(--vh-text)' }}
            />
          </div>
        </div>

        {/* Tire Width Slider */}
        <div>
          <div className="flex items-center justify-between text-xs mb-1.5">
            <span className="font-semibold" style={{ color: 'var(--vh-text-muted)' }}>
              Ширина покрышки
            </span>
            <span className="font-black tabular-nums" style={{ color: 'var(--vh-text)' }}>
              {state.tireWidthMm} мм ({(state.tireWidthMm / 25.4).toFixed(2)}")
            </span>
          </div>
          <input
            type="range"
            min={23}
            max={65}
            step={1}
            value={state.tireWidthMm}
            onChange={(e) => update({ tireWidthMm: Number(e.target.value) })}
            className="w-full accent-[var(--vh-accent)]"
          />
          <div className="flex justify-between text-[10px] tabular-nums" style={{ color: 'var(--vh-text-soft)' }}>
            <span>23 мм</span>
            <span>40 мм</span>
            <span>65 мм</span>
          </div>
        </div>

        {/* Wheel Diameter */}
        <div>
          <label className="text-[11px] font-semibold block mb-1.5" style={{ color: 'var(--vh-text-muted)' }}>
            Диаметр колеса
          </label>
          <div className="grid grid-cols-4 gap-1.5">
            {(['26', '27.5', '700c', '29'] as WheelDiameter[]).map((d) => {
              const active = state.diameter === d;
              return (
                <button
                  key={d}
                  onClick={() => update({ diameter: d })}
                  className="h-9 rounded-xl text-[11px] font-bold border transition"
                  style={{
                    backgroundColor: active ? 'var(--vh-accent)' : 'var(--vh-surface-alt)',
                    borderColor: active ? 'var(--vh-accent)' : 'var(--vh-border)',
                    color: active ? 'var(--vh-accent-fg)' : 'var(--vh-text-muted)',
                  }}
                >
                  {WHEEL_LABELS[d]}
                </button>
              );
            })}
          </div>
        </div>

        {/* Setup Type */}
        <div>
          <label className="text-[11px] font-semibold block mb-1.5" style={{ color: 'var(--vh-text-muted)' }}>
            Тип установки
          </label>
          <div className="grid grid-cols-2 gap-1.5">
            {(
              [
                { id: 'tubes', label: 'Камерная (бутил/ТПУ)' },
                { id: 'tubeless', label: 'Бескамерная (Tubeless)' },
              ] as const
            ).map((s) => {
              const active = state.setup === s.id;
              return (
                <button
                  key={s.id}
                  onClick={() => update({ setup: s.id })}
                  className="h-9 rounded-xl text-[11px] font-bold border transition"
                  style={{
                    backgroundColor: active ? 'var(--vh-accent-soft)' : 'var(--vh-surface-alt)',
                    borderColor: active ? 'var(--vh-accent)' : 'var(--vh-border)',
                    color: active ? 'var(--vh-accent)' : 'var(--vh-text-muted)',
                  }}
                >
                  {s.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Surface */}
        <div>
          <label className="text-[11px] font-semibold block mb-1.5" style={{ color: 'var(--vh-text-muted)' }}>
            Покрытие
          </label>
          <div className="grid grid-cols-2 gap-1.5">
            {(
              [
                { id: 'smooth', label: 'Идеальный асфальт' },
                { id: 'rough', label: 'Разбитый асфальт' },
                { id: 'gravel', label: 'Гравий и грунт' },
                { id: 'wet', label: 'Мокро и скользко' },
              ] as const
            ).map((sf) => {
              const active = state.surface === sf.id;
              return (
                <button
                  key={sf.id}
                  onClick={() => update({ surface: sf.id })}
                  className="h-9 px-2 rounded-xl text-[11px] font-bold border transition"
                  style={{
                    backgroundColor: active ? 'var(--vh-accent-soft)' : 'var(--vh-surface-alt)',
                    borderColor: active ? 'var(--vh-accent)' : 'var(--vh-border)',
                    color: active ? 'var(--vh-accent)' : 'var(--vh-text-muted)',
                  }}
                >
                  {sf.label}
                </button>
              );
            })}
          </div>
        </div>

        <button
          onClick={handleSaveProfile}
          className="w-full h-11 rounded-xl font-bold text-xs flex items-center justify-center gap-2 transition active:scale-[0.98]"
          style={{
            backgroundColor: 'var(--vh-accent)',
            color: 'var(--vh-accent-fg)',
          }}
        >
          <Gauge className="w-4 h-4" />
          {savedNotice || 'Сохранить мой профиль'}
        </button>
      </div>
    </div>
  );
}
