import { Capacitor } from '@capacitor/core';
import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics';
import type { Transition, Variants } from 'framer-motion';

/** Snappy spring for buttons, toggles, segmented controls, and sliding indicators. */
export const springSnappy: Transition = {
  type: 'spring',
  stiffness: 420,
  damping: 32,
  mass: 0.8,
};

/** Smooth spring for cards, tab/screen transitions, and bottom sheets. */
export const springSmooth: Transition = {
  type: 'spring',
  stiffness: 280,
  damping: 30,
  mass: 1,
};

/** Bouncy spring for readiness checklists, badges, and achievements. */
export const springBouncy: Transition = {
  type: 'spring',
  stiffness: 360,
  damping: 22,
};

/** Standard press feedback for tactile buttons, chips, and interactive cards. */
export const tapScale = { scale: 0.96 };
export const tapScaleSubtle = { scale: 0.985 };

/** Stagger container for calm, layered card arrival. */
export const staggerContainer: Variants = {
  hidden: { opacity: 0 },
  visible: {
    opacity: 1,
    transition: {
      staggerChildren: 0.04,
      delayChildren: 0.02,
    },
  },
};

/** Stagger child item animating strictly opacity & transform (GPU-composited). */
export const staggerItem: Variants = {
  hidden: { opacity: 0, y: 10 },
  visible: {
    opacity: 1,
    y: 0,
    transition: springSmooth,
  },
};

const isNative = () => {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
};

/** Light haptic tick for tab switches, checklist toggles, and slider steps. */
export function hapticLight(): void {
  try {
    if (isNative()) {
      void Haptics.impact({ style: ImpactStyle.Light }).catch(() => {});
    } else if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(8);
    }
  } catch {
    // ignore unsupported environments
  }
}

/** Medium haptic impact for GPS start/pause and primary + FAB actions. */
export function hapticMedium(): void {
  try {
    if (isNative()) {
      void Haptics.impact({ style: ImpactStyle.Medium }).catch(() => {});
    } else if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(18);
    }
  } catch {
    // ignore unsupported environments
  }
}

/** Success notification haptic for milestones like 5/5 checklist completion. */
export function hapticSuccess(): void {
  try {
    if (isNative()) {
      void Haptics.notification({ type: NotificationType.Success }).catch(() => {});
    } else if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate([12, 40, 18]);
    }
  } catch {
    // ignore unsupported environments
  }
}
