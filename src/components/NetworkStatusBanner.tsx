import { AnimatePresence, motion } from 'framer-motion';
import { AlertCircle, CloudUpload, RefreshCw, WifiOff } from 'lucide-react';
import { springSmooth } from '../lib/motion';
import { realtimeClient, syncQueue, useNetworkUiState } from '../network';

interface NetworkStatusBannerProps {
  onRetry?: () => void;
}

export function NetworkStatusBanner({ onRetry }: NetworkStatusBannerProps) {
  const { isOffline, isReconnecting, queue } = useNetworkUiState();

  const hasQueueItems = queue.totalCount > 0 || queue.isFlushing;
  const visible = isOffline || isReconnecting || hasQueueItems;

  const isErrorTone = isOffline || (queue.failedCount > 0 && queue.pendingCount === 0 && !queue.isFlushing);
  const isSpinning = !isOffline && (isReconnecting || queue.isFlushing);

  let label = '';
  if (isOffline) {
    label =
      queue.totalCount > 0
        ? `Офлайн · в очереди: ${queue.totalCount}`
        : 'Нет связи · работаем из кеша';
  } else if (isReconnecting) {
    label =
      queue.totalCount > 0
        ? `Переподключение · очередь: ${queue.totalCount}`
        : 'Переподключение к серверу...';
  } else if (queue.isFlushing) {
    label = `Синхронизация данных (${Math.max(1, queue.totalCount)})...`;
  } else if (queue.failedCount > 0 && queue.pendingCount === 0) {
    label = `Не отправлено: ${queue.failedCount}`;
  } else {
    label = `Ожидает отправки: ${queue.totalCount}`;
  }

  const handleAction = () => {
    realtimeClient.forceReconnect();
    void syncQueue.flush({ manual: true });
    onRetry?.();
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
            className="pointer-events-auto flex items-center justify-between gap-2.5 px-3.5 py-2 rounded-full border shadow-lg backdrop-blur-md text-[11px] font-semibold"
            style={{
              backgroundColor: isErrorTone ? 'var(--vh-danger-soft)' : 'var(--vh-warn-soft)',
              borderColor: isErrorTone ? 'var(--vh-danger)' : 'var(--vh-warn)',
              color: isErrorTone ? 'var(--vh-danger)' : 'var(--vh-warn)',
            }}
          >
            <div className="flex items-center gap-2 min-w-0">
              {isOffline ? (
                <WifiOff className="w-3.5 h-3.5 shrink-0" />
              ) : isSpinning ? (
                <RefreshCw className="w-3.5 h-3.5 shrink-0 animate-spin" />
              ) : queue.failedCount > 0 ? (
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
              ) : (
                <CloudUpload className="w-3.5 h-3.5 shrink-0" />
              )}
              <span className="truncate">{label}</span>
            </div>

            {!queue.isFlushing && (
              <button
                type="button"
                onClick={handleAction}
                className="shrink-0 px-2.5 py-0.5 rounded-full border text-[10px] font-bold active:scale-95 transition"
                style={{
                  borderColor: isErrorTone ? 'var(--vh-danger)' : 'var(--vh-warn)',
                  backgroundColor: 'var(--vh-surface)',
                }}
              >
                {hasQueueItems && !isOffline ? 'Отправить' : 'Повторить'}
              </button>
            )}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
