interface ShimmerBlockProps {
  className?: string;
  style?: React.CSSProperties;
}

/** GPU-friendly shimmer block using transform-only CSS sweep. */
export function ShimmerBlock({ className = '', style }: ShimmerBlockProps) {
  return (
    <div
      className={`vh-shimmer rounded-2xl ${className}`}
      style={style}
      aria-hidden="true"
    />
  );
}

/** Skeleton placeholder for tab lazy-loading. */
export function TabShimmerSkeleton() {
  return (
    <div className="space-y-3" aria-busy="true" aria-label="Загрузка раздела">
      <ShimmerBlock className="h-12 w-full rounded-2xl" />
      <ShimmerBlock className="h-44 w-full rounded-3xl" />
      <div className="grid grid-cols-2 gap-3">
        <ShimmerBlock className="h-24 rounded-2xl" />
        <ShimmerBlock className="h-24 rounded-2xl" />
      </div>
      <ShimmerBlock className="h-28 w-full rounded-2xl" />
    </div>
  );
}

/** Skeleton placeholder for social feed cards. */
export function FeedShimmerSkeleton() {
  return (
    <div className="space-y-3" aria-busy="true" aria-label="Загрузка ленты">
      {[0, 1].map((i) => (
        <div key={i} className="vh-card p-4 space-y-3">
          <div className="flex items-center gap-3">
            <ShimmerBlock className="w-10 h-10 rounded-full shrink-0" />
            <div className="flex-1 space-y-1.5">
              <ShimmerBlock className="h-3.5 w-32 rounded-md" />
              <ShimmerBlock className="h-2.5 w-20 rounded-md" />
            </div>
          </div>
          <ShimmerBlock className="h-4 w-5/6 rounded-md" />
          <ShimmerBlock className="h-4 w-2/3 rounded-md" />
          <ShimmerBlock className="h-36 w-full rounded-2xl" />
        </div>
      ))}
    </div>
  );
}

/** Skeleton placeholder for weather card while loading. */
export function WeatherShimmerSkeleton() {
  return (
    <div className="vh-card p-4 space-y-3" aria-busy="true" aria-label="Загрузка погоды">
      <div className="flex items-center justify-between">
        <ShimmerBlock className="h-4 w-28 rounded-md" />
        <ShimmerBlock className="h-7 w-16 rounded-full" />
      </div>
      <div className="flex items-end justify-between">
        <ShimmerBlock className="h-16 w-28 rounded-2xl" />
        <ShimmerBlock className="h-12 w-12 rounded-2xl" />
      </div>
      <div className="grid grid-cols-3 gap-2">
        <ShimmerBlock className="h-14 rounded-xl" />
        <ShimmerBlock className="h-14 rounded-xl" />
        <ShimmerBlock className="h-14 rounded-xl" />
      </div>
    </div>
  );
}
