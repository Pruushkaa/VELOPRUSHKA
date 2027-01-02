import { useEffect, useRef, useState } from 'react';
import { motion, type PanInfo } from 'framer-motion';
import { ChevronLeft, ChevronRight, Music2, Pause, Play } from 'lucide-react';
import { hapticLight, hapticMedium } from '../lib/motion';
import {
  isNativeMediaSupported,
  openActiveMediaPlayer,
  openMediaPermissionSettings,
  skipMediaNext,
  skipMediaPrevious,
  startMediaControlWatch,
  toggleMediaPlayPause,
  type ActiveMediaInfo,
} from '../services/mediaControl';

interface MusicSquareWidgetProps {
  active: boolean;
  amoled?: boolean;
  className?: string;
}

const SWIPE_DISTANCE_PX = 28;
const SWIPE_VELOCITY_PX = 260;

function getPlayerBadgeColor(pkg: string): string {
  const lower = pkg.toLowerCase();
  if (lower.includes('spotify')) return '#1DB954';
  if (lower.includes('yandex')) return '#FFCC00';
  if (lower.includes('youtube')) return '#FF0000';
  if (lower.includes('vk')) return '#0077FF';
  return 'rgba(255,255,255,0.85)';
}

export function MusicSquareWidget({
  active,
  amoled = false,
  className = '',
}: MusicSquareWidgetProps) {
  const nativeSupported = isNativeMediaSupported();
  const [granted, setGranted] = useState<boolean>(false);
  const [media, setMedia] = useState<ActiveMediaInfo | null>(null);
  const [artFailed, setArtFailed] = useState(false);
  const [feedback, setFeedback] = useState<'play' | 'pause' | 'next' | 'prev' | null>(null);

  useEffect(() => {
    setArtFailed(false);
  }, [media?.albumArt]);

  const draggedRef = useRef(false);
  const feedbackTimerRef = useRef<number | null>(null);
  const longPressTimerRef = useRef<number | null>(null);
  const longPressedRef = useRef(false);

  const showFeedback = (type: 'play' | 'pause' | 'next' | 'prev') => {
    setFeedback(type);
    if (feedbackTimerRef.current) {
      window.clearTimeout(feedbackTimerRef.current);
    }
    feedbackTimerRef.current = window.setTimeout(() => {
      setFeedback(null);
    }, 520);
  };

  useEffect(() => {
    if (!active || !nativeSupported) return;

    let stopped = false;
    let stopFn: (() => Promise<void>) | null = null;

    const connect = () => {
      if (stopFn) {
        void stopFn();
        stopFn = null;
      }
      startMediaControlWatch((snap) => {
        if (stopped) return;
        setGranted(snap.granted);
        setMedia(snap.media);
      }).then((stop) => {
        if (stopped) {
          void stop();
        } else {
          stopFn = stop;
        }
      });
    };

    connect();

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        connect();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      stopped = true;
      document.removeEventListener('visibilitychange', onVisibility);
      if (stopFn) void stopFn();
      if (feedbackTimerRef.current) window.clearTimeout(feedbackTimerRef.current);
      if (longPressTimerRef.current) window.clearTimeout(longPressTimerRef.current);
    };
  }, [active, nativeSupported]);

  if (!nativeSupported) {
    return null;
  }

  // Permission not yet enabled — show compact subtle button to open Android settings
  if (!granted) {
    return (
      <button
        type="button"
        onClick={() => {
          hapticLight();
          void openMediaPermissionSettings();
        }}
        title="Подключить управление музыкой (Spotify / Яндекс Музыка)"
        aria-label="Подключить управление музыкой"
        className={`w-[72px] h-[72px] rounded-2xl border border-dashed flex flex-col items-center justify-center gap-1 shrink-0 transition active:scale-95 ${className}`}
        style={{
          backgroundColor: amoled ? '#09090B' : 'var(--vh-surface-alt)',
          borderColor: amoled ? '#3F3F46' : 'var(--vh-border)',
          color: amoled ? '#A1A1AA' : 'var(--vh-text-muted)',
        }}
      >
        <Music2 className="w-5 h-5" />
        <span className="text-[9px] font-bold uppercase tracking-wider leading-none">
          Музыка
        </span>
      </button>
    );
  }

  // Granted, but nothing is active right now — keep speed card clean
  if (!media) {
    return null;
  }

  const handleDragStart = () => {
    draggedRef.current = true;
    if (longPressTimerRef.current) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  const handleDragEnd = (_event: MouseEvent | TouchEvent | PointerEvent, info: PanInfo) => {
    const { offset, velocity } = info;
    if (offset.x < -SWIPE_DISTANCE_PX || velocity.x < -SWIPE_VELOCITY_PX) {
      hapticMedium();
      showFeedback('next');
      void skipMediaNext();
    } else if (offset.x > SWIPE_DISTANCE_PX || velocity.x > SWIPE_VELOCITY_PX) {
      hapticMedium();
      showFeedback('prev');
      void skipMediaPrevious();
    }
    // Clear dragged flag slightly after pointerUp so click handler doesn't misfire
    window.setTimeout(() => {
      draggedRef.current = false;
    }, 60);
  };

  const handlePointerDown = () => {
    longPressedRef.current = false;
    if (longPressTimerRef.current) {
      window.clearTimeout(longPressTimerRef.current);
    }
    longPressTimerRef.current = window.setTimeout(() => {
      longPressedRef.current = true;
      hapticMedium();
      void openActiveMediaPlayer();
    }, 550);
  };

  const handlePointerUpOrCancel = () => {
    if (longPressTimerRef.current) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  const handleTap = () => {
    if (draggedRef.current || longPressedRef.current) return;
    hapticLight();
    const nextPlaying = !media.isPlaying;
    setMedia((prev) => (prev ? { ...prev, isPlaying: nextPlaying } : prev));
    showFeedback(nextPlaying ? 'play' : 'pause');
    void toggleMediaPlayPause();
  };

  const playerColor = getPlayerBadgeColor(media.packageName);
  const label = [media.title, media.artist].filter(Boolean).join(' — ') || 'Музыка';

  return (
    <motion.div
      drag="x"
      dragConstraints={{ left: 0, right: 0 }}
      dragElastic={0.42}
      dragSnapToOrigin
      onDragStart={handleDragStart}
      onDragEnd={handleDragEnd}
      onPointerDown={handlePointerDown}
      onPointerUp={handlePointerUpOrCancel}
      onPointerCancel={handlePointerUpOrCancel}
      onClick={handleTap}
      role="button"
      tabIndex={0}
      aria-label={`${label}. Тап — ${media.isPlaying ? 'пауза' : 'играть'}, свайп — сменить трек`}
      title={label}
      whileTap={{ scale: 0.94 }}
      className={`relative w-[76px] h-[76px] rounded-2xl overflow-hidden shrink-0 select-none touch-pan-x cursor-pointer shadow-md border ${className}`}
      style={{
        borderColor: amoled ? '#27272A' : 'rgba(15, 23, 42, 0.12)',
        backgroundColor: amoled ? '#18181B' : 'var(--vh-surface-alt)',
      }}
    >
      {/* Album Art */}
      {media.albumArt && !artFailed ? (
        <img
          src={media.albumArt}
          alt={label}
          draggable={false}
          onError={() => setArtFailed(true)}
          className="w-full h-full object-cover pointer-events-none transition-opacity duration-200"
          style={{ opacity: media.isPlaying ? 1 : 0.62 }}
        />
      ) : (
        <div
          className="w-full h-full flex items-center justify-center pointer-events-none"
          style={{
            background: 'linear-gradient(135deg, rgba(16,185,129,0.28), rgba(15,23,42,0.7))',
            color: '#FFFFFF',
          }}
        >
          <Music2 className="w-7 h-7 opacity-90" />
        </div>
      )}

      {/* Paused subtle tint + center Play icon */}
      {!media.isPlaying && !feedback && (
        <div className="absolute inset-0 bg-black/35 flex items-center justify-center pointer-events-none">
          <div className="w-8 h-8 rounded-full bg-black/55 backdrop-blur-sm flex items-center justify-center text-white">
            <Play className="w-4 h-4 fill-white translate-x-[1px]" />
          </div>
        </div>
      )}

      {/* Transient tap / swipe feedback overlay */}
      {feedback && (
        <div className="absolute inset-0 bg-black/45 flex items-center justify-center pointer-events-none">
          <div className="w-9 h-9 rounded-full bg-black/65 flex items-center justify-center text-white">
            {feedback === 'play' && <Play className="w-4 h-4 fill-white translate-x-[1px]" />}
            {feedback === 'pause' && <Pause className="w-4 h-4 fill-white" />}
            {feedback === 'next' && <ChevronRight className="w-5 h-5" />}
            {feedback === 'prev' && <ChevronLeft className="w-5 h-5" />}
          </div>
        </div>
      )}

      {/* Tiny player color dot (Spotify green / Yandex yellow / etc.) */}
      <span
        className="absolute bottom-1.5 right-1.5 w-2.5 h-2.5 rounded-full ring-2 ring-black/50 pointer-events-none"
        style={{ backgroundColor: playerColor }}
      />
    </motion.div>
  );
}
