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
  Smartphone,
  Ban,
  BarChart3,
  BatteryCharging,
  Coffee,
  Sparkles,
  ExternalLink,
  RotateCcw,
} from 'lucide-react';
import { isNativeAndroid, setNativeExamPinning } from '../../utils/nativeAndroid';
import {
  DEFAULT_BLOCKABLE_APPS,
  FG_UPDATED_EVENT,
  MAX_EMERGENCY_PAUSES_PER_DAY,
  OEM_BATTERY_GUIDES,
  UNINSTALL_COOLDOWN_HOURS,
  UNINSTALL_COOLDOWN_MS,
  STRICT_LOCK_MS,
  estimateTimeSavedSeconds,
  fetchNativePermissionStatus,
  formatFocusCountdown,
  formatShortDuration,
  getRoutineSubjectTarget,
  isDailyUnlockedToday,
  isNativeFullProtectionAvailable,
  isOnActiveBreak,
  openNativePermissionSettings,
  pullNativeDailyStatsIntoLocal,
  readDailyFocusStats,
  readFocusState,
  startAutoFocusSession,
  startEmergencyPause,
  syncConfigToNative,
  tickFocusBreakCycle,
  triggerNativeTestOverlay,
  writeDailyFocusStats,
  writeFocusState,
  DURATION_PRESETS,
  type DailyFocusStats,
  type FocusGuardianState,
  type NativePermissionStatus,
  type NativePermissionType,
  type OemBrand,
} from '../../utils/focusGuardianEngine';

interface FocusGuardianCardProps {
  userId?: string;
  isLight: boolean;
  onToast?: (message: string, type?: 'SUCCESS' | 'ERROR' | 'INFO') => void;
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
    // Fallback below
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

type PinModalMode =
  | 'SETUP'
  | 'CHANGE'
  | 'VERIFY_STOP'
  | 'VERIFY_UNPIN'
  | 'VERIFY_CLEAR_PIN'
  | 'VERIFY_DISABLE_UNINSTALL'
  | null;

export const FocusGuardianCard: React.FC<FocusGuardianCardProps> = ({
  userId,
  isLight,
  onToast,
}) => {
  const [state, setState] = useState<FocusGuardianState>(() => readFocusState(userId));
  const [dailyStats, setDailyStats] = useState<DailyFocusStats>(() => readDailyFocusStats(userId));
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [expanded, setExpanded] = useState<boolean>(false);

  // Modals
  const [pinModal, setPinModal] = useState<PinModalMode>(null);
  const [pinInput, setPinInput] = useState('');
  const [pinConfirm, setPinConfirm] = useState('');
  const [pinError, setPinError] = useState('');
  const [pinBusy, setPinBusy] = useState(false);

  const [strictConfirmStep, setStrictConfirmStep] = useState<0 | 1 | 2>(0);
  const [showAppsModal, setShowAppsModal] = useState(false);
  const [showReportModal, setShowReportModal] = useState(false);
  const [showSetupModal, setShowSetupModal] = useState(false);
  const [showTestOverlay, setShowTestOverlay] = useState(false);
  const [selectedOem, setSelectedOem] = useState<OemBrand>('realme');
  const [permStatus, setPermStatus] = useState<NativePermissionStatus>({
    available: false,
    usageStats: false,
    accessibility: false,
    overlay: false,
    batteryOptimizationIgnored: false,
    deviceAdmin: false,
    notifications: false,
    androidSdk: 0,
  });

  const lastLeaveRecordRef = useRef<number>(0);
  const hasNativeFullGuard = useMemo(() => isNativeFullProtectionAvailable(), []);
  const onAndroid = useMemo(() => isNativeAndroid(), []);
  const dailyTarget = useMemo(
    () => getRoutineSubjectTarget(userId, state.dailySubjectTargetOverride),
    [userId, state.dailySubjectTargetOverride]
  );

  const refreshFromStorage = useCallback(() => {
    setState(readFocusState(userId));
    setDailyStats(readDailyFocusStats(userId));
  }, [userId]);

  useEffect(() => {
    refreshFromStorage();
    const handler = () => refreshFromStorage();
    window.addEventListener(FG_UPDATED_EVENT, handler);
    return () => window.removeEventListener(FG_UPDATED_EVENT, handler);
  }, [refreshFromStorage]);

  // Poll native permission status & stats when Direct APK plugin is present
  const refreshNativeStatus = useCallback(async () => {
    if (!hasNativeFullGuard) return;
    const status = await fetchNativePermissionStatus();
    setPermStatus(status);
    const updatedStats = await pullNativeDailyStatsIntoLocal(userId);
    if (updatedStats) setDailyStats(updatedStats);
  }, [hasNativeFullGuard, userId]);

  useEffect(() => {
    void refreshNativeStatus();
  }, [refreshNativeStatus]);

  useEffect(() => {
    if (showSetupModal || showReportModal) {
      void refreshNativeStatus();
    }
  }, [showSetupModal, showReportModal, refreshNativeStatus]);

  const updateState = useCallback(
    (updater: (prev: FocusGuardianState) => FocusGuardianState) => {
      setState((prev) => {
        const next = updater(prev);
        writeFocusState(next, userId);
        void syncConfigToNative(next, readDailyFocusStats(userId), getRoutineSubjectTarget(userId, next.dailySubjectTargetOverride));
        return next;
      });
    },
    [userId]
  );

  const updateStats = useCallback(
    (updater: (prev: DailyFocusStats) => DailyFocusStats) => {
      setDailyStats((prev) => {
        const next = updater(prev);
        writeDailyFocusStats(next, userId);
        return next;
      });
    },
    [userId]
  );

  // Live 1s countdown & focused-seconds tracker (break expiry / auto-start handled by engine)
  useEffect(() => {
    const id = window.setInterval(() => {
      const wallNow = Date.now();
      setNowMs(wallNow);

      const events = tickFocusBreakCycle(userId);
      if (events.warningJustFired) {
        onToast?.('Break mein 1 minute bacha hai — Focus Mode auto-start hone wala hai!', 'INFO');
      }
      if (events.autoFocusStarted) {
        onToast?.('Break khatam! Focus Mode auto-start ho gaya.', 'SUCCESS');
      }
      if (events.sessionCompleted) {
        onToast?.('Focus session complete! Great discipline.', 'SUCCESS');
        if (readFocusState(userId).appPinningEnabled && onAndroid) {
          void setNativeExamPinning(false).catch(() => {});
        }
      }
      if (events.strictReleased) {
        onToast?.('12-hour Strict Focus Lock complete.', 'INFO');
      }
      if (events.uninstallReady) {
        onToast?.('24-hour Uninstall Guard cooldown complete. Guard is now off.', 'INFO');
      }

      const cur = readFocusState(userId);
      if (cur.sessionActive && !document.hidden) {
        const st = readDailyFocusStats(userId);
        writeDailyFocusStats({ ...st, focusedSeconds: st.focusedSeconds + 1 }, userId);
      }
    }, 1000);

    return () => window.clearInterval(id);
  }, [onAndroid, onToast, userId]);

  // Anti-distraction leave counter during active focus session
  useEffect(() => {
    if (!state.sessionActive) return;

    const recordLeave = () => {
      const t = Date.now();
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
      if (document.activeElement?.tagName === 'IFRAME') return;
      recordLeave();
    };

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('blur', handleBlur);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('blur', handleBlur);
    };
  }, [state.sessionActive, updateState, updateStats]);

