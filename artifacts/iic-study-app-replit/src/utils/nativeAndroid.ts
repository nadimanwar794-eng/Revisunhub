import { Capacitor, registerPlugin } from '@capacitor/core';
import { App as CapApp } from '@capacitor/app';
import { StatusBar, Style } from '@capacitor/status-bar';
import { SplashScreen } from '@capacitor/splash-screen';
import { Browser } from '@capacitor/browser';
import { installNativeAndroidTtsPolyfill } from './nativeAndroidTts';

interface NstaScreenSecurityPlugin {
  setSecure(options: { enabled: boolean }): Promise<{ enabled: boolean }>;
  isSecure(): Promise<{ enabled: boolean }>;
  setExamPinning(options: { enabled: boolean }): Promise<{ enabled: boolean; inLockTask?: boolean }>;
  isExamPinned(): Promise<{ pinned: boolean }>;
}

const NstaScreenSecurity = registerPlugin<NstaScreenSecurityPlugin>('NstaScreenSecurity');

const DEFAULT_NATIVE_API_BASE = 'https://nsta20-xi.vercel.app';

/**
 * Returns true when running inside the Capacitor native Android/iOS APK shell.
 */
export function isNativeApp(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

/**
 * Returns true specifically when running as an Android native APK.
 */
export function isNativeAndroid(): boolean {
  try {
    return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
  } catch {
    return false;
  }
}

/**
 * Resolves relative /api/* paths so they continue working seamlessly inside the
 * Android APK (where window.location.origin is https://localhost) by routing to
 * VITE_API_BASE_URL when set, or the hosted NSTA backend fallback on native.
 * On web, returns the original relative path unchanged.
 */
export function getApiUrl(path: string): string {
  if (!path) return path;
  if (/^https?:\/\//i.test(path)) return path;

  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const configuredBase = (import.meta.env.VITE_API_BASE_URL || '').trim().replace(/\/+$/, '');

  if (configuredBase) {
    return `${configuredBase}${normalizedPath}`;
  }

  if (isNativeApp()) {
    return `${DEFAULT_NATIVE_API_BASE}${normalizedPath}`;
  }

  return normalizedPath;
}

/**
 * Opens an external URL in Android Chrome Custom Tabs when native,
 * or standard browser tab on web.
 */
export async function openExternalUrl(url: string): Promise<void> {
  if (!url) return;
  if (isNativeApp()) {
    try {
      await Browser.open({ url, toolbarColor: '#030717' });
      return;
    } catch {
      // Fallback below
    }
  }
  window.open(url, '_blank', 'noopener,noreferrer');
}

function isLightHexColor(hex: string): boolean {
  const clean = hex.replace('#', '').trim();
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return false;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.62;
}

async function applyNativeStatusBarColor(color: string): Promise<void> {
  if (!isNativeApp() || !color || !color.startsWith('#')) return;
  try {
    await StatusBar.setBackgroundColor({ color });
    await StatusBar.setStyle({
      style: isLightHexColor(color) ? Style.Light : Style.Dark,
    });
  } catch {
    // Ignore on unsupported platforms
  }
}

function showExitToast(message: string): void {
  const existing = document.getElementById('nsta-native-exit-toast');
  if (existing) existing.remove();

  const el = document.createElement('div');
  el.id = 'nsta-native-exit-toast';
  el.textContent = message;
  Object.assign(el.style, {
    position: 'fixed',
    bottom: '84px',
    left: '50%',
    transform: 'translateX(-50%)',
    backgroundColor: 'rgba(15, 23, 42, 0.94)',
    color: '#f8fafc',
    padding: '10px 18px',
    borderRadius: '999px',
    fontSize: '13px',
    fontWeight: '600',
    zIndex: '2147483647',
    boxShadow: '0 8px 24px rgba(0,0,0,0.35)',
    border: '1px solid rgba(255,255,255,0.12)',
    pointerEvents: 'none',
    transition: 'opacity 0.25s ease',
  });
  document.body.appendChild(el);
  window.setTimeout(() => {
    el.style.opacity = '0';
    window.setTimeout(() => el.remove(), 260);
  }, 1800);
}

export type NativeBackResult = boolean | 'AT_ROOT';
export type NativeBackHandler = () => NativeBackResult;

interface RegisteredBackEntry {
  handler: NativeBackHandler;
  priority: number;
  seq: number;
}

const _nativeBackHandlers: RegisteredBackEntry[] = [];
let _backHandlerSeq = 0;

/**
 * Registers a synchronous back-navigation handler for the Android hardware Back button.
 * Higher priority runs first; among equal priorities, most-recently mounted runs first.
 * Return `true` when 1 navigation step was popped, or `'AT_ROOT'` / `false` when at root.
 */
export function registerNativeBackHandler(
  handler: NativeBackHandler,
  priority = 0
): () => void {
  const entry: RegisteredBackEntry = {
    handler,
    priority,
    seq: ++_backHandlerSeq,
  };
  _nativeBackHandlers.push(entry);
  return () => {
    const idx = _nativeBackHandlers.indexOf(entry);
    if (idx >= 0) _nativeBackHandlers.splice(idx, 1);
  };
}

let _initialized = false;
let _webGuardInitialized = false;
let _examPinningRequested = false;
let _screenCaptureAllowed = false;
let _shieldTimer: number | null = null;

function clearPrivacyShield(): void {
  if (_shieldTimer !== null) {
    window.clearTimeout(_shieldTimer);
    _shieldTimer = null;
  }
  if (typeof document !== 'undefined') {
    document.documentElement.classList.remove('nsta-privacy-shield');
  }
}

/**
 * Toggles Android FLAG_SECURE (blocks screenshots & screen recording in the APK).
 */
export async function setNativeScreenSecurity(enabled = true): Promise<void> {
  if (!isNativeAndroid()) return;
  try {
    await NstaScreenSecurity.setSecure({ enabled });
  } catch {
    // Ignore if plugin is unavailable on older native wrappers
  }
}

/**
 * Role-aware screen capture toggle:
 * - allowed = true (ADMIN / SUB_ADMIN): clears Android FLAG_SECURE and bypasses web privacy shield / key blocks
 * - allowed = false (normal users / logged out): enforces Android FLAG_SECURE and activates web capture guards
 */
export function setScreenCaptureAllowed(allowed: boolean): void {
  _screenCaptureAllowed = Boolean(allowed);
  if (_screenCaptureAllowed) {
    clearPrivacyShield();
  }
  if (isNativeAndroid()) {
    void setNativeScreenSecurity(!_screenCaptureAllowed);
  }
}

/**
 * Toggles Android Screen Pinning (startLockTask / stopLockTask) inside the APK.
 * Used exclusively during active Study Room live MCQ exams.
 */
export async function setNativeExamPinning(enabled: boolean): Promise<boolean> {
  if (!isNativeAndroid()) return false;
  if (!enabled && !_examPinningRequested) return false;
  _examPinningRequested = enabled;
  try {
    const res = await NstaScreenSecurity.setExamPinning({ enabled });
    return Boolean(res?.enabled);
  } catch {
    return false;
  }
}

/**
 * Installs browser/PWA anti-capture & privacy-shield guards:
 * - Blocks right-click context menu & media dragging
 * - Blocks PrintScreen, Print (Ctrl/Cmd+P), Save (Ctrl/Cmd+S), View Source & DevTools shortcuts
 * - Blurs app content when tab is hidden or a screenshot shortcut is pressed
 * Automatically bypassed when setScreenCaptureAllowed(true) is active (Admin / Sub-Admin).
 */
export function installWebScreenCaptureGuard(): void {
  if (_webGuardInitialized || typeof window === 'undefined' || typeof document === 'undefined') return;
  _webGuardInitialized = true;

  const triggerPrivacyShield = (durationMs = 1800) => {
    if (_screenCaptureAllowed) {
      clearPrivacyShield();
      return;
    }
    document.documentElement.classList.add('nsta-privacy-shield');
    if (_shieldTimer !== null) {
      window.clearTimeout(_shieldTimer);
      _shieldTimer = null;
    }
    if (durationMs > 0) {
      _shieldTimer = window.setTimeout(() => {
        if (_screenCaptureAllowed || !document.hidden) {
          document.documentElement.classList.remove('nsta-privacy-shield');
        }
        _shieldTimer = null;
      }, durationMs);
    }
  };

  document.addEventListener(
    'contextmenu',
    (e) => {
      if (_screenCaptureAllowed) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || target?.isContentEditable) return;
      e.preventDefault();
    },
    { capture: true }
  );

  document.addEventListener(
    'dragstart',
    (e) => {
      if (_screenCaptureAllowed) return;
      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (target.tagName === 'IMG' || target.tagName === 'VIDEO' || target.tagName === 'CANVAS') {
        e.preventDefault();
      }
    },
    { capture: true }
  );

  const handleCaptureKeys = (e: KeyboardEvent) => {
    if (_screenCaptureAllowed) return;
    const key = (e.key || '').toLowerCase();
    const ctrlOrMeta = e.ctrlKey || e.metaKey;

    if (e.key === 'PrintScreen' || e.code === 'PrintScreen') {
      e.preventDefault();
      triggerPrivacyShield(2000);
      try {
        if (navigator.clipboard?.writeText) {
          void navigator.clipboard.writeText('').catch(() => {});
        }
      } catch {}
      return;
    }

    // macOS screenshot shortcuts (Cmd+Shift+3/4/5) or Windows Snipping Tool (Ctrl/Meta+Shift+S)
    if (ctrlOrMeta && e.shiftKey && ['3', '4', '5', 's'].includes(key)) {
      e.preventDefault();
      triggerPrivacyShield(2000);
      return;
    }

    // Block Print (Ctrl/Cmd+P), Save (Ctrl/Cmd+S), View Source (Ctrl/Cmd+U)
    if (ctrlOrMeta && !e.shiftKey && ['p', 's', 'u'].includes(key)) {
      e.preventDefault();
      if (key === 'p') triggerPrivacyShield(1500);
      return;
    }

    // Block DevTools shortcuts (F12, Ctrl/Cmd+Shift+I/J/C)
    if (e.key === 'F12' || (ctrlOrMeta && e.shiftKey && ['i', 'j', 'c'].includes(key))) {
      e.preventDefault();
    }
  };

  window.addEventListener('keydown', handleCaptureKeys, { capture: true });
  window.addEventListener('keyup', handleCaptureKeys, { capture: true });

  document.addEventListener('visibilitychange', () => {
    if (_screenCaptureAllowed) {
      clearPrivacyShield();
      return;
    }
    if (document.hidden) {
      document.documentElement.classList.add('nsta-privacy-shield');
    } else if (_shieldTimer === null) {
      document.documentElement.classList.remove('nsta-privacy-shield');
    }
  });

  // Blur content immediately when user uses 3-finger screenshot swipe gesture on Android/iOS browsers
  const handleMultiTouch = (e: TouchEvent) => {
    if (_screenCaptureAllowed) return;
    if (e.touches && e.touches.length >= 3) {
      triggerPrivacyShield(2800);
    }
  };
  window.addEventListener('touchstart', handleMultiTouch, { passive: true, capture: true });
  window.addEventListener('touchmove', handleMultiTouch, { passive: true, capture: true });

  // Blur on window focus loss (notification/screen-recorder drawer, Snipping Tool, overlay apps),
  // but ignore clicks inside embedded iframes (e.g., YouTube video player)
  if (!isNativeApp()) {
    window.addEventListener('blur', () => {
      if (_screenCaptureAllowed) return;
      window.setTimeout(() => {
        if (_screenCaptureAllowed) return;
        const activeTag = document.activeElement?.tagName;
        if (activeTag === 'IFRAME') return;
        document.documentElement.classList.add('nsta-privacy-shield');
      }, 0);
    });
    window.addEventListener('focus', () => {
      if (_screenCaptureAllowed || (!document.hidden && _shieldTimer === null)) {
        document.documentElement.classList.remove('nsta-privacy-shield');
      }
    });
    window.addEventListener('pagehide', () => {
      if (_screenCaptureAllowed) return;
      document.documentElement.classList.add('nsta-privacy-shield');
    });
  }

  // Block browser tab/screen capture API (getDisplayMedia)
  try {
    const md = navigator.mediaDevices as any;
    if (md && typeof md.getDisplayMedia === 'function') {
      const originalGetDisplayMedia = md.getDisplayMedia.bind(md);
      Object.defineProperty(md, 'getDisplayMedia', {
        configurable: true,
        value: async (...args: any[]) => {
          if (_screenCaptureAllowed) {
            return originalGetDisplayMedia(...args);
          }
          triggerPrivacyShield(3000);
          throw new DOMException('Screen recording is disabled for NSTA content protection.', 'NotAllowedError');
        },
      });
    }
  } catch {
    // Ignore on read-only mediaDevices implementations
  }
}

async function enforceNonOverlappingStatusBar(color: string): Promise<void> {
  if (!isNativeApp()) return;
  try {
    await StatusBar.show();
    await StatusBar.setOverlaysWebView({ overlay: false });
    await applyNativeStatusBarColor(color);
  } catch {
    // Ignore on unsupported platforms
  }
}

/**
 * Bootstraps native Android features:
 * - Forces StatusBar non-overlapping so app headers never collide with system clock/battery
 * - Syncs Android StatusBar color dynamically with <meta name="theme-color">
 * - Hides native splash screen smoothly after web app mounts
 * - Handles Android hardware Back button step-by-step via registered app handlers,
 *   showing double-tap exit prompt ONLY when at the root screen.
 */
export function initNativeAndroid(): void {
  if (_initialized || !isNativeApp()) return;
  _initialized = true;

  // Enforce FLAG_SECURE on Android APK by default until Admin / Sub-Admin session is confirmed
  void setNativeScreenSecurity(!_screenCaptureAllowed);

  // 0. Bridge window.speechSynthesis to Android's native TextToSpeech engine
  //    so Notes, Audio Studio, MCQ, and Pedro voice reading work inside the APK.
  installNativeAndroidTtsPolyfill();

  // 1. Sync status bar with current & future theme-color meta tag updates
  const themeMeta = document.querySelector('meta[name="theme-color"]');
  const initialColor = themeMeta?.getAttribute('content') || '#030717';
  void enforceNonOverlappingStatusBar(initialColor);

  if (themeMeta) {
    const observer = new MutationObserver(() => {
      const nextColor = themeMeta.getAttribute('content');
      if (nextColor) {
        void applyNativeStatusBarColor(nextColor);
      }
    });
    observer.observe(themeMeta, { attributes: true, attributeFilter: ['content'] });
  }

  // 2. Smoothly hide Capacitor native splash screen once JS is mounted,
  //    then re-assert non-overlapping status bar in case splash toggled window flags.
  window.setTimeout(() => {
    void SplashScreen.hide({ fadeOutDuration: 250 })
      .catch(() => {})
      .finally(() => {
        const currentColor = themeMeta?.getAttribute('content') || '#030717';
        void enforceNonOverlappingStatusBar(currentColor);
      });
  }, 350);

  // 3. Handle Android hardware Back button deterministically without relying on
  //    Chromium WebView history.back() (which skips non-user-gestured pushState entries).
  let lastBackPressedAt = 0;
  void CapApp.addListener('backButton', ({ canGoBack }) => {
    // Consume full-screen media/HTML5 player first
    if (document.fullscreenElement) {
      lastBackPressedAt = 0;
      void document.exitFullscreen().catch(() => {});
      return;
    }

    // Run registered app back handlers in descending priority, newest-first on ties
    const sorted = [..._nativeBackHandlers].sort((a, b) => {
      if (b.priority !== a.priority) return b.priority - a.priority;
      return b.seq - a.seq;
    });

    let sawAtRoot = false;
    for (const entry of sorted) {
      try {
        const res = entry.handler();
        if (res === true) {
          lastBackPressedAt = 0;
          return;
        }
        if (res === 'AT_ROOT') {
          sawAtRoot = true;
          break;
        }
      } catch (err) {
        console.warn('[NSTA NativeBack] handler error:', err);
      }
    }

    // Fallback only if no React back handler is registered yet
    if (!sawAtRoot && sorted.length === 0) {
      const escEvent = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
      document.dispatchEvent(escEvent);
      if (canGoBack) {
        lastBackPressedAt = 0;
        window.history.back();
        return;
      }
    }

    // Reached true root screen: require double-back within 2s to exit APK
    const now = Date.now();
    if (now - lastBackPressedAt < 2000) {
      void CapApp.exitApp();
    } else {
      lastBackPressedAt = now;
      showExitToast('App से बाहर निकलने के लिए एक बार और Back दबाएं');
    }
  });
}
