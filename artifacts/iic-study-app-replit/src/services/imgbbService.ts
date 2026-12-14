import { uploadImageToTelegram, resolveTelegramUrl } from './telegramStorageService';

/**
 * Universal Image Upload Service powered by Telegram Cloud Storage (@nsta_vault_bot)
 * Unlimited Free Cloud CDN hosting for profile photos, status updates, community posts,
 * homework attachments, and admin formulas.
 */

export interface ImgBBUploadResponse {
  success: boolean;
  url?: string;
  displayUrl?: string;
  deleteUrl?: string;
  error?: string;
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = (err) => reject(err);
    img.src = src;
  });
}

function canvasToJpegBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => {
    if (typeof canvas.toBlob === 'function') {
      canvas.toBlob((blob) => resolve(blob), 'image/jpeg', quality);
    } else {
      try {
        const dataUrl = canvas.toDataURL('image/jpeg', quality);
        const parts = dataUrl.split(';base64,');
        const byteStr = atob(parts[1] || '');
        const ab = new ArrayBuffer(byteStr.length);
        const ia = new Uint8Array(ab);
        for (let i = 0; i < byteStr.length; i++) ia[i] = byteStr.charCodeAt(i);
        resolve(new Blob([ab], { type: 'image/jpeg' }));
      } catch {
        resolve(null);
      }
    }
  });
}

/**
 * Fast client-side image compression directly to a JPEG Blob using Object URLs
 * (avoids slow multi-MB base64 FileReader overhead).
 * Standard photos compress to ~80-220KB; HD formulas/notes stay crisp at ~250-550KB.
 */
export async function compressImageToBlob(
  file: File | Blob | string,
  maxWidth = 1280,
  maxHeight = 1280,
  quality = 0.80
): Promise<Blob> {
  if (typeof file === 'string') {
    if (file.startsWith('data:')) {
      const parts = file.split(';base64,');
      const mime = parts[0]?.replace('data:', '') || 'image/jpeg';
      const byteStr = atob(parts[1] || parts[0]);
      const ab = new ArrayBuffer(byteStr.length);
      const ia = new Uint8Array(ab);
      for (let i = 0; i < byteStr.length; i++) ia[i] = byteStr.charCodeAt(i);
      const rawBlob = new Blob([ab], { type: mime });
      if (rawBlob.size <= 180 * 1024) return rawBlob;
      return compressImageToBlob(rawBlob, maxWidth, maxHeight, quality);
    }
    throw new Error('Invalid image string');
  }

  // Keep animated GIFs intact if reasonably small
  if (file.type === 'image/gif' && file.size <= 2 * 1024 * 1024) {
    return file;
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await loadImageElement(objectUrl);
    let { width, height } = img;
    if (!width || !height) return file;

    // If image is already compact JPEG/WebP within target dimensions, skip re-encode
    const needsResize = width > maxWidth || height > maxHeight;
    if (!needsResize && file.size <= 200 * 1024 && (file.type === 'image/jpeg' || file.type === 'image/webp')) {
      return file;
    }

    if (needsResize) {
      const ratio = Math.min(maxWidth / width, maxHeight / height);
      width = Math.max(1, Math.round(width * ratio));
      height = Math.max(1, Math.round(height * ratio));
    }

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return file;

    // Fill white background so transparent PNGs convert cleanly to JPEG
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);

    const compressed = await canvasToJpegBlob(canvas, quality);
    if (!compressed) return file;
    // Only return compressed if it's smaller or original was oversized / non-JPEG
    if (compressed.size < file.size || needsResize || file.type !== 'image/jpeg') {
      return compressed;
    }
    return file;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

/**
 * Compresses an image File/Blob to high quality web JPEG Base64
 * Keeps size optimized (~100-300KB) for instant loading
 */
export async function compressImage(
  file: File | Blob | string,
  maxWidth = 1280,
  maxHeight = 1280,
  quality = 0.80
): Promise<string> {
  if (typeof file === 'string' && !file.startsWith('data:image/')) {
    return String(file);
  }
  try {
    const blob = await compressImageToBlob(file, maxWidth, maxHeight, quality);
    return await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve((reader.result as string) || '');
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
  } catch {
    if (typeof file === 'string') return file;
    return await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve((reader.result as string) || '');
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  }
}

export interface UploadImageOptions {
  isHd?: boolean;
  maxWidth?: number;
  maxHeight?: number;
  quality?: number;
}

/**
 * Uploads a fast-compressed image directly to Telegram Cloud Storage (@nsta_vault_bot).
 * Standard mode compresses photos to ~100-220KB (1-3s upload); HD mode preserves sharp 2200px clarity.
 */
export async function uploadImageToImgBB(
  file: File | Blob | string,
  name?: string,
  options?: UploadImageOptions | boolean
): Promise<string> {
  const isHd = typeof options === 'boolean' ? options : !!options?.isHd;
  const targetMaxWidth = (typeof options === 'object' && options?.maxWidth) ? options.maxWidth : isHd ? 2200 : 1280;
  const targetMaxHeight = (typeof options === 'object' && options?.maxHeight) ? options.maxHeight : isHd ? 2200 : 1280;
  const targetQuality = (typeof options === 'object' && options?.quality) ? options.quality : isHd ? 0.88 : 0.80;

  let compressedBlob: Blob | null = null;
  try {
    compressedBlob = await compressImageToBlob(file, targetMaxWidth, targetMaxHeight, targetQuality);
  } catch (err) {
    console.warn('[Image Upload Service] Fast compression skipped:', err);
  }

  // ── Strategy 1: Direct compressed Blob upload to Telegram Cloud Storage ──
  try {
    const uploadPayload = compressedBlob || file;
    const baseName = (name || `nsta_img_${Date.now()}`).replace(/\.(png|webp|heic|heif|bmp)$/i, '');
    const finalName = /\.(jpe?g|gif)$/i.test(baseName) ? baseName : `${baseName}.jpg`;

    const directTelegramUrl = await uploadImageToTelegram(
      uploadPayload,
      finalName,
      'NSTA App Media'
    );
    if (directTelegramUrl && typeof directTelegramUrl === 'string' && directTelegramUrl.trim()) {
      return resolveTelegramUrl(directTelegramUrl.trim());
    }
  } catch (tgErr: any) {
    console.warn('[Image Upload Service] Telegram storage attempt error:', tgErr?.message || tgErr);
  }

  // ── Strategy 2: In-App Compressed Data URL Fallback (reuses already-compressed blob directly) ──
  try {
    if (compressedBlob && compressedBlob.size <= 450 * 1024) {
      const quickDataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onloadend = () => resolve((reader.result as string) || '');
        reader.onerror = reject;
        reader.readAsDataURL(compressedBlob!);
      });
      if (quickDataUrl) return quickDataUrl;
    }
    const fallbackWidth = isHd ? 1280 : 800;
    const fallbackHeight = isHd ? 1280 : 800;
    const fallbackQuality = isHd ? 0.80 : 0.72;
    const ultraCompact = await compressImage(compressedBlob || file, fallbackWidth, fallbackHeight, fallbackQuality);
    if (ultraCompact) {
      return ultraCompact;
    }
  } catch (compErr) {
    console.warn('[Image Upload Service] Fallback compression error:', compErr);
  }

  throw new Error('Photo process nahi ho payi. Kripya dobara koshish karein.');
}
