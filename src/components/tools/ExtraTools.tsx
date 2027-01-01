import { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { Apple, Pause, Play, RotateCcw, Ruler, Timer, Volume2, VolumeX } from 'lucide-react';
import { hapticLight, hapticMedium, springSnappy, tapScale } from '../../lib/motion';
import { loadSavedToolState, saveToolState } from '../../services/tools';
import { AnimatedNumber } from '../ui/AnimatedNumber';

function playBeep(freq = 880, durationMs = 160) {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = freq;
    gain.gain.value = 0.14;
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    setTimeout(() => {
      osc.stop();
      ctx.close().catch(() => {});
    }, durationMs);
  } catch {
    // ignore audio block
  }
}

export function ExtraTools() {
  // === 1. Interval Timer ===
  const [workSec, setWorkSec] = useState(40);
  const [restSec, setRestSec] = useState(20);
  const [rounds, setRounds] = useState(6);
  const [soundOn, setSoundOn] = useState(true);
  const [running, setRunning] = useState(false);
  const [phase, setPhase] = useState<'work' | 'rest' | 'done'>('work');
  const [currentRound, setCurrentRound] = useState(1);
  const [timeLeft, setTimeLeft] = useState(40);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    if (!running || phase === 'done') return;
    timerRef.current = window.setInterval(() => {
      setTimeLeft((prev) => {
        if (prev > 1) return prev - 1;
        if (phase === 'work') {
          if (soundOn) playBeep(620, 220);
          if (currentRound >= rounds) {
            setRunning(false);
            setPhase('done');
            if (soundOn) playBeep(1040, 380);
            return 0;
          }
          setPhase('rest');
          return restSec;
        } else {
          if (soundOn) playBeep(920, 220);
          setCurrentRound((r) => r + 1);
          setPhase('work');
          return workSec;
        }
      });
    }, 1000);
    return () => {
      if (timerRef.current !== null) clearInterval(timerRef.current);
    };
  }, [running, phase, currentRound, rounds, workSec, restSec, soundOn]);

  const resetTimer = () => {
    setRunning(false);
    setPhase('work');
    setCurrentRound(1);
    setTimeLeft(workSec);
  };

  // === 2. Fueling & Hydration ===
  const [fuel, setFuel] = useState(() =>
    loadSavedToolState('veloprushka_tool_fuel_v1', { hours: 2, tempC: 20, intensity: 'tempo' as 'easy' | 'tempo' | 'race' })
  );
  useEffect(() => {
    saveToolState('veloprushka_tool_fuel_v1', fuel);
  }, [fuel]);

  const mlPerHour =
    fuel.tempC >= 28 ? 850 : fuel.tempC >= 20 ? 650 : fuel.tempC >= 12 ? 500 : 380;
  const totalMl = Math.round((mlPerHour * fuel.hours) / 50) * 50;
  const bottles = Math.max(1, Math.ceil(totalMl / 600));
  const carbsPerHour = fuel.intensity === 'race' ? 75 : fuel.intensity === 'tempo' ? 50 : 30;
  const totalCarbs = Math.round(carbsPerHour * fuel.hours);

  // === 3. Bike Fit (LeMond Saddle Height) ===
  const [inseamCm, setInseamCm] = useState<number>(() => {
    const v = Number(localStorage.getItem('veloprushka_inseam_cm'));
    return Number.isFinite(v) && v >= 55 && v <= 115 ? v : 82;
  });
  useEffect(() => {
    try {
      localStorage.setItem('veloprushka_inseam_cm', String(inseamCm));
    } catch {
      // ignore
    }
  }, [inseamCm]);

  const saddleHeightCm = (inseamCm * 0.883).toFixed(1);
  const frameSizeHint =
    inseamCm < 72
      ? 'XS / S (14–15")'
      : inseamCm < 79
      ? 'S / M (16–17")'
      : inseamCm < 86
      ? 'M / L (18–19")'
      : 'L / XL (20–21")';

  return (
    <div className="space-y-3.5">
      {/* 1. Interval Timer */}
      <div className="vh-card p-4 space-y-3.5">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-extrabold flex items-center gap-1.5" style={{ color: 'var(--vh-text)' }}>
            <Timer className="w-4 h-4" style={{ color: 'var(--vh-accent)' }} />
            Интервальный таймер
          </h3>
          <button
            onClick={() => setSoundOn((s) => !s)}
            className="w-8 h-8 rounded-lg vh-surface-alt flex items-center justify-center"
            style={{ color: soundOn ? 'var(--vh-accent)' : 'var(--vh-text-soft)' }}
            aria-label="Звук"
          >
            {soundOn ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
          </button>
        </div>

        <div
          className="rounded-2xl p-5 text-center border"
          style={{
            backgroundColor:
              phase === 'work'
                ? 'var(--vh-accent-soft)'
                : phase === 'rest'
                ? 'var(--vh-ok-soft)'
                : 'var(--vh-surface-alt)',
            borderColor:
              phase === 'work'
                ? 'var(--vh-accent)'
                : phase === 'rest'
                ? 'var(--vh-ok)'
                : 'var(--vh-border)',
          }}
        >
          <p
            className="text-[11px] font-black uppercase tracking-[0.16em]"
            style={{
              color:
                phase === 'work'
                  ? 'var(--vh-accent)'
                  : phase === 'rest'
                  ? 'var(--vh-ok)'
                  : 'var(--vh-text-muted)',
            }}
          >
            {phase === 'work'
              ? `РАБОТА · РАУНД ${currentRound}/${rounds}`
              : phase === 'rest'
              ? `ОТДЫХ · РАУНД ${currentRound}/${rounds}`
              : 'ТРЕНИРОВКА ЗАВЕРШЕНА'}
          </p>
          <p
            className="font-display text-6xl font-black tabular-nums leading-none mt-2"
            style={{ color: 'var(--vh-text)' }}
          >
            {String(Math.floor(timeLeft / 60)).padStart(2, '0')}:
            {String(timeLeft % 60).padStart(2, '0')}
          </p>
        </div>

        <div className="grid grid-cols-3 gap-2">
          <div>
            <label className="text-[10px] font-semibold block mb-1" style={{ color: 'var(--vh-text-muted)' }}>
              Работа (с)
            </label>
            <input
              type="number"
              inputMode="numeric"
              min={5}
              value={workSec}
              onChange={(e) => {
                const v = Math.max(5, parseInt(e.target.value, 10) || 40);
                setWorkSec(v);
                if (!running && phase === 'work') setTimeLeft(v);
              }}
              className="w-full h-9 px-2.5 rounded-xl vh-surface-alt outline-none text-xs font-bold tabular-nums"
              style={{ color: 'var(--vh-text)' }}
            />
          </div>
          <div>
            <label className="text-[10px] font-semibold block mb-1" style={{ color: 'var(--vh-text-muted)' }}>
              Отдых (с)
            </label>
            <input
              type="number"
              inputMode="numeric"
              min={5}
              value={restSec}
              onChange={(e) => setRestSec(Math.max(5, parseInt(e.target.value, 10) || 20))}
              className="w-full h-9 px-2.5 rounded-xl vh-surface-alt outline-none text-xs font-bold tabular-nums"
              style={{ color: 'var(--vh-text)' }}
            />
          </div>
          <div>
            <label className="text-[10px] font-semibold block mb-1" style={{ color: 'var(--vh-text-muted)' }}>
              Раунды
            </label>
            <input
              type="number"
              inputMode="numeric"
              min={1}
              max={30}
              value={rounds}
              onChange={(e) => setRounds(Math.max(1, parseInt(e.target.value, 10) || 6))}
              className="w-full h-9 px-2.5 rounded-xl vh-surface-alt outline-none text-xs font-bold tabular-nums"
              style={{ color: 'var(--vh-text)' }}
            />
          </div>
        </div>

        <div className="flex gap-2">
          <button
            onClick={resetTimer}
            className="w-11 h-11 rounded-xl vh-surface-alt flex items-center justify-center shrink-0"
            style={{ color: 'var(--vh-text-muted)' }}
          >
            <RotateCcw className="w-4 h-4" />
          </button>
          <motion.button
            whileTap={tapScale}
            onClick={() => {
              hapticMedium();
              if (phase === 'done') resetTimer();
              if (!running && soundOn) playBeep(880, 120);
              setRunning((r) => !r);
            }}
            className="flex-1 h-11 rounded-xl font-bold text-xs flex items-center justify-center gap-1.5"
            style={{ backgroundColor: 'var(--vh-accent)', color: 'var(--vh-accent-fg)' }}
          >
            {running ? (
              <>
                <Pause className="w-4 h-4" /> Пауза
              </>
            ) : (
              <>
                <Play className="w-4 h-4 fill-current" /> Старт
              </>
            )}
          </motion.button>
        </div>
      </div>

      {/* 2. Nutrition & Hydration */}
      <div className="vh-card p-4 space-y-3">
        <h3 className="text-sm font-extrabold flex items-center gap-1.5" style={{ color: 'var(--vh-text)' }}>
          <Apple className="w-4 h-4" style={{ color: 'var(--vh-ok)' }} />
          Вода и питание
        </h3>

        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="text-[10px] font-semibold block mb-1" style={{ color: 'var(--vh-text-muted)' }}>
              Время (часов)
            </label>
            <input
              type="number"
              step="0.5"
              min="0.5"
              max="12"
              inputMode="decimal"
              value={fuel.hours}
              onChange={(e) => setFuel({ ...fuel, hours: Math.max(0.5, parseFloat(e.target.value) || 1) })}
              className="w-full h-9 px-2.5 rounded-xl vh-surface-alt outline-none text-xs font-bold tabular-nums"
              style={{ color: 'var(--vh-text)' }}
            />
          </div>
          <div>
            <label className="text-[10px] font-semibold block mb-1" style={{ color: 'var(--vh-text-muted)' }}>
              Температура (°C)
            </label>
            <input
              type="number"
              inputMode="numeric"
              value={fuel.tempC}
              onChange={(e) => setFuel({ ...fuel, tempC: parseInt(e.target.value, 10) || 18 })}
              className="w-full h-9 px-2.5 rounded-xl vh-surface-alt outline-none text-xs font-bold tabular-nums"
              style={{ color: 'var(--vh-text)' }}
            />
          </div>
        </div>

        <div className="grid grid-cols-3 gap-1 p-1 rounded-2xl vh-surface-alt">
          {(
            [
              { id: 'easy', label: 'Легко' },
              { id: 'tempo', label: 'Темп' },
              { id: 'race', label: 'Интенсив' },
            ] as const
          ).map((i) => {
            const active = fuel.intensity === i.id;
            return (
              <motion.button
                key={i.id}
                whileTap={tapScale}
                onClick={() => {
                  if (fuel.intensity !== i.id) hapticLight();
                  setFuel({ ...fuel, intensity: i.id });
                }}
                className="relative h-8 rounded-xl text-[11px] font-bold transition-colors"
                style={{
                  color: active ? 'var(--vh-ok)' : 'var(--vh-text-muted)',
                }}
              >
                {active && (
                  <motion.span
                    layoutId="fuel-intensity-indicator"
                    transition={springSnappy}
                    className="absolute inset-0 rounded-xl border"
                    style={{
                      backgroundColor: 'var(--vh-surface)',
                      borderColor: 'var(--vh-ok)',
                    }}
                  />
                )}
                <span className="relative z-10">{i.label}</span>
              </motion.button>
            );
          })}
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div className="vh-surface-alt rounded-xl p-3 text-center">
            <p className="text-[10px] font-bold uppercase" style={{ color: 'var(--vh-text-muted)' }}>
              Вода ({mlPerHour} мл/ч)
            </p>
            <p className="font-display text-2xl font-black tabular-nums mt-0.5" style={{ color: 'var(--vh-text)' }}>
              <AnimatedNumber value={totalMl} decimals={0} />{' '}
              <span className="text-[11px] font-sans">мл</span>
            </p>
            <p className="text-[10px] font-bold" style={{ color: 'var(--vh-ok)' }}>
              ≈ {bottles} фляг (0.6 л)
            </p>
          </div>
          <div className="vh-surface-alt rounded-xl p-3 text-center">
            <p className="text-[10px] font-bold uppercase" style={{ color: 'var(--vh-text-muted)' }}>
              Углеводы ({carbsPerHour} г/ч)
            </p>
            <p className="font-display text-2xl font-black tabular-nums mt-0.5" style={{ color: 'var(--vh-accent)' }}>
              <AnimatedNumber value={totalCarbs} decimals={0} />{' '}
              <span className="text-[11px] font-sans">г</span>
            </p>
            <p className="text-[10px]" style={{ color: 'var(--vh-text-soft)' }}>
              гели / батончики / изотоник
            </p>
          </div>
        </div>
      </div>

      {/* 3. Bike Fit (Saddle Height) */}
      <div className="vh-card p-4 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-extrabold flex items-center gap-1.5" style={{ color: 'var(--vh-text)' }}>
            <Ruler className="w-4 h-4" style={{ color: 'var(--vh-accent)' }} />
            Посадка (высота седла)
          </h3>
          <span className="font-display text-2xl font-black tabular-nums" style={{ color: 'var(--vh-accent)' }}>
            <AnimatedNumber value={parseFloat(saddleHeightCm)} decimals={1} />{' '}
            <span className="text-[11px] font-sans font-bold">см</span>
          </span>
        </div>

        <div>
          <div className="flex justify-between text-xs mb-1">
            <span style={{ color: 'var(--vh-text-muted)' }}>Внутренняя длина ноги (inseam)</span>
            <span className="font-black tabular-nums" style={{ color: 'var(--vh-text)' }}>
              {inseamCm} см
            </span>
          </div>
          <input
            type="range"
            min={62}
            max={102}
            step={1}
            value={inseamCm}
            onChange={(e) => setInseamCm(Number(e.target.value))}
            className="w-full accent-[var(--vh-accent)]"
          />
        </div>

        <p className="text-[11px]" style={{ color: 'var(--vh-text-muted)' }}>
          Метод LeMond (`inseam × 0.883`): от центра каретки до верха седла. Примерный размер МТБ-рамы:{' '}
          <strong style={{ color: 'var(--vh-text)' }}>{frameSizeHint}</strong>.
        </p>
      </div>
    </div>
  );
}
