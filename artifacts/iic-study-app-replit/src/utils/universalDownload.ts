/**
 * Cross-platform file download & share helper designed to work reliably across:
 * - Desktop browsers (Chrome, Edge, Safari, Firefox)
 * - Mobile browsers & installed PWAs
 * - Capacitor Android APK / WebView (where synchronous revokeObjectURL & blob downloads fail)
 *
 * Strategy:
 * 1. Sanitize filename cleanly while preserving readable letters (incl. Hindi).
 * 2. On native APK / standalone mobile where `<a download>` on blob URLs is often ignored,
 *    prefer Web Share Level 2 (`navigator.share({ files: [file] })`) so Android opens the
 *    native Save / Files / Drive / PDF / Share sheet — works 100% offline too.
 * 3. Always append `<a>` to `document.body` and keep the object URL alive for 60 seconds
 *    so mobile download managers finish reading the stream before revocation.
 */

export type SaveFileMethod = 'share' | 'anchor' | 'cancelled' | 'failed';

export interface SaveFileResult {
  ok: boolean;
  method: SaveFileMethod;
  filename: string;
}

function isLikelyNativeOrMobileWebView(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const cap = (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor;
    if (cap && typeof cap.isNativePlatform === 'function' && cap.isNativePlatform()) {
      return true;
    }
  } catch {}
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
  return /NSTA-Android-App|;\s*wv\)|Version\/\d+\.\d+.*Chrome/i.test(ua);
}

export function sanitizeDownloadFilename(rawName: string, extension: string): string {
  const cleanExt = extension.replace(/^\.+/, '').trim() || 'txt';
  const stripped = (rawName || 'nsta-document')
    .trim()
    .replace(new RegExp(`\\.${cleanExt}$`, 'i'), '')
    .replace(/[<>:"/\\|?*\x00-\x1f]+/g, '_')
    .replace(/\s+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 80);
  return `${stripped || 'nsta-document'}.${cleanExt}`;
}

export async function saveBlobUniversal(
  blob: Blob,
  filename: string,
  options?: { title?: string; preferShareOnMobile?: boolean },
): Promise<SaveFileResult> {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return { ok: false, method: 'failed', filename };
  }

  const preferShare =
    options?.preferShareOnMobile !== false && isLikelyNativeOrMobileWebView();

  // 1) Native APK / Android WebView: use Web Share API with File when supported
  if (preferShare && typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      const file = new File([blob], filename, { type: blob.type || 'application/octet-stream' });
      const canShareFiles =
        typeof navigator.canShare !== 'function' || navigator.canShare({ files: [file] });
      if (canShareFiles) {
        await navigator.share({
          files: [file],
          title: options?.title || filename,
        });
        return { ok: true, method: 'share', filename };
      }
    } catch (err) {
      const errName = (err as { name?: string })?.name;
      if (errName === 'AbortError') {
        return { ok: true, method: 'cancelled', filename };
      }
      // Fall through to anchor download
    }
  }

  // 2) Standard DOM-attached blob download with delayed revoke (60s safe for mobile Chrome)
  try {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.rel = 'noopener';
    a.style.position = 'fixed';
    a.style.left = '-9999px';
    a.style.top = '0';
    a.style.opacity = '0';
    document.body.appendChild(a);
    a.click();

    window.setTimeout(() => {
      try {
        document.body.removeChild(a);
      } catch {}
      try {
        URL.revokeObjectURL(url);
      } catch {}
    }, 60_000);

    return { ok: true, method: 'anchor', filename };
  } catch {
    return { ok: false, method: 'failed', filename };
  }
}

export async function saveTextUniversal(
  content: string,
  rawFilename: string,
  extension: string,
  mimeType: string,
): Promise<SaveFileResult> {
  const filename = sanitizeDownloadFilename(rawFilename, extension);
  const blob = new Blob([content], { type: mimeType });
  return saveBlobUniversal(blob, filename, { title: filename });
}
