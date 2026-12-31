import { Settings, User } from 'lucide-react';
import { resolveMediaUrl } from '../services/social';
import { THEMES } from '../themes';
import type { AuthSession, Bike, DesignTheme } from '../types';

interface HeaderProps {
  activeBike?: Bike;
  theme: DesignTheme;
  session: AuthSession | null;
  socialActive?: boolean;
  onOpenAccount: () => void;
  onOpenSettings: () => void;
}

export function Header({
  activeBike,
  theme,
  session,
  socialActive,
  onOpenAccount,
  onOpenSettings,
}: HeaderProps) {
  const cfg = THEMES[theme];
  const avatarUrl = session ? resolveMediaUrl(session.serverUrl, session.user.avatarUrl) : null;
  return (
    <header
      className="sticky top-0 z-30 safe-pt backdrop-blur-xl border-b transition-colors duration-300"
      style={{
        backgroundColor: 'var(--vh-nav-bg)',
        borderColor: 'var(--vh-border)',
      }}
    >
      <div className="max-w-md mx-auto px-4 h-15 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div
            className="w-9 h-9 rounded-full flex items-center justify-center shrink-0"
            style={{
              backgroundColor: 'var(--vh-surface)',
              border: '1px solid var(--vh-border)',
            }}
          >
            <svg viewBox="0 0 32 32" className="w-5 h-5" fill="none">
              <circle cx="16" cy="16" r="10.5" stroke={cfg.ringStroke} strokeWidth="2" />
              <path
                d="M11 12.5 L16 21.5 L21 12.5"
                stroke="var(--vh-text)"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <circle cx="16" cy="21.5" r="2" fill={cfg.accentHex} />
            </svg>
          </div>
          <div>
            <h1
              className="font-display text-lg font-black tracking-tight leading-none uppercase"
              style={{ color: 'var(--vh-text)' }}
            >
              VELO<span style={{ color: 'var(--vh-accent)' }}>PRUSHKA</span>
            </h1>
            {activeBike && (
              <p
                className="text-[11px] leading-tight mt-0.5 flex items-center gap-1.5"
                style={{ color: 'var(--vh-text-muted)' }}
              >
                <span className="truncate max-w-[140px]">{activeBike.name}</span>
                <span style={{ color: 'var(--vh-text-soft)' }}>·</span>
                <span className="tabular-nums font-semibold" style={{ color: 'var(--vh-text)' }}>
                  {Math.round(activeBike.totalKm).toLocaleString('ru-RU')} км
                </span>
              </p>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={onOpenAccount}
            aria-label={session ? `Профиль ${session.user.displayName}` : 'Профиль и сообщество'}
            className={`w-9 h-9 rounded-full overflow-hidden flex items-center justify-center active:scale-95 transition text-xs font-bold ${
              socialActive ? 'ring-2 ring-offset-1' : ''
            }`}
            style={{
              backgroundColor: session ? 'var(--vh-accent-soft)' : 'var(--vh-surface)',
              border: `1px solid ${session || socialActive ? 'var(--vh-accent)' : 'var(--vh-border)'}`,
              color: session ? 'var(--vh-accent)' : 'var(--vh-text-muted)',
              // ring color via CSS var
              ['--tw-ring-color' as string]: 'var(--vh-accent)',
            }}
          >
            {avatarUrl ? (
              <img src={avatarUrl} alt={session?.user.displayName || 'Аватар'} className="w-full h-full object-cover" />
            ) : session ? (
              session.user.displayName.slice(0, 1).toUpperCase()
            ) : (
              <User className="w-4 h-4" />
            )}
          </button>
          <button
            onClick={onOpenSettings}
            aria-label="Настройки"
            className="w-9 h-9 rounded-full flex items-center justify-center active:scale-95 transition"
            style={{
              backgroundColor: 'var(--vh-surface)',
              border: '1px solid var(--vh-border)',
              color: 'var(--vh-text-muted)',
            }}
          >
            <Settings className="w-4 h-4" />
          </button>
        </div>
      </div>
    </header>
  );
}
