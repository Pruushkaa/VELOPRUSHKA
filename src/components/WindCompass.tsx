import { motion } from 'framer-motion';
import { getWindDirectionLabel, getWindHint } from '../services/weather';
import { THEMES } from '../themes';
import type { DesignTheme } from '../types';

interface WindCompassProps {
  speedMs: number;
  directionDeg: number;
  theme: DesignTheme;
}

export function WindCompass({ speedMs, directionDeg, theme }: WindCompassProps) {
  const cfg = THEMES[theme];
  const dirLabel = getWindDirectionLabel(directionDeg);
  const hint = getWindHint(speedMs);
  const arrowAngle = (directionDeg + 180) % 360;

  return (
    <div className="vh-card p-4 flex flex-col justify-between h-full">
      <div className="flex items-center justify-between mb-2">
        <span
          className="text-[11px] font-semibold uppercase tracking-[0.12em]"
          style={{ color: 'var(--vh-text-muted)' }}
        >
          Ветер
        </span>
        <span
          className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full tabular-nums vh-surface-alt"
          style={{ color: 'var(--vh-text)' }}
        >
          {dirLabel} · {Math.round(directionDeg)}°
        </span>
      </div>

      <div className="flex items-center gap-4 my-1">
        <div className="relative w-18 h-18 shrink-0">
          <svg viewBox="0 0 100 100" className="w-full h-full">
            <circle cx="50" cy="50" r="44" stroke={cfg.ringStroke} strokeWidth="1.5" fill={cfg.compassBg} />
            <circle cx="50" cy="50" r="33" stroke={cfg.ringStroke} strokeWidth="1" strokeDasharray="2 4" fill="none" />
            <text x="50" y="16" textAnchor="middle" fill={cfg.accentHex} fontSize="10" fontWeight="700">С</text>
            <text x="86" y="53.5" textAnchor="middle" fill={cfg.compassTickMuted} fontSize="9" fontWeight="600">В</text>
            <text x="50" y="92" textAnchor="middle" fill={cfg.compassTickMuted} fontSize="9" fontWeight="600">Ю</text>
            <text x="14" y="53.5" textAnchor="middle" fill={cfg.compassTickMuted} fontSize="9" fontWeight="600">З</text>
          </svg>
          <motion.div
            className="absolute inset-0 flex items-center justify-center"
            animate={{ rotate: arrowAngle }}
            transition={{ type: 'spring', stiffness: 120, damping: 18 }}
          >
            <svg viewBox="0 0 100 100" className="w-full h-full">
              <path d="M50 22 L58 53 L50 47 L42 53 Z" fill={cfg.accentHex} />
              <path
                d="M50 75 L50 47"
                stroke={cfg.accentHex}
                strokeWidth="2.5"
                strokeLinecap="round"
                opacity="0.4"
              />
              <circle cx="50" cy="50" r="3.5" fill={cfg.compassBg} stroke={cfg.accentHex} strokeWidth="2" />
            </svg>
          </motion.div>
        </div>

        <div className="min-w-0">
          <div className="flex items-baseline gap-1.5">
            <span
              className="font-display text-3xl font-extrabold tabular-nums leading-none"
              style={{ color: 'var(--vh-text)' }}
            >
              {speedMs.toFixed(1)}
            </span>
            <span className="text-xs font-medium" style={{ color: 'var(--vh-text-muted)' }}>
              м/с
            </span>
          </div>
          <p className="text-xs leading-snug mt-1.5" style={{ color: 'var(--vh-text-muted)' }}>
            {hint}
          </p>
        </div>
      </div>
    </div>
  );
}
