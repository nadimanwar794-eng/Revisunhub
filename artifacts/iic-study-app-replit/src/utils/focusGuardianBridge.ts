import { Capacitor, registerPlugin } from '@capacitor/core';

export const SUBJECT_BREAK_MINUTES = 10;
export const SUBJECT_BREAK_MS = SUBJECT_BREAK_MINUTES * 60 * 1000;
export const UNINSTALL_COOLDOWN_HOURS = 24;
export const UNINSTALL_COOLDOWN_MS = UNINSTALL_COOLDOWN_HOURS * 60 * 60 * 1000;
export const FOCUS_GUARDIAN_UPDATED_EVENT = 'nsta-focus-guardian-updated';

export interface DistractingAppPreset {
  packageName: string;
  label: string;
  category: 'Social' | 'Video' | 'Game' | 'Browser';
}

export const DEFAULT_DISTRACTING_APPS: DistractingAppPreset[] = [
  { packageName: 'com.instagram.android', label: 'Instagram', category: 'Social' },
  { packageName: 'com.google.android.youtube', label: 'YouTube', category: 'Video' },
  { packageName: 'com.facebook.katana', label: 'Facebook', category: 'Social' },
  { packageName: 'com.snapchat.android', label: 'Snapchat', category: 'Social' },
  { packageName: 'com.zhiliaoapp.musically', label: 'TikTok / Short Video', category: 'Video' },
  { packageName: 'com.whatsapp', label: 'WhatsApp', category: 'Social' },
  { packageName: 'com.dts.freefireth', label: 'Free Fire', category: 'Game' },
  { packageName: 'com.pubg.imobile', label: 'BGMI', category: 'Game' },
  { packageName: 'com.android.chrome', label: 'Chrome', category: 'Browser' },
];

export interface InstalledAppInfo {
  packageName: string;
  label: string;
}

export interface NativeFocusStatus {
  available: boolean;
  accessibilityEnabled: boolean;
  usageStatsEnabled: boolean;
  overlayEnabled: boolean;
  batteryOptimizationIgnored: boolean;
  isRestrictedSettingsLikely: boolean;
  focusActive: boolean;
  breakUntilMs: number | null;
  routineAllDoneToday: boolean;
  uninstallGuardEnabled: boolean;
  uninstallUnlockAtMs: number | null;
  blockedAttemptsToday: number;
  lastBlockedPackage: string;
  lastBlockedAtMs: number;
}

export interface NativeSyncConfig {
  focusActive: boolean;
  autoFocusAfterBreak: boolean;
  blockedPackages: string[];
  reelsShortsBlockEnabled: boolean;
  safeYouTubeBlockEnabled: boolean;
  uninstallGuardEnabled: boolean;
  uninstallUnlockAtMs: number | null;
  breakUntilMs: number | null;
  routineAllDoneToday: boolean;
  routineDateKey: string;
}

export type PermissionTarget =
  | 'accessibility'
  | 'usage'
  | 'overlay'
  | 'battery'
  | 'app_info';

interface NstaFocusGuardianPluginInterface {
  getStatus(): Promise<Partial<NativeFocusStatus>>;
  syncConfig(config: NativeSyncConfig): Promise<{ ok: boolean }>;
  getInstalledApps(): Promise<{ apps: InstalledAppInfo[] }>;
  openPermissionSettings(opts: { target: PermissionTarget }): Promise<{ ok: boolean }>;
  startBreak(opts: { minutes: number; autoFocusAfterBreak: boolean }): Promise<{ breakUntilMs: number }>;
  endBreakNow(): Promise<{ ok: boolean }>;
}

const NstaFocusGuardian = registerPlugin<NstaFocusGuardianPluginInterface>('NstaFocusGuardian');

