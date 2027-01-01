import { resolveMediaUrl } from '../../services/social';

interface AvatarProps {
  serverUrl: string;
  src?: string | null;
  name: string;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  shape?: 'circle' | 'rounded';
  className?: string;
}

const SIZE_MAP = {
  xs: 'w-7 h-7 text-[10px]',
  sm: 'w-9 h-9 text-xs',
  md: 'w-11 h-11 text-sm',
  lg: 'w-16 h-16 text-xl',
  xl: 'w-22 h-22 text-3xl',
};

export function Avatar({
  serverUrl,
  src,
  name,
  size = 'md',
  shape = 'circle',
  className = '',
}: AvatarProps) {
  const url = resolveMediaUrl(serverUrl, src);
  const initial = (name || '?').trim().slice(0, 1).toUpperCase();
  const radiusClass = shape === 'circle' ? 'rounded-full' : 'rounded-2xl';

  if (url) {
    return (
      <img
        src={url}
        alt={name}
        className={`${SIZE_MAP[size]} ${radiusClass} object-cover shrink-0 border aspect-square ${className}`}
        style={{ borderColor: 'var(--vh-border)' }}
        loading="lazy"
        decoding="async"
      />
    );
  }

  return (
    <div
      className={`${SIZE_MAP[size]} ${radiusClass} shrink-0 flex items-center justify-center font-display font-extrabold border select-none ${className}`}
      style={{
        backgroundColor: 'var(--vh-accent-soft)',
        borderColor: 'var(--vh-accent-border)',
        color: 'var(--vh-accent)',
      }}
      aria-label={name}
    >
      {initial}
    </div>
  );
}
