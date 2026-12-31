import { motion } from 'framer-motion';
import { THEME_LIST } from '../themes';
import type { DesignTheme } from '../types';

interface ThemeSwitcherProps {
  current: DesignTheme;
  onChange: (theme: DesignTheme) => void;
}

export function ThemeSwitcher({ current, onChange }: ThemeSwitcherProps) {
  return (
    <div className="vh-surface-alt rounded-2xl p-1 flex items-center gap-1">
      {THEME_LIST.map((theme) => {
        const active = current === theme.id;
        return (
          <button
            key={theme.id}
            onClick={() => onChange(theme.id)}
            className="relative flex-1 h-9 rounded-xl flex items-center justify-center gap-1.5 text-xs font-semibold transition-colors z-0"
            style={{ color: active ? 'var(--vh-text)' : 'var(--vh-text-muted)' }}
          >
            {active && (
              <motion.span
                layoutId="theme-pill"
                transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                className="absolute inset-0 rounded-xl shadow-sm -z-10"
                style={{
                  backgroundColor: 'var(--vh-surface)',
                  border: '1px solid var(--vh-border)',
                }}
              />
            )}
            <span
              className="w-2.5 h-2.5 rounded-full shrink-0 border"
              style={{
                backgroundColor: theme.accentHex,
                borderColor: active ? 'rgba(0,0,0,0.12)' : 'transparent',
              }}
            />
            <span className="tabular-nums opacity-60 text-[10px]">{theme.index}</span>
            <span>{theme.name}</span>
          </button>
        );
      })}
    </div>
  );
}
