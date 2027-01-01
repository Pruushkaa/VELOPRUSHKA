import { useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { AlertTriangle } from 'lucide-react';
import { hapticLight, springSnappy, staggerContainer, staggerItem, tapScale } from '../../lib/motion';
import { AnimatedNumber } from '../ui/AnimatedNumber';
import {
  calcWheelCircumferenceMm,
  CASSETTE_PRESETS,
  CHAINRING_PRESETS,
  isCrossChain,
  loadSavedToolState,
  parseTeethList,
  saveToolState,
  WHEEL_LABELS,
  type DrivetrainMode,
  type WheelDiameter,
} from '../../services/tools';

interface GearsState {
  mode: DrivetrainMode;
  frontInput: string;
  rearInput: string;
  diameter: WheelDiameter;
  tireWidthMm: number;
  cadence: number;
}

const DEFAULT_STATE: GearsState = {
  mode: '3x',
  frontInput: '24, 34, 42',
  rearInput: '11, 13, 15, 18, 21, 24, 28, 32',
  diameter: '27.5',
  tireWidthMm: 53,
  cadence: 85,
};

const STORAGE_KEY = 'veloprushka_tool_gears_v1';

export function GearsTool() {
  const [state, setState] = useState<GearsState>(() =>
    loadSavedToolState(STORAGE_KEY, DEFAULT_STATE)
  );
  const [activeFrontIdx, setActiveFrontIdx] = useState<number | 'all'>('all');

  useEffect(() => {
    saveToolState(STORAGE_KEY, state);
  }, [state]);

  const update = (patch: Partial<GearsState>) => {
    setState((prev) => ({ ...prev, ...patch }));
  };

  const frontTeeth = useMemo(() => {
    const parsed = parseTeethList(state.frontInput);
    return parsed.length ? parsed.slice(0, 3) : [36];
  }, [state.frontInput]);

  const rearTeeth = useMemo(() => {
    const parsed = parseTeethList(state.rearInput);
    return parsed.length ? parsed.slice(0, 13) : [11, 32];
  }, [state.rearInput]);

  const circumM = calcWheelCircumferenceMm(state.diameter, state.tireWidthMm) / 1000;

  const minRatio = frontTeeth[0] / rearTeeth[rearTeeth.length - 1];
  const maxRatio = frontTeeth[frontTeeth.length - 1] / rearTeeth[0];
  const rangePct = Math.round((maxRatio / Math.max(0.01, minRatio)) * 100);

  const maxSpeed = maxRatio * circumM * state.cadence * 0.06;

  const handleModeChange = (mode: DrivetrainMode) => {
    const defaultPreset = CHAINRING_PRESETS[mode][0];
    setActiveFrontIdx('all');
    update({
      mode,
      frontInput: defaultPreset.teeth.join(', '),
    });
  };

  return (
    <div className="space-y-3.5">
      {/* Summary KPI Strip */}
      <div className="grid grid-cols-3 gap-2">
        <div className="vh-card p-3 text-center">
          <p className="text-[10px] font-bold uppercase" style={{ color: 'var(--vh-text-muted)' }}>
            Диапазон
          </p>
          <p className="font-display text-2xl font-black tabular-nums mt-0.5" style={{ color: 'var(--vh-accent)' }}>
            <AnimatedNumber value={rangePct} decimals={0} suffix="%" />
          </p>
        </div>
        <div className="vh-card p-3 text-center">
          <p className="text-[10px] font-bold uppercase" style={{ color: 'var(--vh-text-muted)' }}>
            Мин. / Макс.
          </p>
          <p className="text-xs font-black tabular-nums mt-2" style={{ color: 'var(--vh-text)' }}>
            {minRatio.toFixed(2)} – {maxRatio.toFixed(2)}
          </p>
        </div>
        <div className="vh-card p-3 text-center">
          <p className="text-[10px] font-bold uppercase" style={{ color: 'var(--vh-text-muted)' }}>
            Макс. @ {state.cadence}
          </p>
          <p className="font-display text-2xl font-black tabular-nums mt-0.5" style={{ color: 'var(--vh-ok)' }}>
            <AnimatedNumber value={maxSpeed} decimals={0} />{' '}
            <span className="text-[10px] font-sans">км/ч</span>
          </p>
        </div>
      </div>

      {/* Inputs Card */}
      <div className="vh-card p-4 space-y-4">
        {/* Cadence Slider */}
        <div>
          <div className="flex items-center justify-between text-xs mb-1.5">
            <span className="font-semibold" style={{ color: 'var(--vh-text-muted)' }}>
              Каденс
            </span>
            <span className="font-black text-base tabular-nums" style={{ color: 'var(--vh-accent)' }}>
              {state.cadence} об/мин
            </span>
          </div>
          <input
            type="range"
            min={60}
            max={110}
            step={1}
            value={state.cadence}
            onChange={(e) => update({ cadence: Number(e.target.value) })}
            className="w-full accent-[var(--vh-accent)]"
          />
          <div className="flex justify-between text-[10px] tabular-nums" style={{ color: 'var(--vh-text-soft)' }}>
            <span>60</span>
            <span>85 (оптим.)</span>
            <span>110</span>
          </div>
        </div>

        {/* Front Chainring Mode */}
        <div className="space-y-2">
          <label className="text-[11px] font-semibold block" style={{ color: 'var(--vh-text-muted)' }}>
            Система спереди
          </label>
          <div className="grid grid-cols-3 gap-1 p-1 rounded-2xl vh-surface-alt">
            {(['1x', '2x', '3x'] as DrivetrainMode[]).map((m) => {
              const active = state.mode === m;
              return (
                <motion.button
                  key={m}
                  whileTap={tapScale}
                  onClick={() => {
                    if (state.mode !== m) hapticLight();
                    handleModeChange(m);
                  }}
                  className="relative h-9 rounded-xl text-xs font-extrabold transition-colors"
                  style={{
                    color: active ? 'var(--vh-accent-fg)' : 'var(--vh-text-muted)',
                  }}
                >
                  {active && (
                    <motion.span
                      layoutId="gears-mode-indicator"
                      transition={springSnappy}
                      className="absolute inset-0 rounded-xl"
                      style={{ backgroundColor: 'var(--vh-accent)' }}
                    />
                  )}
                  <span className="relative z-10">{m}</span>
                </motion.button>
              );
            })}
          </div>
          <div className="flex gap-1.5 overflow-x-auto no-scrollbar">
            {CHAINRING_PRESETS[state.mode].map((pr) => (
              <button
                key={pr.label}
                onClick={() => update({ frontInput: pr.teeth.join(', ') })}
                className="px-2.5 py-1 rounded-lg vh-surface-alt text-[11px] font-bold shrink-0 tabular-nums"
                style={{ color: 'var(--vh-text)' }}
              >
                {pr.label}
              </button>
            ))}
          </div>
          <input
            value={state.frontInput}
            onChange={(e) => update({ frontInput: e.target.value })}
            placeholder="Например: 24, 34, 42"
            className="w-full h-10 px-3 rounded-xl vh-surface-alt outline-none text-xs font-bold tabular-nums"
            style={{ color: 'var(--vh-text)' }}
          />
        </div>

        {/* Rear Cassette */}
        <div className="space-y-2">
          <label className="text-[11px] font-semibold block" style={{ color: 'var(--vh-text-muted)' }}>
            Кассета сзади
          </label>
          <div className="flex gap-1.5 overflow-x-auto no-scrollbar">
            {CASSETTE_PRESETS.map((pr) => (
              <button
                key={pr.id}
                onClick={() => update({ rearInput: pr.teeth.join(', ') })}
                className="px-2.5 py-1 rounded-lg vh-surface-alt text-[11px] font-bold shrink-0 tabular-nums"
                style={{ color: 'var(--vh-text)' }}
              >
                {pr.label}
              </button>
            ))}
          </div>
          <input
            value={state.rearInput}
            onChange={(e) => update({ rearInput: e.target.value })}
            placeholder="11, 13, 15, 18, 21, 24, 28, 32"
            className="w-full h-10 px-3 rounded-xl vh-surface-alt outline-none text-xs font-bold tabular-nums"
            style={{ color: 'var(--vh-text)' }}
          />
        </div>

        {/* Wheel + Tire */}
        <div className="grid grid-cols-12 gap-2">
          <div className="col-span-7">
            <label className="text-[11px] font-semibold block mb-1" style={{ color: 'var(--vh-text-muted)' }}>
              Колесо
            </label>
            <select
              value={state.diameter}
              onChange={(e) => update({ diameter: e.target.value as WheelDiameter })}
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
            <label className="text-[11px] font-semibold block mb-1" style={{ color: 'var(--vh-text-muted)' }}>
              Покрышка (мм)
            </label>
            <input
              type="number"
              inputMode="numeric"
              min={23}
              max={70}
              value={state.tireWidthMm}
              onChange={(e) => update({ tireWidthMm: Math.max(20, parseInt(e.target.value, 10) || 28) })}
              className="w-full h-10 px-3 rounded-xl vh-surface-alt outline-none text-xs font-bold tabular-nums"
              style={{ color: 'var(--vh-text)' }}
            />
          </div>
        </div>
      </div>

      {/* Filter by Front Ring */}
      {frontTeeth.length > 1 && (
        <div className="flex gap-1.5 overflow-x-auto no-scrollbar p-1 rounded-full vh-surface-alt w-fit max-w-full">
          <motion.button
            whileTap={tapScale}
            onClick={() => {
              if (activeFrontIdx !== 'all') hapticLight();
              setActiveFrontIdx('all');
            }}
            className="relative px-3.5 py-1.5 rounded-full text-xs font-bold shrink-0 transition-colors"
            style={{
              color: activeFrontIdx === 'all' ? 'var(--vh-accent-fg)' : 'var(--vh-text-muted)',
            }}
          >
            {activeFrontIdx === 'all' && (
              <motion.span
                layoutId="gears-ring-indicator"
                transition={springSnappy}
                className="absolute inset-0 rounded-full"
                style={{ backgroundColor: 'var(--vh-accent)' }}
              />
            )}
            <span className="relative z-10">Все звёзды</span>
          </motion.button>
          {frontTeeth.map((f, fi) => {
            const active = activeFrontIdx === fi;
            return (
              <motion.button
                key={f}
                whileTap={tapScale}
                onClick={() => {
                  if (activeFrontIdx !== fi) hapticLight();
                  setActiveFrontIdx(fi);
                }}
                className="relative px-3.5 py-1.5 rounded-full text-xs font-bold shrink-0 tabular-nums transition-colors"
                style={{
                  color: active ? 'var(--vh-accent-fg)' : 'var(--vh-text-muted)',
                }}
              >
                {active && (
                  <motion.span
                    layoutId="gears-ring-indicator"
                    transition={springSnappy}
                    className="absolute inset-0 rounded-full"
                    style={{ backgroundColor: 'var(--vh-accent)' }}
                  />
                )}
                <span className="relative z-10">{f}T</span>
              </motion.button>
            );
          })}
        </div>
      )}

      {/* Gear Ratio & Speed Table */}
      <div className="vh-card overflow-hidden">
        <div
          className="grid grid-cols-12 px-3 py-2 text-[10px] font-bold uppercase tracking-wider border-b"
          style={{ color: 'var(--vh-text-muted)', borderColor: 'var(--vh-border)' }}
        >
          <span className="col-span-3">Передача</span>
          <span className="col-span-3 text-right">Ratio</span>
          <span className="col-span-3 text-right">Шаг</span>
          <span className="col-span-3 text-right">Км/ч</span>
        </div>

        <motion.div
          key={String(activeFrontIdx)}
          variants={staggerContainer}
          initial="hidden"
          animate="visible"
          className="divide-y"
          style={{ borderColor: 'var(--vh-border)' }}
        >
          {frontTeeth.map((front, fi) => {
            if (activeFrontIdx !== 'all' && activeFrontIdx !== fi) return null;
            return rearTeeth.map((rear, ri) => {
              const ratio = front / rear;
              const rolloutM = ratio * circumM;
              const speedKmh = rolloutM * state.cadence * 0.06;
              const cross = isCrossChain(fi, frontTeeth.length, ri, rearTeeth.length);
              const barPct = Math.min(100, Math.round((ratio / maxRatio) * 100));

              return (
                <motion.div
                  key={`${front}-${rear}`}
                  variants={staggerItem}
                  className="relative px-3 py-2 grid grid-cols-12 items-center text-xs tabular-nums"
                  style={{
                    backgroundColor: cross ? 'var(--vh-warn-soft)' : 'transparent',
                    borderColor: 'var(--vh-border)',
                  }}
                >
                  <div
                    className="absolute inset-y-0 left-0 opacity-10 pointer-events-none"
                    style={{
                      width: `${barPct}%`,
                      backgroundColor: cross ? 'var(--vh-warn)' : 'var(--vh-accent)',
                    }}
                  />
                  <div className="col-span-3 font-bold flex items-center gap-1 relative">
                    <span style={{ color: 'var(--vh-text)' }}>
                      {front}×{rear}
                    </span>
                    {cross && (
                      <span title="Перекос цепи">
                        <AlertTriangle
                          className="w-3 h-3 shrink-0"
                          style={{ color: 'var(--vh-warn)' }}
                        />
                      </span>
                    )}
                  </div>
                  <span className="col-span-3 text-right font-semibold relative" style={{ color: 'var(--vh-text-muted)' }}>
                    {ratio.toFixed(2)}
                  </span>
                  <span className="col-span-3 text-right font-semibold relative" style={{ color: 'var(--vh-text-muted)' }}>
                    {rolloutM.toFixed(2)} м
                  </span>
                  <span
                    className="col-span-3 text-right font-black relative"
                    style={{ color: cross ? 'var(--vh-warn)' : 'var(--vh-text)' }}
                  >
                    {speedKmh.toFixed(1)}
                  </span>
                </motion.div>
              );
            });
          })}
        </motion.div>

        {frontTeeth.length > 1 && (
          <div
            className="px-3 py-2 text-[10px] flex items-center gap-1.5 border-t"
            style={{ color: 'var(--vh-warn)', borderColor: 'var(--vh-border)', backgroundColor: 'var(--vh-surface-alt)' }}
          >
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            Жёлтым отмечен перекос цепи (лучше избегать крайних сочетаний).
          </div>
        )}
      </div>
    </div>
  );
}