export interface FocusGuardianStep2Config {
  blockedPackages: string[];
  reelsShortsBlockEnabled: boolean;
  safeYouTubeBlockEnabled: boolean;
  uninstallGuardEnabled: boolean;
  uninstallUnlockAtMs: number | null;
  autoFocusAfterBreak: boolean;
  focusModeEnabled: boolean;
}

export interface RoutineBreakRecord {
  dateKey: string;
  completedSubjectKeys: string[]; // lessonId or subjectId already granted a 10m break today
  subjectsCompletedToday: number;
  subjectsTotalToday: number;
  allRoutineDoneToday: boolean;
  breaksEarnedToday: number;
  activeBreakUntilMs: number | null;
  lastBreakSubject: string | null;
  autoRestartPending: boolean;
}

const STEP2_CFG_KEY = 'nsta_focus_step2_cfg_v1';
const BREAK_STATE_KEY = 'nsta_focus_routine_break_v1';

export function getLocalDateKey(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function scopedKey(base: string, userId?: string): string {
  return userId ? `${base}_${userId}` : base;
}

export function isNativeFocusGuardianAvailable(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const win = window as any;
    if (win?.Capacitor?.Plugins?.NstaFocusGuardian) return true;
    return Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('NstaFocusGuardian');
  } catch {
    return false;
  }
}

export const DEFAULT_STEP2_CONFIG: FocusGuardianStep2Config = {
  blockedPackages: [
    'com.instagram.android',
    'com.google.android.youtube',
    'com.facebook.katana',
    'com.dts.freefireth',
    'com.pubg.imobile',
  ],
  reelsShortsBlockEnabled: true,
  safeYouTubeBlockEnabled: true,
  uninstallGuardEnabled: false,
  uninstallUnlockAtMs: null,
  autoFocusAfterBreak: true,
  focusModeEnabled: false,
};

export function readStep2Config(userId?: string): FocusGuardianStep2Config {
  try {
    const raw = localStorage.getItem(scopedKey(STEP2_CFG_KEY, userId));
    if (!raw) return { ...DEFAULT_STEP2_CONFIG };
    const parsed = JSON.parse(raw) as Partial<FocusGuardianStep2Config>;
    return {
      ...DEFAULT_STEP2_CONFIG,
      ...parsed,
      blockedPackages: Array.isArray(parsed.blockedPackages)
        ? parsed.blockedPackages.filter((p) => typeof p === 'string' && p.length > 0)
        : DEFAULT_STEP2_CONFIG.blockedPackages,
    };
  } catch {
    return { ...DEFAULT_STEP2_CONFIG };
  }
}

export function writeStep2Config(cfg: FocusGuardianStep2Config, userId?: string): void {
  try {
    localStorage.setItem(scopedKey(STEP2_CFG_KEY, userId), JSON.stringify(cfg));
  } catch {
    // Ignore storage quota errors
  }
}

export function readRoutineBreakState(userId?: string): RoutineBreakRecord {
  const today = getLocalDateKey();
  const empty: RoutineBreakRecord = {
    dateKey: today,
    completedSubjectKeys: [],
    subjectsCompletedToday: 0,
    subjectsTotalToday: 0,
    allRoutineDoneToday: false,
    breaksEarnedToday: 0,
    activeBreakUntilMs: null,
    lastBreakSubject: null,
    autoRestartPending: false,
  };
  try {
    const raw = localStorage.getItem(scopedKey(BREAK_STATE_KEY, userId));
    if (!raw) return empty;
    const parsed = JSON.parse(raw) as Partial<RoutineBreakRecord>;
    if (parsed.dateKey !== today) return empty;
    return {
      ...empty,
      ...parsed,
      completedSubjectKeys: Array.isArray(parsed.completedSubjectKeys)
        ? parsed.completedSubjectKeys
        : [],
    };
  } catch {
    return empty;
  }
}

export function writeRoutineBreakState(state: RoutineBreakRecord, userId?: string): void {
  try {
    localStorage.setItem(scopedKey(BREAK_STATE_KEY, userId), JSON.stringify(state));
  } catch {
    // Ignore storage quota errors
  }
}

