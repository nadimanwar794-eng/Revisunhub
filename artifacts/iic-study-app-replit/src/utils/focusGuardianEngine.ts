import { Capacitor } from '@capacitor/core';

/**
 * Shared Step 2 Focus Guardian Engine.
 *
 * Powers:
 * 1. App Blocker & Reels/Shorts Blocker config (synced to native Direct APK plugin when available)
 * 2. Safe YouTube Enforcement (blocks external YouTube app during focus; study stays inside NSTA Safe Mode)
 * 3. Subject-Complete Break Cycle:
 *      - Complete 1 real Routine subject -> 10 min break (1-min warning -> auto-start Focus Mode)
 *      - Complete the last Routine subject of the day -> Full-day unlock (auto re-locks tomorrow)
 *      - Safety: max 1 Emergency Pause (5 min) per day
 * 4. 24-Hour Uninstall Guard (Parent PIN OR 24-hour cooldown; never permanently bricks the phone)
 * 5. Daily Focus Report Card metrics & native permission/battery onboarding helpers
 */

export const FG_STORAGE_STATE_KEY = 'nsta_focus_guardian_v1';
export const FG_STORAGE_STATS_KEY = 'nsta_focus_daily_stats_v1';
export const FG_SAFE_YT_KEY = 'nsta_safe_youtube_mode';
export const FG_UPDATED_EVENT = 'nsta-focus-guardian-updated';

export const STRICT_LOCK_HOURS = 12;
export const STRICT_LOCK_MS = STRICT_LOCK_HOURS * 60 * 60 * 1000;
export const UNINSTALL_COOLDOWN_HOURS = 24;
export const UNINSTALL_COOLDOWN_MS = UNINSTALL_COOLDOWN_HOURS * 60 * 60 * 1000;
export const SUBJECT_BREAK_MIN = 10;
export const SUBJECT_BREAK_MS = SUBJECT_BREAK_MIN * 60 * 1000;
export const BREAK_WARNING_MS = 60 * 1000; // 1-minute warning before Focus Mode auto-starts
export const EMERGENCY_PAUSE_MIN = 5;
export const EMERGENCY_PAUSE_MS = EMERGENCY_PAUSE_MIN * 60 * 1000;
export const MAX_EMERGENCY_PAUSES_PER_DAY = 1;
export const DEFAULT_AUTO_FOCUS_MIN = 45;
export const DURATION_PRESETS = [25, 45, 60, 90, 120] as const;

export interface BlockedAppOption {
  packageName: string;
  label: string;
  category: 'SOCIAL' | 'VIDEO' | 'GAME' | 'BROWSER';
  defaultBlocked: boolean;
}

export const DEFAULT_BLOCKABLE_APPS: BlockedAppOption[] = [
  { packageName: 'com.instagram.android', label: 'Instagram', category: 'SOCIAL', defaultBlocked: true },
  { packageName: 'com.google.android.youtube', label: 'YouTube', category: 'VIDEO', defaultBlocked: true },
  { packageName: 'com.facebook.katana', label: 'Facebook', category: 'SOCIAL', defaultBlocked: true },
  { packageName: 'com.snapchat.android', label: 'Snapchat', category: 'SOCIAL', defaultBlocked: true },
  { packageName: 'com.dts.freefireth', label: 'Free Fire', category: 'GAME', defaultBlocked: true },
  { packageName: 'com.dts.freefiremax', label: 'Free Fire MAX', category: 'GAME', defaultBlocked: true },
  { packageName: 'com.pubg.imobile', label: 'BGMI', category: 'GAME', defaultBlocked: true },
  { packageName: 'com.zhiliaoapp.musically', label: 'TikTok', category: 'SOCIAL', defaultBlocked: true },
];

export const DEFAULT_REELS_KEYWORDS = [
  'shorts',
  'reels',
  'reel',
  'youtube shorts',
  'watch more reels',
  'reel_viewer',
  'reel_pivot_button',
  'reel_recycler',
  'clips_viewer',
  'clips_tab',
];

export interface FocusGuardianState {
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

  // Step 2: App & Reels Blocker
  appBlockerEnabled: boolean;
  reelsShortsBlockEnabled: boolean;
  safeYoutubeNativeEnforce: boolean;
  blockedPackages: string[];
  autoStartFocusAfterBreak: boolean;
  overlayMessage: string;

