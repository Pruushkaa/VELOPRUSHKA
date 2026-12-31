import { useEffect, useRef } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';

interface PhotoLightboxProps {
  photos: string[];
  index: number | null;
  onIndexChange: (nextIndex: number) => void;
  onClose: () => void;
}

export function PhotoLightbox({ photos, index, onIndexChange, onClose }: PhotoLightboxProps) {
  const touchStartX = useRef<number | null>(null);
  const isOpen = index !== null && photos.length > 0;
  const current = index ?? 0;

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowRight' && current < photos.length - 1) onIndexChange(current + 1);
      else if (e.key === 'ArrowLeft' && current > 0) onIndexChange(current - 1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, current, photos.length, onIndexChange, onClose]);

  const handleTouchStart = (e: React.TouchEvent) => {
    touchStartX.current = e.touches[0]?.clientX ?? null;
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (touchStartX.current === null) return;
    const endX = e.changedTouches[0]?.clientX ?? touchStartX.current;
    const delta = endX - touchStartX.current;
    touchStartX.current = null;
    if (delta < -45 && current < photos.length - 1) onIndexChange(current + 1);
    else if (delta > 45 && current > 0) onIndexChange(current - 1);
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-[80] bg-black/95 flex flex-col justify-between select-none"
          onTouchStart={handleTouchStart}
          onTouchEnd={handleTouchEnd}
        >
          <div className="flex items-center justify-between px-4 py-3 safe-pt text-white">
            <span className="text-xs font-semibold tabular-nums opacity-80">
              {current + 1} / {photos.length}
            </span>
            <button
              type="button"
              onClick={onClose}
              aria-label="Закрыть просмотр"
              className="w-9 h-9 rounded-full bg-white/15 flex items-center justify-center active:scale-95 transition"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="relative flex-1 flex items-center justify-center px-2 overflow-hidden">
            {current > 0 && (
              <button
                type="button"
                onClick={() => onIndexChange(current - 1)}
                aria-label="Предыдущее фото"
                className="absolute left-2 z-10 w-10 h-10 rounded-full bg-black/50 text-white flex items-center justify-center backdrop-blur-sm"
              >
                <ChevronLeft className="w-6 h-6" />
              </button>
            )}

            <motion.img
              key={photos[current]}
              src={photos[current]}
              alt={`Фото ${current + 1}`}
              initial={{ opacity: 0.4, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ duration: 0.18 }}
              className="max-w-full max-h-[82vh] object-contain rounded-lg"
            />

            {current < photos.length - 1 && (
              <button
                type="button"
                onClick={() => onIndexChange(current + 1)}
                aria-label="Следующее фото"
                className="absolute right-2 z-10 w-10 h-10 rounded-full bg-black/50 text-white flex items-center justify-center backdrop-blur-sm"
              >
                <ChevronRight className="w-6 h-6" />
              </button>
            )}
          </div>

          {photos.length > 1 && (
            <div className="flex items-center justify-center gap-1.5 py-4 safe-pb">
              {photos.map((_, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => onIndexChange(idx)}
                  aria-label={`Фото ${idx + 1}`}
                  className="h-1.5 rounded-full transition-all"
                  style={{
                    width: idx === current ? '22px' : '6px',
                    backgroundColor: idx === current ? '#FFFFFF' : 'rgba(255,255,255,0.35)',
                  }}
                />
              ))}
            </div>
          )}
        </motion.div>
      )}
    </AnimatePresence>
  );
}
