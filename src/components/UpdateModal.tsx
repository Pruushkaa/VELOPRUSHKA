import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  X,
} from 'lucide-react';
import {
  cancelApkDownload,
  downloadAndInstallApk,
  formatBytesMb,
  installDownloadedApk,
  openUnknownSourcesSettings,
  type AppUpdateInfo,
  type DownloadProgress,
} from '../services/updater';

interface UpdateModalProps {
  open: boolean;
  currentVersion: string;
  update: AppUpdateInfo | null;
  onDismissForToday: (version: string) => void;
  onClose: () => void;
}

type ModalPhase = 'idle' | 'downloading' | 'permission_required' | 'installing' | 'error';

export function UpdateModal({
  open,
  currentVersion,
  update,
  onDismissForToday,
  onClose,
}: UpdateModalProps) {
  const [phase, setPhase] = useState<ModalPhase>('idle');
  const [progress, setProgress] = useState<DownloadProgress>({
    downloadedBytes: 0,
    totalBytes: 0,
    percent: 0,
  });
  const [errorText, setErrorText] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setPhase('idle');
      setProgress({
        downloadedBytes: 0,
        totalBytes: update?.apkSizeBytes ?? 0,
        percent: 0,
      });
      setErrorText(null);
    }
  }, [open, update?.version, update?.apkSizeBytes]);

  if (!update) return null;

  const handleLater = async () => {
    if (phase === 'downloading') {
      await cancelApkDownload();
      setPhase('idle');
      return;
    }
    onDismissForToday(update.version);
    onClose();
  };

  const handleStartUpdate = async () => {
    setErrorText(null);
    setPhase('downloading');
    setProgress({
      downloadedBytes: 0,
      totalBytes: update.apkSizeBytes,
      percent: 0,
    });

    try {
      const result = await downloadAndInstallApk(update, (p) => {
        setProgress(p);
      });

      if (result.status === 'cancelled') {
        setPhase('idle');
        return;
      }

      if (result.status === 'permission_required') {
        setPhase('permission_required');
        return;
      }

      if (result.status === 'browser_download') {
        setPhase('idle');
        onClose();
        return;
      }

      setPhase('installing');
    } catch (err) {
      setPhase('error');
      setErrorText(
        err instanceof Error ? err.message : 'Не удалось скачать обновление.'
      );
    }
  };

  const handleRetryInstall = async () => {
    setErrorText(null);
    try {
      const result = await installDownloadedApk();
      if (result.status === 'permission_required') {
        setPhase('permission_required');
      } else {
        setPhase('installing');
      }
    } catch (err) {
      setPhase('error');
      setErrorText(
        err instanceof Error ? err.message : 'Не удалось запустить установщик.'
      );
    }
  };

  const handleOpenSettings = async () => {
    try {
      await openUnknownSourcesSettings();
    } catch (err) {
      setErrorText(
        err instanceof Error ? err.message : 'Не удалось открыть настройки.'
      );
    }
  };

  const totalBytesForUi =
    progress.totalBytes > 0 ? progress.totalBytes : update.apkSizeBytes;

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center p-0 sm:p-4">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={phase === 'downloading' ? undefined : handleLater}
            className="absolute inset-0 bg-black/55 backdrop-blur-sm"
          />

          <motion.div
            initial={{ y: '100%', opacity: 0.9 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: '100%', opacity: 0.9 }}
            transition={{ type: 'spring', damping: 28, stiffness: 320 }}
            className="relative w-full max-w-md rounded-t-3xl sm:rounded-3xl p-5 safe-pb shadow-2xl max-h-[88vh] overflow-y-auto"
            style={{
              backgroundColor: 'var(--vh-surface)',
              border: '1px solid var(--vh-border)',
            }}
          >
            {/* Header */}
            <div className="flex items-start justify-between gap-3 mb-4">
              <div className="flex items-center gap-3 min-w-0">
                <div
                  className="w-11 h-11 rounded-2xl flex items-center justify-center shrink-0"
                  style={{
                    backgroundColor: 'var(--vh-accent-soft)',
                    color: 'var(--vh-accent)',
                  }}
                >
                  <Sparkles className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h2
                    className="font-display text-xl font-semibold leading-tight"
                    style={{ color: 'var(--vh-text)' }}
                  >
                    Доступно обновление
                  </h2>
                  <p
                    className="text-xs mt-0.5 tabular-nums"
                    style={{ color: 'var(--vh-text-muted)' }}
                  >
                    v{currentVersion} →{' '}
                    <span className="font-bold" style={{ color: 'var(--vh-accent)' }}>
                      v{update.version}
                    </span>
                    {update.apkSizeBytes > 0 ? ` · ${formatBytesMb(update.apkSizeBytes)}` : ''}
                  </p>
                </div>
              </div>
              {phase !== 'downloading' && (
                <button
                  onClick={handleLater}
                  aria-label="Закрыть"
                  className="w-8 h-8 rounded-full vh-surface-alt flex items-center justify-center shrink-0"
                  style={{ color: 'var(--vh-text-muted)' }}
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            {/* Changelog */}
            <div className="vh-surface-alt rounded-2xl p-4 mb-4">
              <p
                className="text-[11px] font-semibold uppercase tracking-[0.1em] mb-2"
                style={{ color: 'var(--vh-text-muted)' }}
              >
                Что нового
              </p>
              <div
                className="text-xs leading-relaxed whitespace-pre-wrap max-h-44 overflow-y-auto pr-1"
                style={{ color: 'var(--vh-text)' }}
              >
                {update.body || 'Улучшения стабильности и исправление ошибок.'}
              </div>
            </div>

            {/* Download progress */}
            {phase === 'downloading' && (
              <div
                className="rounded-2xl p-4 mb-4 border space-y-2.5"
                style={{
                  backgroundColor: 'var(--vh-surface-alt)',
                  borderColor: 'var(--vh-accent)',
                }}
              >
                <div className="flex items-center justify-between text-xs font-semibold tabular-nums">
                  <span style={{ color: 'var(--vh-text)' }}>Загрузка APK...</span>
                  <span style={{ color: 'var(--vh-accent)' }}>{progress.percent}%</span>
                </div>
                <div
                  className="w-full h-2.5 rounded-full overflow-hidden"
                  style={{ backgroundColor: 'var(--vh-border)' }}
                >
                  <motion.div
                    className="h-full rounded-full"
                    style={{ backgroundColor: 'var(--vh-accent)' }}
                    initial={{ width: 0 }}
                    animate={{ width: `${Math.max(2, Math.min(100, progress.percent))}%` }}
                    transition={{ ease: 'easeOut', duration: 0.15 }}
                  />
                </div>
                <p
                  className="text-[11px] tabular-nums"
                  style={{ color: 'var(--vh-text-muted)' }}
                >
                  {formatBytesMb(progress.downloadedBytes)}
                  {totalBytesForUi > 0 ? ` / ${formatBytesMb(totalBytesForUi)}` : ''}
                </p>
              </div>
            )}

            {/* Unknown sources permission needed */}
            {phase === 'permission_required' && (
              <div
                className="rounded-2xl p-4 mb-4 border flex items-start gap-3"
                style={{
                  backgroundColor: 'var(--vh-accent-soft)',
                  borderColor: 'var(--vh-accent)',
                }}
              >
                <ShieldAlert
                  className="w-5 h-5 shrink-0 mt-0.5"
                  style={{ color: 'var(--vh-accent)' }}
                />
                <div className="space-y-1.5">
                  <p className="text-xs font-bold" style={{ color: 'var(--vh-text)' }}>
                    Требуется разрешение на установку
                  </p>
                  <p
                    className="text-[11px] leading-relaxed"
                    style={{ color: 'var(--vh-text-muted)' }}
                  >
                    APK уже скачан. Разрешите установку из неизвестных источников для VELOPRUSHKA в
                    открывшихся настройках Android, затем нажмите «Установить».
                  </p>
                </div>
              </div>
            )}

            {/* Installing */}
            {phase === 'installing' && (
              <div
                className="rounded-2xl p-3.5 mb-4 border flex items-center gap-2.5 text-xs"
                style={{
                  backgroundColor: 'var(--vh-ok-soft)',
                  borderColor: 'var(--vh-ok)',
                  color: 'var(--vh-ok)',
                }}
              >
                <CheckCircle2 className="w-4.5 h-4.5 shrink-0" />
                <span>Запущен системный установщик Android.</span>
              </div>
            )}

            {/* Error */}
            {phase === 'error' && errorText && (
              <div
                className="rounded-2xl p-3.5 mb-4 border flex items-start gap-2.5 text-xs"
                style={{
                  backgroundColor: 'var(--vh-danger-soft)',
                  borderColor: 'var(--vh-danger)',
                  color: 'var(--vh-danger)',
                }}
              >
                <AlertCircle className="w-4.5 h-4.5 shrink-0 mt-0.5" />
                <span>{errorText}</span>
              </div>
            )}

            {/* Buttons */}
            <div className="flex flex-col gap-2">
              {phase === 'idle' && (
                <>
                  <button
                    onClick={handleStartUpdate}
                    className="w-full h-11 rounded-xl font-semibold text-xs flex items-center justify-center gap-2 active:scale-[0.98] transition"
                    style={{
                      backgroundColor: 'var(--vh-accent)',
                      color: 'var(--vh-accent-fg)',
                    }}
                  >
                    <Download className="w-4 h-4" />
                    Обновить
                  </button>
                  <button
                    onClick={handleLater}
                    className="w-full h-10 rounded-xl font-semibold text-xs vh-surface-alt active:scale-[0.98] transition"
                    style={{ color: 'var(--vh-text-muted)' }}
                  >
                    Позже
                  </button>
                </>
              )}

              {phase === 'downloading' && (
                <button
                  onClick={handleLater}
                  className="w-full h-10 rounded-xl font-semibold text-xs vh-surface-alt active:scale-[0.98] transition"
                  style={{ color: 'var(--vh-text-muted)' }}
                >
                  Отмена
                </button>
              )}

              {phase === 'permission_required' && (
                <>
                  <button
                    onClick={handleRetryInstall}
                    className="w-full h-11 rounded-xl font-semibold text-xs flex items-center justify-center gap-2 active:scale-[0.98] transition"
                    style={{
                      backgroundColor: 'var(--vh-accent)',
                      color: 'var(--vh-accent-fg)',
                    }}
                  >
                    <Download className="w-4 h-4" />
                    Установить
                  </button>
                  <button
                    onClick={handleOpenSettings}
                    className="w-full h-10 rounded-xl font-semibold text-xs vh-surface-alt active:scale-[0.98] transition"
                    style={{ color: 'var(--vh-text)' }}
                  >
                    Открыть настройки разрешений
                  </button>
                </>
              )}

              {phase === 'installing' && (
                <>
                  <button
                    onClick={handleRetryInstall}
                    className="w-full h-11 rounded-xl font-semibold text-xs flex items-center justify-center gap-2 active:scale-[0.98] transition"
                    style={{
                      backgroundColor: 'var(--vh-accent)',
                      color: 'var(--vh-accent-fg)',
                    }}
                  >
                    <RefreshCw className="w-4 h-4" />
                    Открыть установщик снова
                  </button>
                  <button
                    onClick={onClose}
                    className="w-full h-10 rounded-xl font-semibold text-xs vh-surface-alt active:scale-[0.98] transition"
                    style={{ color: 'var(--vh-text-muted)' }}
                  >
                    Закрыть
                  </button>
                </>
              )}

              {phase === 'error' && (
                <>
                  <button
                    onClick={handleStartUpdate}
                    className="w-full h-11 rounded-xl font-semibold text-xs flex items-center justify-center gap-2 active:scale-[0.98] transition"
                    style={{
                      backgroundColor: 'var(--vh-accent)',
                      color: 'var(--vh-accent-fg)',
                    }}
                  >
                    <RefreshCw className="w-4 h-4" />
                    Повторить
                  </button>
                  <button
                    onClick={handleLater}
                    className="w-full h-10 rounded-xl font-semibold text-xs vh-surface-alt active:scale-[0.98] transition"
                    style={{ color: 'var(--vh-text-muted)' }}
                  >
                    Позже
                  </button>
                </>
              )}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
