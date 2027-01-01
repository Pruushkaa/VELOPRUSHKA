import type { ReactNode } from 'react';
import { AnimatePresence, motion, type PanInfo } from 'framer-motion';
import { hapticLight, springSmooth } from '../../lib/motion';

interface BottomSheetProps {
  open: boolean;
  onClose: () => void;
  children: ReactNode;
  /** Disable backdrop click and swipe-to-dismiss (e.g. while downloading/saving). */
  dismissible?: boolean;
  /** Additional classes for the sheet panel. */
  className?: string;
  /** Custom z-index class for the overlay wrapper (default z-50). */
  zIndexClass?: string;
  /** Show the centered iOS-style grab handle bar at top of the sheet. */
  showHandle?: boolean;
  /** Custom inline style merged into the sheet container. */
  style?: React.CSSProperties;
}

const DISMISS_OFFSET_PX = 110;
const DISMISS_VELOCITY_Y = 520;

/**
 * Native iOS-style Bottom Sheet with spring entrance, backdrop dim,
 * and swipe-down-to-dismiss with rubber-band resistance on upward pull.
 */
export function BottomSheet({
  open,
  onClose,
  children,
  dismissible = true,
  className = '',
  zIndexClass = 'z-50',
  showHandle = true,
  style,
}: BottomSheetProps) {
  const handleDragEnd = (
    _event: MouseEvent | TouchEvent | PointerEvent,
    info: PanInfo
  ) => {
    if (!dismissible) return;
    if (info.offset.y > DISMISS_OFFSET_PX || info.velocity.y > DISMISS_VELOCITY_Y) {
      hapticLight();
      onClose();
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <div className={`fixed inset-0 ${zIndexClass} flex items-end sm:items-center justify-center`}>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2, ease: 'easeOut' }}
            onClick={dismissible ? onClose : undefined}
            className="absolute inset-0 bg-black/50 backdrop-blur-sm"
          />

          <motion.div
            initial={{ y: '100%', opacity: 0.92 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: '100%', opacity: 0.92 }}
            transition={springSmooth}
            drag={dismissible ? 'y' : false}
            dragConstraints={{ top: 0, bottom: 0 }}
            dragElastic={{ top: 0.08, bottom: 0.55 }}
            onDragEnd={handleDragEnd}
            style={{
              backgroundColor: 'var(--vh-surface)',
              borderColor: 'var(--vh-border)',
              willChange: 'transform, opacity',
              ...style,
            }}
            className={`relative w-full max-w-md rounded-t-3xl sm:rounded-3xl p-5 safe-pb shadow-2xl border max-h-[90vh] overflow-y-auto overscroll-contain touch-pan-y ${className}`}
          >
            {showHandle && (
              <div
                className="w-10 h-1 rounded-full mx-auto mb-3.5 opacity-35 cursor-grab active:cursor-grabbing"
                style={{ backgroundColor: 'var(--vh-text-soft)' }}
                aria-hidden="true"
              />
            )}
            {children}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
