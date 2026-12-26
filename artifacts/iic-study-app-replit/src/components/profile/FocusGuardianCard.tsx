import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ShieldCheck,
  Lock,
  Unlock,
  Clock,
  KeyRound,
  Pin,
  EyeOff,
  BellOff,
  Tv,
  Play,
  Square,
  ChevronDown,
  ChevronUp,
  AlertTriangle,
  Check,
  X,
} from 'lucide-react';
import { isNativeAndroid, setNativeExamPinning } from '../../utils/nativeAndroid';
import { FocusGuardianStep2Panel } from './FocusGuardianStep2Panel';
import {
  FOCUS_GUARDIAN_UPDATED_EVENT,
  pushNativeFocusConfig,
  readRoutineBreakState,
  readStep2Config,
  writeStep2Config,
} from '../../utils/focusGuardianBridge';

interface FocusGuardianCardProps {
  userId?: string;
  isLight: boolean;
  isAdmin?: boolean;
  onToast?: (message: string, type?: 'SUCCESS' | 'ERROR' | 'INFO') => void;
}

interface FocusGuardianState {
  sessionActive: boolean;
  sessionDurationMin: number;
  sessionStartedAtMs: number | null;
  sessionEndAtMs: number | null;
  strictLockActive: boolean;
  strictUnlockAtMs: number | null;
  lastObservedNowMs: number;
  clockTamperDetected: boolean;
  pinHash: string | null;
  pinSalt: string | null;
  appPinningEnabled: boolean;
  safeYouTubeMode: boolean;
  dndReminderEnabled: boolean;
  activeSessionLeaves: number;
  lastLeaveAtMs: number | null;
}

interface DailyFocusStats {
  dateKey: string;
  focusedSeconds: number;
  leaveCount: number;
  sessionsCompleted: number;
}

const STORAGE_STATE_KEY = 'nsta_focus_guardian_v1';
const STORAGE_STATS_KEY = 'nsta_focus_daily_stats_v1';
const SAFE_YT_KEY = 'nsta_safe_youtube_mode';
const STRICT_LOCK_HOURS = 12;
const STRICT_LOCK_MS = STRICT_LOCK_HOURS * 60 * 60 * 1000;
const DURATION_PRESETS = [25, 45, 60, 90, 120] as const;

const DEFAULT_STATE: FocusGuardianState = {
  sessionActive: false,
  sessionDurationMin: 45,
  sessionStartedAtMs: null,
  sessionEndAtMs: null,
  strictLockActive: false,
  strictUnlockAtMs: null,
  lastObservedNowMs: Date.now(),
  clockTamperDetected: false,
  pinHash: null,
  pinSalt: null,
  appPinningEnabled: false,
  safeYouTubeMode: true,
  dndReminderEnabled: true,
  activeSessionLeaves: 0,
  lastLeaveAtMs: null,
};

