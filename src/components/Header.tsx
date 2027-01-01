import { Loader2, Settings, User } from 'lucide-react';
import { resolveMediaUrl } from '../services/social';
import { THEMES } from '../themes';
import type { AuthSession, Bike, DesignTheme } from '../types';

interface HeaderProps {
  activeBike?: Bike;
  theme: DesignTheme;
  session: AuthSession | null;
  appVersion: string;
  checkingUpdates?: boolean;
  hasUpdate?: boolean;
  latestVersion?: string | null;
  socialActive?: boolean;
  onOpenAccount: () => void;
  onOpenSettings: () => void;
  onCheckUpdates?: () => void;
}

export function Header({
  activeBike,
  theme,
  session,
  appVersion,
  checkingUpdates = false,
  hasUpdate = false,
  latestVersion = null,
  socialActive,
  onOpenAccount,
  onOpenSettings,
  onCheckUpdates,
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
            <svg viewBox="0 0 24 24" className="w-5 h-5" fill="none" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="5.5" cy="15.5" r="3.5" stroke="var(--vh-text)" strokeWidth="1.8" />
              <circle cx="18.5" cy="15.5" r="3.5" stroke="var(--vh-text)" strokeWidth="1.8" />
              <path
                d="M5.5 15.5 10 9.5h5.5l3 6M5.5 15.5H12L10 9.5M15.5 9.5 12 15.5"
                stroke="var(--vh-text)"
                strokeWidth="1.7"
              />
              <path d="M10 9.5 9.2 7.5" stroke="var(--vh-text)" strokeWidth="1.7" />
              <path d="M7.6 7.5h3" stroke={cfg.accentHex} strokeWidth="2" />
              <path d="M15.5 9.5 14.8 7.5h2.2" stroke={cfg.accentHex} strokeWidth="2" />
              <circle cx="12" cy="15.5" r="1.2" fill={cfg.accentHex} stroke="none" />
            </svg>
          </div>
          <div>
            <div className="flex items-center gap-1.5">
              <h1
                className="font-display text-lg font-black tracking-tight leading-none uppercase"
                style={{ color: 'var(--vh-text)' }}
              >
                VELO<span style={{ color: 'var(--vh-accent)' }}>PRUSHKA</span>
              </h1>
              <button
                type="button"
                onClick={onCheckUpdates}
                disabled={checkingUpdates || !onCheckUpdates}
                title={
                  hasUpdate && latestVersion
                    ? `Доступна новая версия v${latestVersion} — нажмите, чтобы обновить`
                    : 'Нажмите, чтобы проверить последнюю версию'
                }
                className="relative inline-flex items-center gap-1 text-[10px] font-bold tabular-nums px-1.5 py-0.5 rounded-md leading-none active:scale-95 transition disabled:opacity-80"
                style={{
                  backgroundColor: hasUpdate ? 'var(--vh-accent-soft)' : 'var(--vh-surface-alt)',
                  color: hasUpdate ? 'var(--vh-accent)' : 'var(--vh-text-muted)',
                  border: `1px solid ${hasUpdate ? 'var(--vh-accent)' : 'var(--vh-border)'}`,
                }}
              >
                {checkingUpdates ? (
                  <Loader2 className="w-2.5 h-2.5 animate-spin" />
                ) : hasUpdate ? (
                  <span
                    className="w-1.5 h-1.5 rounded-full animate-pulse"
                    style={{ backgroundColor: 'var(--vh-accent)' }}
                  />
                ) : null}
                <span>
                  {hasUpdate && latestVersion ? `v${appVersion} → v${latestVersion}` : `v${appVersion}`}
                </span>
              </button>
            </div>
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