  const unlockedToday = isDailyUnlockedToday(state);
  const onBreak = isOnActiveBreak(state, nowMs);
  const breakRemainingMs = onBreak && state.activeBreakUntilMs ? Math.max(0, state.activeBreakUntilMs - nowMs) : 0;
  const breakWarningWindow = onBreak && breakRemainingMs <= 60_000;
  const sessionRemainingMs =
    state.sessionActive && state.sessionEndAtMs ? Math.max(0, state.sessionEndAtMs - nowMs) : 0;
  const strictRemainingMs =
    state.strictLockActive && state.strictUnlockAtMs ? Math.max(0, state.strictUnlockAtMs - nowMs) : 0;
  const uninstallCooldownRemainingMs =
    state.uninstallGuardEnabled && state.uninstallUnlockRequestAtMs
      ? Math.max(0, state.uninstallUnlockRequestAtMs - nowMs)
      : 0;

  const isProtected = state.sessionActive || state.strictLockActive;
  const focusMinutesToday = Math.floor(dailyStats.focusedSeconds / 60);
  const timeSavedSeconds = estimateTimeSavedSeconds(dailyStats);
  const emergencyLeft = Math.max(0, MAX_EMERGENCY_PAUSES_PER_DAY - dailyStats.emergencyPausesUsed);

  // Actions
  const handleStartSession = async () => {
    const next = startAutoFocusSession(userId);
    setState(next);
    if (next.appPinningEnabled && onAndroid) {
      const ok = await setNativeExamPinning(true);
      if (!ok) {
        onToast?.('Focus session started. Enable Android Screen Pinning in phone settings if prompted.', 'INFO');
        return;
      }
    }
    onToast?.(
      next.dndReminderEnabled
        ? `Focus session started (${next.sessionDurationMin}m). Tip: turn on phone DND mode.`
        : `Focus session started (${next.sessionDurationMin}m).`,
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
    if (state.appPinningEnabled && onAndroid) {
      await setNativeExamPinning(false).catch(() => {});
    }
    onToast?.('Focus session stopped.', 'INFO');
  }, [onAndroid, onToast, state.appPinningEnabled, updateState]);

  const handleRequestStopSession = () => {
    if (state.strictLockActive) {
      onToast?.(`Strict 12-hour lock active (${formatFocusCountdown(strictRemainingMs)} remaining).`, 'INFO');
      return;
    }
    if (state.pinHash) {
      openPinModal('VERIFY_STOP');
      return;
    }
    void stopSessionNow();
  };

  const handleEmergencyPause = () => {
    const res = startEmergencyPause(userId);
    onToast?.(res.message, res.ok ? 'INFO' : 'ERROR');
    refreshFromStorage();
  };

  const handleActivateStrictLock = () => {
    const startMs = Date.now();
    const unlockAt = startMs + STRICT_LOCK_MS;
    const minSessionEnd = startMs + state.sessionDurationMin * 60 * 1000;
    updateState((prev) => ({
      ...prev,
      strictLockActive: true,
      strictUnlockAtMs: unlockAt,
      sessionActive: true,
      sessionStartedAtMs: prev.sessionStartedAtMs || startMs,
      sessionEndAtMs: Math.max(prev.sessionEndAtMs || 0, minSessionEnd),
      activeBreakUntilMs: null,
      activeBreakKind: null,
      lastObservedNowMs: Math.max(prev.lastObservedNowMs, startMs),
      clockTamperDetected: false,
    }));
    setStrictConfirmStep(0);
    if (state.appPinningEnabled && onAndroid) {
      void setNativeExamPinning(true).catch(() => {});
    }
    onToast?.('12-hour Strict Focus Lock activated.', 'SUCCESS');
  };