function emitGuardianUpdated(): void {
  try {
    window.dispatchEvent(new CustomEvent(FOCUS_GUARDIAN_UPDATED_EVENT));
  } catch {
    // Ignore
  }
}

export async function pushNativeFocusConfig(userId?: string): Promise<void> {
  if (!isNativeFocusGuardianAvailable()) return;
  try {
    const cfg = readStep2Config(userId);
    const brk = readRoutineBreakState(userId);
    const now = Date.now();
    const breakActive = typeof brk.activeBreakUntilMs === 'number' && brk.activeBreakUntilMs > now;
    const focusActive =
      cfg.focusModeEnabled && !brk.allRoutineDoneToday && !breakActive;
    await NstaFocusGuardian.syncConfig({
      focusActive,
      autoFocusAfterBreak: cfg.autoFocusAfterBreak,
      blockedPackages: cfg.blockedPackages,
      reelsShortsBlockEnabled: cfg.reelsShortsBlockEnabled,
      safeYouTubeBlockEnabled: cfg.safeYouTubeBlockEnabled,
      uninstallGuardEnabled: cfg.uninstallGuardEnabled,
      uninstallUnlockAtMs: cfg.uninstallUnlockAtMs,
      breakUntilMs: breakActive ? brk.activeBreakUntilMs : null,
      routineAllDoneToday: brk.allRoutineDoneToday,
      routineDateKey: brk.dateKey,
    });
  } catch {
    // Ignore bridge error on older wrappers
  }
}

export async function getNativeFocusStatus(): Promise<NativeFocusStatus> {
  const fallback: NativeFocusStatus = {
    available: false,
    accessibilityEnabled: false,
    usageStatsEnabled: false,
    overlayEnabled: false,
    batteryOptimizationIgnored: false,
    isRestrictedSettingsLikely: false,
    focusActive: false,
    breakUntilMs: null,
    routineAllDoneToday: false,
    uninstallGuardEnabled: false,
    uninstallUnlockAtMs: null,
    blockedAttemptsToday: 0,
    lastBlockedPackage: '',
    lastBlockedAtMs: 0,
  };
  if (!isNativeFocusGuardianAvailable()) return fallback;
  try {
    const res = await NstaFocusGuardian.getStatus();
    return { ...fallback, ...res, available: true };
  } catch {
    return fallback;
  }
}

export async function fetchInstalledAppsNative(): Promise<InstalledAppInfo[]> {
  if (!isNativeFocusGuardianAvailable()) return [];
  try {
    const res = await NstaFocusGuardian.getInstalledApps();
    if (!Array.isArray(res?.apps)) return [];
    return res.apps
      .filter((a) => a && typeof a.packageName === 'string' && typeof a.label === 'string')
      .sort((a, b) => a.label.localeCompare(b.label));
  } catch {
    return [];
  }
}

export async function openNativePermissionSettings(target: PermissionTarget): Promise<boolean> {
  if (!isNativeFocusGuardianAvailable()) return false;
  try {
    const res = await NstaFocusGuardian.openPermissionSettings({ target });
    return Boolean(res?.ok);
  } catch {
    return false;
  }
}

export async function endActiveBreakAndResumeFocus(userId?: string): Promise<void> {
  const brk = readRoutineBreakState(userId);
  const cfg = readStep2Config(userId);
  const updatedBrk: RoutineBreakRecord = {
    ...brk,
    activeBreakUntilMs: null,
    autoRestartPending: false,
  };
  writeRoutineBreakState(updatedBrk, userId);

  if (!brk.allRoutineDoneToday && cfg.autoFocusAfterBreak && !cfg.focusModeEnabled) {
    writeStep2Config({ ...cfg, focusModeEnabled: true }, userId);
  }

  if (isNativeFocusGuardianAvailable()) {
    try {
      await NstaFocusGuardian.endBreakNow();
    } catch {
      // Ignore
    }
  }
  await pushNativeFocusConfig(userId);
  emitGuardianUpdated();
}

