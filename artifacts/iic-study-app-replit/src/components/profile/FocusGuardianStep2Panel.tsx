import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Tv,
  Film,
  Coffee,
  Lock,
  Check,
  X,
  Search,
  ExternalLink,
  BatteryCharging,
  Eye,
  Layers,
  RefreshCw,
  Gamepad2,
  MessageSquareOff,
  Download,
  Globe,
  Moon,
  BarChart3,
  AlertTriangle,
} from 'lucide-react';
import {
  DEFAULT_DISTRACTING_APPS,
  FOCUS_GUARDIAN_UPDATED_EVENT,
  UNINSTALL_COOLDOWN_MS,
  endActiveBreakAndResumeFocus,
  fetchInstalledAppsNative,
  getDailyUsageReport,
  getNativeFocusStatus,
  isNativeFocusGuardianAvailable,
  openNativePermissionSettings,
  pushNativeFocusConfig,
  readRoutineBreakState,
  readStep2Config,
  writeStep2Config,
  type DailyUsageReport,
  type FocusGuardianStep2Config,
  type InstalledAppInfo,
  type NativeFocusStatus,
  type PermissionTarget,
  type RoutineBreakRecord,
} from '../../utils/focusGuardianBridge';

interface FocusGuardianStep2PanelProps {
  userId?: string;
  isLight: boolean;
  isAdmin?: boolean;
  onToast?: (message: string, type?: 'SUCCESS' | 'ERROR' | 'INFO') => void;
  strictLockActive?: boolean;
  strictRemainingMs?: number;
  hasParentPin?: boolean;
  onRequireParentPin?: () => void;
}