  const handleToggleBlockedPackage = (pkg: string) => {
    updateState((prev) => {
      const exists = prev.blockedPackages.includes(pkg);
      const nextList = exists
        ? prev.blockedPackages.filter((p) => p !== pkg)
        : [...prev.blockedPackages, pkg];
      return { ...prev, blockedPackages: nextList };
    });
  };

  const handleToggleUninstallGuard = () => {
    if (!state.uninstallGuardEnabled) {
      updateState((prev) => ({
        ...prev,
        uninstallGuardEnabled: true,
        uninstallUnlockRequestAtMs: null,
      }));
      onToast?.('24-Hour Uninstall Guard enabled. Disable needs Parent PIN or 24h cooldown.', 'SUCCESS');
      return;
    }

    // Turning OFF: if Parent PIN exists, allow immediate PIN unlock; otherwise use 24h cooldown
    if (state.pinHash) {
      openPinModal('VERIFY_DISABLE_UNINSTALL');
      return;
    }

    if (state.uninstallUnlockRequestAtMs) {
      updateState((prev) => ({ ...prev, uninstallUnlockRequestAtMs: null }));
      onToast?.('24-hour unlock request cancelled. Guard stays active.', 'INFO');
      return;
    }

    const now = Date.now();
    updateState((prev) => ({
      ...prev,
      uninstallUnlockRequestAtMs: now + UNINSTALL_COOLDOWN_MS,
      lastObservedNowMs: Math.max(prev.lastObservedNowMs, now),
    }));
    onToast?.(`24-hour cooldown started. Uninstall Guard will release after ${UNINSTALL_COOLDOWN_HOURS}h.`, 'INFO');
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
    if (onAndroid && (state.sessionActive || next)) {
      const res = await setNativeExamPinning(next);
      onToast?.(
        next
          ? res
            ? 'Android App Pinning enabled.'
            : 'App Pinning armed — activates when Android allows Lock Task.'
          : 'Android App Pinning disabled.',
        'INFO'
      );
      return;
    }
    onToast?.(next ? 'App Pinning preference saved.' : 'App Pinning turned off.', 'INFO');
  };

  const handleOpenPermission = async (type: NativePermissionType) => {
    if (!hasNativeFullGuard) {
      onToast?.('Install the Direct Full-Protection APK to open Android system permissions.', 'INFO');
      return;
    }
    const ok = await openNativePermissionSettings(type);
    if (!ok) {
      onToast?.('Could not open settings screen directly. Follow the steps below.', 'INFO');
    }
  };