  // Step 2: Subject-Complete 10m Break Cycle
  activeBreakUntilMs: number | null;
  activeBreakKind: 'SUBJECT_REWARD' | 'EMERGENCY_PAUSE' | null;
  breakWarningFiredForEndMs: number | null;
  dailyUnlockedDateKey: string | null;
  dailySubjectTargetOverride: number | null;

  // Step 2: 24-Hour Uninstall Guard
  uninstallGuardEnabled: boolean;
  uninstallUnlockRequestAtMs: number | null;
}

export interface DailyFocusStats {
  dateKey: string;
  focusedSeconds: number;
  leaveCount: number;
  sessionsCompleted: number;
  // Step 2 report card metrics
  blockedAttempts: number;
  reelsBlocked: number;
  subjectsCompleted: number;
  completedSubjectIds: string[];
  breaksUsed: number;
  emergencyPausesUsed: number;
  lastAttemptApp: string | null;
}

export interface NativePermissionStatus {
  available: boolean;
  usageStats: boolean;
  accessibility: boolean;
  overlay: boolean;
  batteryOptimizationIgnored: boolean;
  deviceAdmin: boolean;
  notifications: boolean;
  androidSdk: number;
}

export const DEFAULT_FG_STATE: FocusGuardianState = {
  sessionActive: false,
  sessionDurationMin: DEFAULT_AUTO_FOCUS_MIN,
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

  appBlockerEnabled: true,
  reelsShortsBlockEnabled: true,
  safeYoutubeNativeEnforce: true,
  blockedPackages: DEFAULT_BLOCKABLE_APPS.filter((a) => a.defaultBlocked).map((a) => a.packageName),
  autoStartFocusAfterBreak: true,
  overlayMessage: 'Focus chal raha hai, wapas NSTA mein padhai karo!',

  activeBreakUntilMs: null,
  activeBreakKind: null,
  breakWarningFiredForEndMs: null,
  dailyUnlockedDateKey: null,
  dailySubjectTargetOverride: null,

  uninstallGuardEnabled: false,
  uninstallUnlockRequestAtMs: null,
};

export function getTodayDateKey(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function getFgStorageKey(base: string, userId?: string): string {
  return userId ? `${base}_${userId}` : base;
}

export function emitFocusGuardianUpdated(): void {
  try {
    window.dispatchEvent(new CustomEvent(FG_UPDATED_EVENT));
  } catch {
    // Ignore non-DOM environments
  }
}

export function readFocusState(userId?: string): FocusGuardianState {
  try {
    const raw = localStorage.getItem(getFgStorageKey(FG_STORAGE_STATE_KEY, userId));
    const safeYtRaw = localStorage.getItem(FG_SAFE_YT_KEY);
    const parsed = raw ? (JSON.parse(raw) as Partial<FocusGuardianState>) : {};
    return {
      ...DEFAULT_FG_STATE,
      ...parsed,
      blockedPackages: Array.isArray(parsed.blockedPackages)
        ? parsed.blockedPackages
        : DEFAULT_FG_STATE.blockedPackages,
      safeYouTubeMode:
        typeof parsed.safeYouTubeMode === 'boolean'
          ? parsed.safeYouTubeMode
          : safeYtRaw !== '0',
    };
  } catch {
    return { ...DEFAULT_FG_STATE };
  }
}

export function writeFocusState(state: FocusGuardianState, userId?: string): void {
  try {
    localStorage.setItem(getFgStorageKey(FG_STORAGE_STATE_KEY, userId), JSON.stringify(state));
    localStorage.setItem(FG_SAFE_YT_KEY, state.safeYouTubeMode ? '1' : '0');
    emitFocusGuardianUpdated();
  } catch {
    // Ignore quota errors
  }
}

export function createEmptyDailyStats(dateKey = getTodayDateKey()): DailyFocusStats {
  return {
    dateKey,
    focusedSeconds: 0,
    leaveCount: 0,
    sessionsCompleted: 0,
    blockedAttempts: 0,
    reelsBlocked: 0,
    subjectsCompleted: 0,
    completedSubjectIds: [],
    breaksUsed: 0,
    emergencyPausesUsed: 0,
    lastAttemptApp: null,
  };
}

export function readDailyFocusStats(userId?: string): DailyFocusStats {
  const today = getTodayDateKey();
  try {
    const raw = localStorage.getItem(getFgStorageKey(FG_STORAGE_STATS_KEY, userId));
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<DailyFocusStats>;
      if (parsed && parsed.dateKey === today) {
        return {
          dateKey: today,
          focusedSeconds: Math.max(0, Number(parsed.focusedSeconds) || 0),
          leaveCount: Math.max(0, Number(parsed.leaveCount) || 0),
          sessionsCompleted: Math.max(0, Number(parsed.sessionsCompleted) || 0),
          blockedAttempts: Math.max(0, Number(parsed.blockedAttempts) || 0),
          reelsBlocked: Math.max(0, Number(parsed.reelsBlocked) || 0),
          subjectsCompleted: Math.max(0, Number(parsed.subjectsCompleted) || 0),
          completedSubjectIds: Array.isArray(parsed.completedSubjectIds) ? parsed.completedSubjectIds : [],
          breaksUsed: Math.max(0, Number(parsed.breaksUsed) || 0),
          emergencyPausesUsed: Math.max(0, Number(parsed.emergencyPausesUsed) || 0),
          lastAttemptApp: parsed.lastAttemptApp || null,
        };
      }
    }
  } catch {
    // Ignore malformed cache
  }
  return createEmptyDailyStats(today);
}