export interface RoutineSyncResult {
  grantedBreakForSubject: string | null;
  allRoutineJustCompleted: boolean;
  autoRestartedFocus: boolean;
}

/**
 * Called by DailyEventPage whenever today's real routine slot completion changes.
 *
 * Exact user rules enforced here:
 * - Completing 1 full subject's daily work (readingDone && mcqDone) grants a
 *   ONE-TIME 10-minute break (no 5-MCQ break shortcut).
 * - When that 10-minute break ends, Focus Mode automatically restarts.
 * - Completing ALL of today's routine unlocks distracting apps for the rest of
 *   the day while leaving Uninstall Guard strictly ON.
 */
export function syncRoutineProgressWithFocusGuardian(params: {
  userId?: string;
  slots: Array<{ lessonId: string; subject: string; done: boolean }>;
}): RoutineSyncResult {
  const { userId, slots } = params;
  const result: RoutineSyncResult = {
    grantedBreakForSubject: null,
    allRoutineJustCompleted: false,
    autoRestartedFocus: false,
  };
  if (!Array.isArray(slots) || slots.length === 0) return result;

  const now = Date.now();
  const cfg = readStep2Config(userId);
  const brk = readRoutineBreakState(userId);
  let cfgDirty = false;

  // 1. Check if a previously earned 10-minute break has expired -> auto-restart Focus Mode!
  if (brk.activeBreakUntilMs && now >= brk.activeBreakUntilMs) {
    brk.activeBreakUntilMs = null;
    if (!brk.allRoutineDoneToday && cfg.autoFocusAfterBreak) {
      cfg.focusModeEnabled = true;
      cfgDirty = true;
      result.autoRestartedFocus = true;
    }
    brk.autoRestartPending = false;
  }

  const completedSlots = slots.filter((s) => s.done);
  const prevAllDone = brk.allRoutineDoneToday;
  const allDoneNow = completedSlots.length > 0 && completedSlots.length === slots.length;

  brk.subjectsCompletedToday = completedSlots.length;
  brk.subjectsTotalToday = slots.length;
  brk.allRoutineDoneToday = allDoneNow;

  // 2. Grant a 10-minute break for newly completed subject(s) (unless all routine already cleared)
  const newlyCompleted = completedSlots.filter(
    (s) => !brk.completedSubjectKeys.includes(s.lessonId)
  );
  if (newlyCompleted.length > 0) {
    for (const s of newlyCompleted) {
      brk.completedSubjectKeys.push(s.lessonId);
    }
    const last = newlyCompleted[newlyCompleted.length - 1];
    if (allDoneNow) {
      brk.activeBreakUntilMs = null;
      brk.lastBreakSubject = last.subject;
      if (!prevAllDone) {
        result.allRoutineJustCompleted = true;
      }
    } else {
      // Grant 10-minute break and schedule auto-restart of Focus Mode
      brk.activeBreakUntilMs = now + SUBJECT_BREAK_MS;
      brk.breaksEarnedToday += 1;
      brk.lastBreakSubject = last.subject;
      brk.autoRestartPending = true;
      result.grantedBreakForSubject = last.subject;
      if (isNativeFocusGuardianAvailable()) {
        void NstaFocusGuardian.startBreak({
          minutes: SUBJECT_BREAK_MINUTES,
          autoFocusAfterBreak: cfg.autoFocusAfterBreak,
        }).catch(() => {});
      }
    }
  } else if (allDoneNow && !prevAllDone) {
    brk.activeBreakUntilMs = null;
    result.allRoutineJustCompleted = true;
  }

  if (cfgDirty) {
    writeStep2Config(cfg, userId);
  }
  writeRoutineBreakState(brk, userId);
  void pushNativeFocusConfig(userId);
  emitGuardianUpdated();
  return result;
}