function formatMMSS(totalSec: number): string {
  const s = Math.max(0, Math.floor(totalSec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

function formatCooldown(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  return `${h}h ${String(m).padStart(2, '0')}m ${String(s).padStart(2, '0')}s`;
}

function formatHour12(h24: number): string {
  const h = ((h24 % 24) + 24) % 24;
  const suffix = h >= 12 ? 'PM' : 'AM';
  const disp = h % 12 || 12;
  return `${disp} ${suffix}`;
}

function formatMins(mins: number): string {
  if (mins < 60) return `${mins}m`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m > 0 ? `${h}h ${m}m` : `${h}h`;
}

const HOUR_OPTIONS = Array.from({ length: 24 }, (_, i) => i);

export const FocusGuardianStep2Panel: React.FC<FocusGuardianStep2PanelProps> = ({
  userId,
  isLight,
  isAdmin = false,
  onToast,
  strictLockActive = false,
  strictRemainingMs = 0,
  hasParentPin = false,
  onRequireParentPin,
}) => {
  const [cfg, setCfg] = useState<FocusGuardianStep2Config>(() => readStep2Config(userId));
  const [brk, setBrk] = useState<RoutineBreakRecord>(() => readRoutineBreakState(userId));
  const [nativeStatus, setNativeStatus] = useState<NativeFocusStatus | null>(null);
  const [usageReport, setUsageReport] = useState<DailyUsageReport | null>(null);
  const [usageLoading, setUsageLoading] = useState(false);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [showAppPicker, setShowAppPicker] = useState(false);
  const [installedApps, setInstalledApps] = useState<InstalledAppInfo[]>([]);
  const [appsLoading, setAppsLoading] = useState(false);
  const [appQuery, setAppQuery] = useState('');
  const [uninstallConfirmStep, setUninstallConfirmStep] = useState<0 | 1 | 2>(0);

  const hasNative = useMemo(() => isNativeFocusGuardianAvailable(), []);

  const mutedTxt = isLight ? 'text-slate-500' : 'text-slate-400';
  const cardCls = isLight
    ? 'bg-white border-slate-200 text-slate-900'
    : 'bg-slate-900 border-slate-800 text-slate-100';
  const toggleOffTrack = isLight ? 'bg-slate-300' : 'bg-slate-700';

  const refreshNativeStatus = useCallback(async () => {
    if (!hasNative) return;
    setUsageLoading(true);
    try {
      const [st, rep] = await Promise.all([getNativeFocusStatus(), getDailyUsageReport()]);
      setNativeStatus(st);
      setUsageReport(rep);
    } finally {
      setUsageLoading(false);
    }
  }, [hasNative]);

  useEffect(() => {
    setCfg(readStep2Config(userId));
    setBrk(readRoutineBreakState(userId));
    void refreshNativeStatus();
  }, [userId, refreshNativeStatus]);

  useEffect(() => {
    const handler = () => {
      setCfg(readStep2Config(userId));
      setBrk(readRoutineBreakState(userId));
      void refreshNativeStatus();
    };
    window.addEventListener(FOCUS_GUARDIAN_UPDATED_EVENT, handler);
    return () => window.removeEventListener(FOCUS_GUARDIAN_UPDATED_EVENT, handler);
  }, [userId, refreshNativeStatus]);

  // 1-second ticker for 10-min earned break countdown + auto-restart Focus Mode + 24h uninstall cooldown
  useEffect(() => {
    const id = window.setInterval(() => {
      const now = Date.now();
      setNowMs(now);

      const curBrk = readRoutineBreakState(userId);
      if (curBrk.activeBreakUntilMs && now >= curBrk.activeBreakUntilMs) {
        const curCfg = readStep2Config(userId);
        const nextBrk: RoutineBreakRecord = {
          ...curBrk,
          activeBreakUntilMs: null,
          autoRestartPending: false,
        };
        if (!curBrk.allRoutineDoneToday && curCfg.autoFocusAfterBreak && !curCfg.focusModeEnabled) {
          const nextCfg = { ...curCfg, focusModeEnabled: true };
          writeStep2Config(nextCfg, userId);
          setCfg(nextCfg);
        }
        try {
          localStorage.setItem(
            userId ? `nsta_focus_routine_break_v1_${userId}` : 'nsta_focus_routine_break_v1',
            JSON.stringify(nextBrk)
          );
        } catch {}
        setBrk(nextBrk);
        void pushNativeFocusConfig(userId);
        onToast?.('10 min break khatam — Focus Mode auto-start ho gaya!', 'INFO');
      }
    }, 1000);
    return () => window.clearInterval(id);
  }, [userId, onToast]);

  const updateCfg = useCallback(
    (patch: Partial<FocusGuardianStep2Config>, toastMsg?: string) => {
      setCfg((prev) => {
        const next = { ...prev, ...patch };
        writeStep2Config(next, userId);
        void pushNativeFocusConfig(userId);
        return next;
      });
      if (toastMsg) onToast?.(toastMsg, 'SUCCESS');
    },
    [userId, onToast]
  );

  const openAppPicker = async () => {
    setShowAppPicker(true);
    if (hasNative && installedApps.length === 0) {
      setAppsLoading(true);
      try {
        const list = await fetchInstalledAppsNative();
        setInstalledApps(list);
      } finally {
        setAppsLoading(false);
      }
    }
  };

  const togglePackage = (pkg: string) => {
    const exists = cfg.blockedPackages.includes(pkg);
    const nextList = exists
      ? cfg.blockedPackages.filter((p) => p !== pkg)
      : [...cfg.blockedPackages, pkg];
    updateCfg({ blockedPackages: nextList });
  };

  const handleOpenPermission = async (target: PermissionTarget, label: string) => {
    const ok = await openNativePermissionSettings(target);
    if (!ok) {
      onToast?.(`Direct APK mein ${label} settings khulega.`, 'INFO');
    } else {
      window.setTimeout(() => void refreshNativeStatus(), 1500);
    }
  };

  const uninstallRemainingMs =
    cfg.uninstallGuardEnabled && cfg.uninstallUnlockAtMs
      ? Math.max(0, cfg.uninstallUnlockAtMs - nowMs)
      : 0;
  const isUninstallLocked = cfg.uninstallGuardEnabled && uninstallRemainingMs > 0;

  const breakRemainingSec =
    brk.activeBreakUntilMs && brk.activeBreakUntilMs > nowMs
      ? Math.ceil((brk.activeBreakUntilMs - nowMs) / 1000)
      : 0;

  const effectiveUninstallGuardOn =
    cfg.uninstallGuardEnabled || Boolean(nativeStatus?.uninstallGuardEnabled);

  const handleAdminSetUninstallGuard = async (enabled: boolean) => {
    const nextUnlockAt = enabled ? Date.now() + UNINSTALL_COOLDOWN_MS : null;
    const next: FocusGuardianStep2Config = {
      ...cfg,
      uninstallGuardEnabled: enabled,
      uninstallUnlockAtMs: nextUnlockAt,
    };
    setCfg(next);
    writeStep2Config(next, userId);
    setUninstallConfirmStep(0);
    await pushNativeFocusConfig(userId);
    if (hasNative) {
      await refreshNativeStatus();
    }
    onToast?.(
      enabled
        ? 'Admin: Uninstall Guard ON kar diya gaya.'
        : 'Admin: Uninstall Guard OFF ho gaya — ab aap APK delete/update kar sakte hain.',
      'SUCCESS'
    );
  };

  const handleToggleUninstallGuard = () => {
    if (isAdmin) {
      void handleAdminSetUninstallGuard(!effectiveUninstallGuardOn);
      return;
    }
    if (!cfg.uninstallGuardEnabled) {
      if (hasNative && !nativeStatus?.accessibilityEnabled) {
        onToast?.('Pehle niche Accessibility Service Allow karein tabhi Uninstall Guard real block karega.', 'INFO');
      }
      setUninstallConfirmStep(1);
      return;
    }
    if (isUninstallLocked) {
      onToast?.(`Uninstall Guard locked hai (${formatCooldown(uninstallRemainingMs)} baki).`, 'INFO');
      return;
    }
    if (hasParentPin && onRequireParentPin) {
      onToast?.('Parent PIN verify karke Uninstall Guard off karein.', 'INFO');
      onRequireParentPin();
      return;
    }
    updateCfg(
      { uninstallGuardEnabled: false, uninstallUnlockAtMs: null },
      'Uninstall Guard off ho gaya.'
    );
  };

  const handleActivateUninstallGuard = () => {
    const unlockAt = Date.now() + UNINSTALL_COOLDOWN_MS;
    updateCfg(
      { uninstallGuardEnabled: true, uninstallUnlockAtMs: unlockAt },
      'Uninstall Guard ON — 24 hour cooldown active.'
    );
    setUninstallConfirmStep(0);
  };

  const handleEndBreakEarly = async () => {
    await endActiveBreakAndResumeFocus(userId);
    setBrk(readRoutineBreakState(userId));
    setCfg(readStep2Config(userId));
    onToast?.('Focus Mode wapas start ho gaya!', 'SUCCESS');
  };

  const availableAppsList = useMemo(() => {
    const map = new Map<string, { packageName: string; label: string; category?: string }>();
    for (const p of DEFAULT_DISTRACTING_APPS) {
      map.set(p.packageName, p);
    }
    for (const app of installedApps) {
      if (!map.has(app.packageName)) {
        map.set(app.packageName, {
          packageName: app.packageName,
          label: app.label,
          category: app.isGame ? 'Game (Auto-blocked)' : undefined,
        });
      }
    }
    const list = Array.from(map.values());
    const q = appQuery.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (a) =>
        a.label.toLowerCase().includes(q) || a.packageName.toLowerCase().includes(q)
    );
  }, [installedApps, appQuery]);

  const blockedAttempts = nativeStatus?.blockedAttemptsToday ?? 0;

  const permRows: Array<{
    key: PermissionTarget;
    label: string;
    desc: string;
    ok: boolean;
    icon: React.ReactNode;
  }> = [
    {
      key: 'accessibility',
      label: 'Accessibility Service',
      desc: 'Apps, Reels/Shorts & Uninstall Guard detect karne ke liye',
      ok: Boolean(nativeStatus?.accessibilityEnabled),
      icon: <Eye size={15} />,
    },
    {
      key: 'usage',
      label: 'Usage Access',
      desc: 'App usage tracking & daily report card ke liye',
      ok: Boolean(nativeStatus?.usageStatsEnabled),
      icon: <Smartphone size={15} />,
    },
    {
      key: 'overlay',
      label: 'Draw Over Other Apps',
      desc: 'Blocked app khulte hi Focus screen dikhane ke liye',
      ok: Boolean(nativeStatus?.overlayEnabled),
      icon: <Layers size={15} />,
    },
    {
      key: 'battery',
      label: 'Ignore Battery Optimization',
      desc: 'Samsung / Realme / Infinix mein background blocker band na ho',
      ok: Boolean(nativeStatus?.batteryOptimizationIgnored),
      icon: <BatteryCharging size={15} />,
    },
  ];

  return (
    <div className="divide-y divide-inherit">
      {/* Live 10-min earned break banner */}
      {breakRemainingSec > 0 && (
        <div
          className={`px-4 py-3 flex items-center justify-between gap-3 ${
            isLight ? 'bg-emerald-50' : 'bg-emerald-500/10'
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <Coffee size={17} className={isLight ? 'text-emerald-700 shrink-0' : 'text-emerald-300 shrink-0'} />
            <div className="min-w-0">
              <p className={`text-xs font-semibold truncate ${isLight ? 'text-emerald-900' : 'text-emerald-200'}`}>
                10-Min Break Active · {formatMMSS(breakRemainingSec)}
              </p>
              <p className={`text-[11px] truncate ${isLight ? 'text-emerald-700' : 'text-emerald-300/80'}`}>
                {brk.lastBreakSubject ? `${brk.lastBreakSubject} done · ` : ''}
                Khatam hote hi Focus Mode auto-start hoga
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleEndBreakEarly}
            className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-medium shrink-0 cursor-pointer"
          >
            Focus Now
          </button>
        </div>
      )}

      {/* Study-to-Unlock Rule Status */}
      <div className="px-4 py-3 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <ShieldCheck size={16} className={brk.allRoutineDoneToday ? 'text-emerald-500' : 'text-indigo-500'} />
            <p className="text-xs font-semibold truncate">
              {brk.allRoutineDoneToday
                ? "Today's Routine Cleared — Apps Unlocked"
                : 'Study-to-Unlock (1 Subject = 10 Min Break)'}
            </p>
          </div>
          <span
            className={`text-[10px] font-medium px-2 py-0.5 rounded-md border shrink-0 tabular-nums ${
              brk.allRoutineDoneToday
                ? isLight
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                  : 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                : isLight
                ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
                : 'bg-indigo-500/15 text-indigo-300 border-indigo-500/30'
            }`}
          >
            {brk.subjectsTotalToday > 0
              ? `${brk.subjectsCompletedToday}/${brk.subjectsTotalToday} done`
              : 'Routine ready'}
          </span>
        </div>
        <p className={`text-[11px] leading-snug ${mutedTxt}`}>
          {brk.allRoutineDoneToday
            ? 'Aaj ke sab subject complete ho gaye. Distracting apps unlocked hain, lekin Uninstall Guard ON rahega.'
            : 'Ek subject ka daily work (Notes + MCQ) complete karo → 10 min break milega, phir Focus Mode automatically restart hoga.'}
        </p>

        {/* Daily Focus Report mini-strip */}
        <div className="grid grid-cols-3 gap-2 pt-1">
          <div className={`rounded-xl border px-2.5 py-2 text-center ${isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-950/60 border-slate-800'}`}>
            <p className="text-sm font-semibold tabular-nums">{brk.subjectsCompletedToday}</p>
            <p className={`text-[10px] ${mutedTxt}`}>Subjects</p>
          </div>
          <div className={`rounded-xl border px-2.5 py-2 text-center ${isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-950/60 border-slate-800'}`}>
            <p className="text-sm font-semibold tabular-nums">{brk.breaksEarnedToday}</p>
            <p className={`text-[10px] ${mutedTxt}`}>10m Breaks</p>
          </div>
          <div className={`rounded-xl border px-2.5 py-2 text-center ${isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-950/60 border-slate-800'}`}>
            <p className="text-sm font-semibold tabular-nums">{blockedAttempts}</p>
            <p className={`text-[10px] ${mutedTxt}`}>Blocked</p>
          </div>
        </div>
      </div>

      {/* Auto Daily Focus (ON by default — auto-unlocks after Today's Routine) */}
      <div className="px-4 py-3 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <ShieldCheck size={17} className={cfg.autoDailyFocusEnabled ? 'text-emerald-500' : mutedTxt} />
          <div className="min-w-0">
            <p className="text-sm font-medium truncate">Auto Daily Focus Mode</p>
            <p className={`text-xs truncate ${mutedTxt}`}>
              Har subah auto-ON · Aaj ka task complete hote hi auto-unlock
            </p>
          </div>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={cfg.autoDailyFocusEnabled}
          onClick={() => {
            if (cfg.autoDailyFocusEnabled && strictLockActive) {
              onToast?.(`12h Strict Lock active (${formatCooldown(strictRemainingMs)} baki).`, 'INFO');
              return;
            }
            const nextVal = !cfg.autoDailyFocusEnabled;
            updateCfg(
              { autoDailyFocusEnabled: nextVal, focusModeEnabled: nextVal ? true : cfg.focusModeEnabled },
              nextVal ? 'Auto Daily Focus ON — task ke baad auto-unlock.' : 'Auto Daily Focus OFF.'
            );
          }}
          className={`relative w-11 h-6 rounded-full transition-colors shrink-0 cursor-pointer ${
            cfg.autoDailyFocusEnabled ? 'bg-indigo-600' : toggleOffTrack
          }`}
        >
          <span
            className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform ${
              cfg.autoDailyFocusEnabled ? 'translate-x-5' : 'translate-x-0'
            }`}
          />
        </button>
      </div>

      {/* App Blocker Toggle + Picker */}
      <div className="px-4 py-3 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <Smartphone size={17} className={mutedTxt} />
          <div className="min-w-0">
            <p className="text-sm font-medium truncate">Distracting App Blocker</p>
            <p className={`text-xs truncate ${mutedTxt}`}>
              {cfg.blockedPackages.length} apps selected · Auto-starts after break
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={openAppPicker}
            className={`px-2.5 py-1 rounded-lg border text-[11px] font-medium cursor-pointer ${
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
            aria-checked={cfg.focusModeEnabled || cfg.autoDailyFocusEnabled}
            onClick={() => {
              const activeNow = cfg.focusModeEnabled || cfg.autoDailyFocusEnabled;
              if (activeNow && strictLockActive) {
                onToast?.(`12h Strict Lock active (${formatCooldown(strictRemainingMs)} baki) — Blocker band nahi kar sakte.`, 'INFO');
                return;
              }
              const nextOn = !activeNow;
              if (nextOn && hasNative && (!nativeStatus?.accessibilityEnabled || !nativeStatus?.overlayEnabled)) {
                onToast?.('Full blocking ke liye niche Accessibility aur Draw Over Other Apps Allow karein.', 'INFO');
              }
              updateCfg(
                { focusModeEnabled: nextOn, autoDailyFocusEnabled: nextOn },
                nextOn ? 'App Blocker Focus Mode ON.' : 'App Blocker Focus Mode OFF.'
              );
            }}
            className={`relative w-11 h-6 rounded-full transition-colors shrink-0 cursor-pointer ${
              cfg.focusModeEnabled || cfg.autoDailyFocusEnabled ? 'bg-indigo-600' : toggleOffTrack
            }`}
          >
            <span
              className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform ${
                cfg.focusModeEnabled || cfg.autoDailyFocusEnabled ? 'translate-x-5' : 'translate-x-0'
              }`}
            />
          </button>
        </div>
      </div>

      {/* Auto-Block ALL Games */}
      <div className="px-4 py-3 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <Gamepad2 size={17} className={cfg.blockAllGamesEnabled ? 'text-amber-500' : mutedTxt} />
          <div className="min-w-0">
            <p className="text-sm font-medium truncate">Auto-Block All Games</p>
            <p className={`text-xs truncate ${mutedTxt}`}>
              Har game automatic block (chahe list mein na ho)
            </p>
          </div>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={cfg.blockAllGamesEnabled}
          onClick={() => {
            if (cfg.blockAllGamesEnabled && strictLockActive) {
              onToast?.(`12h Strict Lock active (${formatCooldown(strictRemainingMs)} baki).`, 'INFO');
              return;
            }
            updateCfg({ blockAllGamesEnabled: !cfg.blockAllGamesEnabled });
          }}
          className={`relative w-11 h-6 rounded-full transition-colors shrink-0 cursor-pointer ${
            cfg.blockAllGamesEnabled ? 'bg-indigo-600' : toggleOffTrack
          }`}
        >
          <span
            className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform ${
              cfg.blockAllGamesEnabled ? 'translate-x-5' : 'translate-x-0'
            }`}
          />
        </button>
      </div>

      {/* Block New App / Game Downloads */}
      <div className="px-4 py-3 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <Download size={17} className={cfg.blockNewInstallsEnabled ? 'text-rose-500' : mutedTxt} />
          <div className="min-w-0">
            <p className="text-sm font-medium truncate">Block New Game Downloads</p>
            <p className={`text-xs truncate ${mutedTxt}`}>
              Play Store installs aur naye apps auto-block rahenge
            </p>
          </div>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={cfg.blockNewInstallsEnabled}
          onClick={() => {
            if (cfg.blockNewInstallsEnabled && strictLockActive) {
              onToast?.(`12h Strict Lock active (${formatCooldown(strictRemainingMs)} baki).`, 'INFO');
              return;
            }
            updateCfg({ blockNewInstallsEnabled: !cfg.blockNewInstallsEnabled });
          }}
          className={`relative w-11 h-6 rounded-full transition-colors shrink-0 cursor-pointer ${
            cfg.blockNewInstallsEnabled ? 'bg-indigo-600' : toggleOffTrack
          }`}
        >
          <span
            className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform ${
              cfg.blockNewInstallsEnabled ? 'translate-x-5' : 'translate-x-0'
            }`}
          />
        </button>
      </div>

      {/* Reels & Shorts Blocker */}
      <div className="px-4 py-3 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <Film size={17} className={mutedTxt} />
          <div className="min-w-0">
            <p className="text-sm font-medium truncate">Reels &amp; Shorts Blocker</p>
            <p className={`text-xs truncate ${mutedTxt}`}>
              Instagram Reels, YouTube Shorts &amp; FB Reels auto-exit
            </p>
          </div>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={cfg.reelsShortsBlockEnabled}
          onClick={() => {
            if (cfg.reelsShortsBlockEnabled && strictLockActive) {
              onToast?.(`12h Strict Lock active (${formatCooldown(strictRemainingMs)} baki).`, 'INFO');
              return;
            }
            updateCfg({ reelsShortsBlockEnabled: !cfg.reelsShortsBlockEnabled });
          }}
          className={`relative w-11 h-6 rounded-full transition-colors shrink-0 cursor-pointer ${
            cfg.reelsShortsBlockEnabled ? 'bg-indigo-600' : toggleOffTrack
          }`}
        >
          <span
            className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform ${
              cfg.reelsShortsBlockEnabled ? 'translate-x-5' : 'translate-x-0'
            }`}
          />
        </button>
      </div>

      {/* WhatsApp Status / Updates / Channels Blocker */}
      <div className="px-4 py-3 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <MessageSquareOff size={17} className={cfg.whatsappStatusBlockEnabled ? 'text-emerald-500' : mutedTxt} />
          <div className="min-w-0">
            <p className="text-sm font-medium truncate">WhatsApp Status Blocker</p>
            <p className={`text-xs truncate ${mutedTxt}`}>
              Chats &amp; study groups khule · Status/Channels blocked
            </p>
          </div>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={cfg.whatsappStatusBlockEnabled}
          onClick={() => {
            if (cfg.whatsappStatusBlockEnabled && strictLockActive) {
              onToast?.(`12h Strict Lock active (${formatCooldown(strictRemainingMs)} baki).`, 'INFO');
              return;
            }
            updateCfg({ whatsappStatusBlockEnabled: !cfg.whatsappStatusBlockEnabled });
          }}
          className={`relative w-11 h-6 rounded-full transition-colors shrink-0 cursor-pointer ${
            cfg.whatsappStatusBlockEnabled ? 'bg-indigo-600' : toggleOffTrack
          }`}
        >
          <span
            className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform ${
              cfg.whatsappStatusBlockEnabled ? 'translate-x-5' : 'translate-x-0'
            }`}
          />
        </button>
      </div>

      {/* Strict Study-Only YouTube Allowlist */}
      <div className="px-4 py-3 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <Tv size={17} className={mutedTxt} />
          <div className="min-w-0">
            <p className="text-sm font-medium truncate">Study-Only YouTube (Strict)</p>
            <p className={`text-xs truncate ${mutedTxt}`}>
              Sirf study/lecture videos allowed · Baaki sab blocked
            </p>
          </div>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={cfg.safeYouTubeBlockEnabled}
          onClick={() => {
            if (cfg.safeYouTubeBlockEnabled && strictLockActive) {
              onToast?.(`12h Strict Lock active (${formatCooldown(strictRemainingMs)} baki).`, 'INFO');
              return;
            }
            updateCfg({ safeYouTubeBlockEnabled: !cfg.safeYouTubeBlockEnabled });
          }}
          className={`relative w-11 h-6 rounded-full transition-colors shrink-0 cursor-pointer ${
            cfg.safeYouTubeBlockEnabled ? 'bg-indigo-600' : toggleOffTrack
          }`}
        >
          <span
            className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform ${
              cfg.safeYouTubeBlockEnabled ? 'translate-x-5' : 'translate-x-0'
            }`}
          />
        </button>
      </div>

      {/* Clock-Tamper Native Alert */}
      {nativeStatus?.clockTamperSuspected && (
        <div
          className={`px-4 py-2.5 flex items-center gap-2 text-xs ${
            isLight ? 'bg-rose-50 text-rose-700' : 'bg-rose-500/10 text-rose-300'
          }`}
        >
          <AlertTriangle size={14} className="shrink-0" />
          <span>Phone clock change detect hua — break timers monotonic protection se safe hain.</span>
        </div>
      )}

      {/* Browser Bypass Blocker */}
      <div className="px-4 py-3 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <Globe size={17} className={cfg.browserBlockEnabled ? 'text-indigo-500' : mutedTxt} />
          <div className="min-w-0">
            <p className="text-sm font-medium truncate">Browser Bypass Blocker</p>
            <p className={`text-xs truncate ${mutedTxt}`}>
              Chrome/Brave mein Reels, Shorts &amp; game sites blocked
            </p>
          </div>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={cfg.browserBlockEnabled}
          onClick={() => {
            if (cfg.browserBlockEnabled && strictLockActive) {
              onToast?.(`12h Strict Lock active (${formatCooldown(strictRemainingMs)} baki).`, 'INFO');
              return;
            }
            updateCfg({ browserBlockEnabled: !cfg.browserBlockEnabled });
          }}
          className={`relative w-11 h-6 rounded-full transition-colors shrink-0 cursor-pointer ${
            cfg.browserBlockEnabled ? 'bg-indigo-600' : toggleOffTrack
          }`}
        >
          <span
            className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform ${
              cfg.browserBlockEnabled ? 'translate-x-5' : 'translate-x-0'
            }`}
          />
        </button>
      </div>

      {/* Sleep / Night Lock */}
      <div className="px-4 py-3 space-y-2.5">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <Moon size={17} className={cfg.sleepLockEnabled ? 'text-indigo-400' : mutedTxt} />
            <div className="min-w-0">
              <p className="text-sm font-medium truncate">
                Sleep / Night Lock
                {nativeStatus?.sleepLockActiveNow ? ' · Active' : ''}
              </p>
              <p className={`text-xs truncate ${mutedTxt}`}>
                {formatHour12(cfg.sleepStartHour)} – {formatHour12(cfg.sleepEndHour)} · Calls, Alarms &amp; NSTA khule
              </p>
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={cfg.sleepLockEnabled}
            onClick={() => {
              if (cfg.sleepLockEnabled && strictLockActive) {
                onToast?.(`12h Strict Lock active (${formatCooldown(strictRemainingMs)} baki).`, 'INFO');
                return;
              }
              updateCfg({ sleepLockEnabled: !cfg.sleepLockEnabled });
            }}
            className={`relative w-11 h-6 rounded-full transition-colors shrink-0 cursor-pointer ${
              cfg.sleepLockEnabled ? 'bg-indigo-600' : toggleOffTrack
            }`}
          >
            <span
              className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform ${
                cfg.sleepLockEnabled ? 'translate-x-5' : 'translate-x-0'
              }`}
            />
          </button>
        </div>
        {cfg.sleepLockEnabled && (
          <div className="grid grid-cols-2 gap-2 pl-7">
            <label className="space-y-1">
              <span className={`text-[10px] font-medium block ${mutedTxt}`}>Lock Start</span>
              <select
                value={cfg.sleepStartHour}
                onChange={(e) => updateCfg({ sleepStartHour: Number(e.target.value) })}
                className={`w-full px-2.5 py-1.5 rounded-lg border text-xs outline-none focus:border-indigo-500 ${
                  isLight
                    ? 'bg-slate-50 border-slate-200 text-slate-900'
                    : 'bg-slate-950 border-slate-700 text-white'
                }`}
              >
                {HOUR_OPTIONS.map((h) => (
                  <option key={h} value={h}>
                    {formatHour12(h)}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1">
              <span className={`text-[10px] font-medium block ${mutedTxt}`}>Unlock Time</span>
              <select
                value={cfg.sleepEndHour}
                onChange={(e) => updateCfg({ sleepEndHour: Number(e.target.value) })}
                className={`w-full px-2.5 py-1.5 rounded-lg border text-xs outline-none focus:border-indigo-500 ${
                  isLight
                    ? 'bg-slate-50 border-slate-200 text-slate-900'
                    : 'bg-slate-950 border-slate-700 text-white'
                }`}
              >
                {HOUR_OPTIONS.map((h) => (
                  <option key={h} value={h}>
                    {formatHour12(h)}
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}
      </div>

      {/* 24h Uninstall Guard */}
      <div className="px-4 py-3 space-y-2.5">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <ShieldAlert size={17} className={effectiveUninstallGuardOn ? 'text-amber-500' : mutedTxt} />
            <div className="min-w-0">
              <p className="text-sm font-medium truncate">Uninstall Guard (24h Cooldown)</p>
              <p className={`text-xs truncate ${mutedTxt}`}>
                {isUninstallLocked
                  ? `Locked for ${formatCooldown(uninstallRemainingMs)}`
                  : 'Blocks Uninstall, Force Stop & Clear Data (Cache allowed)'}
              </p>
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={effectiveUninstallGuardOn}
            onClick={handleToggleUninstallGuard}
            className={`relative w-11 h-6 rounded-full transition-colors shrink-0 cursor-pointer ${
              effectiveUninstallGuardOn
                ? isUninstallLocked
                  ? 'bg-amber-600'
                  : 'bg-indigo-600'
                : toggleOffTrack
            }`}
          >
            <span
              className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform ${
                effectiveUninstallGuardOn ? 'translate-x-5' : 'translate-x-0'
              }`}
            />
          </button>
        </div>

        {isAdmin && (
          <div
            className={`rounded-xl border px-3 py-2 flex items-center justify-between gap-2 ${
              isLight
                ? 'bg-amber-50 border-amber-200 text-amber-900'
                : 'bg-amber-500/10 border-amber-500/30 text-amber-100'
            }`}
          >
            <div className="min-w-0">
              <p className="text-[11px] font-semibold">Admin Guard Override</p>
              <p className={`text-[10px] ${isLight ? 'text-amber-700' : 'text-amber-200/80'}`}>
                {effectiveUninstallGuardOn
                  ? 'Uninstall Guard abhi ON hai (24h bypass available)'
                  : 'Uninstall Guard OFF hai — APK update/delete kar sakte hain'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => void handleAdminSetUninstallGuard(!effectiveUninstallGuardOn)}
              className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold shrink-0 cursor-pointer ${
                effectiveUninstallGuardOn
                  ? 'bg-rose-600 hover:bg-rose-700 text-white'
                  : 'bg-emerald-600 hover:bg-emerald-700 text-white'
              }`}
            >
              {effectiveUninstallGuardOn ? 'Guard OFF Now' : 'Guard ON'}
            </button>
          </div>
        )}
      </div>

      {/* Real Daily Screen-Time Report Card */}
      <div className="px-4 py-3 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <BarChart3 size={16} className="text-indigo-500 shrink-0" />
            <p className="text-xs font-semibold truncate">Aaj Ka Screen-Time Report</p>
          </div>
          {hasNative && (
            <button
              type="button"
              onClick={() => void refreshNativeStatus()}
              disabled={usageLoading}
              className={`inline-flex items-center gap-1 text-[11px] font-medium cursor-pointer ${mutedTxt}`}
            >
              <RefreshCw size={12} className={usageLoading ? 'animate-spin' : ''} />
              <span>Refresh</span>
            </button>
          )}
        </div>

        {!hasNative ? (
          <p className={`text-[11px] ${mutedTxt}`}>
            Direct APK mein Usage Access ON karne ke baad yahan NSTA Study vs Games/Social ka real daily time dikhega.
          </p>
        ) : !usageReport?.usageStatsEnabled ? (
          <div className="flex items-center justify-between gap-2">
            <p className={`text-[11px] ${mutedTxt}`}>Real app usage dekhne ke liye Usage Access Allow karein.</p>
            <button
              type="button"
              onClick={() => void handleOpenPermission('usage', 'Usage Access')}
              className="px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[10px] font-medium shrink-0 cursor-pointer"
            >
              Allow
            </button>
          </div>
        ) : (
          <div className="space-y-2.5">
            <div className="grid grid-cols-3 gap-2">
              <div className={`rounded-xl border px-2 py-2 text-center ${isLight ? 'bg-emerald-50 border-emerald-200' : 'bg-emerald-500/10 border-emerald-500/30'}`}>
                <p className={`text-sm font-semibold tabular-nums ${isLight ? 'text-emerald-700' : 'text-emerald-300'}`}>
                  {formatMins(usageReport.studyMinutesToday)}
                </p>
                <p className={`text-[10px] ${mutedTxt}`}>NSTA Study</p>
              </div>
              <div className={`rounded-xl border px-2 py-2 text-center ${isLight ? 'bg-rose-50 border-rose-200' : 'bg-rose-500/10 border-rose-500/30'}`}>
                <p className={`text-sm font-semibold tabular-nums ${isLight ? 'text-rose-700' : 'text-rose-300'}`}>
                  {formatMins(usageReport.distractingMinutesToday)}
                </p>
                <p className={`text-[10px] ${mutedTxt}`}>Distracting</p>
              </div>
              <div className={`rounded-xl border px-2 py-2 text-center ${isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-950/60 border-slate-800'}`}>
                <p className="text-sm font-semibold tabular-nums">
                  {formatMins(usageReport.totalScreenMinutesToday)}
                </p>
                <p className={`text-[10px] ${mutedTxt}`}>Total</p>
              </div>
            </div>

            {usageReport.topApps.length > 0 && (
              <div className="space-y-1.5">
                {usageReport.topApps.map((app) => {
                  const maxMins = Math.max(1, usageReport.topApps[0].minutes);
                  const pct = Math.max(6, Math.round((app.minutes / maxMins) * 100));
                  return (
                    <div key={app.packageName} className="space-y-1">
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <span className="truncate font-medium">
                          {app.label}
                          {app.isStudy ? ' · Study' : app.isGame ? ' · Game' : ''}
                        </span>
                        <span className={`tabular-nums shrink-0 ${mutedTxt}`}>{formatMins(app.minutes)}</span>
                      </div>
                      <div className={`h-1.5 w-full rounded-full overflow-hidden ${isLight ? 'bg-slate-200' : 'bg-slate-800'}`}>
                        <div
                          className={`h-full rounded-full ${
                            app.isStudy ? 'bg-emerald-500' : app.isGame ? 'bg-amber-500' : 'bg-indigo-500'
                          }`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Native Android Permissions Checklist (Step 2 Direct APK) */}
      <div className={`px-4 py-3 space-y-2.5 ${isLight ? 'bg-slate-50/80' : 'bg-slate-950/40'}`}>
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs font-semibold">
            {hasNative ? 'Native Android Permissions' : 'Direct APK Native Permissions'}
          </p>
          {hasNative ? (
            <button
              type="button"
              onClick={() => void refreshNativeStatus()}
              className={`inline-flex items-center gap-1 text-[11px] font-medium cursor-pointer ${mutedTxt}`}
            >
              <RefreshCw size={12} />
              <span>Refresh</span>
            </button>
          ) : (
            <span
              className={`text-[10px] font-medium px-2 py-0.5 rounded-md border ${
                isLight
                  ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
                  : 'bg-indigo-500/15 text-indigo-300 border-indigo-500/30'
              }`}
            >
              Ready for Step 2 APK
            </span>
          )}
        </div>

        <div className="space-y-1.5">
          {permRows.map((row) => (
            <div
              key={row.key}
              className={`flex items-center justify-between gap-2.5 px-3 py-2 rounded-xl border ${
                isLight ? 'bg-white border-slate-200' : 'bg-slate-900/70 border-slate-800'
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <span className={row.ok ? 'text-emerald-500 shrink-0' : `${mutedTxt} shrink-0`}>
                  {row.ok ? <Check size={15} /> : row.icon}
                </span>
                <div className="min-w-0">
                  <p className="text-xs font-medium truncate">{row.label}</p>
                  <p className={`text-[10px] truncate ${mutedTxt}`}>{row.desc}</p>
                </div>
              </div>
              {hasNative && !row.ok ? (
                <button
                  type="button"
                  onClick={() => void handleOpenPermission(row.key, row.label)}
                  className="px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[10px] font-medium shrink-0 cursor-pointer"
                >
                  Allow
                </button>
              ) : row.ok ? (
                <span className="text-[10px] font-medium text-emerald-500 shrink-0">Active</span>
              ) : (
                <span className={`text-[10px] shrink-0 ${mutedTxt}`}>APK</span>
              )}
            </div>
          ))}
        </div>

        {hasNative && (
          <button
            type="button"
            onClick={() => void handleOpenPermission('app_info', 'App Info')}
            className={`w-full flex items-center justify-center gap-1.5 py-2 rounded-xl border text-[11px] font-medium cursor-pointer ${
              isLight
                ? 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100'
                : 'bg-slate-900 border-slate-700 text-slate-200 hover:bg-slate-800'
            }`}
          >
            <ExternalLink size={12} />
            <span>Android 13/14: Open App Info ("Allow restricted settings")</span>
          </button>
        )}
      </div>

      {/* App Picker Modal */}
      {showAppPicker && (
        <div
          className="fixed inset-0 z-[960] flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs"
          onClick={() => setShowAppPicker(false)}
        >
          <div
            className={`w-full max-w-sm max-h-[82vh] flex flex-col rounded-2xl border overflow-hidden shadow-2xl ${cardCls}`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3.5 border-b border-inherit flex items-center justify-between gap-2">
              <div>
                <h4 className="text-sm font-semibold">Blocked Apps Select Karein</h4>
                <p className={`text-[11px] ${mutedTxt}`}>
                  {cfg.blockedPackages.length} selected · Study break ke dauran 10 min khulenge
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowAppPicker(false)}
                className={`w-8 h-8 rounded-lg flex items-center justify-center cursor-pointer ${
                  isLight ? 'hover:bg-slate-100 text-slate-500' : 'hover:bg-slate-800 text-slate-400'
                }`}
              >
                <X size={16} />
              </button>
            </div>

            <div className="px-4 py-2.5 border-b border-inherit">
              <div className="relative">
                <Search size={14} className={`absolute left-3 top-1/2 -translate-y-1/2 ${mutedTxt}`} />
                <input
                  type="text"
                  value={appQuery}
                  onChange={(e) => setAppQuery(e.target.value)}
                  placeholder="Search app name..."
                  className={`w-full pl-8 pr-3 py-2 rounded-xl border text-xs outline-none focus:border-indigo-500 ${
                    isLight
                      ? 'bg-slate-50 border-slate-200 text-slate-900'
                      : 'bg-slate-950 border-slate-700 text-white'
                  }`}
                />
              </div>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-inherit">
              {appsLoading ? (
                <p className={`p-6 text-center text-xs ${mutedTxt}`}>Loading installed apps...</p>
              ) : (
                availableAppsList.map((app) => {
                  const selected = cfg.blockedPackages.includes(app.packageName);
                  return (
                    <button
                      key={app.packageName}
                      type="button"
                      onClick={() => togglePackage(app.packageName)}
                      className={`w-full px-4 py-2.5 flex items-center justify-between gap-3 text-left cursor-pointer ${
                        isLight ? 'hover:bg-slate-50' : 'hover:bg-slate-800/60'
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-medium truncate">{app.label}</p>
                        <p className={`text-[10px] truncate ${mutedTxt}`}>
                          {app.category ? `${app.category} · ` : ''}{app.packageName}
                        </p>
                      </div>
                      <span
                        className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 ${
                          selected
                            ? 'bg-indigo-600 border-indigo-600 text-white'
                            : isLight
                            ? 'border-slate-300'
                            : 'border-slate-600'
                        }`}
                      >
                        {selected && <Check size={12} />}
                      </span>
                    </button>
                  );
                })
              )}
            </div>

            <div className="p-3 border-t border-inherit">
              <button
                type="button"
                onClick={() => {
                  void pushNativeFocusConfig(userId);
                  setShowAppPicker(false);
                  onToast?.(`${cfg.blockedPackages.length} apps Focus Blocker mein saved.`, 'SUCCESS');
                }}
                className="w-full min-h-[42px] rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-medium cursor-pointer"
              >
                Save Blocked Apps
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 2-Step Confirm Modal for 24h Uninstall Guard */}
      {uninstallConfirmStep > 0 && (
        <div
          className="fixed inset-0 z-[960] flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs"
          onClick={() => setUninstallConfirmStep(0)}
        >
          <div
            className={`w-full max-w-sm rounded-2xl border p-5 shadow-2xl ${cardCls}`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-2 mb-3">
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
                    {uninstallConfirmStep === 1
                      ? 'Enable 24-Hour Uninstall Guard?'
                      : 'Final Confirmation'}
                  </h4>
                  <p className={`text-xs ${mutedTxt}`}>Step {uninstallConfirmStep} of 2</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setUninstallConfirmStep(0)}
                className={`w-8 h-8 rounded-lg flex items-center justify-center cursor-pointer ${
                  isLight ? 'hover:bg-slate-100 text-slate-500' : 'hover:bg-slate-800 text-slate-400'
                }`}
              >
                <X size={16} />
              </button>
            </div>

            <p className={`text-xs leading-relaxed mb-4 ${mutedTxt}`}>
              {uninstallConfirmStep === 1
                ? 'On karne ke baad 24 ghante tak app uninstall/force-stop block rahega (routine complete hone ke baad bhi). 24 ghante baad aap isse off kar sakte hain.'
                : 'Pakka ON karna hai? Ye permanent lock nahi hai — sirf 24-hour cooldown protection hai taaki gusse mein app delete na ho.'}
            </p>

            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setUninstallConfirmStep(0)}
                className={`flex-1 min-h-[42px] rounded-xl border text-xs font-medium cursor-pointer ${
                  isLight
                    ? 'border-slate-200 text-slate-700 hover:bg-slate-50'
                    : 'border-slate-700 text-slate-200 hover:bg-slate-800'
                }`}
              >
                Cancel
              </button>
              {uninstallConfirmStep === 1 ? (
                <button
                  type="button"
                  onClick={() => setUninstallConfirmStep(2)}
                  className="flex-1 min-h-[42px] rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-medium cursor-pointer"
                >
                  Continue
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleActivateUninstallGuard}
                  className="flex-1 min-h-[42px] rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Check size={14} />
                  <span>Lock for 24h</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
