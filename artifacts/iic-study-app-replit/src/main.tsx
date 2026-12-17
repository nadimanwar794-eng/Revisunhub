import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './index.css';
import './app.css';
import 'katex/dist/katex.min.css';
import { ErrorBoundary } from './components/ErrorBoundary';
import { registerSW } from 'virtual:pwa-register';
import { installStorageQuotaProtection } from './utils/safeUtils';
import { logErrorToFirebase } from './utils/errorLogger';
import { initNativeAndroid, installWebScreenCaptureGuard, isNativeApp } from './utils/nativeAndroid';
import { registerSwUpdater, markSwNeedRefresh, applyPendingSwUpdate, isExamActive } from './utils/pwaUpdateManager';

// Intercept and protect localStorage against QuotaExceededError crashes
installStorageQuotaProtection();

// Bootstrap Capacitor native Android features (status bar, splash screen, hardware back button, FLAG_SECURE)
initNativeAndroid();

// Install anti-capture / print / screenshot-shortcut privacy shield guards on web & PWA
installWebScreenCaptureGuard();

if (!isNativeApp()) {
  const updateSW = registerSW({
    onNeedRefresh() {
      markSwNeedRefresh();
      // If user is not in an exam, apply only when tab returns from background or stay safe
      if (!isExamActive()) {
        // Defer automatic reload until tab becomes hidden/re-focused or user finishes session
        const onSafeIdle = () => {
          if (document.visibilityState === 'visible' && !isExamActive()) {
            document.removeEventListener('visibilitychange', onSafeIdle);
            void applyPendingSwUpdate();
          }
        };
        document.addEventListener('visibilitychange', onSafeIdle);
      }
    },
    onOfflineReady() {
      console.log('[PWA] App is ready to work offline');
    },
  });
  registerSwUpdater(updateSW);
} else if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
  navigator.serviceWorker.getRegistrations().then((regs) => {
    regs.forEach((reg) => {
      void reg.unregister();
    });
  }).catch(() => {});
}

// Request persistent storage so the browser does NOT auto-evict
// IndexedDB data (nst_content_* chapter cache, nst_user_history, etc.)
// This prevents the daily content-deletion issue on mobile Chrome.
if (navigator.storage && navigator.storage.persist) {
  navigator.storage.persist().then(granted => {
    console.log(`[IIC] Persistent storage ${granted ? 'granted ✅' : 'not granted (browser may still evict)'}`);
  }).catch(() => {});
}

const isBenignError = (reason: any): boolean => {
  if (!reason) return true;
  const code = String(reason.code || reason.name || '');
  const msg = String(reason.message || reason.stack || reason || '').toLowerCase();
  return (
    code === 'unavailable' ||
    code === 'failed-precondition' ||
    code === 'deadline-exceeded' ||
    code === 'cancelled' ||
    code === 'AbortError' ||
    code === 'NetworkError' ||
    code === 'QuotaExceededError' ||
    code === 'NS_ERROR_DOM_QUOTA_REACHED' ||
    msg.includes('script error') ||
    msg === 'script error.' ||
    msg === 'script error' ||
    msg.includes('network') ||
    msg.includes('offline') ||
    msg.includes('failed to fetch') ||
    msg.includes('load failed') ||
    msg.includes('client is offline') ||
    msg.includes('could not reach cloud firestore backend') ||
    msg.includes("backend didn't respond") ||
    msg.includes('client will operate in offline mode') ||
    msg.includes('pending promise was never set') ||
    msg.includes('internal assertion failed') ||
    msg.includes('quota') ||
    msg.includes('exceeded the quota') ||
    msg.includes('websocket closed without opened') ||
    msg.includes('failed to connect to websocket') ||
    (msg.includes('[vite]') && (msg.includes('websocket') || msg.includes('reload') || msg.includes('hmr') || msg.includes('connecting') || msg.includes('failed to connect')))
  );
};

// Single unified console.error interceptor:
// 1. Downgrades benign Firestore offline & Vite HMR/WebSocket warnings to console.warn without logging to Firebase
// 2. Skips duplicate ErrorBoundary console logs (ErrorBoundary already logs the real React error with componentStack)
// 3. Auto-captures real unexpected console.error calls to Firebase
const _origConsoleError = console.error;
let _isLoggingConsoleError = false;
console.error = function (...args: any[]) {
  const text = args.map(a => (a?.stack || a?.message || String(a || ''))).join(' ').toLowerCase();
  const isSuppressedDevOrOffline =
    text.includes('could not reach cloud firestore backend') ||
    text.includes('client will operate in offline mode') ||
    text.includes("backend didn't respond within") ||
    text.includes('pending promise was never set') ||
    (text.includes('@firebase/auth') && text.includes('internal assertion failed')) ||
    (text.includes('@firebase/firestore') && (text.includes('offline') || text.includes('10 seconds'))) ||
    text.includes('failed to reload') ||
    text.includes('websocket closed without opened') ||
    text.includes('failed to connect to websocket') ||
    (text.includes('[vite]') && (text.includes('websocket') || text.includes('reload') || text.includes('hmr') || text.includes('connecting') || text.includes('failed to connect')));

  if (isSuppressedDevOrOffline) {
    console.warn('[IIC Notice]', ...args);
    return;
  }

  try {
    _origConsoleError.apply(console, args);
  } catch {}

  // ErrorBoundary.componentDidCatch already reports the real error + componentStack directly
  if (text.includes('[iic] errorboundary caught')) return;

  if (_isLoggingConsoleError) return;
  try {
    _isLoggingConsoleError = true;
    for (const arg of args) {
      if (arg instanceof Error) {
        if (!isBenignError(arg)) {
          logErrorToFirebase(arg, { type: 'runtime' }).catch(() => {});
        }
        break;
      } else if (typeof arg === 'string' && (arg.toLowerCase().includes('error') || arg.toLowerCase().includes('failed') || arg.toLowerCase().includes('uncaught'))) {
        if (!isBenignError(arg)) {
          logErrorToFirebase(new Error(arg), { type: 'runtime' }).catch(() => {});
        }
        break;
      }
    }
  } catch {} finally {
    _isLoggingConsoleError = false;
  }
};

window.addEventListener('unhandledrejection', (event) => {
  if (isBenignError(event.reason)) {
    console.warn('[suppressed rejection]:', event.reason);
    event.preventDefault();
    return;
  }
  const err = event.reason instanceof Error ? event.reason : new Error(String(event.reason ?? 'Unhandled Promise Rejection'));
  logErrorToFirebase(err, { type: 'promise' }).catch(() => {});
});

window.addEventListener('error', (event) => {
  if (!event.error && (event.message === 'Script error.' || event.message === 'Script error')) {
    event.preventDefault();
    if (event.stopImmediatePropagation) event.stopImmediatePropagation();
    return;
  }
  if (isBenignError(event.error || event.message)) {
    console.warn('[suppressed error]:', event.error || event.message);
    event.preventDefault();
    if (event.stopImmediatePropagation) event.stopImmediatePropagation();
    return;
  }
  logErrorToFirebase(event.error || new Error(event.message || 'Unknown runtime error'), {
    type: 'runtime',
  }).catch(() => {});
}, true);

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error("Could not find root element to mount to");
}

const root = ReactDOM.createRoot(rootElement);
root.render(
  <React.StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </React.StrictMode>
);

if (typeof (window as any).hidePreReactSplash === 'function') {
  (window as any).hidePreReactSplash();
}