export function writeDailyFocusStats(stats: DailyFocusStats, userId?: string): void {
  try {
    localStorage.setItem(getFgStorageKey(FG_STORAGE_STATS_KEY, userId), JSON.stringify(stats));
    emitFocusGuardianUpdated();
  } catch {
    // Ignore quota errors
  }
}

export function getRoutineSubjectTarget(userId?: string, override?: number | null): number {
  if (typeof override === 'number' && override >= 1) return Math.round(override);
  try {
    const key = userId ? `nst_my_routine_v1_${userId}` : 'nst_my_routine_v1';
    const raw = localStorage.getItem(key) || localStorage.getItem('nst_my_routine_v1');
    if (raw) {
      const data = JSON.parse(raw);
      const catCount = Array.isArray(data?.routineCategories) ? data.routineCategories.length : 0;
      if (catCount > 0) return catCount;
    }
  } catch {
    // Ignore
  }
  return 1;
}

export function isDailyUnlockedToday(state: FocusGuardianState): boolean {
  return state.dailyUnlockedDateKey === getTodayDateKey();
}

export function isOnActiveBreak(state: FocusGuardianState, nowMs = Date.now()): boolean {
  return Boolean(state.activeBreakUntilMs && state.activeBreakUntilMs > nowMs && !state.clockTamperDetected);
}

export function estimateTimeSavedSeconds(stats: DailyFocusStats): number {
  // Average avoided distraction bounce: ~4 min per blocked app open, ~2 min per blocked Reel/Short
  return stats.blockedAttempts * 240 + stats.reelsBlocked * 120;
}

