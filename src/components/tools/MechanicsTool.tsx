import { useEffect, useMemo, useState } from 'react';
import { CircleDot, Droplets, Link2, Search, Shield } from 'lucide-react';
import {
  calcChainLinks,
  calcSealantMl,
  calcWheelCircumferenceMm,
  loadSavedToolState,
  saveToolState,
  TORQUE_SPECS,
  WHEEL_LABELS,
  type WheelDiameter,
} from '../../services/tools';

interface MechanicsState {
  chainstayMm: number;
  bigFront: number;
  bigRear: number;
  circDiameter: WheelDiameter;
  circWidthMm: number;
  sealDiameter: WheelDiameter;
  sealWidthMm: number;
}

const DEFAULT_STATE: MechanicsState = {
  chainstayMm: 425,
  bigFront: 42,
  bigRear: 32,
  circDiameter: '27.5',
  circWidthMm: 53,
  sealDiameter: '27.5',
  sealWidthMm: 53,
};

const STORAGE_KEY = 'veloprushka_tool_mechanics_v1';

export function MechanicsTool() {
  const [state, setState] = useState<MechanicsState>(() =>
    loadSavedToolState(STORAGE_KEY, DEFAULT_STATE)
  );
  const [torqueQuery, setTorqueQuery] = useState('');

  useEffect(() => {
    saveToolState(STORAGE_KEY, state);
  }, [state]);

  const update = (patch: Partial<MechanicsState>) => {
    setState((prev) => ({ ...prev, ...patch }));
  };

  const chainLinks = calcChainLinks(state.chainstayMm, state.bigFront, state.bigRear);
  const wheelCircMm = calcWheelCircumferenceMm(state.circDiameter, state.circWidthMm);
  const sealant = calcSealantMl(state.sealDiameter, state.sealWidthMm);

  const filteredTorques = useMemo(() => {
    const q = torqueQuery.trim().toLowerCase();
    if (!q) return TORQUE_SPECS;
    return TORQUE_SPECS.filter(
      (t) =>
        t.part.toLowerCase().includes(q) ||
        t.category.toLowerCase().includes(q) ||
        t.note.toLowerCase().includes(q)
    );
  }, [torqueQuery]);

  return (
    <div className="space-y-3.5">
      {/* 1. Chain Length Calculator */}
      <div className="vh-card p-4 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-extrabold flex items-center gap-1.5" style={{ color: 'var(--vh-text)' }}>
            <Link2 className="w-4 h-4" style={{ color: 'var(--vh-accent)' }} />
            Длина цепи
          </h3>
          <span className="font-display text-2xl font-black tabular-nums" style={{ color: 'var(--vh-accent)' }}>
            {chainLinks} <span className="text-[11px] font-sans font-bold">звеньев</span>
          </span>
        </div>

        <div className="grid grid-cols-3 gap-2">
          <div>
            <label className="text-[10px] font-semibold block mb-1" style={{ color: 'var(--vh-text-muted)' }}>
              Перья (мм)
            </label>
            <input
              type="number"
              inputMode="numeric"
              min={360}
              max={500}
              value={state.chainstayMm}
              onChange={(e) => update({ chainstayMm: parseInt(e.target.value, 10) || 425 })}
              className="w-full h-10 px-2.5 rounded-xl vh-surface-alt outline-none text-sm font-bold tabular-nums"
              style={{ color: 'var(--vh-text)' }}
            />
          </div>
          <div>
            <label className="text-[10px] font-semibold block mb-1" style={{ color: 'var(--vh-text-muted)' }}>
              Больш. перед
            </label>
            <input
              type="number"
              inputMode="numeric"
              min={22}
              max={60}
              value={state.bigFront}
              onChange={(e) => update({ bigFront: parseInt(e.target.value, 10) || 34 })}
              className="w-full h-10 px-2.5 rounded-xl vh-surface-alt outline-none text-sm font-bold tabular-nums"
              style={{ color: 'var(--vh-text)' }}
            />
          </div>
          <div>
            <label className="text-[10px] font-semibold block mb-1" style={{ color: 'var(--vh-text-muted)' }}>
              Больш. зад
            </label>
            <input
              type="number"
              inputMode="numeric"
              min={20}
              max={54}
              value={state.bigRear}
              onChange={(e) => update({ bigRear: parseInt(e.target.value, 10) || 32 })}
              className="w-full h-10 px-2.5 rounded-xl vh-surface-alt outline-none text-sm font-bold tabular-nums"
              style={{ color: 'var(--vh-text)' }}
            />
          </div>
        </div>
        <p className="text-[10px]" style={{ color: 'var(--vh-text-soft)' }}>
          Формула Park Tool (округлено вверх до чётного числа для замка цепи).
        </p>
      </div>

      {/* 2. Wheel Circumference (for Sigma BC 8.0 etc.) */}
      <div className="vh-card p-4 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-extrabold flex items-center gap-1.5" style={{ color: 'var(--vh-text)' }}>
            <CircleDot className="w-4 h-4" style={{ color: 'var(--vh-ok)' }} />
            Окружность колеса
          </h3>
          <span className="font-display text-2xl font-black tabular-nums" style={{ color: 'var(--vh-ok)' }}>
            {wheelCircMm} <span className="text-[11px] font-sans font-bold">мм</span>
          </span>
        </div>

        <div className="grid grid-cols-12 gap-2">
          <div className="col-span-7">
            <label className="text-[10px] font-semibold block mb-1" style={{ color: 'var(--vh-text-muted)' }}>
              Диаметр обода
            </label>
            <select
              value={state.circDiameter}
              onChange={(e) => update({ circDiameter: e.target.value as WheelDiameter })}
              className="w-full h-10 px-2.5 rounded-xl vh-surface-alt outline-none text-xs font-bold"
              style={{ color: 'var(--vh-text)' }}
            >
              {(['26', '27.5', '700c', '29'] as WheelDiameter[]).map((d) => (
                <option key={d} value={d}>
                  {WHEEL_LABELS[d]}
                </option>
              ))}
            </select>
          </div>
          <div className="col-span-5">
            <label className="text-[10px] font-semibold block mb-1" style={{ color: 'var(--vh-text-muted)' }}>
              Покрышка (мм)
            </label>
            <input
              type="number"
              inputMode="numeric"
              min={20}
              max={75}
              value={state.circWidthMm}
              onChange={(e) => update({ circWidthMm: parseInt(e.target.value, 10) || 28 })}
              className="w-full h-10 px-3 rounded-xl vh-surface-alt outline-none text-sm font-bold tabular-nums"
              style={{ color: 'var(--vh-text)' }}
            />
          </div>
        </div>
        <p className="text-[10px]" style={{ color: 'var(--vh-text-soft)' }}>
          Значение для ввода в велокомпьютер (например, Sigma BC 8.0 WL). Для 700×28c → 2133 мм.
        </p>
      </div>

      {/* 3. Tubeless Sealant Volume */}
      <div className="vh-card p-4 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-extrabold flex items-center gap-1.5" style={{ color: 'var(--vh-text)' }}>
            <Droplets className="w-4 h-4" style={{ color: 'var(--vh-accent)' }} />
            Объём герметика
          </h3>
        </div>

        <div className="grid grid-cols-12 gap-2">
          <div className="col-span-7">
            <select
              value={state.sealDiameter}
              onChange={(e) => update({ sealDiameter: e.target.value as WheelDiameter })}
              className="w-full h-10 px-2.5 rounded-xl vh-surface-alt outline-none text-xs font-bold"
              style={{ color: 'var(--vh-text)' }}
            >
              {(['26', '27.5', '700c', '29'] as WheelDiameter[]).map((d) => (
                <option key={d} value={d}>
                  {WHEEL_LABELS[d]}
                </option>
              ))}
            </select>
          </div>
          <div className="col-span-5">
            <input
              type="number"
              inputMode="numeric"
              min={23}
              max={75}
              value={state.sealWidthMm}
              onChange={(e) => update({ sealWidthMm: parseInt(e.target.value, 10) || 53 })}
              className="w-full h-10 px-3 rounded-xl vh-surface-alt outline-none text-sm font-bold tabular-nums"
              style={{ color: 'var(--vh-text)' }}
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div className="vh-surface-alt rounded-xl p-3 text-center">
            <p className="text-[10px] font-bold uppercase" style={{ color: 'var(--vh-text-muted)' }}>
              Первая заливка
            </p>
            <p className="font-display text-2xl font-black tabular-nums mt-0.5" style={{ color: 'var(--vh-text)' }}>
              {sealant.firstFillMl} <span className="text-xs font-sans">мл</span>
            </p>
          </div>
          <div className="vh-surface-alt rounded-xl p-3 text-center">
            <p className="text-[10px] font-bold uppercase" style={{ color: 'var(--vh-text-muted)' }}>
              Доливка (раз в 3 мес.)
            </p>
            <p className="font-display text-2xl font-black tabular-nums mt-0.5" style={{ color: 'var(--vh-ok)' }}>
              {sealant.topUpMl} <span className="text-xs font-sans">мл</span>
            </p>
          </div>
        </div>
      </div>

      {/* 4. Torque Specs Cheat-Sheet */}
      <div className="vh-card p-4 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-extrabold flex items-center gap-1.5" style={{ color: 'var(--vh-text)' }}>
            <Shield className="w-4 h-4" style={{ color: 'var(--vh-accent)' }} />
            Моменты затяжки (Н·м)
          </h3>
        </div>

        <div className="relative">
          <Search
            className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2"
            style={{ color: 'var(--vh-text-soft)' }}
          />
          <input
            value={torqueQuery}
            onChange={(e) => setTorqueQuery(e.target.value)}
            placeholder="Поиск: вынос, ротор, кассета..."
            className="w-full h-10 pl-9 pr-3 rounded-xl vh-surface-alt outline-none text-xs font-medium"
            style={{ color: 'var(--vh-text)' }}
          />
        </div>

        <div className="space-y-1.5 max-h-72 overflow-y-auto pr-0.5">
          {filteredTorques.map((t) => (
            <div
              key={t.part}
              className="vh-surface-alt rounded-xl px-3 py-2.5 flex items-center justify-between gap-2"
            >
              <div className="min-w-0">
                <p className="text-xs font-bold leading-snug" style={{ color: 'var(--vh-text)' }}>
                  {t.part}
                </p>
                <p className="text-[10px] mt-0.5" style={{ color: 'var(--vh-text-muted)' }}>
                  {t.note}
                </p>
              </div>
              <span
                className="text-xs font-black tabular-nums px-2.5 py-1 rounded-lg shrink-0"
                style={{
                  backgroundColor: 'var(--vh-accent-soft)',
                  color: 'var(--vh-accent)',
                }}
              >
                {t.torqueNm}
              </span>
            </div>
          ))}
          {filteredTorques.length === 0 && (
            <p className="text-xs text-center py-4" style={{ color: 'var(--vh-text-muted)' }}>
              Ничего не найдено
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