function getTodayKey(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function getStorageKey(base: string, userId?: string): string {
  return userId ? `${base}_${userId}` : base;
}

function readStoredState(userId?: string): FocusGuardianState {
  try {
    const raw = localStorage.getItem(getStorageKey(STORAGE_STATE_KEY, userId));
    const safeYtRaw = localStorage.getItem(SAFE_YT_KEY);
    const parsed = raw ? (JSON.parse(raw) as Partial<FocusGuardianState>) : {};
    return {
      ...DEFAULT_STATE,
      ...parsed,
      safeYouTubeMode:
        typeof parsed.safeYouTubeMode === 'boolean'
          ? parsed.safeYouTubeMode
          : safeYtRaw !== '0',
    };
  } catch {
    return { ...DEFAULT_STATE };
  }
}

function writeStoredState(state: FocusGuardianState, userId?: string): void {
  try {
    localStorage.setItem(getStorageKey(STORAGE_STATE_KEY, userId), JSON.stringify(state));
    localStorage.setItem(SAFE_YT_KEY, state.safeYouTubeMode ? '1' : '0');
  } catch {
    // Ignore storage quota errors
  }
}

function readDailyStats(userId?: string): DailyFocusStats {
  const today = getTodayKey();
  try {
    const raw = localStorage.getItem(getStorageKey(STORAGE_STATS_KEY, userId));
    if (raw) {
      const parsed = JSON.parse(raw) as DailyFocusStats;
      if (parsed && parsed.dateKey === today) {
        return {
          dateKey: today,
          focusedSeconds: Math.max(0, Number(parsed.focusedSeconds) || 0),
          leaveCount: Math.max(0, Number(parsed.leaveCount) || 0),
          sessionsCompleted: Math.max(0, Number(parsed.sessionsCompleted) || 0),
        };
      }
    }
  } catch {
    // Ignore malformed cache
  }
  return { dateKey: today, focusedSeconds: 0, leaveCount: 0, sessionsCompleted: 0 };
}

function writeDailyStats(stats: DailyFocusStats, userId?: string): void {
  try {
    localStorage.setItem(getStorageKey(STORAGE_STATS_KEY, userId), JSON.stringify(stats));
  } catch {
    // Ignore quota errors
  }
}

async function hashPin(pin: string, salt: string): Promise<string> {
  const payload = `nsta-fg:${salt}:${pin}`;
  try {
    if (typeof crypto !== 'undefined' && crypto.subtle && typeof TextEncoder !== 'undefined') {
      const data = new TextEncoder().encode(payload);
      const digest = await crypto.subtle.digest('SHA-256', data);
      return Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    }
  } catch {
    // Fall back to deterministic hash on non-secure contexts
  }
  let h1 = 0xdeadbeef ^ payload.length;
  let h2 = 0x41c6ce57 ^ payload.length;
  for (let i = 0; i < payload.length; i++) {
    const ch = payload.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return `${(h2 >>> 0).toString(16).padStart(8, '0')}${(h1 >>> 0).toString(16).padStart(8, '0')}`;
}

function generateSalt(): string {
  try {
    const bytes = new Uint8Array(8);
    crypto.getRandomValues(bytes);
    return Array.from(bytes)
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  } catch {
    return `${Date.now().toString(16)}${Math.random().toString(16).slice(2, 10)}`;
  }
}

function formatCountdown(ms: number): string {
  const totalSec = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

type PinModalMode = 'SETUP' | 'CHANGE' | 'VERIFY_STOP' | 'VERIFY_UNPIN' | 'VERIFY_CLEAR_PIN' | 'VERIFY_DISABLE_UNINSTALL' | null;

export const FocusGuardianCard: React.FC<FocusGuardianCardProps> = ({
  userId,
  isLight,
  isAdmin = false,
  onToast,
}) => {
  const [state, setState] = useState<FocusGuardianState>(() => readStoredState(userId));
  const [dailyStats, setDailyStats] = useState<DailyFocusStats>(() => readDailyStats(userId));
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [expanded, setExpanded] = useState<boolean>(false);

  // Modals
  const [pinModal, setPinModal] = useState<PinModalMode>(null);
  const [pinInput, setPinInput] = useState('');
  const [pinConfirm, setPinConfirm] = useState('');
  const [pinError, setPinError] = useState('');
  const [pinBusy, setPinBusy] = useState(false);

  // Double-confirm modal for 12-hour strict lock
  const [strictConfirmStep, setStrictConfirmStep] = useState<0 | 1 | 2>(0);

  const monotonicAnchorRef = useRef<{ wallMs: number; perfMs: number }>({
    wallMs: Date.now(),
    perfMs: typeof performance !== 'undefined' ? performance.now() : 0,
  });
  const lastLeaveRecordRef = useRef<number>(0);

  const onAndroid = useMemo(() => isNativeAndroid(), []);

  // Re-sync when userId changes
  useEffect(() => {
    setState(readStoredState(userId));
    setDailyStats(readDailyStats(userId));
  }, [userId]);

  // Helper to update and persist state
  const updateState = useCallback(
    (updater: (prev: FocusGuardianState) => FocusGuardianState) => {
      setState((prev) => {
        const next = updater(prev);
        writeStoredState(next, userId);
        return next;
      });
    },
    [userId]
  );

  // Helper to update daily stats
  const updateStats = useCallback(
    (updater: (prev: DailyFocusStats) => DailyFocusStats) => {
      setDailyStats((prev) => {
        const today = getTodayKey();
        const base = prev.dateKey === today ? prev : { dateKey: today, focusedSeconds: 0, leaveCount: 0, sessionsCompleted: 0 };
        const next = updater(base);
        writeDailyStats(next, userId);
        return next;
      });
    },
    [userId]
  );

  const stateRef = useRef<FocusGuardianState>(state);
  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  // Monotonic tick + clock-tamper guard + session completion
  useEffect(() => {
    const id = window.setInterval(() => {
      const prev = stateRef.current;
      const wallNow = Date.now();
      const perfNow = typeof performance !== 'undefined' ? performance.now() : 0;
      const expectedWall =
        monotonicAnchorRef.current.wallMs + (perfNow - monotonicAnchorRef.current.perfMs);

      setNowMs(wallNow);

      let changed = false;
      let next = prev;

      // Detect backward system clock jump (> 90s backwards)
      const backwardFromStored = wallNow + 90_000 < prev.lastObservedNowMs;
      const backwardFromMonotonic =
        perfNow > monotonicAnchorRef.current.perfMs && wallNow + 90_000 < expectedWall;

      if ((backwardFromStored || backwardFromMonotonic) && (prev.strictLockActive || prev.sessionActive)) {
        if (!prev.clockTamperDetected) {
          next = { ...next, clockTamperDetected: true };
          changed = true;
        }
      } else if (wallNow > prev.lastObservedNowMs) {
        // Only advance anchor forward to prevent spoofing
        if (wallNow - prev.lastObservedNowMs >= 15_000) {
          next = { ...next, lastObservedNowMs: wallNow };
          changed = true;
        }
        if (prev.clockTamperDetected && wallNow >= prev.lastObservedNowMs) {
          next = { ...next, clockTamperDetected: false };
          changed = true;
        }
      }

      let completedSession = false;
      let releasedStrict = false;

      // Complete focus session when timer naturally ends (only if clock wasn't tampered backward)
      if (
        next.sessionActive &&
        next.sessionEndAtMs &&
        !next.clockTamperDetected &&
        wallNow >= next.sessionEndAtMs
      ) {
        next = {
          ...next,
          sessionActive: false,
          sessionStartedAtMs: null,
          sessionEndAtMs: null,
        };
        changed = true;
        completedSession = true;
      }

      // Auto-release 12h strict lock after unlock time passes cleanly
      if (
        next.strictLockActive &&
        next.strictUnlockAtMs &&
        !next.clockTamperDetected &&
        wallNow >= next.strictUnlockAtMs
      ) {
        next = {
          ...next,
          strictLockActive: false,
          strictUnlockAtMs: null,
        };
        changed = true;
        releasedStrict = true;
      }

      if (changed) {
        stateRef.current = next;
        writeStoredState(next, userId);
        setState(next);
      }

      if (completedSession) {
        updateStats((s) => ({ ...s, sessionsCompleted: s.sessionsCompleted + 1 }));
        onToast?.('Focus session complete! Great discipline.', 'SUCCESS');
        if (prev.appPinningEnabled && onAndroid) {
          void setNativeExamPinning(false).catch(() => {});
        }
      }

      if (releasedStrict) {
        onToast?.('12-hour Strict Focus Lock complete.', 'INFO');
      }

      // Accumulate focused seconds during active visible session
      if (prev.sessionActive && !document.hidden) {
        updateStats((s) => ({ ...s, focusedSeconds: s.focusedSeconds + 1 }));
      }
    }, 1000);

    return () => window.clearInterval(id);
  }, [onAndroid, onToast, updateStats, userId]);

  // Anti-distraction leave counter during active focus session
  useEffect(() => {
    if (!state.sessionActive) return;

    const recordLeave = () => {
      const t = Date.now();
      // Debounce rapid blur + visibilitychange pairs (3s window)
      if (t - lastLeaveRecordRef.current < 3000) return;
      lastLeaveRecordRef.current = t;
      updateState((prev) => ({
        ...prev,
        activeSessionLeaves: prev.activeSessionLeaves + 1,
        lastLeaveAtMs: t,
      }));
      updateStats((s) => ({ ...s, leaveCount: s.leaveCount + 1 }));
    };

    const handleVisibility = () => {
      if (document.hidden) recordLeave();
    };
    const handleBlur = () => {
      // Ignore clicks inside embedded educational iframes
      const activeTag = document.activeElement?.tagName;
      if (activeTag === 'IFRAME') return;
      recordLeave();
    };

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('blur', handleBlur);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('blur', handleBlur);
    };
  }, [state.sessionActive, updateState, updateStats]);

  const sessionRemainingMs =
    state.sessionActive && state.sessionEndAtMs ? Math.max(0, state.sessionEndAtMs - nowMs) : 0;
  const strictRemainingMs =
    state.strictLockActive && state.strictUnlockAtMs
      ? Math.max(0, state.strictUnlockAtMs - nowMs)
      : 0;
  const step2Cfg = readStep2Config(userId);
  const routineBrk = readRoutineBreakState(userId);
  const autoFocusEngaged =
    (step2Cfg.autoDailyFocusEnabled || step2Cfg.focusModeEnabled) && !routineBrk.allRoutineDoneToday;
  const isProtected = state.sessionActive || state.strictLockActive || autoFocusEngaged;
  const focusMinutesToday = Math.floor(dailyStats.focusedSeconds / 60);

  // Actions
  const handleStartSession = async () => {
    const startMs = Date.now();
    monotonicAnchorRef.current = {
      wallMs: startMs,
      perfMs: typeof performance !== 'undefined' ? performance.now() : 0,
    };
    const durationMs = state.sessionDurationMin * 60 * 1000;

    updateState((prev) => ({
      ...prev,
      sessionActive: true,
      sessionStartedAtMs: startMs,
      sessionEndAtMs: startMs + durationMs,
      lastObservedNowMs: Math.max(prev.lastObservedNowMs, startMs),
      clockTamperDetected: false,
      activeSessionLeaves: 0,
    }));

    const step2 = readStep2Config(userId);
    if (!step2.focusModeEnabled) {
      writeStep2Config({ ...step2, focusModeEnabled: true }, userId);
      try {
        window.dispatchEvent(new CustomEvent(FOCUS_GUARDIAN_UPDATED_EVENT));
      } catch {}
    }
    void pushNativeFocusConfig(userId);

    if (state.appPinningEnabled && onAndroid) {
      const ok = await setNativeExamPinning(true);
      if (!ok) {
        onToast?.('Focus session started. Enable Android Screen Pinning in phone settings if prompted.', 'INFO');
        return;
      }
    }
    onToast?.(
      state.dndReminderEnabled
        ? `Focus session started (${state.sessionDurationMin}m). Tip: turn on phone DND mode.`
        : `Focus session started (${state.sessionDurationMin}m).`,
      'SUCCESS'
    );
  };

  const stopSessionNow = useCallback(async () => {
    updateState((prev) => ({
      ...prev,
      sessionActive: false,
      sessionStartedAtMs: null,
      sessionEndAtMs: null,
    }));
    const step2 = readStep2Config(userId);
    if (step2.focusModeEnabled) {
      writeStep2Config({ ...step2, focusModeEnabled: false }, userId);
      try {
        window.dispatchEvent(new CustomEvent(FOCUS_GUARDIAN_UPDATED_EVENT));
      } catch {}
    }
    void pushNativeFocusConfig(userId);
    if (state.appPinningEnabled && onAndroid) {
      await setNativeExamPinning(false).catch(() => {});
    }
    onToast?.('Focus session stopped.', 'INFO');
  }, [onAndroid, onToast, state.appPinningEnabled, updateState, userId]);

  const handleRequestStopSession = () => {
    if (state.strictLockActive) {
      onToast?.(
        `Strict 12-hour lock active (${formatCountdown(strictRemainingMs)} remaining).`,
        'INFO'
      );
      return;
    }
    if (state.pinHash) {
      openPinModal('VERIFY_STOP');
      return;
    }
    void stopSessionNow();
  };

  const handleActivateStrictLock = () => {
    const startMs = Date.now();
    monotonicAnchorRef.current = {
      wallMs: startMs,
      perfMs: typeof performance !== 'undefined' ? performance.now() : 0,
    };
    const unlockAt = startMs + STRICT_LOCK_MS;
    const minSessionEnd = startMs + state.sessionDurationMin * 60 * 1000;
    updateState((prev) => ({
      ...prev,
      strictLockActive: true,
      strictUnlockAtMs: unlockAt,
      sessionActive: true,
      sessionStartedAtMs: prev.sessionStartedAtMs || startMs,
      sessionEndAtMs: Math.max(prev.sessionEndAtMs || 0, minSessionEnd),
      lastObservedNowMs: Math.max(prev.lastObservedNowMs, startMs),
      clockTamperDetected: false,
    }));
    const step2 = readStep2Config(userId);
    writeStep2Config({ ...step2, focusModeEnabled: true }, userId);
    try {
      window.dispatchEvent(new CustomEvent(FOCUS_GUARDIAN_UPDATED_EVENT));
    } catch {}
    void pushNativeFocusConfig(userId);
    setStrictConfirmStep(0);
    if (state.appPinningEnabled && onAndroid) {
      void setNativeExamPinning(true).catch(() => {});
    }
    onToast?.('12-hour Strict Focus Lock activated.', 'SUCCESS');
  };

  const handleToggleAppPinning = async () => {
    const next = !state.appPinningEnabled;
    if (!next && state.strictLockActive) {
      onToast?.('Cannot disable App Pinning during 12-hour Strict Lock.', 'INFO');
      return;
    }
    if (!next && state.pinHash) {
      openPinModal('VERIFY_UNPIN');
      return;
    }
    updateState((prev) => ({ ...prev, appPinningEnabled: next }));
    if (onAndroid) {
      if (state.sessionActive || next) {
        const res = await setNativeExamPinning(next);
        onToast?.(
          next
            ? res
              ? 'Android App Pinning enabled.'
              : 'App Pinning armed — activates when Android allows Lock Task.'
            : 'Android App Pinning disabled.',
          'INFO'
        );
      } else {
        onToast?.('Android App Pinning preference saved.', 'SUCCESS');
      }
    } else {
      onToast?.(
        next
          ? 'App Pinning saved — activates automatically inside the Android APK.'
          : 'App Pinning preference turned off.',
        'INFO'
      );
    }
  };

  const handleToggleSafeYouTube = () => {
    const next = !state.safeYouTubeMode;
    updateState((prev) => ({ ...prev, safeYouTubeMode: next }));
    onToast?.(
      next ? 'Safe In-App YouTube Study Mode enabled.' : 'Safe YouTube Mode disabled.',
      'SUCCESS'
    );
  };

  const handleToggleDndReminder = () => {
    updateState((prev) => ({ ...prev, dndReminderEnabled: !prev.dndReminderEnabled }));
  };

  const openPinModal = (mode: PinModalMode) => {
    setPinInput('');
    setPinConfirm('');
    setPinError('');
    setPinModal(mode);
  };

  const handlePinSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pinModal || pinBusy) return;
    setPinError('');

    if (!/^\d{4}$/.test(pinInput)) {
      setPinError('Enter a valid 4-digit PIN.');
      return;
    }

    setPinBusy(true);
    try {
      if (pinModal === 'SETUP' || pinModal === 'CHANGE') {
        if (pinInput !== pinConfirm) {
          setPinError('Both PIN entries must match.');
          return;
        }
        const salt = generateSalt();
        const digest = await hashPin(pinInput, salt);
        updateState((prev) => ({ ...prev, pinHash: digest, pinSalt: salt }));
        setPinModal(null);
        onToast?.(pinModal === 'SETUP' ? '4-digit Parent PIN saved.' : 'Parent PIN updated.', 'SUCCESS');
        return;
      }

      if (!state.pinHash || !state.pinSalt) {
        setPinModal(null);
        return;
      }
      const attempt = await hashPin(pinInput, state.pinSalt);
      if (attempt !== state.pinHash) {
        setPinError('Incorrect PIN. Please try again.');
        return;
      }

      if (pinModal === 'VERIFY_STOP') {
        setPinModal(null);
        await stopSessionNow();
      } else if (pinModal === 'VERIFY_UNPIN') {
        setPinModal(null);
        updateState((prev) => ({ ...prev, appPinningEnabled: false }));
        if (onAndroid) {
          await setNativeExamPinning(false).catch(() => {});
        }
        onToast?.('Android App Pinning disabled.', 'INFO');
      } else if (pinModal === 'VERIFY_CLEAR_PIN') {
        setPinModal(null);
        updateState((prev) => ({ ...prev, pinHash: null, pinSalt: null }));
        onToast?.('Parent PIN removed.', 'INFO');
      } else if (pinModal === 'VERIFY_DISABLE_UNINSTALL') {
        setPinModal(null);
        const step2 = readStep2Config(userId);
        writeStep2Config({ ...step2, uninstallGuardEnabled: false, uninstallUnlockAtMs: null }, userId);
        try {
          window.dispatchEvent(new CustomEvent(FOCUS_GUARDIAN_UPDATED_EVENT));
        } catch {}
        void pushNativeFocusConfig(userId);
        onToast?.('Uninstall Guard off ho gaya.', 'INFO');
      }
    } finally {
      setPinBusy(false);
    }
  };

  // Surface styling tokens (static classes for production purge safety)
  const cardCls = isLight
    ? 'bg-white border-slate-200/90 text-slate-900'
    : 'bg-slate-900 border-slate-800 text-slate-100';
  const dividerCls = isLight ? 'border-slate-200/80' : 'border-slate-800';
  const mutedTxt = isLight ? 'text-slate-500' : 'text-slate-400';
  const subSurfaceCls = isLight
    ? 'bg-slate-50 border-slate-200/80'
    : 'bg-slate-950/60 border-slate-800';
  const toggleOffTrack = isLight ? 'bg-slate-200' : 'bg-slate-700';

  return (
    <>
      <section className={`rounded-2xl border overflow-hidden ${cardCls}`}>
        {/* Header Row */}
        <div className="px-4 py-3.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div
              className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 border ${
                isProtected
                  ? isLight
                    ? 'bg-indigo-50 border-indigo-200 text-indigo-600'
                    : 'bg-indigo-500/15 border-indigo-500/30 text-indigo-400'
                  : isLight
                  ? 'bg-slate-100 border-slate-200 text-slate-600'
                  : 'bg-slate-800 border-slate-700 text-slate-300'
              }`}
            >
              <ShieldCheck size={19} strokeWidth={2.2} />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-semibold tracking-tight truncate">
                  Focus Guardian
                </h3>
                <span
                  className={`text-[11px] font-medium px-2 py-0.5 rounded-md border shrink-0 ${
                    state.strictLockActive
                      ? isLight
                        ? 'bg-amber-50 text-amber-700 border-amber-200'
                        : 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                      : state.sessionActive
                      ? isLight
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        : 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                      : isLight
                      ? 'bg-slate-100 text-slate-600 border-slate-200'
                      : 'bg-slate-800 text-slate-300 border-slate-700'
                  }`}
                >
                  {state.strictLockActive
                    ? '12h Locked'
                    : state.sessionActive
                    ? 'Active'
                    : routineBrk.allRoutineDoneToday
                    ? 'Unlocked'
                    : autoFocusEngaged
                    ? 'Auto-ON'
                    : 'Ready'}
                </span>
              </div>
              <p className={`text-xs mt-0.5 truncate ${mutedTxt}`}>
                {state.strictLockActive
                  ? `Locked for ${formatCountdown(strictRemainingMs)}`
                  : state.sessionActive
                  ? `${formatCountdown(sessionRemainingMs)} left · ${state.activeSessionLeaves} leaves`
                  : `${focusMinutesToday}m focused today · ${dailyStats.leaveCount} leaves`}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className={`min-h-[40px] px-3 rounded-xl border text-xs font-medium flex items-center gap-1.5 shrink-0 transition-colors cursor-pointer ${
              isLight
                ? 'border-slate-200 text-slate-700 hover:bg-slate-50'
                : 'border-slate-700 text-slate-200 hover:bg-slate-800'
            }`}
          >
            <span>{expanded ? 'Hide' : 'Manage'}</span>
            {expanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
          </button>
        </div>

        {/* Clock Tamper Notice */}
        {state.clockTamperDetected && (
          <div
            className={`mx-4 mb-3 px-3 py-2 rounded-xl border flex items-start gap-2 text-xs ${
              isLight
                ? 'bg-rose-50 border-rose-200 text-rose-700'
                : 'bg-rose-500/10 border-rose-500/30 text-rose-300'
            }`}
          >
            <AlertTriangle size={14} className="shrink-0 mt-0.5" />
            <span>
              System clock change detected. Restore automatic date &amp; time for accurate cooldown tracking.
            </span>
          </div>
        )}

        {/* Quick Focus Controls Bar (always visible for 1-tap start) */}
        <div className={`px-4 pb-3.5 border-t pt-3 ${dividerCls}`}>
          <div className="grid grid-cols-3 gap-2 mb-3">
            <div className={`rounded-xl border px-2.5 py-2 text-center ${subSurfaceCls}`}>
              <p className="text-sm font-semibold tabular-nums leading-tight">
                {focusMinutesToday}m
              </p>
              <p className={`text-[11px] mt-0.5 ${mutedTxt}`}>Today</p>
            </div>
            <div className={`rounded-xl border px-2.5 py-2 text-center ${subSurfaceCls}`}>
              <p className="text-sm font-semibold tabular-nums leading-tight">
                {state.sessionActive ? state.activeSessionLeaves : dailyStats.leaveCount}
              </p>
              <p className={`text-[11px] mt-0.5 ${mutedTxt}`}>
                {state.sessionActive ? 'Session leaves' : 'Leaves'}
              </p>
            </div>
            <div className={`rounded-xl border px-2.5 py-2 text-center ${subSurfaceCls}`}>
              <p className="text-sm font-semibold tabular-nums leading-tight">
                {dailyStats.sessionsCompleted}
              </p>
              <p className={`text-[11px] mt-0.5 ${mutedTxt}`}>Completed</p>
            </div>
          </div>

          {!state.sessionActive ? (
            <div className="space-y-2.5">
              <div className="grid grid-cols-5 gap-1.5">
                {DURATION_PRESETS.map((mins) => {
                  const active = state.sessionDurationMin === mins;
                  return (
                    <button
                      key={mins}
                      type="button"
                      onClick={() => updateState((prev) => ({ ...prev, sessionDurationMin: mins }))}
                      className={`min-h-[38px] rounded-xl text-xs font-medium tabular-nums border transition-colors cursor-pointer ${
                        active
                          ? 'bg-indigo-600 border-indigo-600 text-white'
                          : isLight
                          ? 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                          : 'bg-slate-950/60 border-slate-800 text-slate-300 hover:bg-slate-800'
                      }`}
                    >
                      {mins}m
                    </button>
                  );
                })}
              </div>

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => void handleStartSession()}
                  className="flex-1 min-h-[44px] rounded-xl bg-indigo-600 hover:bg-indigo-700 active:scale-[0.99] text-white text-sm font-medium flex items-center justify-center gap-2 transition-all cursor-pointer"
                >
                  <Play size={15} strokeWidth={2.4} />
                  <span>Start {state.sessionDurationMin}m Focus</span>
                </button>
                <button
                  type="button"
                  onClick={() => setStrictConfirmStep(1)}
                  className={`min-h-[44px] px-3.5 rounded-xl border text-xs font-medium flex items-center gap-1.5 shrink-0 transition-colors cursor-pointer ${
                    isLight
                      ? 'border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100'
                      : 'border-amber-500/40 bg-amber-500/10 text-amber-300 hover:bg-amber-500/20'
                  }`}
                  title="Lock Focus Guardian for 12 hours"
                >
                  <Lock size={14} />
                  <span>12h Lock</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <div
                className={`flex-1 min-h-[44px] rounded-xl border px-3 flex items-center justify-between ${subSurfaceCls}`}
              >
                <span className={`text-xs font-medium flex items-center gap-1.5 ${mutedTxt}`}>
                  <Clock size={14} />
                  <span>{state.strictLockActive ? 'Cooldown left' : 'Remaining'}</span>
                </span>
                <span className="text-sm font-semibold tabular-nums">
                  {formatCountdown(state.strictLockActive ? strictRemainingMs : sessionRemainingMs)}
                </span>
              </div>
              <button
                type="button"
                onClick={handleRequestStopSession}
                disabled={state.strictLockActive}
                className={`min-h-[44px] px-4 rounded-xl border text-xs font-medium flex items-center gap-1.5 shrink-0 transition-colors ${
                  state.strictLockActive
                    ? isLight
                      ? 'bg-slate-100 border-slate-200 text-slate-400 cursor-not-allowed'
                      : 'bg-slate-800/70 border-slate-700 text-slate-500 cursor-not-allowed'
                    : isLight
                    ? 'border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100 cursor-pointer'
                    : 'border-rose-500/30 bg-rose-500/10 text-rose-300 hover:bg-rose-500/20 cursor-pointer'
                }`}
              >
                {state.strictLockActive ? <Lock size={14} /> : <Square size={13} />}
                <span>{state.strictLockActive ? 'Locked' : 'End'}</span>
              </button>
            </div>
          )}
        </div>

        {/* Expandable Settings List */}
        {expanded && (
          <div className={`border-t divide-y ${dividerCls} ${isLight ? 'divide-slate-200/70' : 'divide-slate-800'}`}>
            {/* 1. Parent / Study 4-Digit PIN */}
            <div className="px-4 py-3 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <KeyRound size={17} className={mutedTxt} />
                <div className="min-w-0">
                  <p className="text-sm font-medium truncate">Parent / Study PIN</p>
                  <p className={`text-xs truncate ${mutedTxt}`}>
                    {state.pinHash ? '4-digit PIN protects session stop' : 'Optional 4-digit exit lock'}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {state.pinHash ? (
                  <>
                    <button
                      type="button"
                      onClick={() => openPinModal('CHANGE')}
                      className={`min-h-[34px] px-2.5 rounded-lg border text-xs font-medium cursor-pointer ${
                        isLight
                          ? 'border-slate-200 text-slate-700 hover:bg-slate-50'
                          : 'border-slate-700 text-slate-200 hover:bg-slate-800'
                      }`}
                    >
                      Change
                    </button>
                    <button
                      type="button"
                      disabled={state.strictLockActive}
                      onClick={() => openPinModal('VERIFY_CLEAR_PIN')}
                      className={`min-h-[34px] px-2.5 rounded-lg border text-xs font-medium ${
                        state.strictLockActive
                          ? 'opacity-40 cursor-not-allowed border-slate-300 dark:border-slate-700'
                          : isLight
                          ? 'border-rose-200 text-rose-600 hover:bg-rose-50 cursor-pointer'
                          : 'border-rose-500/30 text-rose-300 hover:bg-rose-500/10 cursor-pointer'
                      }`}
                    >
                      Clear
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => openPinModal('SETUP')}
                    className="min-h-[34px] px-3 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-medium cursor-pointer"
                  >
                    Set PIN
                  </button>
                )}
              </div>
            </div>

            {/* 2. Android App Pinning */}
            <div className="px-4 py-3 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <Pin size={17} className={mutedTxt} />
                <div className="min-w-0">
                  <p className="text-sm font-medium truncate">Android App Pinning</p>
                  <p className={`text-xs truncate ${mutedTxt}`}>
                    {onAndroid
                      ? 'Pins NSTA on screen during focus session'
                      : 'Active inside the Android APK build'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={state.appPinningEnabled}
                onClick={() => void handleToggleAppPinning()}
                className={`relative w-11 h-6 rounded-full transition-colors shrink-0 cursor-pointer ${
                  state.appPinningEnabled ? 'bg-indigo-600' : toggleOffTrack
                }`}
              >
                <span
                  className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform ${
                    state.appPinningEnabled ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>

            {/* 3. Safe In-App YouTube Study Mode */}
            <div className="px-4 py-3 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <Tv size={17} className={mutedTxt} />
                <div className="min-w-0">
                  <p className="text-sm font-medium truncate">Safe YouTube Study Mode</p>
                  <p className={`text-xs truncate ${mutedTxt}`}>
                    Prefer distraction-free study playback
                  </p>
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={state.safeYouTubeMode}
                onClick={handleToggleSafeYouTube}
                className={`relative w-11 h-6 rounded-full transition-colors shrink-0 cursor-pointer ${
                  state.safeYouTubeMode ? 'bg-indigo-600' : toggleOffTrack
                }`}
              >
                <span
                  className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform ${
                    state.safeYouTubeMode ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>

            {/* 4. DND Reminder */}
            <div className="px-4 py-3 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <BellOff size={17} className={mutedTxt} />
                <div className="min-w-0">
                  <p className="text-sm font-medium truncate">Do Not Disturb Reminder</p>
                  <p className={`text-xs truncate ${mutedTxt}`}>
                    Remind to silence alerts when starting focus
                  </p>
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={state.dndReminderEnabled}
                onClick={handleToggleDndReminder}
                className={`relative w-11 h-6 rounded-full transition-colors shrink-0 cursor-pointer ${
                  state.dndReminderEnabled ? 'bg-indigo-600' : toggleOffTrack
                }`}
              >
                <span
                  className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform ${
                    state.dndReminderEnabled ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>

            {/* 5. Anti-Distraction Leave Counter info */}
            <div className="px-4 py-3 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <EyeOff size={17} className={mutedTxt} />
                <div className="min-w-0">
                  <p className="text-sm font-medium truncate">Leave Detection</p>
                  <p className={`text-xs truncate ${mutedTxt}`}>
                    Counts app switches during active focus sessions
                  </p>
                </div>
              </div>
              <span
                className={`text-[11px] font-medium px-2 py-0.5 rounded-md border shrink-0 ${
                  isLight
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    : 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                }`}
              >
                On
              </span>
            </div>

            {/* 6. Step 2 Full-Protection controls (App Blocker, Reels/Shorts, 10m Subject Break, 24h Uninstall Guard) */}
            <FocusGuardianStep2Panel
              userId={userId}
              isLight={isLight}
              isAdmin={isAdmin}
              onToast={onToast}
              strictLockActive={state.strictLockActive}
              strictRemainingMs={strictRemainingMs}
              hasParentPin={Boolean(state.pinHash)}
              onRequireParentPin={() => openPinModal('VERIFY_DISABLE_UNINSTALL')}
            />
          </div>
        )}
      </section>

      {/* Double-Confirm Modal for 12-Hour Strict Focus Lock */}
      {strictConfirmStep > 0 && (
        <div
          className="fixed inset-0 z-[950] flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs"
          onClick={() => setStrictConfirmStep(0)}
        >
          <div
            className={`w-full max-w-sm rounded-2xl border p-5 shadow-2xl ${cardCls}`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 mb-3">
              <div className="flex items-center gap-2.5">
                <div
                  className={`w-9 h-9 rounded-xl flex items-center justify-center border shrink-0 ${
                    isLight
                      ? 'bg-amber-50 border-amber-200 text-amber-700'
                      : 'bg-amber-500/15 border-amber-500/30 text-amber-300'
                  }`}
                >
                  <Lock size={17} />
                </div>
                <div>
                  <h4 className="text-sm font-semibold">
                    {strictConfirmStep === 1
                      ? 'Enable 12-Hour Strict Lock?'
                      : 'Final Confirmation'}
                  </h4>
                  <p className={`text-xs ${mutedTxt}`}>Step {strictConfirmStep} of 2</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setStrictConfirmStep(0)}
                className={`w-8 h-8 rounded-lg flex items-center justify-center cursor-pointer ${
                  isLight ? 'hover:bg-slate-100 text-slate-500' : 'hover:bg-slate-800 text-slate-400'
                }`}
              >
                <X size={16} />
              </button>
            </div>

            <p className={`text-xs leading-relaxed mb-4 ${mutedTxt}`}>
              {strictConfirmStep === 1
                ? 'Focus Guardian will stay locked for 12 full hours. You will not be able to turn off App Pinning or end the focus session early during the cooldown.'
                : 'Are you completely sure? Backward phone clock changes will not unlock the 12-hour cooldown.'}
            </p>

            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setStrictConfirmStep(0)}
                className={`flex-1 min-h-[42px] rounded-xl border text-xs font-medium cursor-pointer ${
                  isLight
                    ? 'border-slate-200 text-slate-700 hover:bg-slate-50'
                    : 'border-slate-700 text-slate-200 hover:bg-slate-800'
                }`}
              >
                Cancel
              </button>
              {strictConfirmStep === 1 ? (
                <button
                  type="button"
                  onClick={() => setStrictConfirmStep(2)}
                  className="flex-1 min-h-[42px] rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-medium cursor-pointer"
                >
                  Continue
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleActivateStrictLock}
                  className="flex-1 min-h-[42px] rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Check size={14} />
                  <span>Lock for 12h</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Parent / Study PIN Modal */}
      {pinModal && (
        <div
          className="fixed inset-0 z-[950] flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs"
          onClick={() => setPinModal(null)}
        >
          <form
            onSubmit={handlePinSubmit}
            className={`w-full max-w-xs rounded-2xl border p-5 shadow-2xl ${cardCls}`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-2 mb-3">
              <div className="flex items-center gap-2.5">
                <div
                  className={`w-9 h-9 rounded-xl flex items-center justify-center border shrink-0 ${
                    isLight
                      ? 'bg-indigo-50 border-indigo-200 text-indigo-600'
                      : 'bg-indigo-500/15 border-indigo-500/30 text-indigo-400'
                  }`}
                >
                  {pinModal === 'SETUP' || pinModal === 'CHANGE' ? (
                    <KeyRound size={17} />
                  ) : (
                    <Unlock size={17} />
                  )}
                </div>
                <h4 className="text-sm font-semibold">
                  {pinModal === 'SETUP'
                    ? 'Set 4-Digit PIN'
                    : pinModal === 'CHANGE'
                    ? 'Change Parent PIN'
                    : pinModal === 'VERIFY_STOP'
                    ? 'Enter PIN to Stop'
                    : pinModal === 'VERIFY_UNPIN'
                    ? 'Enter PIN to Unpin'
                    : pinModal === 'VERIFY_DISABLE_UNINSTALL'
                    ? 'PIN to Disable Guard'
                    : 'Enter PIN to Clear'}
                </h4>
              </div>
              <button
                type="button"
                onClick={() => setPinModal(null)}
                className={`w-8 h-8 rounded-lg flex items-center justify-center cursor-pointer ${
                  isLight ? 'hover:bg-slate-100 text-slate-500' : 'hover:bg-slate-800 text-slate-400'
                }`}
              >
                <X size={16} />
              </button>
            </div>

            <div className="space-y-2.5 mb-4">
              <input
                type="password"
                inputMode="numeric"
                maxLength={4}
                pattern="\d{4}"
                autoFocus
                value={pinInput}
                onChange={(e) => setPinInput(e.target.value.replace(/\D/g, '').slice(0, 4))}
                placeholder="4-digit PIN"
                className={`w-full min-h-[44px] rounded-xl border px-3 text-center text-lg font-semibold tracking-[0.4em] tabular-nums outline-none focus:border-indigo-500 ${
                  isLight
                    ? 'bg-slate-50 border-slate-200 text-slate-900'
                    : 'bg-slate-950 border-slate-700 text-white'
                }`}
              />
              {(pinModal === 'SETUP' || pinModal === 'CHANGE') && (
                <input
                  type="password"
                  inputMode="numeric"
                  maxLength={4}
                  pattern="\d{4}"
                  value={pinConfirm}
                  onChange={(e) => setPinConfirm(e.target.value.replace(/\D/g, '').slice(0, 4))}
                  placeholder="Confirm PIN"
                  className={`w-full min-h-[44px] rounded-xl border px-3 text-center text-lg font-semibold tracking-[0.4em] tabular-nums outline-none focus:border-indigo-500 ${
                    isLight
                      ? 'bg-slate-50 border-slate-200 text-slate-900'
                      : 'bg-slate-950 border-slate-700 text-white'
                  }`}
                />
              )}
              {pinError && <p className="text-xs text-rose-500 font-medium">{pinError}</p>}
            </div>

            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setPinModal(null)}
                className={`flex-1 min-h-[42px] rounded-xl border text-xs font-medium cursor-pointer ${
                  isLight
                    ? 'border-slate-200 text-slate-700 hover:bg-slate-50'
                    : 'border-slate-700 text-slate-200 hover:bg-slate-800'
                }`}
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={pinBusy}
                className="flex-1 min-h-[42px] rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white text-xs font-medium cursor-pointer"
              >
                {pinModal === 'SETUP' || pinModal === 'CHANGE' ? 'Save PIN' : 'Verify'}
              </button>
            </div>
          </form>
        </div>
      )}
    </>
  );
};
