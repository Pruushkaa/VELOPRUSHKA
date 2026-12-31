/**
 * Client-side image cropping & compression helpers (WebP with JPEG fallback).
 */

export const MAX_POST_PHOTOS = 6;
export const MAX_POST_PHOTO_RAW_BYTES = 15 * 1024 * 1024; // 15 MB pre-compression limit

export function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Не удалось загрузить изображение.'));
    img.src = src;
  });
}

export function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('Не удалось прочитать файл.'));
    };
    reader.onerror = () => reject(new Error('Ошибка чтения файла.'));
    reader.readAsDataURL(file);
  });
}

function encodeCanvasWebpOrJpeg(canvas: HTMLCanvasElement, quality: number): string {
  const webp = canvas.toDataURL('image/webp', quality);
  if (webp.startsWith('data:image/webp')) {
    return webp;
  }
  return canvas.toDataURL('image/jpeg', quality);
}

/**
 * Compress a general post photo to maxSide px (preserving aspect ratio) in WebP (fallback JPEG).
 */
export async function compressPostPhoto(
  file: File,
  maxSide = 1440,
  quality = 0.82
): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Выбери файл изображения (JPG, PNG, WebP).');
  }
  if (file.size > MAX_POST_PHOTO_RAW_BYTES) {
    throw new Error('Файл слишком большой (макс. 15 МБ до сжатия).');
  }
  const src = await readFileAsDataUrl(file);
  const img = await loadImageElement(src);

  const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
  const width = Math.max(1, Math.round(img.naturalWidth * scale));
  const height = Math.max(1, Math.round(img.naturalHeight * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas недоступен.');

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, width, height);

  return encodeCanvasWebpOrJpeg(canvas, quality);
}

/**
 * Render a cropped square avatar (512x512 WebP) from user pan/zoom state.
 */
export function renderCroppedAvatar(
  img: HTMLImageElement,
  options: {
    zoom: number;
    offsetX: number; // in preview px relative to center
    offsetY: number;
    previewSize: number;
    outputSize?: number;
    quality?: number;
  }
): string {
  const outputSize = options.outputSize ?? 512;
  const quality = options.quality ?? 0.86;
  const { zoom, offsetX, offsetY, previewSize } = options;

  const baseScale = Math.max(
    previewSize / img.naturalWidth,
    previewSize / img.naturalHeight
  );
  const totalScale = baseScale * zoom;

  const drawW = img.naturalWidth * totalScale;
  const drawH = img.naturalHeight * totalScale;

  const canvas = document.createElement('canvas');
  canvas.width = outputSize;
  canvas.height = outputSize;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas недоступен.');

  const ratio = outputSize / previewSize;
  const dx = ((previewSize - drawW) / 2 + offsetX) * ratio;
  const dy = ((previewSize - drawH) / 2 + offsetY) * ratio;

  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, outputSize, outputSize);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, dx, dy, drawW * ratio, drawH * ratio);

  return encodeCanvasWebpOrJpeg(canvas, quality);
}

export function estimateDataUrlBytes(dataUrl: string): number {
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx === -1) return 0;
  const b64Len = dataUrl.length - commaIdx - 1;
  return Math.round((b64Len * 3) / 4);
}
