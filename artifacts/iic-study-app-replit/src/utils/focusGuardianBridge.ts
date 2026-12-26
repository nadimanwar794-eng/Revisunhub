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

// Expanded preset list (YouTube & WhatsApp are excluded from full-app default block so
// Study-Only YouTube and WhatsApp Chats/Study Groups work while Shorts, non-study videos,
// and WhatsApp Status/Channels stay blocked automatically).
export const DEFAULT_DISTRACTING_APPS: DistractingAppPreset[] = [
  { packageName: 'com.instagram.android', label: 'Instagram', category: 'Social' },
  { packageName: 'com.instagram.lite', label: 'Instagram Lite', category: 'Social' },
  { packageName: 'com.facebook.katana', label: 'Facebook', category: 'Social' },
  { packageName: 'com.facebook.lite', label: 'Facebook Lite', category: 'Social' },
  { packageName: 'com.snapchat.android', label: 'Snapchat', category: 'Social' },
  { packageName: 'com.twitter.android', label: 'X / Twitter', category: 'Social' },
  { packageName: 'com.reddit.frontpage', label: 'Reddit', category: 'Social' },
  { packageName: 'in.mohalla.sharechat', label: 'ShareChat', category: 'Social' },
  { packageName: 'in.mohalla.video', label: 'Moj', category: 'Video' },
  { packageName: 'com.eterno.shortvideos', label: 'Josh', category: 'Video' },
  { packageName: 'com.zhiliaoapp.musically', label: 'TikTok', category: 'Video' },
  { packageName: 'com.pinterest', label: 'Pinterest', category: 'Social' },
  { packageName: 'com.netflix.mediaclient', label: 'Netflix', category: 'Video' },
  { packageName: 'in.startv.hotstar', label: 'Disney+ Hotstar', category: 'Video' },
  { packageName: 'com.jio.media.ondemand', label: 'JioCinema', category: 'Video' },
  { packageName: 'com.amazon.avod.thirdpartyclient', label: 'Prime Video', category: 'Video' },
  { packageName: 'com.mxtech.videoplayer.ad', label: 'MX Player', category: 'Video' },
  { packageName: 'com.dts.freefireth', label: 'Free Fire', category: 'Game' },
  { packageName: 'com.dts.freefiremax', label: 'Free Fire MAX', category: 'Game' },
  { packageName: 'com.pubg.imobile', label: 'BGMI', category: 'Game' },
  { packageName: 'com.tencent.ig', label: 'PUBG Mobile', category: 'Game' },
  { packageName: 'com.activision.callofduty.shooter', label: 'Call of Duty Mobile', category: 'Game' },
  { packageName: 'com.ludo.king', label: 'Ludo King', category: 'Game' },
  { packageName: 'com.roblox.client', label: 'Roblox', category: 'Game' },
  { packageName: 'com.mojang.minecraftpe', label: 'Minecraft', category: 'Game' },
  { packageName: 'com.supercell.clashofclans', label: 'Clash of Clans', category: 'Game' },
  { packageName: 'com.supercell.clashroyale', label: 'Clash Royale', category: 'Game' },
  { packageName: 'com.miniclip.carrom', label: 'Carrom Pool', category: 'Game' },
  { packageName: 'com.miniclip.eightballpool', label: '8 Ball Pool', category: 'Game' },
  { packageName: 'com.kiloo.subwaysurf', label: 'Subway Surfers', category: 'Game' },
  { packageName: 'com.imangi.templerun2', label: 'Temple Run 2', category: 'Game' },
  { packageName: 'com.kitkagames.fallbuddies', label: 'Stumble Guys', category: 'Game' },
  { packageName: 'com.dream11.fantasy.cricket.football.kabaddi', label: 'Dream11', category: 'Game' },
  { packageName: 'com.google.android.youtube', label: 'YouTube (Full Block)', category: 'Video' },
  { packageName: 'com.whatsapp', label: 'WhatsApp (Full Block)', category: 'Social' },
  { packageName: 'com.android.chrome', label: 'Chrome', category: 'Browser' },
];

export interface InstalledAppInfo {
  packageName: string;
  label: string;
  isGame?: boolean;
}

