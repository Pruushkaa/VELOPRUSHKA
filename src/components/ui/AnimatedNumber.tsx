import { useEffect } from 'react';
import { motion, useSpring, useTransform } from 'framer-motion';

interface AnimatedNumberProps {
  value: number;
  decimals?: number;
  prefix?: string;
  suffix?: string;
  className?: string;
  style?: React.CSSProperties;
  /** Spring stiffness override (default balanced for smooth odometer feel). */
  stiffness?: number;
  /** Spring damping override. */
  damping?: number;
}

/**
 * Smoothly interpolated numeric readout (odometer style) using Framer Motion's
 * useSpring + useTransform. Updates text directly via MotionValue with zero
 * React re-renders per frame.
 */
export function AnimatedNumber({
  value,
  decimals = 0,
  prefix = '',
  suffix = '',
  className,
  style,
  stiffness = 180,
  damping = 26,
}: AnimatedNumberProps) {
  const safeValue = Number.isFinite(value) ? value : 0;
  const spring = useSpring(safeValue, {
    stiffness,
    damping,
    mass: 0.7,
  });

  useEffect(() => {
    spring.set(safeValue);
  }, [safeValue, spring]);

  const display = useTransform(spring, (latest) => {
    const formatted =
      decimals > 0 ? latest.toFixed(decimals) : String(Math.round(latest));
    return `${prefix}${formatted}${suffix}`;
  });

  return (
    <motion.span className={className} style={style}>
      {display}
    </motion.span>
  );
}