export function formatFocusCountdown(ms: number): string {
  const totalSec = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function formatShortDuration(seconds: number): string {
  if (seconds < 60) return `${Math.max(0, Math.round(seconds))}s`;
  const m = Math.floor(seconds / 60);
  const h = Math.floor(m / 60);
  const remM = m % 60;
  if (h > 0) return remM > 0 ? `${h}h ${remM}m` : `${h}h`;
  return `${m}m`;
}

export interface SubjectCompleteBreakResult {
  action: 'ALREADY_COUNTED' | 'BREAK_STARTED' | 'DAILY_UNLOCKED';
  subjectsCompleted: number;
  dailyTarget: number;
  breakUntilMs: number | null;
  message: string;
}

/**
 * Core agreed rule:
 *   - 1 subject work complete (real reading + MCQ or Math manual done) -> 10 min break
 *   - After 10 min break -> 1 min warning -> Auto-start Focus Mode
 *   - Last subject of the day complete -> Daily Full-Day Unlock (no auto-restart today)
 */
export function recordSubjectCompletedForBreak(opts: {
  userId?: string;
  subjectKey: string;
  subjectLabel?: string;
  dailyTarget?: number;
}): SubjectCompleteBreakResult {
  const now = Date.now();
  const state = readFocusState(opts.userId);
  const stats = readDailyFocusStats(opts.userId);
  const target = Math.max(1, opts.dailyTarget ?? getRoutineSubjectTarget(opts.userId, state.dailySubjectTargetOverride));
  const key = (opts.subjectKey || '').trim() || `subject_${now}`;

  if (stats.completedSubjectIds.includes(key)) {
    return {
      action: 'ALREADY_COUNTED',
      subjectsCompleted: stats.subjectsCompleted,
      dailyTarget: target,
      breakUntilMs: state.activeBreakUntilMs,
      message: 'Ye subject aaj already count ho chuka hai.',
    };
  }

  const nextCompletedIds = [...stats.completedSubjectIds, key];
  const nextCompletedCount = Math.max(stats.subjectsCompleted + 1, nextCompletedIds.length);
  const isLastSubject = nextCompletedCount >= target;
  const label = opts.subjectLabel || 'Subject';

  if (isLastSubject) {
    const nextStats: DailyFocusStats = {
      ...stats,
      subjectsCompleted: nextCompletedCount,
      completedSubjectIds: nextCompletedIds,
    };
    const nextState: FocusGuardianState = {
      ...state,
      sessionActive: false,
      sessionStartedAtMs: null,
      sessionEndAtMs: null,
      activeBreakUntilMs: null,
      activeBreakKind: null,
      breakWarningFiredForEndMs: null,
      dailyUnlockedDateKey: getTodayDateKey(),
      lastObservedNowMs: Math.max(state.lastObservedNowMs, now),
    };
    writeDailyFocusStats(nextStats, opts.userId);
    writeFocusState(nextState, opts.userId);
    void syncConfigToNative(nextState, nextStats, target);

    return {
      action: 'DAILY_UNLOCKED',
      subjectsCompleted: nextCompletedCount,
      dailyTarget: target,
      breakUntilMs: null,
      message: `Shabash! Aaj ke sab ${target} subjects complete! Blocked apps aaj ke liye unlock ho gaye.`,
    };
  }

  const breakUntil = now + SUBJECT_BREAK_MS;
  const nextStats: DailyFocusStats = {
    ...stats,
    subjectsCompleted: nextCompletedCount,
    completedSubjectIds: nextCompletedIds,
    breaksUsed: stats.breaksUsed + 1,
  };
  const nextState: FocusGuardianState = {
    ...state,
    sessionActive: false,
    sessionStartedAtMs: null,
    sessionEndAtMs: null,
    activeBreakUntilMs: breakUntil,
    activeBreakKind: 'SUBJECT_REWARD',
    breakWarningFiredForEndMs: null,
    dailyUnlockedDateKey: null,
    lastObservedNowMs: Math.max(state.lastObservedNowMs, now),
  };
  writeDailyFocusStats(nextStats, opts.userId);
  writeFocusState(nextState, opts.userId);
  void syncConfigToNative(nextState, nextStats, target);

  return {
    action: 'BREAK_STARTED',
    subjectsCompleted: nextCompletedCount,
    dailyTarget: target,
    breakUntilMs: breakUntil,
    message: `${label} complete (${nextCompletedCount}/${target})! 10 min break chalu — khatam hone par Focus Mode auto-start hoga.`,
  };
}

/** Safety escape hatch: max 1 Emergency Pause (5 min) per day */
export function startEmergencyPause(userId?: string): { ok: boolean; message: string; breakUntilMs?: number } {
  const state = readFocusState(userId);
  const stats = readDailyFocusStats(userId);
  if (stats.emergencyPausesUsed >= MAX_EMERGENCY_PAUSES_PER_DAY) {
    return {
      ok: false,
      message: 'Aaj ka Emergency Pause (5m) already use ho chuka hai.',
    };
  }
  const now = Date.now();
  const breakUntil = now + EMERGENCY_PAUSE_MS;
  const nextStats: DailyFocusStats = {
    ...stats,
    emergencyPausesUsed: stats.emergencyPausesUsed + 1,
  };
  const nextState: FocusGuardianState = {
    ...state,
    sessionActive: false,
    sessionStartedAtMs: null,
    sessionEndAtMs: null,
    activeBreakUntilMs: breakUntil,
    activeBreakKind: 'EMERGENCY_PAUSE',
    breakWarningFiredForEndMs: null,
    lastObservedNowMs: Math.max(state.lastObservedNowMs, now),
  };
  writeDailyFocusStats(nextStats, userId);
  writeFocusState(nextState, userId);
  void syncConfigToNative(nextState, nextStats);
  return {
    ok: true,
    message: `5 min emergency pause chalu. Iske baad Focus Mode wapas auto-start hoga.`,
    breakUntilMs: breakUntil,
  };
}

export function startAutoFocusSession(userId?: string): FocusGuardianState {
  const prev = readFocusState(userId);
  const now = Date.now();
  const durationMin = Math.max(15, prev.sessionDurationMin || DEFAULT_AUTO_FOCUS_MIN);
  const next: FocusGuardianState = {
    ...prev,
    sessionActive: true,
    sessionStartedAtMs: now,
    sessionEndAtMs: now + durationMin * 60 * 1000,
    activeBreakUntilMs: null,
    activeBreakKind: null,
    breakWarningFiredForEndMs: null,
    lastObservedNowMs: Math.max(prev.lastObservedNowMs, now),
    clockTamperDetected: false,
    activeSessionLeaves: 0,
  };
  writeFocusState(next, userId);
  void syncConfigToNative(next, readDailyFocusStats(userId));
  return next;
}

/**
 * Checks active break expiry and 1-minute warning globally (works from any tab!).
 * Returns events so the UI shell can fire toast/notifications cleanly.
 */
export function tickFocusBreakCycle(userId?: string): {
  warningJustFired: boolean;
  autoFocusStarted: boolean;
  sessionCompleted: boolean;
  strictReleased: boolean;
  uninstallReady: boolean;
} {
  const result = {
    warningJustFired: false,
    autoFocusStarted: false,
    sessionCompleted: false,
    strictReleased: false,
    uninstallReady: false,
  };

  const prev = readFocusState(userId);
  const now = Date.now();
  let next = prev;
  let changed = false;

  // Backward clock tamper check (>90s jump backwards)
  const backward = now + 90_000 < prev.lastObservedNowMs;
  if (backward && (prev.strictLockActive || prev.sessionActive || prev.uninstallUnlockRequestAtMs)) {
    if (!prev.clockTamperDetected) {
      next = { ...next, clockTamperDetected: true };
      changed = true;
    }
  } else if (now > prev.lastObservedNowMs) {
    if (now - prev.lastObservedNowMs >= 30_000) {
      next = { ...next, lastObservedNowMs: now };
      changed = true;
    }
    if (prev.clockTamperDetected && now >= prev.lastObservedNowMs) {
      next = { ...next, clockTamperDetected: false };
      changed = true;
    }
  }

  // 1-minute break warning
  if (
    next.activeBreakUntilMs &&
    !next.clockTamperDetected &&
    next.breakWarningFiredForEndMs !== next.activeBreakUntilMs &&
    next.activeBreakUntilMs - now <= BREAK_WARNING_MS &&
    next.activeBreakUntilMs > now
  ) {
    next = { ...next, breakWarningFiredForEndMs: next.activeBreakUntilMs };
    changed = true;
    result.warningJustFired = true;
  }

  // Break expired -> Auto-start Focus Mode (unless daily unlocked)
  if (
    next.activeBreakUntilMs &&
    !next.clockTamperDetected &&
    now >= next.activeBreakUntilMs
  ) {
    const unlockedToday = isDailyUnlockedToday(next);
    const shouldAutoStart = next.autoStartFocusAfterBreak && !unlockedToday;
    const durationMin = Math.max(15, next.sessionDurationMin || DEFAULT_AUTO_FOCUS_MIN);
    next = {
      ...next,
      activeBreakUntilMs: null,
      activeBreakKind: null,
      breakWarningFiredForEndMs: null,
      ...(shouldAutoStart
        ? {
            sessionActive: true,
            sessionStartedAtMs: now,
            sessionEndAtMs: now + durationMin * 60 * 1000,
            activeSessionLeaves: 0,
          }
        : {}),
    };
    changed = true;
    result.autoFocusStarted = shouldAutoStart;
  }

  // Focus session timer completion
  if (
    next.sessionActive &&
    next.sessionEndAtMs &&
    !next.clockTamperDetected &&
    now >= next.sessionEndAtMs
  ) {
    next = {
      ...next,
      sessionActive: false,
      sessionStartedAtMs: null,
      sessionEndAtMs: null,
    };
    const stats = readDailyFocusStats(userId);
    writeDailyFocusStats({ ...stats, sessionsCompleted: stats.sessionsCompleted + 1 }, userId);
    changed = true;
    result.sessionCompleted = true;
  }

  // 12h Strict lock auto-release
  if (
    next.strictLockActive &&
    next.strictUnlockAtMs &&
    !next.clockTamperDetected &&
    now >= next.strictUnlockAtMs
  ) {
    next = { ...next, strictLockActive: false, strictUnlockAtMs: null };
    changed = true;
    result.strictReleased = true;
  }

  // 24h Uninstall Guard cooldown complete -> release guard safely
  if (
    next.uninstallGuardEnabled &&
    next.uninstallUnlockRequestAtMs &&
    !next.clockTamperDetected &&
    now >= next.uninstallUnlockRequestAtMs
  ) {
    next = {
      ...next,
      uninstallGuardEnabled: false,
      uninstallUnlockRequestAtMs: null,
    };
    changed = true;
    result.uninstallReady = true;
  }

  if (changed) {
    writeFocusState(next, userId);
    void syncConfigToNative(next, readDailyFocusStats(userId));
  }

  return result;
}

// ── Native Capacitor Bridge (Step 2 Direct Full-Protection APK) ──────────────

interface NstaFocusGuardianNativePlugin {
  syncConfig(options: Record<string, unknown>): Promise<{ ok?: boolean }>;
  getPermissionStatus(): Promise<Partial<NativePermissionStatus>>;
  openPermissionSettings(options: { type: string }): Promise<{ ok?: boolean }>;
  getDailyNativeStats(): Promise<{
    blockedAttempts?: number;
    reelsBlocked?: number;
    lastAttemptApp?: string | null;
  }>;
  showTestOverlay(options: { message?: string; durationSec?: number }): Promise<{ ok?: boolean }>;
}

function getNativePlugin(): NstaFocusGuardianNativePlugin | null {
  try {
    const win = window as unknown as {
      Capacitor?: { Plugins?: { NstaFocusGuardian?: NstaFocusGuardianNativePlugin } };
    };
    if (win?.Capacitor?.Plugins?.NstaFocusGuardian) {
      return win.Capacitor.Plugins.NstaFocusGuardian;
    }
    if (Capacitor.isPluginAvailable('NstaFocusGuardian')) {
      return (win?.Capacitor?.Plugins?.NstaFocusGuardian) || null;
    }
    return null;
  } catch {
    return null;
  }
}

export function isNativeFullProtectionAvailable(): boolean {
  return Boolean(getNativePlugin());
}

export async function syncConfigToNative(
  state: FocusGuardianState,
  stats?: DailyFocusStats,
  dailyTarget = 1
): Promise<boolean> {
  const plugin = getNativePlugin();
  if (!plugin) return false;
  try {
    const unlockedToday = isDailyUnlockedToday(state);
    const onBreak = isOnActiveBreak(state);
    await plugin.syncConfig({
      blockerEnabled: state.appBlockerEnabled && !unlockedToday && !onBreak,
      sessionActive: state.sessionActive,
      strictLockActive: state.strictLockActive,
      reelsShortsBlockEnabled: state.reelsShortsBlockEnabled && !unlockedToday && !onBreak,
      safeYoutubeNativeEnforce: state.safeYoutubeNativeEnforce && !unlockedToday && !onBreak,
      blockedPackages: state.blockedPackages,
      reelsKeywords: DEFAULT_REELS_KEYWORDS,
      overlayMessage: state.overlayMessage,
      sessionEndAtMs: state.sessionEndAtMs || 0,
      breakUntilMs: state.activeBreakUntilMs || 0,
      dailyUnlockedDateKey: state.dailyUnlockedDateKey || '',
      uninstallGuardEnabled: state.uninstallGuardEnabled,
      uninstallUnlockRequestAtMs: state.uninstallUnlockRequestAtMs || 0,
      subjectsCompleted: stats?.subjectsCompleted ?? 0,
      dailyTarget,
    });
    return true;
  } catch {
    return false;
  }
}

export async function fetchNativePermissionStatus(): Promise<NativePermissionStatus> {
  const plugin = getNativePlugin();
  if (!plugin) {
    return {
      available: false,
      usageStats: false,
      accessibility: false,
      overlay: false,
      batteryOptimizationIgnored: false,
      deviceAdmin: false,
      notifications: false,
      androidSdk: 0,
    };
  }
  try {
    const res = await plugin.getPermissionStatus();
    return {
      available: true,
      usageStats: Boolean(res?.usageStats),
      accessibility: Boolean(res?.accessibility),
      overlay: Boolean(res?.overlay),
      batteryOptimizationIgnored: Boolean(res?.batteryOptimizationIgnored),
      deviceAdmin: Boolean(res?.deviceAdmin),
      notifications: Boolean(res?.notifications),
      androidSdk: Number(res?.androidSdk) || 0,
    };
  } catch {
    return {
      available: true,
      usageStats: false,
      accessibility: false,
      overlay: false,
      batteryOptimizationIgnored: false,
      deviceAdmin: false,
      notifications: false,
      androidSdk: 0,
    };
  }
}

export type NativePermissionType =
  | 'usageStats'
  | 'accessibility'
  | 'overlay'
  | 'battery'
  | 'restrictedSettings'
  | 'deviceAdmin'
  | 'notifications';

export async function openNativePermissionSettings(type: NativePermissionType): Promise<boolean> {
  const plugin = getNativePlugin();
  if (!plugin) return false;
  try {
    await plugin.openPermissionSettings({ type });
    return true;
  } catch {
    return false;
  }
}

export async function pullNativeDailyStatsIntoLocal(userId?: string): Promise<DailyFocusStats | null> {
  const plugin = getNativePlugin();
  if (!plugin) return null;
  try {
    const res = await plugin.getDailyNativeStats();
    const stats = readDailyFocusStats(userId);
    const next: DailyFocusStats = {
      ...stats,
      blockedAttempts: Math.max(stats.blockedAttempts, Number(res?.blockedAttempts) || 0),
      reelsBlocked: Math.max(stats.reelsBlocked, Number(res?.reelsBlocked) || 0),
      lastAttemptApp: res?.lastAttemptApp || stats.lastAttemptApp,
    };
    writeDailyFocusStats(next, userId);
    return next;
  } catch {
    return null;
  }
}

export async function triggerNativeTestOverlay(message: string): Promise<boolean> {
  const plugin = getNativePlugin();
  if (!plugin) return false;
  try {
    await plugin.showTestOverlay({ message, durationSec: 5 });
    return true;
  } catch {
    return false;
  }
}

// ── OEM Battery Optimization Onboarding Guides ───────────────────────────────

export type OemBrand = 'realme' | 'samsung' | 'infinix' | 'xiaomi';

export interface OemGuide {
  id: OemBrand;
  name: string;
  steps: string[];
  android13Note: string;
}

export const OEM_BATTERY_GUIDES: OemGuide[] = [
  {
    id: 'realme',
    name: 'Realme / Oppo',
    steps: [
      'Settings > Battery > App Battery Management > NSTA > "Allow background activity" ON karo.',
      'Auto Launch / App Management mein NSTA ka "Auto-launch" ON rakho.',
      'Recent Apps screen mein NSTA card par 3-dots dabake "Lock" karo.',
      'Niche "Ignore Battery Optimization" button dabake Allow karo.',
    ],
    android13Note: 'Android 13/14: Settings > Apps > NSTA > 3-dots (top-right) > "Allow restricted settings" enable karo, phir Accessibility ON karo.',
  },
  {
    id: 'samsung',
    name: 'Samsung',
    steps: [
      'Settings > Apps > NSTA > Battery > "Unrestricted" select karo.',
      'Settings > Device care > Battery > Background usage limits > "Never sleeping apps" mein NSTA add karo.',
      'Recent Apps mein NSTA icon dabake "Keep open" chuno.',
    ],
    android13Note: 'Android 13/14: App Info > 3-dots > "Allow restricted settings" karke hi Accessibility Service ON hogi.',
  },
  {
    id: 'infinix',
    name: 'Infinix / Tecno',
    steps: [
      'Phone Master > Toolbox > Auto-start management > NSTA ON karo.',
      'Settings > Power Marathon / Battery > App power consumption > NSTA ko "Don\'t optimize" par rakho.',
      'Recent Apps mein NSTA ko niche pull karke Lock icon lagao.',
    ],
    android13Note: 'Android 13/14: Settings > App management > NSTA > 3-dots > "Allow restricted settings" ON karo.',
  },
  {
    id: 'xiaomi',
    name: 'Xiaomi / Poco',
    steps: [
      'Settings > Apps > Manage apps > NSTA > "Autostart" ON karo.',
      'Battery saver > "No restrictions" select karo.',
      'Recent Apps mein NSTA hold karke Lock icon tap karo.',
    ],
    android13Note: 'Android 13/14: App Info > 3-dots > "Allow restricted settings" allow karke Accessibility chalu karo.',
  },
];