  const handleTestBlocker = async () => {
    if (hasNativeFullGuard) {
      const ok = await triggerNativeTestOverlay(state.overlayMessage);
      if (ok) {
        onToast?.('Native OLED Focus Blocker overlay shown for 5 seconds!', 'SUCCESS');
        return;
      }
    }
    setShowTestOverlay(true);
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
        if (onAndroid) await setNativeExamPinning(false).catch(() => {});
        onToast?.('Android App Pinning disabled.', 'INFO');
      } else if (pinModal === 'VERIFY_CLEAR_PIN') {
        setPinModal(null);
        updateState((prev) => ({ ...prev, pinHash: null, pinSalt: null }));
        onToast?.('Parent PIN removed.', 'INFO');
      } else if (pinModal === 'VERIFY_DISABLE_UNINSTALL') {
        setPinModal(null);
        updateState((prev) => ({
          ...prev,
          uninstallGuardEnabled: false,
          uninstallUnlockRequestAtMs: null,
        }));
        onToast?.('24-Hour Uninstall Guard turned off via Parent PIN.', 'INFO');
      }
    } finally {
      setPinBusy(false);
    }
  };

  // Surface styling tokens
  const cardCls = isLight
    ? 'bg-white border-slate-200/90 text-slate-900'
    : 'bg-slate-900 border-slate-800 text-slate-100';
  const dividerCls = isLight ? 'border-slate-200/80' : 'border-slate-800';
  const mutedTxt = isLight ? 'text-slate-500' : 'text-slate-400';
  const subSurfaceCls = isLight
    ? 'bg-slate-50 border-slate-200/80'
    : 'bg-slate-950/60 border-slate-800';
  const toggleOffTrack = isLight ? 'bg-slate-200' : 'bg-slate-700';
  const activeGuide = OEM_BATTERY_GUIDES.find((g) => g.id === selectedOem) || OEM_BATTERY_GUIDES[0];

  const statusBadgeText = unlockedToday
    ? 'Day Unlocked'
    : onBreak
    ? state.activeBreakKind === 'EMERGENCY_PAUSE'
      ? 'Pause'
      : '10m Break'
    : state.strictLockActive
    ? '12h Locked'
    : state.sessionActive
    ? 'Active'
    : 'Ready';

  const statusBadgeCls = unlockedToday
    ? isLight
      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
      : 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
    : onBreak
    ? isLight
      ? 'bg-sky-50 text-sky-700 border-sky-200'
      : 'bg-sky-500/15 text-sky-300 border-sky-500/30'
    : state.strictLockActive
    ? isLight
      ? 'bg-amber-50 text-amber-700 border-amber-200'
      : 'bg-amber-500/15 text-amber-300 border-amber-500/30'
    : state.sessionActive
    ? isLight
      ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
      : 'bg-indigo-500/15 text-indigo-300 border-indigo-500/30'
    : isLight
    ? 'bg-slate-100 text-slate-600 border-slate-200'
    : 'bg-slate-800 text-slate-300 border-slate-700';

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
                  : unlockedToday
                  ? isLight
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-600'
                    : 'bg-emerald-500/15 border-emerald-500/30 text-emerald-400'
                  : isLight
                  ? 'bg-slate-100 border-slate-200 text-slate-600'
                  : 'bg-slate-800 border-slate-700 text-slate-300'
              }`}
            >
              <ShieldCheck size={19} strokeWidth={2.2} />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-semibold tracking-tight truncate">Focus Guardian</h3>
                <span className={`text-[11px] font-medium px-2 py-0.5 rounded-md border shrink-0 ${statusBadgeCls}`}>
                  {statusBadgeText}
                </span>
              </div>
              <p className={`text-xs mt-0.5 truncate ${mutedTxt}`}>
                {unlockedToday
                  ? `All ${dailyTarget} subjects done · Apps unlocked today`
                  : onBreak
                  ? `Break: ${formatFocusCountdown(breakRemainingMs)} left · Auto focus next`
                  : state.strictLockActive
                  ? `Locked for ${formatFocusCountdown(strictRemainingMs)}`
                  : state.sessionActive
                  ? `${formatFocusCountdown(sessionRemainingMs)} left · ${state.activeSessionLeaves} leaves`
                  : `${focusMinutesToday}m today · ${dailyStats.subjectsCompleted}/${dailyTarget} subjects`}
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

        {/* Active 10m Break / 1-min Warning Banner */}
        {onBreak && (
          <div
            className={`mx-4 mb-3 px-3 py-2.5 rounded-xl border flex items-center justify-between gap-2 text-xs ${
              breakWarningWindow
                ? isLight
                  ? 'bg-amber-50 border-amber-200 text-amber-800'
                  : 'bg-amber-500/15 border-amber-500/30 text-amber-200'
                : isLight
                ? 'bg-sky-50 border-sky-200 text-sky-800'
                : 'bg-sky-500/15 border-sky-500/30 text-sky-200'
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              <Coffee size={15} className="shrink-0" />
              <span className="truncate font-medium">
                {breakWarningWindow
                  ? '1 min se kam bacha — Focus auto-start hoga!'
                  : `${state.activeBreakKind === 'EMERGENCY_PAUSE' ? 'Emergency Pause' : 'Subject Break'}: ${formatFocusCountdown(breakRemainingMs)}`}
              </span>
            </div>
            <button
              type="button"
              onClick={() => void handleStartSession()}
              className="px-2.5 py-1 rounded-lg bg-indigo-600 text-white text-[11px] font-medium shrink-0 cursor-pointer hover:bg-indigo-700"
            >
              Start Now
            </button>
          </div>
        )}

        {/* Quick Focus Controls Bar */}
        <div className={`px-4 pb-3.5 border-t pt-3 ${dividerCls}`}>
          <div className="grid grid-cols-4 gap-1.5 mb-3">
            <div className={`rounded-xl border px-2 py-2 text-center ${subSurfaceCls}`}>
              <p className="text-sm font-semibold tabular-nums leading-tight">{focusMinutesToday}m</p>
              <p className={`text-[10px] mt-0.5 ${mutedTxt}`}>Today</p>
            </div>
            <div className={`rounded-xl border px-2 py-2 text-center ${subSurfaceCls}`}>
              <p className="text-sm font-semibold tabular-nums leading-tight">
                {dailyStats.subjectsCompleted}/{dailyTarget}
              </p>
              <p className={`text-[10px] mt-0.5 ${mutedTxt}`}>Subjects</p>
            </div>
            <div className={`rounded-xl border px-2 py-2 text-center ${subSurfaceCls}`}>
              <p className="text-sm font-semibold tabular-nums leading-tight">
                {dailyStats.blockedAttempts + dailyStats.reelsBlocked}
              </p>
              <p className={`text-[10px] mt-0.5 ${mutedTxt}`}>Blocked</p>
            </div>
            <div className={`rounded-xl border px-2 py-2 text-center ${subSurfaceCls}`}>
              <p className="text-sm font-semibold tabular-nums leading-tight">
                {state.sessionActive ? state.activeSessionLeaves : dailyStats.leaveCount}
              </p>
              <p className={`text-[10px] mt-0.5 ${mutedTxt}`}>Leaves</p>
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
                      className={`min-h-[36px] rounded-xl text-xs font-medium tabular-nums border transition-colors cursor-pointer ${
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
                  className="flex-1 min-h-[42px] rounded-xl bg-indigo-600 hover:bg-indigo-700 active:scale-[0.99] text-white text-sm font-medium flex items-center justify-center gap-2 transition-all cursor-pointer"
                >
                  <Play size={15} strokeWidth={2.4} />
                  <span>Start {state.sessionDurationMin}m Focus</span>
                </button>
                <button
                  type="button"
                  onClick={() => setStrictConfirmStep(1)}
                  className={`min-h-[42px] px-3 rounded-xl border text-xs font-medium flex items-center gap-1.5 shrink-0 transition-colors cursor-pointer ${
                    isLight
                      ? 'border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100'
                      : 'border-amber-500/40 bg-amber-500/10 text-amber-300 hover:bg-amber-500/20'
                  }`}
                >
                  <Lock size={14} />
                  <span>12h Lock</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <div className={`flex-1 min-h-[42px] rounded-xl border px-3 flex items-center justify-between ${subSurfaceCls}`}>
                <span className={`text-xs font-medium flex items-center gap-1.5 ${mutedTxt}`}>
                  <Clock size={14} />
                  <span>{state.strictLockActive ? 'Cooldown' : 'Remaining'}</span>
                </span>
                <span className="text-sm font-semibold tabular-nums">
                  {formatFocusCountdown(state.strictLockActive ? strictRemainingMs : sessionRemainingMs)}
                </span>
              </div>
              {emergencyLeft > 0 && (
                <button
                  type="button"
                  onClick={handleEmergencyPause}
                  className={`min-h-[42px] px-2.5 rounded-xl border text-xs font-medium shrink-0 cursor-pointer ${
                    isLight
                      ? 'border-sky-200 bg-sky-50 text-sky-700 hover:bg-sky-100'
                      : 'border-sky-500/30 bg-sky-500/10 text-sky-300 hover:bg-sky-500/20'
                  }`}
                  title="Emergency 5 min pause (1/day)"
                >
                  5m Pause
                </button>
              )}
              <button
                type="button"
                onClick={handleRequestStopSession}
                disabled={state.strictLockActive}
                className={`min-h-[42px] px-3.5 rounded-xl border text-xs font-medium flex items-center gap-1.5 shrink-0 transition-colors ${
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

          {/* Quick Actions: Report Card + Native Setup */}
          <div className="grid grid-cols-2 gap-2 mt-2.5">
            <button
              type="button"
              onClick={() => setShowReportModal(true)}
              className={`min-h-[36px] rounded-xl border text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer ${
                isLight
                  ? 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                  : 'border-slate-800 bg-slate-950/60 text-slate-200 hover:bg-slate-800'
              }`}
            >
              <BarChart3 size={13} />
              <span>Daily Report Card</span>
            </button>
            <button
              type="button"
              onClick={() => setShowSetupModal(true)}
              className={`min-h-[36px] rounded-xl border text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer ${
                isLight
                  ? 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                  : 'border-slate-800 bg-slate-950/60 text-slate-200 hover:bg-slate-800'
              }`}
            >
              <BatteryCharging size={13} />
              <span>Setup &amp; Battery Guide</span>
            </button>
          </div>
        </div>

        {/* Expandable Settings List */}
        {expanded && (
          <div className={`border-t divide-y ${dividerCls} ${isLight ? 'divide-slate-200/70' : 'divide-slate-800'}`}>
            {/* Study-to-Unlock Rule info */}
            <div className="px-4 py-3 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <Sparkles size={17} className={mutedTxt} />
                <div className="min-w-0">
                  <p className="text-sm font-medium truncate">1 Subject Done = 10m Break</p>
                  <p className={`text-xs truncate ${mutedTxt}`}>
                    Auto-starts Focus after break · Last subject unlocks full day
                  </p>
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={state.autoStartFocusAfterBreak}
                onClick={() =>
                  updateState((prev) => ({
                    ...prev,
                    autoStartFocusAfterBreak: !prev.autoStartFocusAfterBreak,
                  }))
                }
                className={`relative w-11 h-6 rounded-full transition-colors shrink-0 cursor-pointer ${
                  state.autoStartFocusAfterBreak ? 'bg-indigo-600' : toggleOffTrack
                }`}
              >
                <span
                  className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform ${
                    state.autoStartFocusAfterBreak ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>

            {/* App Blocker + Blocklist Picker */}
            <div className="px-4 py-3 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <Ban size={17} className={mutedTxt} />
                <div className="min-w-0">
                  <p className="text-sm font-medium truncate">
                    App Blocker ({state.blockedPackages.length} apps)
                  </p>
                  <p className={`text-xs truncate ${mutedTxt}`}>
                    Instagram, YouTube, Games &amp; social apps lock on focus
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setShowAppsModal(true)}
                  className={`min-h-[32px] px-2.5 rounded-lg border text-xs font-medium cursor-pointer ${
                    isLight
                      ? 'border-slate-200 text-slate-700 hover:bg-slate-50'
                      : 'border-slate-700 text-slate-200 hover:bg-slate-800'
                  }`}
                >
                  Apps
                </button>
                <button
                  type="button"
                  role="switch"
                  aria-checked={state.appBlockerEnabled}
                  onClick={() =>
                    updateState((prev) => ({ ...prev, appBlockerEnabled: !prev.appBlockerEnabled }))
                  }
                  className={`relative w-11 h-6 rounded-full transition-colors shrink-0 cursor-pointer ${
                    state.appBlockerEnabled ? 'bg-indigo-600' : toggleOffTrack
                  }`}
                >
                  <span
                    className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform ${
                      state.appBlockerEnabled ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>
            </div>

            {/* Reels & Shorts Blocker */}
            <div className="px-4 py-3 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <Smartphone size={17} className={mutedTxt} />
                <div className="min-w-0">
                  <p className="text-sm font-medium truncate">Reels &amp; Shorts Auto-Back</p>
                  <p className={`text-xs truncate ${mutedTxt}`}>
                    Direct APK immediately exits Instagram Reels &amp; YT Shorts
                  </p>
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={state.reelsShortsBlockEnabled}
                onClick={() =>
                  updateState((prev) => ({
                    ...prev,
                    reelsShortsBlockEnabled: !prev.reelsShortsBlockEnabled,
                  }))
                }
                className={`relative w-11 h-6 rounded-full transition-colors shrink-0 cursor-pointer ${
                  state.reelsShortsBlockEnabled ? 'bg-indigo-600' : toggleOffTrack
                }`}
              >
                <span
                  className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform ${
                    state.reelsShortsBlockEnabled ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>

            {/* Safe YouTube Study Mode (Native Enforce) */}
            <div className="px-4 py-3 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <Tv size={17} className={mutedTxt} />
                <div className="min-w-0">
                  <p className="text-sm font-medium truncate">Safe YouTube Study Mode</p>
                  <p className={`text-xs truncate ${mutedTxt}`}>
                    Block external YouTube during study · use NSTA in-app player
                  </p>
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={state.safeYouTubeMode && state.safeYoutubeNativeEnforce}
                onClick={() => {
                  const next = !(state.safeYouTubeMode && state.safeYoutubeNativeEnforce);
                  updateState((prev) => ({
                    ...prev,
                    safeYouTubeMode: next,
                    safeYoutubeNativeEnforce: next,
                  }));
                  onToast?.(
                    next ? 'Safe YouTube Study Mode enforced.' : 'Safe YouTube Study Mode disabled.',
                    'INFO'
                  );
                }}
                className={`relative w-11 h-6 rounded-full transition-colors shrink-0 cursor-pointer ${
                  state.safeYouTubeMode && state.safeYoutubeNativeEnforce ? 'bg-indigo-600' : toggleOffTrack
                }`}
              >
                <span
                  className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform ${
                    state.safeYouTubeMode && state.safeYoutubeNativeEnforce ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>

            {/* 24-Hour Uninstall Guard */}
            <div className="px-4 py-3 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <RotateCcw size={17} className={mutedTxt} />
                <div className="min-w-0">
                  <p className="text-sm font-medium truncate">24h Uninstall Guard</p>
                  <p className={`text-xs truncate ${mutedTxt}`}>
                    {uninstallCooldownRemainingMs > 0
                      ? `Releasing in ${formatFocusCountdown(uninstallCooldownRemainingMs)} (tap to cancel)`
                      : 'Prevents rage-uninstall · Parent PIN or 24h cooldown'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={state.uninstallGuardEnabled}
                onClick={handleToggleUninstallGuard}
                className={`relative w-11 h-6 rounded-full transition-colors shrink-0 cursor-pointer ${
                  state.uninstallGuardEnabled ? 'bg-amber-600' : toggleOffTrack
                }`}
              >
                <span
                  className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform ${
                    state.uninstallGuardEnabled ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>

            {/* Parent / Study 4-Digit PIN */}
            <div className="px-4 py-3 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <KeyRound size={17} className={mutedTxt} />
                <div className="min-w-0">
                  <p className="text-sm font-medium truncate">Parent / Study PIN</p>
                  <p className={`text-xs truncate ${mutedTxt}`}>
                    {state.pinHash ? 'Protects session stop & Uninstall Guard' : 'Optional 4-digit exit lock'}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {state.pinHash ? (
                  <>
                    <button
                      type="button"
                      onClick={() => openPinModal('CHANGE')}
                      className={`min-h-[32px] px-2.5 rounded-lg border text-xs font-medium cursor-pointer ${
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
                      className={`min-h-[32px] px-2.5 rounded-lg border text-xs font-medium ${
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
                    className="min-h-[32px] px-3 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-medium cursor-pointer"
                  >
                    Set PIN
                  </button>
                )}
              </div>
            </div>

            {/* Android App Pinning */}
            <div className="px-4 py-3 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <Pin size={17} className={mutedTxt} />
                <div className="min-w-0">
                  <p className="text-sm font-medium truncate">Android App Pinning</p>
                  <p className={`text-xs truncate ${mutedTxt}`}>
                    {onAndroid ? 'Pins NSTA on screen during focus session' : 'Active inside the Android APK build'}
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

            {/* DND Reminder */}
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
                onClick={() =>
                  updateState((prev) => ({ ...prev, dndReminderEnabled: !prev.dndReminderEnabled }))
                }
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

            {/* Direct APK Status Footer */}
            <div className={`px-4 py-3 flex items-center justify-between gap-3 ${isLight ? 'bg-slate-50/80' : 'bg-slate-950/40'}`}>
              <div className="flex items-center gap-2.5 min-w-0">
                <EyeOff size={16} className={`shrink-0 ${mutedTxt}`} />
                <p className={`text-[11px] leading-snug ${mutedTxt}`}>
                  {hasNativeFullGuard
                    ? 'Direct Full-Protection APK detected — native blocker active.'
                    : 'Web / Play Store mode active — native blocker auto-enables on Direct APK.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleTestBlocker()}
                className="px-2.5 py-1.5 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-[11px] font-medium shrink-0 cursor-pointer"
              >
                Test Overlay
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Blocked Apps Picker Modal */}
      {showAppsModal && (
        <div
          className="fixed inset-0 z-[950] flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs"
          onClick={() => setShowAppsModal(false)}
        >
          <div
            className={`w-full max-w-sm rounded-2xl border p-5 shadow-2xl ${cardCls}`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-3">
              <div>
                <h4 className="text-sm font-semibold">Blocked Apps List</h4>
                <p className={`text-xs ${mutedTxt}`}>Locked during Focus Mode until Routine completes</p>
              </div>
              <button
                type="button"
                onClick={() => setShowAppsModal(false)}
                className={`w-8 h-8 rounded-lg flex items-center justify-center cursor-pointer ${
                  isLight ? 'hover:bg-slate-100 text-slate-500' : 'hover:bg-slate-800 text-slate-400'
                }`}
              >
                <X size={16} />
              </button>
            </div>

            <div className="space-y-1.5 max-h-72 overflow-y-auto mb-4">
              {DEFAULT_BLOCKABLE_APPS.map((app) => {
                const checked = state.blockedPackages.includes(app.packageName);
                return (
                  <button
                    key={app.packageName}
                    type="button"
                    onClick={() => handleToggleBlockedPackage(app.packageName)}
                    className={`w-full px-3 py-2.5 rounded-xl border flex items-center justify-between text-left transition-colors cursor-pointer ${
                      checked
                        ? isLight
                          ? 'bg-indigo-50 border-indigo-200 text-indigo-900'
                          : 'bg-indigo-500/15 border-indigo-500/30 text-indigo-100'
                        : isLight
                        ? 'bg-slate-50 border-slate-200 text-slate-700'
                        : 'bg-slate-950/60 border-slate-800 text-slate-300'
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-semibold truncate">{app.label}</p>
                      <p className={`text-[10px] truncate ${mutedTxt}`}>{app.category}</p>
                    </div>
                    <span
                      className={`w-5 h-5 rounded-md flex items-center justify-center border shrink-0 ${
                        checked
                          ? 'bg-indigo-600 border-indigo-600 text-white'
                          : isLight
                          ? 'border-slate-300 bg-white'
                          : 'border-slate-600 bg-slate-900'
                      }`}
                    >
                      {checked && <Check size={12} />}
                    </span>
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => setShowAppsModal(false)}
              className="w-full min-h-[42px] rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-medium cursor-pointer"
            >
              Done ({state.blockedPackages.length} selected)
            </button>
          </div>
        </div>
      )}

      {/* Daily Focus Report Card Modal */}
      {showReportModal && (
        <div
          className="fixed inset-0 z-[950] flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs"
          onClick={() => setShowReportModal(false)}
        >
          <div
            className={`w-full max-w-sm rounded-2xl border p-5 shadow-2xl ${cardCls}`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-4">
              <div>
                <h4 className="text-sm font-semibold">Daily Focus Report Card</h4>
                <p className={`text-xs ${mutedTxt}`}>{dailyStats.dateKey}</p>
              </div>
              <button
                type="button"
                onClick={() => setShowReportModal(false)}
                className={`w-8 h-8 rounded-lg flex items-center justify-center cursor-pointer ${
                  isLight ? 'hover:bg-slate-100 text-slate-500' : 'hover:bg-slate-800 text-slate-400'
                }`}
              >
                <X size={16} />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2.5 mb-3">
              <div className={`rounded-xl border p-3 ${subSurfaceCls}`}>
                <p className="text-lg font-bold tabular-nums">{formatShortDuration(dailyStats.focusedSeconds)}</p>
                <p className={`text-[11px] ${mutedTxt}`}>NSTA Focus Time</p>
              </div>
              <div className={`rounded-xl border p-3 ${subSurfaceCls}`}>
                <p className="text-lg font-bold tabular-nums text-emerald-500">
                  {formatShortDuration(timeSavedSeconds)}
                </p>
                <p className={`text-[11px] ${mutedTxt}`}>Est. Time Saved</p>
              </div>
              <div className={`rounded-xl border p-3 ${subSurfaceCls}`}>
                <p className="text-lg font-bold tabular-nums">{dailyStats.blockedAttempts}</p>
                <p className={`text-[11px] ${mutedTxt}`}>Blocked App Tries</p>
              </div>
              <div className={`rounded-xl border p-3 ${subSurfaceCls}`}>
                <p className="text-lg font-bold tabular-nums">{dailyStats.reelsBlocked}</p>
                <p className={`text-[11px] ${mutedTxt}`}>Reels / Shorts Stopped</p>
              </div>
            </div>

            <div className={`rounded-xl border p-3 mb-4 space-y-1.5 text-xs ${subSurfaceCls}`}>
              <div className="flex items-center justify-between">
                <span className={mutedTxt}>Routine Subjects Done</span>
                <span className="font-semibold tabular-nums">
                  {dailyStats.subjectsCompleted} / {dailyTarget}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className={mutedTxt}>10m Breaks Earned</span>
                <span className="font-semibold tabular-nums">{dailyStats.breaksUsed}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className={mutedTxt}>Focus Sessions Completed</span>
                <span className="font-semibold tabular-nums">{dailyStats.sessionsCompleted}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className={mutedTxt}>App Switches (Leaves)</span>
                <span className="font-semibold tabular-nums">{dailyStats.leaveCount}</span>
              </div>
              {dailyStats.lastAttemptApp && (
                <div className="flex items-center justify-between">
                  <span className={mutedTxt}>Last Blocked App</span>
                  <span className="font-semibold truncate max-w-[140px]">{dailyStats.lastAttemptApp}</span>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => setShowReportModal(false)}
              className="w-full min-h-[42px] rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-medium cursor-pointer"
            >
              Close Report
            </button>
          </div>
        </div>
      )}

      {/* Battery Optimization & Permission Onboarding Modal */}
      {showSetupModal && (
        <div
          className="fixed inset-0 z-[950] flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs"
          onClick={() => setShowSetupModal(false)}
        >
          <div
            className={`w-full max-w-md max-h-[88vh] overflow-y-auto rounded-2xl border p-5 shadow-2xl ${cardCls}`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-3">
              <div>
                <h4 className="text-sm font-semibold">Direct APK Setup &amp; Battery Guide</h4>
                <p className={`text-xs ${mutedTxt}`}>Keep App &amp; Reels Blocker alive in background</p>
              </div>
              <button
                type="button"
                onClick={() => setShowSetupModal(false)}
                className={`w-8 h-8 rounded-lg flex items-center justify-center cursor-pointer ${
                  isLight ? 'hover:bg-slate-100 text-slate-500' : 'hover:bg-slate-800 text-slate-400'
                }`}
              >
                <X size={16} />
              </button>
            </div>

            {/* Required Native Permissions */}
            <div className="space-y-1.5 mb-4">
              {(
                [
                  { key: 'usageStats', label: 'Usage Access', ok: permStatus.usageStats },
                  { key: 'accessibility', label: 'Accessibility Service (Reels/Shorts)', ok: permStatus.accessibility },
                  { key: 'overlay', label: 'Draw Over Other Apps', ok: permStatus.overlay },
                  { key: 'battery', label: 'Ignore Battery Optimization', ok: permStatus.batteryOptimizationIgnored },
                  { key: 'restrictedSettings', label: 'Android 13/14 Restricted Settings', ok: permStatus.accessibility },
                  { key: 'deviceAdmin', label: 'Uninstall Guard (Device Admin)', ok: permStatus.deviceAdmin },
                ] as Array<{ key: NativePermissionType; label: string; ok: boolean }>
              ).map((item) => (
                <div
                  key={item.key}
                  className={`px-3 py-2 rounded-xl border flex items-center justify-between gap-2 ${subSurfaceCls}`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className={`w-2 h-2 rounded-full shrink-0 ${
                        item.ok ? 'bg-emerald-500' : 'bg-amber-500'
                      }`}
                    />
                    <span className="text-xs font-medium truncate">{item.label}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleOpenPermission(item.key)}
                    className={`px-2.5 py-1 rounded-lg border text-[11px] font-medium flex items-center gap-1 shrink-0 cursor-pointer ${
                      isLight
                        ? 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                        : 'border-slate-700 bg-slate-900 text-slate-200 hover:bg-slate-800'
                    }`}
                  >
                    <span>{item.ok ? 'Granted' : 'Open'}</span>
                    <ExternalLink size={11} />
                  </button>
                </div>
              ))}
            </div>

            {/* OEM Tabs */}
            <div className="grid grid-cols-4 gap-1 mb-2.5">
              {OEM_BATTERY_GUIDES.map((g) => (
                <button
                  key={g.id}
                  type="button"
                  onClick={() => setSelectedOem(g.id)}
                  className={`py-1.5 rounded-lg border text-[11px] font-medium cursor-pointer ${
                    selectedOem === g.id
                      ? 'bg-indigo-600 border-indigo-600 text-white'
                      : isLight
                      ? 'bg-white border-slate-200 text-slate-600'
                      : 'bg-slate-950 border-slate-800 text-slate-300'
                  }`}
                >
                  {g.name.split(' ')[0]}
                </button>
              ))}
            </div>

            <div className={`rounded-xl border p-3 mb-3 space-y-1.5 ${subSurfaceCls}`}>
              <p className="text-xs font-semibold">{activeGuide.name} Steps</p>
              <ol className={`text-[11px] space-y-1 list-decimal list-inside leading-relaxed ${mutedTxt}`}>
                {activeGuide.steps.map((s, idx) => (
                  <li key={idx}>{s}</li>
                ))}
              </ol>
              <p
                className={`text-[11px] mt-2 pt-2 border-t leading-relaxed ${dividerCls} ${
                  isLight ? 'text-amber-700' : 'text-amber-300'
                }`}
              >
                {activeGuide.android13Note}
              </p>
            </div>

            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => void handleTestBlocker()}
                className="flex-1 min-h-[42px] rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-medium cursor-pointer"
              >
                Test Blocker Now
              </button>
              <button
                type="button"
                onClick={() => setShowSetupModal(false)}
                className="flex-1 min-h-[42px] rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-medium cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {/* OLED Focus Blocker Overlay Preview (Web/Play Store test mode) */}
      {showTestOverlay && (
        <div className="fixed inset-0 z-[1200] bg-black text-white flex flex-col items-center justify-center p-6 text-center">
          <div className="w-16 h-16 rounded-2xl bg-indigo-600/20 border border-indigo-500/40 flex items-center justify-center mb-5">
            <ShieldCheck size={32} className="text-indigo-400" />
          </div>
          <p className="text-[11px] uppercase tracking-[0.22em] text-indigo-400 font-semibold mb-2">
            NSTA Focus Blocker
          </p>
          <h2 className="text-xl font-bold max-w-xs leading-snug mb-2">
            {state.overlayMessage}
          </h2>
          <p className="text-xs text-slate-400 max-w-xs mb-6">
            Aaj ke subjects: {dailyStats.subjectsCompleted}/{dailyTarget}. 1 subject complete karo aur 10 min break pao.
          </p>
          <div className="text-2xl font-bold tabular-nums text-white mb-8">
            {formatFocusCountdown(state.sessionActive ? sessionRemainingMs : state.sessionDurationMin * 60 * 1000)}
          </div>
          <button
            type="button"
            onClick={() => setShowTestOverlay(false)}
            className="min-h-[46px] px-8 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold cursor-pointer"
          >
            Wapas NSTA Mein Padhai Karo
          </button>
        </div>
      )}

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
                    {strictConfirmStep === 1 ? 'Enable 12-Hour Strict Lock?' : 'Final Confirmation'}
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
                    ? 'Enter PIN for Guard'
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
                className="flex-1 min-h-[42px] rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-medium cursor-pointer disabled:opacity-60"
              >
                {pinBusy ? 'Checking...' : 'Confirm'}
              </button>
            </div>
          </form>
        </div>
      )}
    </>
  );
};
