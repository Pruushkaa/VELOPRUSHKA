import { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { CloudUpload, RefreshCw, Trash2, WifiOff } from 'lucide-react';
import { springSmooth } from '../lib/motion';
import {
  apiClient,
  getNetworkConfig,
  realtimeClient,
  reportTransportSuccess,
  syncQueue,
  useNetworkUiState,
} from '../network';

interface NetworkStatusBannerProps {
  onRetry?: () => void;
}

export function NetworkStatusBanner({ onRetry }: NetworkStatusBannerProps) {
  const { isOffline, isReconnecting, hasPendingSync, queue } = useNetworkUiState();
  const [expanded, setExpanded] = useState(false);

  const activeCount = queue.activeCount;
  const visible = isOffline || isReconnecting || hasPendingSync;
  const isSpinning = !isOffline && (isReconnecting || queue.isFlushing);

  let label = '';
  if (isOffline) {
    label =
      activeCount > 0
        ? `Нет связи с сервером · очередь: ${activeCount}`
        : 'Нет связи с сервером · офлайн-режим';
  } else if (queue.isFlushing) {
    label = `Синхронизация данных (${Math.max(1, activeCount)})...`;
  } else if (isReconnecting) {
    label =
      activeCount > 0
        ? `Переподключение · очередь: ${activeCount}`
        : 'Переподключение к серверу...';
  } else {
    label = `Ожидает отправки: ${activeCount}`;
  }

  const handleAction = async () => {
    const { API_URL } = getNetworkConfig();
    const probe = await apiClient.probe(`${API_URL}/api/health`, { timeoutMs: 5_000 });
    if (probe.ok) {
      reportTransportSuccess();
    }
    realtimeClient.forceReconnect();
    void syncQueue.flush({ manual: true });
    onRetry?.();
  };

  const handleClearQueue = async () => {
    await syncQueue.clearQueue();
    setExpanded(false);
  };

  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          initial={{ opacity: 0, y: -12 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -12 }}
          transition={springSmooth}
          className="fixed top-2 left-1/2 -translate-x-1/2 z-[90] w-[calc(100%-2rem)] max-w-sm safe-pt pointer-events-none"
          role="status"
          aria-live="polite"
        >
          <div
            className="pointer-events-auto rounded-2xl border shadow-lg backdrop-blur-md text-[11px] font-semibold overflow-hidden"
            style={{
              backgroundColor: isOffline ? 'var(--vh-danger-soft)' : 'var(--vh-warn-soft)',
              borderColor: isOffline ? 'var(--vh-danger)' : 'var(--vh-warn)',
              color: isOffline ? 'var(--vh-danger)' : 'var(--vh-warn)',
            }}
          >
            <div className="flex items-center justify-between gap-2.5 px-3.5 py-2">
              <button
                type="button"
                onClick={() => setExpanded((v) => !v)}
                className="flex items-center gap-2 min-w-0 flex-1 text-left"
              >
                {isOffline ? (
                  <WifiOff className="w-3.5 h-3.5 shrink-0" />
                ) : isSpinning ? (
                  <RefreshCw className="w-3.5 h-3.5 shrink-0 animate-spin" />
                ) : (
                  <CloudUpload className="w-3.5 h-3.5 shrink-0" />
                )}
                <span className="truncate">{label}</span>
              </button>

              {!queue.isFlushing && (
                <button
                  type="button"
                  onClick={() => void handleAction()}
                  className="shrink-0 px-2.5 py-0.5 rounded-full border text-[10px] font-bold active:scale-95 transition"
                  style={{
                    borderColor: isOffline ? 'var(--vh-danger)' : 'var(--vh-warn)',
                    backgroundColor: 'var(--vh-surface)',
                  }}
                >
                  {activeCount > 0 && !isOffline ? 'Отправить' : 'Повторить'}
                </button>
              )}
            </div>

            {expanded && (
              <div
                className="px-3.5 pb-2.5 pt-1.5 border-t space-y-2 text-[10px] font-medium"
                style={{
                  borderColor: isOffline ? 'var(--vh-danger)' : 'var(--vh-warn)',
                  backgroundColor: 'var(--vh-surface)',
                  color: 'var(--vh-text-muted)',
                }}
              >
                <p>
                  {queue.lastErrorDetail?.message ||
                    queue.lastError ||
                    'Сервер не отвечает. Данные сохранены локально на устройстве.'}
                </p>
                {queue.lastErrorDetail?.url && (
                  <p className="font-mono text-[9px] break-all opacity-75">
                    {queue.lastErrorDetail.method} {queue.lastErrorDetail.url}
                    {queue.lastErrorDetail.status ? ` (HTTP ${queue.lastErrorDetail.status})` : ''}
                  </p>
                )}
                {activeCount > 0 && (
                  <button
                    type="button"
                    onClick={() => void handleClearQueue()}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border font-bold"
                    style={{
                      borderColor: 'var(--vh-border)',
                      color: 'var(--vh-danger)',
                    }}
                  >
                    <Trash2 className="w-3 h-3" />
                    Очистить очередь
                  </button>
                )}
              </div>
            )}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
