// Global Exam-Safe PWA Service Worker Update Manager
// Prevents mid-exam Service Worker overwrites & blank-screen chunk crashes.

type UpdateSwFn = (reloadPage?: boolean) => Promise<void>;

const activeExamLocks = new Set<string>();
let _updateSwFn: UpdateSwFn | null = null;
let _hasPendingUpdate = false;
let _isApplyingUpdate = false;

const RELOAD_COOLDOWN_KEY = 'nsta_sw_last_reload_ts';
const RELOAD_COOLDOWN_MS = 15000;

function syncGlobalExamFlag() {
  if (typeof window !== 'undefined') {
    (window as any).__NSTA_EXAM_ACTIVE__ = activeExamLocks.size > 0;
  }
}

export function isExamActive(): boolean {
  return activeExamLocks.size > 0;
}

export function acquireExamLock(lockId: string): void {
  if (!lockId) return;
  activeExamLocks.add(lockId);
  syncGlobalExamFlag();
}

export function releaseExamLock(lockId: string): void {
  if (!lockId) return;
  activeExamLocks.delete(lockId);
  syncGlobalExamFlag();
  if (activeExamLocks.size === 0 && _hasPendingUpdate) {
    // Exam finished — apply deferred update safely after short settle delay
    setTimeout(() => {
      if (!isExamActive() && _hasPendingUpdate) {
        void applyPendingSwUpdate();
      }
    }, 800);
  }
}

export function registerSwUpdater(updateFn: UpdateSwFn): void {
  _updateSwFn = updateFn;
}

export function hasPendingSwUpdate(): boolean {
  return _hasPendingUpdate;
}

export function markSwNeedRefresh(): void {
  _hasPendingUpdate = true;
  try {
    window.dispatchEvent(new CustomEvent('nsta-sw-update-available', { detail: { examActive: isExamActive() } }));
  } catch {}

  // Never interrupt an active exam or live test!
  if (isExamActive()) {
    console.log('[PWA] Update ready, deferred until active exam finishes.');
    return;
  }
}

export async function applyPendingSwUpdate(): Promise<boolean> {
  if (!_hasPendingUpdate || !_updateSwFn || _isApplyingUpdate) return false;
  if (isExamActive()) return false;

  // Prevent accidental reload loops
  try {
    const lastReload = Number(sessionStorage.getItem(RELOAD_COOLDOWN_KEY) || '0');
    if (lastReload && Date.now() - lastReload < RELOAD_COOLDOWN_MS) {
      return false;
    }
    sessionStorage.setItem(RELOAD_COOLDOWN_KEY, String(Date.now()));
  } catch {}

  _isApplyingUpdate = true;
  _hasPendingUpdate = false;
  try {
    await _updateSwFn(true);
    return true;
  } catch (e) {
    console.warn('[PWA] Safe update apply failed:', e);
    _isApplyingUpdate = false;
    return false;
  }
}
