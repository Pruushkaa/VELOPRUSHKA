import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { RefreshCw, WifiOff } from 'lucide-react';
import {
  getNetworkStatus,
  subscribeNetworkStatus,
  type NetworkStatusSnapshot,
} from '../lib/http';
import { springSmooth } from '../lib/motion';

interface NetworkStatusBannerProps {
  onRetry?: () => void;
}

export function NetworkStatusBanner({ onRetry }: NetworkStatusBannerProps) {
  const [status, setStatus] = useState<NetworkStatusSnapshot>(() => getNetworkStatus());

  useEffect(() => subscribeNetworkStatus(setStatus), []);

  const visible = status.state === 'offline' || status.state === 'reconnecting';
  const isOffline = status.state === 'offline';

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
              backgroundColor: isOffline ? 'var(--vh-danger-soft)' : 'var(--vh-warn-soft)',
              borderColor: isOffline ? 'var(--vh-danger)' : 'var(--vh-warn)',
              color: isOffline ? 'var(--vh-danger)' : 'var(--vh-warn)',
            }}
          >
            <div className="flex items-center gap-2 min-w-0">
              {isOffline ? (
                <WifiOff className="w-3.5 h-3.5 shrink-0" />
              ) : (
                <RefreshCw className="w-3.5 h-3.5 shrink-0 animate-spin" />
              )}
              <span className="truncate">
                {isOffline ? 'Нет связи · работаем из кеша' : 'Переподключение...'}
              </span>
            </div>
            {onRetry && (
              <button
                type="button"
                onClick={onRetry}
                className="shrink-0 px-2 py-0.5 rounded-full border text-[10px] font-bold active:scale-95 transition"
                style={{
                  borderColor: isOffline ? 'var(--vh-danger)' : 'var(--vh-warn)',
                  backgroundColor: 'var(--vh-surface)',
                }}
              >
                Повторить
              </button>
            )}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