export interface NativeFocusStatus {
  available: boolean;
  accessibilityEnabled: boolean;
  usageStatsEnabled: boolean;
  overlayEnabled: boolean;
  batteryOptimizationIgnored: boolean;
  isRestrictedSettingsLikely: boolean;
  focusActive: boolean;
  autoDailyFocusEnabled: boolean;
  whatsappStatusBlockEnabled: boolean;
  browserBlockEnabled: boolean;
  blockAllGamesEnabled: boolean;
  blockNewInstallsEnabled: boolean;
  sleepLockEnabled: boolean;
  sleepStartHour: number;
  sleepEndHour: number;
  sleepLockActiveNow: boolean;
  clockTamperSuspected: boolean;
  breakUntilMs: number | null;
  routineAllDoneToday: boolean;
  uninstallGuardEnabled: boolean;
  uninstallUnlockAtMs: number | null;
  blockedAttemptsToday: number;
  lastBlockedPackage: string;
  lastBlockedAtMs: number;
}

export interface DailyUsageAppRow {
  packageName: string;
  label: string;
  minutes: number;
  isStudy: boolean;
  isGame: boolean;
}

export interface DailyUsageReport {
  available: boolean;
  usageStatsEnabled: boolean;
  studyMinutesToday: number;
  distractingMinutesToday: number;
  totalScreenMinutesToday: number;
  topApps: DailyUsageAppRow[];
}

export interface NativeSyncConfig {
  focusActive: boolean;
  autoDailyFocusEnabled: boolean;
  autoFocusAfterBreak: boolean;
  blockedPackages: string[];
  reelsShortsBlockEnabled: boolean;
  safeYouTubeBlockEnabled: boolean;
  whatsappStatusBlockEnabled: boolean;
  browserBlockEnabled: boolean;
  blockAllGamesEnabled: boolean;
  blockNewInstallsEnabled: boolean;
  sleepLockEnabled: boolean;
  sleepStartHour: number;
  sleepEndHour: number;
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
  getDailyUsageReport(): Promise<Partial<DailyUsageReport>>;
  openPermissionSettings(opts: { target: PermissionTarget }): Promise<{ ok: boolean }>;
  startBreak(opts: { minutes: number; autoFocusAfterBreak: boolean }): Promise<{ breakUntilMs: number }>;
  endBreakNow(): Promise<{ ok: boolean }>;
}

const NstaFocusGuardian = registerPlugin<NstaFocusGuardianPluginInterface>('NstaFocusGuardian');

export interface FocusGuardianStep2Config {
  blockedPackages: string[];
  reelsShortsBlockEnabled: boolean;
  safeYouTubeBlockEnabled: boolean;
  whatsappStatusBlockEnabled: boolean;
  browserBlockEnabled: boolean;
  blockAllGamesEnabled: boolean;
  blockNewInstallsEnabled: boolean;
  sleepLockEnabled: boolean;
  sleepStartHour: number;
  sleepEndHour: number;
  uninstallGuardEnabled: boolean;
  uninstallUnlockAtMs: number | null;
  autoDailyFocusEnabled: boolean;
  autoFocusAfterBreak: boolean;
  focusModeEnabled: boolean;
}

export interface RoutineBreakRecord {
  dateKey: string;
  completedSubjectKeys: string[];
  subjectsCompletedToday: number;
  subjectsTotalToday: number;
  allRoutineDoneToday: boolean;
  breaksEarnedToday: number;
  activeBreakUntilMs: number | null;
  lastBreakSubject: string | null;
  autoRestartPending: boolean;
}

const STEP2_CFG_KEY = 'nsta_focus_step2_cfg_v3';
const PREV_STEP2_CFG_KEY = 'nsta_focus_step2_cfg_v2';
const LEGACY_STEP2_CFG_KEY = 'nsta_focus_step2_cfg_v1';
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

export const DEFAULT_BLOCKED_PACKAGE_LIST: string[] = DEFAULT_DISTRACTING_APPS
  .filter(
    (app) =>
      app.packageName !== 'com.google.android.youtube' &&
      app.packageName !== 'com.whatsapp' &&
      app.packageName !== 'com.android.chrome'
  )
  .map((app) => app.packageName);

export const DEFAULT_STEP2_CONFIG: FocusGuardianStep2Config = {
  blockedPackages: DEFAULT_BLOCKED_PACKAGE_LIST,
  reelsShortsBlockEnabled: true,
  safeYouTubeBlockEnabled: true,
  whatsappStatusBlockEnabled: true,
  browserBlockEnabled: true,
  blockAllGamesEnabled: true,
  blockNewInstallsEnabled: true,
  sleepLockEnabled: true,
  sleepStartHour: 23,
  sleepEndHour: 5,
  uninstallGuardEnabled: false,
  uninstallUnlockAtMs: null,
  autoDailyFocusEnabled: true,
  autoFocusAfterBreak: true,
  focusModeEnabled: true,
};

