import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Check, Copy, RefreshCw, Share2, X } from 'lucide-react';
import { buildInviteUrl } from '../../services/social';

interface QrCodeModalProps {
  open: boolean;
  onClose: () => void;
  inviteCode: string | null;
  displayName: string;
  onRegenerate: () => Promise<void>;
}

export function QrCodeModal({
  open,
  onClose,
  inviteCode,
  displayName,
  onRegenerate,
}: QrCodeModalProps) {
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [regenerating, setRegenerating] = useState(false);

  const inviteUrl = inviteCode ? buildInviteUrl(inviteCode) : '';

  useEffect(() => {
    if (!open || !inviteUrl) {
      setQrDataUrl(null);
      return;
    }
    let cancelled = false;
    import('qrcode')
      .then((mod) =>
        mod.default.toDataURL(inviteUrl, {
          width: 300,
          margin: 2,
          color: {
            dark: '#1B1917',
            light: '#FFFFFF',
          },
          errorCorrectionLevel: 'M',
        })
      )
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl(null);
      });
    return () => {
      cancelled = true;
    };
  }, [open, inviteUrl]);

  const handleCopy = async () => {
    if (!inviteUrl) return;
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // fallback
    }
  };

  const handleShare = async () => {
    if (!inviteUrl || !navigator.share) return;
    try {
      await navigator.share({
        title: `Добавь меня в друзья в VELOPRUSHKA`,
        text: `Ссылка-приглашение от ${displayName}`,
        url: inviteUrl,
      });
    } catch {
      // user cancelled
    }
  };

  const handleRegenerate = async () => {
    setRegenerating(true);
    try {
      await onRegenerate();
    } finally {
      setRegenerating(false);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center p-4">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="absolute inset-0 bg-black/65 backdrop-blur-sm"
          />
          <motion.div
            initial={{ opacity: 0, scale: 0.94 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.94 }}
            className="relative w-full max-w-xs rounded-3xl p-5 shadow-2xl space-y-4 text-center"
            style={{ backgroundColor: 'var(--vh-surface)', border: '1px solid var(--vh-border)' }}
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-bold" style={{ color: 'var(--vh-text)' }}>
                Мой QR-код
              </h3>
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

            <div className="flex justify-center">
              <div className="p-3 rounded-2xl bg-white border border-black/10 shadow-sm">
                {qrDataUrl ? (
                  <img src={qrDataUrl} alt="QR-код приглашения" className="w-52 h-52 rounded-lg" />
                ) : (
                  <div className="w-52 h-52 flex items-center justify-center text-xs text-neutral-500">
                    Генерация QR...
                  </div>
                )}
              </div>
            </div>

            <div>
              <p className="text-xs font-semibold" style={{ color: 'var(--vh-text)' }}>
                {displayName}
              </p>
              <p className="text-[11px] break-all mt-0.5" style={{ color: 'var(--vh-text-muted)' }}>
                {inviteUrl}
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={handleCopy}
                className="h-10 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5"
                style={{ backgroundColor: 'var(--vh-accent)', color: 'var(--vh-accent-fg)' }}
              >
                {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                {copied ? 'Скопировано' : 'Скопировать'}
              </button>
              {typeof navigator !== 'undefined' && typeof navigator.share === 'function' ? (
                <button
                  type="button"
                  onClick={handleShare}
                  className="h-10 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 vh-surface-alt"
                  style={{ color: 'var(--vh-text)' }}
                >
                  <Share2 className="w-4 h-4" /> Поделиться
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleRegenerate}
                  disabled={regenerating}
                  className="h-10 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 vh-surface-alt disabled:opacity-50"
                  style={{ color: 'var(--vh-text)' }}
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${regenerating ? 'animate-spin' : ''}`} />
                  Обновить
                </button>
              )}
            </div>

            {typeof navigator !== 'undefined' && typeof navigator.share === 'function' && (
              <button
                type="button"
                onClick={handleRegenerate}
                disabled={regenerating}
                className="w-full py-1.5 text-[11px] font-semibold flex items-center justify-center gap-1.5 disabled:opacity-50"
                style={{ color: 'var(--vh-text-muted)' }}
              >
                <RefreshCw className={`w-3 h-3 ${regenerating ? 'animate-spin' : ''}`} />
                Сгенерировать новую ссылку
              </button>
            )}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
