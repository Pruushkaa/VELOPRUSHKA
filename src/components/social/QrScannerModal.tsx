import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Camera, QrCode, X } from 'lucide-react';
import { extractInviteCode } from '../../services/social';

interface QrScannerModalProps {
  open: boolean;
  onClose: () => void;
  onScanCode: (inviteCode: string) => void;
}

export function QrScannerModal({ open, onClose, onScanCode }: QrScannerModalProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const handledRef = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const [manualInput, setManualInput] = useState('');

  useEffect(() => {
    if (!open) return;
    handledRef.current = false;
    setError(null);
    setManualInput('');

    let stream: MediaStream | null = null;
    let rafId = 0;
    let stopped = false;
    let jsQRFn: typeof import('jsqr').default | null = null;
    void import('jsqr')
      .then((mod) => {
        jsQRFn = mod.default;
      })
      .catch(() => {});

    const tick = () => {
      if (stopped || handledRef.current) return;
      const video = videoRef.current;
      const canvas = canvasRef.current;
      if (jsQRFn && video && canvas && video.readyState >= video.HAVE_ENOUGH_DATA) {
        const w = video.videoWidth;
        const h = video.videoHeight;
        if (w > 0 && h > 0) {
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d', { willReadFrequently: true });
          if (ctx) {
            ctx.drawImage(video, 0, 0, w, h);
            const imageData = ctx.getImageData(0, 0, w, h);
            const decoded = jsQRFn(imageData.data, imageData.width, imageData.height, {
              inversionAttempts: 'dontInvert',
            });
            if (decoded?.data) {
              const code = extractInviteCode(decoded.data);
              if (code) {
                handledRef.current = true;
                onScanCode(code);
                onClose();
                return;
              }
            }
          }
        }
      }
      rafId = requestAnimationFrame(tick);
    };

    if (!navigator.mediaDevices?.getUserMedia) {
      setError('Камера недоступна в этом браузере. Введи код или ссылку вручную.');
      return;
    }

    navigator.mediaDevices
      .getUserMedia({
        video: { facingMode: { ideal: 'environment' } },
        audio: false,
      })
      .then((s) => {
        if (stopped) {
          s.getTracks().forEach((t) => t.stop());
          return;
        }
        stream = s;
        if (videoRef.current) {
          videoRef.current.srcObject = s;
          void videoRef.current.play().catch(() => {});
        }
        rafId = requestAnimationFrame(tick);
      })
      .catch(() => {
        setError('Нет доступа к камере. Разреши использование камеры или вставь ссылку вручную.');
      });

    return () => {
      stopped = true;
      cancelAnimationFrame(rafId);
      if (stream) stream.getTracks().forEach((t) => t.stop());
    };
  }, [open, onClose, onScanCode]);

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const code = extractInviteCode(manualInput);
    if (!code) {
      setError('Не удалось распознать код приглашения.');
      return;
    }
    onScanCode(code);
    onClose();
  };

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-[75] flex items-center justify-center p-4">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="absolute inset-0 bg-black/75 backdrop-blur-sm"
          />
          <motion.div
            initial={{ opacity: 0, scale: 0.94 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.94 }}
            className="relative w-full max-w-sm rounded-3xl p-5 shadow-2xl space-y-3"
            style={{ backgroundColor: 'var(--vh-surface)', border: '1px solid var(--vh-border)' }}
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Camera className="w-4 h-4" style={{ color: 'var(--vh-accent)' }} />
                <h3 className="font-display text-lg font-bold" style={{ color: 'var(--vh-text)' }}>
                  Сканировать QR
                </h3>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Закрыть"
                className="w-8 h-8 rounded-full vh-surface-alt flex items-center justify-center"
                style={{ color: 'var(--vh-text-muted)' }}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="relative w-full aspect-square rounded-2xl overflow-hidden bg-black flex items-center justify-center">
              <video
                ref={videoRef}
                muted
                playsInline
                className="w-full h-full object-cover"
              />
              <canvas ref={canvasRef} className="hidden" />
              {!error && (
                <div className="absolute inset-10 border-2 rounded-2xl pointer-events-none" style={{ borderColor: 'var(--vh-accent)' }} />
              )}
              {error && (
                <div className="absolute inset-0 bg-black/80 flex flex-col items-center justify-center p-5 text-center text-white gap-2">
                  <QrCode className="w-8 h-8 opacity-60" />
                  <p className="text-xs leading-relaxed opacity-90">{error}</p>
                </div>
              )}
            </div>

            <p className="text-[11px] text-center" style={{ color: 'var(--vh-text-muted)' }}>
              Наведи камеру на QR-код друга — заявка отправится сразу.
            </p>

            <form onSubmit={handleManualSubmit} className="flex gap-2">
              <input
                type="text"
                value={manualInput}
                onChange={(e) => setManualInput(e.target.value)}
                placeholder="Или вставь код / ссылку..."
                className="flex-1 h-10 px-3 rounded-xl text-xs border outline-none"
                style={{
                  backgroundColor: 'var(--vh-surface-alt)',
                  borderColor: 'var(--vh-border)',
                  color: 'var(--vh-text)',
                }}
              />
              <button
                type="submit"
                className="px-3.5 h-10 rounded-xl text-xs font-semibold shrink-0"
                style={{ backgroundColor: 'var(--vh-accent)', color: 'var(--vh-accent-fg)' }}
              >
                Ок
              </button>
            </form>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
