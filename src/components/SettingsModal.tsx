import { useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertCircle,
  Bell,
  CheckCircle2,
  Database,
  Download,
  HelpCircle,
  Loader2,
  Palette,
  RefreshCw,
  Shield,
  Smartphone,
  Upload,
  Users,
  X,
} from 'lucide-react';
import { db, exportBackup, importBackup } from '../db';
import { THEME_LIST } from '../themes';
import type { AppSettings, AuthSession, BackupData, DesignTheme, ThermalPreference } from '../types';

interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
  settings?: AppSettings;
  theme: DesignTheme;
  onChangeTheme: (theme: DesignTheme) => void;
  onOpenGuide: () => void;
  session: AuthSession | null;
  onOpenAccount: () => void;
  appVersion: string;
  checkingUpdates: boolean;
  onCheckUpdates: () => void;
}

export function SettingsModal({
  open,
  onClose,
  settings,
  theme,
  onChangeTheme,
  onOpenGuide,
  session,
  onOpenAccount,
  appVersion,
  checkingUpdates,
  onCheckUpdates,
}: SettingsModalProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [status, setStatus] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const handleExport = async () => {
    setBusy(true);
    setStatus(null);
    try {
      const data = await exportBackup();
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const dateStr = new Date().toISOString().slice(0, 10);
      a.href = url;
      a.download = `veloprushka-backup-${dateStr}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setStatus({ type: 'ok', text: 'Бэкап успешно скачан в JSON.' });
    } catch (err) {
      setStatus({
        type: 'err',
        text: err instanceof Error ? err.message : 'Ошибка экспорта данных.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusy(true);
    setStatus(null);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as BackupData;
      await importBackup(parsed);
      setStatus({ type: 'ok', text: 'Данные успешно восстановлены из бэкапа!' });
    } catch (err) {
      setStatus({
        type: 'err',
        text: err instanceof Error ? err.message : 'Не удалось прочитать JSON-файл.',
      });
    } finally {
      setBusy(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleThermalChange = async (pref: ThermalPreference) => {
    await db.settings.update('default', { thermalPref: pref });
  };

  const handleSplitNotifyChange = async (km: 0 | 1 | 5) => {
    await db.settings.update('default', { splitNotifyKm: km });
  };

  const handlePrivacyTrimChange = async (meters: 0 | 300 | 500) => {
    await db.settings.update('default', { privacyTrimMeters: meters });
  };

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="absolute inset-0 bg-black/50 backdrop-blur-sm"
          />

          <motion.div
            initial={{ y: '100%' }}
            animate={{ y: 0 }}
            exit={{ y: '100%' }}
            transition={{ type: 'spring', damping: 28, stiffness: 320 }}
            className="relative w-full max-w-md rounded-t-3xl sm:rounded-3xl p-5 safe-pb shadow-2xl max-h-[88vh] overflow-y-auto"
            style={{ backgroundColor: 'var(--vh-surface)', border: '1px solid var(--vh-border)' }}
          >
            <div className="flex items-center justify-between mb-5">
              <div>
                <h2 className="font-display text-2xl font-semibold" style={{ color: 'var(--vh-text)' }}>
                  Настройки
                </h2>
                <p className="text-xs" style={{ color: 'var(--vh-text-muted)' }}>
                  Тема оформления и локальные данные
                </p>
              </div>
              <button
                onClick={onClose}
                className="w-8 h-8 rounded-full vh-surface-alt flex items-center justify-center"
                style={{ color: 'var(--vh-text-muted)' }}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-4">
              {/* Friends Account card */}
              <button
                onClick={onOpenAccount}
                className="w-full vh-surface-alt rounded-2xl p-4 flex items-center gap-3 text-left transition active:scale-[0.99] border"
                style={{
                  borderColor: session ? 'var(--vh-accent)' : 'var(--vh-border)',
                }}
              >
                <div
                  className="w-10 h-10 rounded-full flex items-center justify-center shrink-0 font-display font-bold"
                  style={{
                    backgroundColor: session ? 'var(--vh-accent-soft)' : 'var(--vh-surface)',
                    color: 'var(--vh-accent)',
                  }}
                >
                  {session ? (
                    session.user.displayName.slice(0, 1).toUpperCase()
                  ) : (
                    <Users className="w-4.5 h-4.5" />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-bold truncate" style={{ color: 'var(--vh-text)' }}>
                    {session ? session.user.email : 'Аккаунт для друзей'}
                  </p>
                  <p className="text-[11px] truncate" style={{ color: 'var(--vh-text-muted)' }}>
                    {session
                      ? 'Облачная синхронизация с NAS и список друзей'
                      : 'Войти или зарегистрироваться для синхронизации'}
                  </p>
                </div>
              </button>

              {/* Theme Picker */}
              <div className="vh-surface-alt rounded-2xl p-4 space-y-2.5">
                <div
                  className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.1em]"
                  style={{ color: 'var(--vh-text-muted)' }}
                >
                  <Palette className="w-3.5 h-3.5" style={{ color: 'var(--vh-accent)' }} />
                  Оформление (3 варианта)
                </div>
                <div className="space-y-2">
                  {THEME_LIST.map((t) => {
                    const active = theme === t.id;
                    return (
                      <button
                        key={t.id}
                        onClick={() => onChangeTheme(t.id)}
                        className="w-full p-3 rounded-xl border flex items-center justify-between transition text-left"
                        style={{
                          backgroundColor: 'var(--vh-surface)',
                          borderColor: active ? 'var(--vh-accent)' : 'var(--vh-border)',
                        }}
                      >
                        <div>
                          <p className="text-xs font-bold" style={{ color: 'var(--vh-text)' }}>
                            {t.index} · {t.name}
                          </p>
                          <p className="text-[11px]" style={{ color: 'var(--vh-text-muted)' }}>
                            {t.subtitle}
                          </p>
                        </div>
                        <div className="flex items-center gap-1">
                          {t.swatches.map((hex, i) => (
                            <span
                              key={i}
                              className="w-4 h-4 rounded-full border border-black/15"
                              style={{ backgroundColor: hex }}
                            />
                          ))}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Split Notifications for Smartwatch */}
              <div className="vh-surface-alt rounded-2xl p-4 space-y-2.5">
                <div
                  className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.1em]"
                  style={{ color: 'var(--vh-text-muted)' }}
                >
                  <Bell className="w-3.5 h-3.5" style={{ color: 'var(--vh-accent)' }} />
                  Уведомления-сплиты (часы)
                </div>
                <p className="text-[11px] leading-relaxed" style={{ color: 'var(--vh-text-muted)' }}>
                  Отправлять уведомление со скоростью и временем для дублирования на смарт-часы.
                </p>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      { id: 0, label: 'Выкл' },
                      { id: 1, label: '1 км' },
                      { id: 5, label: '5 км' },
                    ] as const
                  ).map((opt) => {
                    const active = (settings?.splitNotifyKm ?? 5) === opt.id;
                    return (
                      <button
                        key={opt.id}
                        onClick={() => handleSplitNotifyChange(opt.id)}
                        className="py-2 px-2 rounded-xl text-xs font-semibold border transition"
                        style={{
                          backgroundColor: active ? 'var(--vh-accent-soft)' : 'var(--vh-surface)',
                          borderColor: active ? 'var(--vh-accent)' : 'var(--vh-border)',
                          color: active ? 'var(--vh-accent)' : 'var(--vh-text-muted)',
                        }}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Privacy Zone (trim start/finish on share/export) */}
              <div className="vh-surface-alt rounded-2xl p-4 space-y-2.5">
                <div
                  className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.1em]"
                  style={{ color: 'var(--vh-text-muted)' }}
                >
                  <Shield className="w-3.5 h-3.5" style={{ color: 'var(--vh-ok)' }} />
                  Приватная зона
                </div>
                <p className="text-[11px] leading-relaxed" style={{ color: 'var(--vh-text-muted)' }}>
                  Скрывать старт и финиш при публикации в соцсеть или экспорте карточки, чтобы не светить адрес дома.
                </p>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      { id: 0, label: 'Выкл' },
                      { id: 300, label: '300 м' },
                      { id: 500, label: '500 м' },
                    ] as const
                  ).map((opt) => {
                    const active = (settings?.privacyTrimMeters ?? 0) === opt.id;
                    return (
                      <button
                        key={opt.id}
                        onClick={() => handlePrivacyTrimChange(opt.id)}
                        className="py-2 px-2 rounded-xl text-xs font-semibold border transition"
                        style={{
                          backgroundColor: active ? 'var(--vh-ok-soft)' : 'var(--vh-surface)',
                          borderColor: active ? 'var(--vh-ok)' : 'var(--vh-border)',
                          color: active ? 'var(--vh-ok)' : 'var(--vh-text-muted)',
                        }}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Thermal preference */}
              <div className="vh-surface-alt rounded-2xl p-4">
                <p
                  className="text-xs font-semibold uppercase tracking-[0.1em] mb-3"
                  style={{ color: 'var(--vh-text-muted)' }}
                >
                  Комфорт температуры
                </p>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      { id: 'cold', label: 'Мерзляк' },
                      { id: 'normal', label: 'Нормально' },
                      { id: 'hot', label: 'Жарко' },
                    ] as const
                  ).map((opt) => {
                    const active = (settings?.thermalPref ?? 'normal') === opt.id;
                    return (
                      <button
                        key={opt.id}
                        onClick={() => handleThermalChange(opt.id)}
                        className="py-2 px-2 rounded-xl text-xs font-semibold border transition"
                        style={{
                          backgroundColor: active ? 'var(--vh-accent-soft)' : 'var(--vh-surface)',
                          borderColor: active ? 'var(--vh-accent)' : 'var(--vh-border)',
                          color: active ? 'var(--vh-accent)' : 'var(--vh-text-muted)',
                        }}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Backup / Restore */}
              <div className="vh-surface-alt rounded-2xl p-4 space-y-3">
                <div
                  className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.1em]"
                  style={{ color: 'var(--vh-text-muted)' }}
                >
                  <Database className="w-3.5 h-3.5" style={{ color: 'var(--vh-accent)' }} />
                  Резервное копирование
                </div>
                <p className="text-xs leading-relaxed" style={{ color: 'var(--vh-text-muted)' }}>
                  Все поездки, велосипеды, компоненты и история ТО хранятся локально в IndexedDB.
                </p>

                <button
                  onClick={handleExport}
                  disabled={busy}
                  className="w-full h-11 rounded-xl font-semibold text-xs flex items-center justify-center gap-2 active:scale-[0.98] transition disabled:opacity-50"
                  style={{ backgroundColor: 'var(--vh-accent)', color: 'var(--vh-accent-fg)' }}
                >
                  <Download className="w-4 h-4" />
                  Экспорт бэкапа (JSON)
                </button>

                <input
                  ref={fileInputRef}
                  type="file"
                  accept="application/json,.json"
                  onChange={handleImportFile}
                  className="hidden"
                />
                <button
                  onClick={() => fileInputRef.current?.click()}
                  disabled={busy}
                  className="w-full h-11 rounded-xl font-semibold text-xs flex items-center justify-center gap-2 active:scale-[0.98] transition disabled:opacity-50"
                  style={{
                    backgroundColor: 'var(--vh-surface)',
                    border: '1px solid var(--vh-border)',
                    color: 'var(--vh-text)',
                  }}
                >
                  <Upload className="w-4 h-4" style={{ color: 'var(--vh-accent)' }} />
                  Импорт бэкапа
                </button>

                {status && (
                  <div
                    className="flex items-start gap-2 rounded-xl p-3 text-xs border"
                    style={{
                      backgroundColor: status.type === 'ok' ? 'var(--vh-ok-soft)' : 'var(--vh-danger-soft)',
                      borderColor: status.type === 'ok' ? 'var(--vh-ok)' : 'var(--vh-danger)',
                      color: status.type === 'ok' ? 'var(--vh-ok)' : 'var(--vh-danger)',
                    }}
                  >
                    {status.type === 'ok' ? (
                      <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                    ) : (
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    )}
                    <span>{status.text}</span>
                  </div>
                )}
              </div>

              <div className="vh-surface-alt rounded-2xl p-4 flex items-start gap-3">
                <Smartphone className="w-4.5 h-4.5 shrink-0 mt-0.5" style={{ color: 'var(--vh-text-muted)' }} />
                <div>
                  <p className="text-xs font-semibold" style={{ color: 'var(--vh-text)' }}>
                    Установка на телефон (PWA)
                  </p>
                  <p className="text-[11px] leading-relaxed mt-1" style={{ color: 'var(--vh-text-muted)' }}>
                    Через меню браузера выберите «На экран «Домой»» (iOS Safari) или «Установить
                    приложение» (Android / Chrome).
                  </p>
                </div>
              </div>

              <button
                onClick={onOpenGuide}
                className="w-full h-11 rounded-2xl vh-surface-alt text-xs font-bold flex items-center justify-center gap-2 transition"
                style={{ color: 'var(--vh-text)' }}
              >
                <HelpCircle className="w-4 h-4" style={{ color: 'var(--vh-accent)' }} />
                Гайд по приложению
              </button>

              <div className="vh-surface-alt rounded-2xl p-4 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span
                    className="text-xs font-semibold"
                    style={{ color: 'var(--vh-text)' }}
                  >
                    Версия приложения
                  </span>
                  <span
                    className="text-xs font-bold tabular-nums"
                    style={{ color: 'var(--vh-accent)' }}
                  >
                    v{appVersion}
                  </span>
                </div>
                <button
                  onClick={onCheckUpdates}
                  disabled={checkingUpdates}
                  className="w-full h-10 rounded-xl font-semibold text-xs flex items-center justify-center gap-2 active:scale-[0.98] transition disabled:opacity-60"
                  style={{
                    backgroundColor: 'var(--vh-surface)',
                    border: '1px solid var(--vh-border)',
                    color: 'var(--vh-text)',
                  }}
                >
                  {checkingUpdates ? (
                    <Loader2 className="w-4 h-4 animate-spin" style={{ color: 'var(--vh-accent)' }} />
                  ) : (
                    <RefreshCw className="w-4 h-4" style={{ color: 'var(--vh-accent)' }} />
                  )}
                  {checkingUpdates ? 'Проверяем обновления...' : 'Проверить обновления'}
                </button>
              </div>

              <p
                className="text-center text-[11px] tabular-nums pt-1"
                style={{ color: 'var(--vh-text-soft)' }}
              >
                VELOPRUSHKA v{appVersion}
              </p>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