export function readStep2Config(userId?: string): FocusGuardianStep2Config {
  try {
    const rawV3 = localStorage.getItem(scopedKey(STEP2_CFG_KEY, userId));
    if (rawV3) {
      const parsed = JSON.parse(rawV3) as Partial<FocusGuardianStep2Config>;
      return {
        ...DEFAULT_STEP2_CONFIG,
        ...parsed,
        blockedPackages: Array.isArray(parsed.blockedPackages)
          ? parsed.blockedPackages.filter((p) => typeof p === 'string' && p.length > 0)
          : DEFAULT_STEP2_CONFIG.blockedPackages,
      };
    }

    const rawPrev =
      localStorage.getItem(scopedKey(PREV_STEP2_CFG_KEY, userId)) ||
      localStorage.getItem(scopedKey(LEGACY_STEP2_CFG_KEY, userId));
    if (rawPrev) {
      const old = JSON.parse(rawPrev) as Partial<FocusGuardianStep2Config>;
      const merged = new Set<string>(DEFAULT_BLOCKED_PACKAGE_LIST);
      if (Array.isArray(old.blockedPackages)) {
        for (const p of old.blockedPackages) {
          if (
            typeof p === 'string' &&
            p.length > 0 &&
            p !== 'com.google.android.youtube' &&
            p !== 'com.whatsapp'
          ) {
            merged.add(p);
          }
        }
      }
      const upgraded: FocusGuardianStep2Config = {
        ...DEFAULT_STEP2_CONFIG,
        ...old,
        blockedPackages: Array.from(merged),
        browserBlockEnabled: true,
        sleepLockEnabled: true,
        sleepStartHour: typeof old.sleepStartHour === 'number' ? old.sleepStartHour : 23,
        sleepEndHour: typeof old.sleepEndHour === 'number' ? old.sleepEndHour : 5,
      };
      writeStep2Config(upgraded, userId);
      return upgraded;
    }

    return { ...DEFAULT_STEP2_CONFIG };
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
    const shouldFocus = cfg.autoDailyFocusEnabled || cfg.focusModeEnabled;
    const focusActive = shouldFocus && !brk.allRoutineDoneToday && !breakActive;
    await NstaFocusGuardian.syncConfig({
      focusActive,
      autoDailyFocusEnabled: cfg.autoDailyFocusEnabled,
      autoFocusAfterBreak: cfg.autoFocusAfterBreak,
      blockedPackages: cfg.blockedPackages,
      reelsShortsBlockEnabled: cfg.reelsShortsBlockEnabled,
      safeYouTubeBlockEnabled: cfg.safeYouTubeBlockEnabled,
      whatsappStatusBlockEnabled: cfg.whatsappStatusBlockEnabled,
      browserBlockEnabled: cfg.browserBlockEnabled,
      blockAllGamesEnabled: cfg.blockAllGamesEnabled,
      blockNewInstallsEnabled: cfg.blockNewInstallsEnabled,
      sleepLockEnabled: cfg.sleepLockEnabled,
      sleepStartHour: cfg.sleepStartHour,
      sleepEndHour: cfg.sleepEndHour,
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
    focusActive: true,
    autoDailyFocusEnabled: true,
    whatsappStatusBlockEnabled: true,
    browserBlockEnabled: true,
    blockAllGamesEnabled: true,
    blockNewInstallsEnabled: true,
    sleepLockEnabled: true,
    sleepStartHour: 23,
    sleepEndHour: 5,
    sleepLockActiveNow: false,
    clockTamperSuspected: false,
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

export async function getDailyUsageReport(): Promise<DailyUsageReport> {
  const fallback: DailyUsageReport = {
    available: false,
    usageStatsEnabled: false,
    studyMinutesToday: 0,
    distractingMinutesToday: 0,
    totalScreenMinutesToday: 0,
    topApps: [],
  };
  if (!isNativeFocusGuardianAvailable()) return fallback;
  try {
    const res = await NstaFocusGuardian.getDailyUsageReport();
    return {
      ...fallback,
      ...res,
      available: true,
      topApps: Array.isArray(res?.topApps) ? res.topApps : [],
    };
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
 * - Focus Mode stays AUTO-ON every day until Today's Routine completes.
 * - Completing 1 full subject's daily work (readingDone && mcqDone) grants a
 *   ONE-TIME 10-minute break (no 5-MCQ shortcut).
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
