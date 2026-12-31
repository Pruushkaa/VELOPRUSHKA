import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Check, Circle, Move, Square, X, ZoomIn, ZoomOut } from 'lucide-react';
import {
  estimateDataUrlBytes,
  loadImageElement,
  readFileAsDataUrl,
  renderCroppedAvatar,
} from '../../services/imageUtils';

interface AvatarCropModalProps {
  file: File | null;
  onCancel: () => void;
  onConfirm: (webpDataUrl: string) => Promise<void> | void;
}

const PREVIEW_SIZE = 240;

export function AvatarCropModal({ file, onCancel, onConfirm }: AvatarCropModalProps) {
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [previewSrc, setPreviewSrc] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [shape, setShape] = useState<'circle' | 'square'>('circle');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dragRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(
    null
  );

  useEffect(() => {
    if (!file) {
      setImg(null);
      setPreviewSrc(null);
      setError(null);
      return;
    }
    let cancelled = false;
    setError(null);
    setZoom(1);
    setOffset({ x: 0, y: 0 });
    readFileAsDataUrl(file)
      .then((src) => loadImageElement(src).then((el) => ({ src, el })))
      .then(({ src, el }) => {
        if (cancelled) return;
        setPreviewSrc(src);
        setImg(el);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : 'Не удалось открыть файл.');
      });
    return () => {
      cancelled = true;
    };
  }, [file]);

  const clampOffset = (x: number, y: number, z: number) => {
    if (!img) return { x: 0, y: 0 };
    const baseScale = Math.max(PREVIEW_SIZE / img.naturalWidth, PREVIEW_SIZE / img.naturalHeight);
    const drawW = img.naturalWidth * baseScale * z;
    const drawH = img.naturalHeight * baseScale * z;
    const maxX = Math.max(0, (drawW - PREVIEW_SIZE) / 2);
    const maxY = Math.max(0, (drawH - PREVIEW_SIZE) / 2);
    return {
      x: Math.max(-maxX, Math.min(maxX, x)),
      y: Math.max(-maxY, Math.min(maxY, y)),
    };
  };

  const handlePointerDown = (e: React.PointerEvent) => {
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    dragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      origX: offset.x,
      origY: offset.y,
    };
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!dragRef.current) return;
    const dx = e.clientX - dragRef.current.startX;
    const dy = e.clientY - dragRef.current.startY;
    setOffset(clampOffset(dragRef.current.origX + dx, dragRef.current.origY + dy, zoom));
  };

  const handlePointerUp = () => {
    dragRef.current = null;
  };

  const handleZoomChange = (nextZoom: number) => {
    setZoom(nextZoom);
    setOffset((prev) => clampOffset(prev.x, prev.y, nextZoom));
  };

  const handleSave = async () => {
    if (!img) return;
    setSaving(true);
    setError(null);
    try {
      const dataUrl = renderCroppedAvatar(img, {
        zoom,
        offsetX: offset.x,
        offsetY: offset.y,
        previewSize: PREVIEW_SIZE,
        outputSize: 512,
        quality: 0.85,
      });
      const bytes = estimateDataUrlBytes(dataUrl);
      if (bytes > 1.4 * 1024 * 1024) {
        const compressed = renderCroppedAvatar(img, {
          zoom,
          offsetX: offset.x,
          offsetY: offset.y,
          previewSize: PREVIEW_SIZE,
          outputSize: 384,
          quality: 0.72,
        });
        await onConfirm(compressed);
      } else {
        await onConfirm(dataUrl);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось сохранить аватар.');
    } finally {
      setSaving(false);
    }
  };

  const imgStyle = (() => {
    if (!img) return {};
    const baseScale = Math.max(PREVIEW_SIZE / img.naturalWidth, PREVIEW_SIZE / img.naturalHeight);
    const drawW = img.naturalWidth * baseScale * zoom;
    const drawH = img.naturalHeight * baseScale * zoom;
    return {
      width: `${drawW}px`,
      height: `${drawH}px`,
      left: `${(PREVIEW_SIZE - drawW) / 2 + offset.x}px`,
      top: `${(PREVIEW_SIZE - drawH) / 2 + offset.y}px`,
      maxWidth: 'none',
      maxHeight: 'none',
    };
  })();

  return (
    <AnimatePresence>
      {file && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center p-4">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onCancel}
            className="absolute inset-0 bg-black/70 backdrop-blur-sm"
          />
          <motion.div
            initial={{ opacity: 0, scale: 0.94 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.94 }}
            className="relative w-full max-w-sm rounded-3xl p-5 shadow-2xl space-y-4"
            style={{ backgroundColor: 'var(--vh-surface)', border: '1px solid var(--vh-border)' }}
          >
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-display text-lg font-bold" style={{ color: 'var(--vh-text)' }}>
                  Кадрирование аватара
                </h3>
                <p className="text-[11px]" style={{ color: 'var(--vh-text-muted)' }}>
                  Перетащи фото и сожми масштаб · сохранится в WebP
                </p>
              </div>
              <button
                type="button"
                onClick={onCancel}
                aria-label="Закрыть"
                className="w-8 h-8 rounded-full vh-surface-alt flex items-center justify-center"
                style={{ color: 'var(--vh-text-muted)' }}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {error && (
              <p className="text-xs px-3 py-2 rounded-xl" style={{ backgroundColor: 'var(--vh-danger-soft)', color: 'var(--vh-danger)' }}>
                {error}
              </p>
            )}

            <div className="flex flex-col items-center gap-3">
              <div
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerCancel={handlePointerUp}
                className={`relative overflow-hidden select-none touch-none border-2 cursor-grab active:cursor-grabbing ${
                  shape === 'circle' ? 'rounded-full' : 'rounded-2xl'
                }`}
                style={{
                  width: PREVIEW_SIZE,
                  height: PREVIEW_SIZE,
                  borderColor: 'var(--vh-accent)',
                  backgroundColor: '#111',
                }}
              >
                {previewSrc && img && (
                  <img
                    src={previewSrc}
                    alt="Превью аватара"
                    draggable={false}
                    className="absolute pointer-events-none select-none"
                    style={imgStyle}
                  />
                )}
                <div className="absolute bottom-2 left-1/2 -translate-x-1/2 px-2 py-0.5 rounded-full bg-black/50 text-white text-[10px] flex items-center gap-1 pointer-events-none">
                  <Move className="w-3 h-3" /> Двигай фото
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShape('circle')}
                  className="px-3 py-1.5 rounded-xl text-[11px] font-semibold flex items-center gap-1.5 border transition"
                  style={{
                    backgroundColor: shape === 'circle' ? 'var(--vh-accent-soft)' : 'var(--vh-surface-alt)',
                    borderColor: shape === 'circle' ? 'var(--vh-accent)' : 'var(--vh-border)',
                    color: shape === 'circle' ? 'var(--vh-accent)' : 'var(--vh-text-muted)',
                  }}
                >
                  <Circle className="w-3.5 h-3.5" /> Круг
                </button>
                <button
                  type="button"
                  onClick={() => setShape('square')}
                  className="px-3 py-1.5 rounded-xl text-[11px] font-semibold flex items-center gap-1.5 border transition"
                  style={{
                    backgroundColor: shape === 'square' ? 'var(--vh-accent-soft)' : 'var(--vh-surface-alt)',
                    borderColor: shape === 'square' ? 'var(--vh-accent)' : 'var(--vh-border)',
                    color: shape === 'square' ? 'var(--vh-accent)' : 'var(--vh-text-muted)',
                  }}
                >
                  <Square className="w-3.5 h-3.5" /> Квадрат
                </button>
              </div>

              <div className="w-full flex items-center gap-2.5 px-1">
                <ZoomOut className="w-4 h-4 shrink-0" style={{ color: 'var(--vh-text-muted)' }} />
                <input
                  type="range"
                  min={1}
                  max={3}
                  step={0.05}
                  value={zoom}
                  onChange={(e) => handleZoomChange(Number(e.target.value))}
                  className="velo-slider w-full"
                />
                <ZoomIn className="w-4 h-4 shrink-0" style={{ color: 'var(--vh-text-muted)' }} />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 pt-1">
              <button
                type="button"
                onClick={onCancel}
                disabled={saving}
                className="h-11 rounded-xl text-xs font-semibold vh-surface-alt"
                style={{ color: 'var(--vh-text-muted)' }}
              >
                Отмена
              </button>
              <button
                type="button"
                onClick={handleSave}
                disabled={saving || !img}
                className="h-11 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 disabled:opacity-50"
                style={{ backgroundColor: 'var(--vh-accent)', color: 'var(--vh-accent-fg)' }}
              >
                <Check className="w-4 h-4" />
                {saving ? 'Сжимаем...' : 'Сохранить'}
              </button>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
