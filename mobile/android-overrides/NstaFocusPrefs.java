package com.nsta.studyapp;

import android.content.Context;
import android.content.SharedPreferences;
import android.os.SystemClock;
import java.text.SimpleDateFormat;
import java.util.Arrays;
import java.util.Calendar;
import java.util.Date;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;

/**
 * Shared native preferences for NSTA Focus Guardian (Step 2 Direct APK).
 * - Focus Mode is AUTO-ON by default every new day until Today's Routine completes.
 * - Completing 1 subject grants a 10-min break; when it expires, Focus Mode auto-restarts.
 * - Completing ALL of Today's Routine unlocks apps for the rest of the day, while
 *   keeping Uninstall Guard active.
 * - Includes built-in defaults for games, social apps, WhatsApp Status, Study-Only YouTube,
 *   and new-app/Play-Store download protection even before the WebView finishes loading.
 */
public final class NstaFocusPrefs {
    private static final String PREFS_NAME = "nsta_focus_guardian_prefs";

    private static final String KEY_FOCUS_ACTIVE = "focus_active";
    private static final String KEY_FOCUS_DATE = "focus_date";
    private static final String KEY_AUTO_DAILY_FOCUS = "auto_daily_focus";
    private static final String KEY_AUTO_FOCUS_AFTER_BREAK = "auto_focus_after_break";
    private static final String KEY_BLOCKED_PACKAGES = "blocked_packages";
    private static final String KEY_REELS_SHORTS_BLOCK = "reels_shorts_block";
    private static final String KEY_SAFE_YT_BLOCK = "safe_yt_block";
    private static final String KEY_WHATSAPP_STATUS_BLOCK = "whatsapp_status_block";
    private static final String KEY_BROWSER_BLOCK = "browser_block";
    private static final String KEY_BLOCK_ALL_GAMES = "block_all_games";
    private static final String KEY_BLOCK_NEW_INSTALLS = "block_new_installs";
    private static final String KEY_SLEEP_LOCK_ENABLED = "sleep_lock_enabled";
    private static final String KEY_SLEEP_START_HOUR = "sleep_start_hour";
    private static final String KEY_SLEEP_END_HOUR = "sleep_end_hour";
    private static final String KEY_GUARD_BASELINE_MS = "guard_baseline_ms";
    private static final String KEY_UNINSTALL_GUARD = "uninstall_guard";
    private static final String KEY_UNINSTALL_UNLOCK_AT = "uninstall_unlock_at_ms";
    private static final String KEY_BREAK_UNTIL = "break_until_ms";
    private static final String KEY_BREAK_SET_ELAPSED = "break_set_elapsed_ms";
    private static final String KEY_BREAK_END_ELAPSED = "break_end_elapsed_ms";
    private static final String KEY_LAST_WALL_MS = "last_wall_ms";
    private static final String KEY_CLOCK_TAMPER_FLAG = "clock_tamper_flag";
    private static final String KEY_ROUTINE_ALL_DONE_DATE = "routine_all_done_date";
    private static final String KEY_STATS_DATE = "stats_date";
    private static final String KEY_BLOCKED_ATTEMPTS = "blocked_attempts_today";
    private static final String KEY_LAST_BLOCKED_PKG = "last_blocked_pkg";
    private static final String KEY_LAST_BLOCKED_AT = "last_blocked_at_ms";

    // Pre-seeded defaults so blocking works immediately (even before WebView sync).
    // YouTube & WhatsApp are intentionally excluded here so Study-Only YouTube and
    // WhatsApp Chats/Study Groups work while Shorts, non-study videos, and Status are blocked.
    public static final Set<String> DEFAULT_BLOCKED_PACKAGES = new HashSet<>(Arrays.asList(
        "com.instagram.android",
        "com.instagram.lite",
        "com.facebook.katana",
        "com.facebook.lite",
        "com.snapchat.android",
        "com.zhiliaoapp.musically",
        "com.ss.android.ugc.trill",
        "com.twitter.android",
        "com.reddit.frontpage",
        "in.mohalla.sharechat",
        "in.mohalla.video",
        "com.eterno.shortvideos",
        "com.pinterest",
        "com.netflix.mediaclient",
        "in.startv.hotstar",
        "com.jio.media.ondemand",
        "com.amazon.avod.thirdpartyclient",
        "com.mxtech.videoplayer.ad",
        "com.dts.freefireth",
        "com.dts.freefiremax",
        "com.pubg.imobile",
        "com.tencent.ig",
        "com.activision.callofduty.shooter",
        "com.ludo.king",
        "com.roblox.client",
        "com.mojang.minecraftpe",
        "com.supercell.clashofclans",
        "com.supercell.clashroyale",
        "com.miniclip.carrom",
        "com.miniclip.eightballpool",
        "com.kiloo.subwaysurf",
        "com.imangi.templerun2",
        "com.kitkagames.fallbuddies",
        "com.dream11.fantasy.cricket.football.kabaddi"
    ));

    private NstaFocusPrefs() {}

    public static SharedPreferences prefs(Context ctx) {
        SharedPreferences sp = ctx.getApplicationContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        if (sp.getLong(KEY_GUARD_BASELINE_MS, 0L) <= 0L) {
            sp.edit().putLong(KEY_GUARD_BASELINE_MS, System.currentTimeMillis()).apply();
        }
        return sp;
    }

    public static String todayKey() {
        return new SimpleDateFormat("yyyy-MM-dd", Locale.US).format(new Date());
    }

    private static void ensureStatsDate(SharedPreferences sp) {
        String today = todayKey();
        String saved = sp.getString(KEY_STATS_DATE, "");
        if (!today.equals(saved)) {
            sp.edit()
                .putString(KEY_STATS_DATE, today)
                .putInt(KEY_BLOCKED_ATTEMPTS, 0)
                .putString(KEY_LAST_BLOCKED_PKG, "")
                .putLong(KEY_LAST_BLOCKED_AT, 0L)
                .apply();
        }
    }

    private static void ensureDailyAutoFocusReset(SharedPreferences sp) {
        String today = todayKey();
        String savedFocusDate = sp.getString(KEY_FOCUS_DATE, "");
        if (!today.equals(savedFocusDate)) {
            SharedPreferences.Editor ed = sp.edit().putString(KEY_FOCUS_DATE, today);
            if (sp.getBoolean(KEY_AUTO_DAILY_FOCUS, true)) {
                ed.putBoolean(KEY_FOCUS_ACTIVE, true);
                ed.putLong(KEY_BREAK_UNTIL, 0L);
            }
            ed.apply();
        }
    }

    private static void observeWallClock(SharedPreferences sp) {
        long now = System.currentTimeMillis();
        long last = sp.getLong(KEY_LAST_WALL_MS, 0L);
        if (last > 0L && now + 90_000L < last) {
            sp.edit().putBoolean(KEY_CLOCK_TAMPER_FLAG, true).apply();
            return;
        }
        if (now > last + 15_000L || last == 0L) {
            SharedPreferences.Editor ed = sp.edit().putLong(KEY_LAST_WALL_MS, now);
            if (sp.getBoolean(KEY_CLOCK_TAMPER_FLAG, false) && now >= last) {
                ed.putBoolean(KEY_CLOCK_TAMPER_FLAG, false);
            }
            ed.apply();
        }
    }

    public static boolean isClockTamperSuspected(Context ctx) {
        return prefs(ctx).getBoolean(KEY_CLOCK_TAMPER_FLAG, false);
    }

    private static int evaluateBreakState(SharedPreferences sp) {
        // Returns: 0 = no break, 1 = break active, 2 = break just expired
        long breakUntil = sp.getLong(KEY_BREAK_UNTIL, 0L);
        long breakSetEl = sp.getLong(KEY_BREAK_SET_ELAPSED, 0L);
        long breakEndEl = sp.getLong(KEY_BREAK_END_ELAPSED, 0L);
        if (breakUntil <= 0L && breakEndEl <= 0L) {
            return 0;
        }
        long nowEl = SystemClock.elapsedRealtime();
        // Use monotonic elapsedRealtime when available and device has not rebooted
        if (breakEndEl > 0L && breakSetEl > 0L && nowEl >= breakSetEl) {
            return nowEl < breakEndEl ? 1 : 2;
        }
        long nowWall = System.currentTimeMillis();
        return (breakUntil > 0L && nowWall < breakUntil) ? 1 : 2;
    }

    public static boolean isFocusActive(Context ctx) {
        SharedPreferences sp = prefs(ctx);
        observeWallClock(sp);
        ensureDailyAutoFocusReset(sp);
        if (isRoutineAllDoneToday(ctx)) {
            return false;
        }
        int breakState = evaluateBreakState(sp);
        if (breakState == 1) {
            return false;
        }
        // Auto-restart Focus Mode as soon as the 10-minute earned break ends
        if (breakState == 2) {
            boolean autoFocus = sp.getBoolean(KEY_AUTO_FOCUS_AFTER_BREAK, true);
            SharedPreferences.Editor ed = sp.edit()
                .putLong(KEY_BREAK_UNTIL, 0L)
                .putLong(KEY_BREAK_SET_ELAPSED, 0L)
                .putLong(KEY_BREAK_END_ELAPSED, 0L);
            if (autoFocus) {
                ed.putBoolean(KEY_FOCUS_ACTIVE, true);
            }
            ed.apply();
            return autoFocus;
        }
        return sp.getBoolean(KEY_FOCUS_ACTIVE, true);
    }

    public static boolean isSleepLockActiveNow(Context ctx) {
        SharedPreferences sp = prefs(ctx);
        observeWallClock(sp);
        if (!sp.getBoolean(KEY_SLEEP_LOCK_ENABLED, true)) {
            return false;
        }
        int start = sp.getInt(KEY_SLEEP_START_HOUR, 23);
        int end = sp.getInt(KEY_SLEEP_END_HOUR, 5);
        if (start == end) return false;
        int hour = Calendar.getInstance().get(Calendar.HOUR_OF_DAY);
        if (start > end) {
            // Overnight range (e.g., 23:00 -> 05:00)
            return hour >= start || hour < end;
        }
        return hour >= start && hour < end;
    }

    public static boolean isSleepLockEnabled(Context ctx) {
        return prefs(ctx).getBoolean(KEY_SLEEP_LOCK_ENABLED, true);
    }

    public static int getSleepStartHour(Context ctx) {
        return prefs(ctx).getInt(KEY_SLEEP_START_HOUR, 23);
    }

    public static int getSleepEndHour(Context ctx) {
        return prefs(ctx).getInt(KEY_SLEEP_END_HOUR, 5);
    }

    public static String formatHour12(int hour24) {
        int h = ((hour24 % 24) + 24) % 24;
        String suffix = h >= 12 ? "PM" : "AM";
        int disp = h % 12;
        if (disp == 0) disp = 12;
        return disp + " " + suffix;
    }

    public static String formatSleepWindow(Context ctx) {
        return formatHour12(getSleepStartHour(ctx)) + " – " + formatHour12(getSleepEndHour(ctx));
    }

    public static boolean isAutoDailyFocusEnabled(Context ctx) {
        return prefs(ctx).getBoolean(KEY_AUTO_DAILY_FOCUS, true);
    }

    public static boolean isBreakActive(Context ctx) {
        return evaluateBreakState(prefs(ctx)) == 1;
    }

    public static long getBreakUntilMs(Context ctx) {
        SharedPreferences sp = prefs(ctx);
        if (evaluateBreakState(sp) != 1) return 0L;
        long breakSetEl = sp.getLong(KEY_BREAK_SET_ELAPSED, 0L);
        long breakEndEl = sp.getLong(KEY_BREAK_END_ELAPSED, 0L);
        long nowEl = SystemClock.elapsedRealtime();
        if (breakEndEl > 0L && breakSetEl > 0L && nowEl >= breakSetEl) {
            return System.currentTimeMillis() + Math.max(0L, breakEndEl - nowEl);
        }
        long breakUntil = sp.getLong(KEY_BREAK_UNTIL, 0L);
        return breakUntil > System.currentTimeMillis() ? breakUntil : 0L;
    }

    public static void setBreak(Context ctx, int minutes, boolean autoFocusAfterBreak) {
        long durMs = Math.max(1, minutes) * 60_000L;
        long nowWall = System.currentTimeMillis();
        long nowEl = SystemClock.elapsedRealtime();
        prefs(ctx).edit()
            .putLong(KEY_BREAK_UNTIL, nowWall + durMs)
            .putLong(KEY_BREAK_SET_ELAPSED, nowEl)
            .putLong(KEY_BREAK_END_ELAPSED, nowEl + durMs)
            .putBoolean(KEY_AUTO_FOCUS_AFTER_BREAK, autoFocusAfterBreak)
            .putBoolean(KEY_FOCUS_ACTIVE, false)
            .apply();
    }

    public static void clearBreakAndResume(Context ctx) {
        SharedPreferences sp = prefs(ctx);
        boolean autoFocus = sp.getBoolean(KEY_AUTO_FOCUS_AFTER_BREAK, true);
        SharedPreferences.Editor ed = sp.edit()
            .putLong(KEY_BREAK_UNTIL, 0L)
            .putLong(KEY_BREAK_SET_ELAPSED, 0L)
            .putLong(KEY_BREAK_END_ELAPSED, 0L);
        if (autoFocus && !isRoutineAllDoneToday(ctx)) {
            ed.putBoolean(KEY_FOCUS_ACTIVE, true);
        }
        ed.apply();
    }

    public static boolean isAutoFocusAfterBreak(Context ctx) {
        return prefs(ctx).getBoolean(KEY_AUTO_FOCUS_AFTER_BREAK, true);
    }

    public static boolean isReelsShortsBlockEnabled(Context ctx) {
        return prefs(ctx).getBoolean(KEY_REELS_SHORTS_BLOCK, true);
    }

    public static boolean isSafeYouTubeBlockEnabled(Context ctx) {
        return prefs(ctx).getBoolean(KEY_SAFE_YT_BLOCK, true);
    }

    public static boolean isWhatsappStatusBlockEnabled(Context ctx) {
        return prefs(ctx).getBoolean(KEY_WHATSAPP_STATUS_BLOCK, true);
    }

    public static boolean isBrowserBlockEnabled(Context ctx) {
        return prefs(ctx).getBoolean(KEY_BROWSER_BLOCK, true);
    }

    public static boolean isBlockAllGamesEnabled(Context ctx) {
        return prefs(ctx).getBoolean(KEY_BLOCK_ALL_GAMES, true);
    }

    public static boolean isBlockNewInstallsEnabled(Context ctx) {
        return prefs(ctx).getBoolean(KEY_BLOCK_NEW_INSTALLS, true);
    }

    public static long getGuardBaselineMs(Context ctx) {
        return prefs(ctx).getLong(KEY_GUARD_BASELINE_MS, 0L);
    }

    public static boolean isUninstallGuardActive(Context ctx) {
        return prefs(ctx).getBoolean(KEY_UNINSTALL_GUARD, false);
    }

    public static long getUninstallUnlockAtMs(Context ctx) {
        return prefs(ctx).getLong(KEY_UNINSTALL_UNLOCK_AT, 0L);
    }

    public static boolean isRoutineAllDoneToday(Context ctx) {
        String savedDate = prefs(ctx).getString(KEY_ROUTINE_ALL_DONE_DATE, "");
        return todayKey().equals(savedDate);
    }

    public static Set<String> getBlockedPackages(Context ctx) {
        Set<String> raw = prefs(ctx).getStringSet(KEY_BLOCKED_PACKAGES, null);
        if (raw == null) {
            return new HashSet<>(DEFAULT_BLOCKED_PACKAGES);
        }
        return new HashSet<>(raw);
    }

    public static void syncConfig(
        Context ctx,
        boolean focusActive,
        boolean autoDailyFocus,
        boolean autoFocusAfterBreak,
        Set<String> blockedPackages,
        boolean reelsShortsBlock,
        boolean safeYtBlock,
        boolean whatsappStatusBlock,
        boolean browserBlock,
        boolean blockAllGames,
        boolean blockNewInstalls,
        boolean sleepLockEnabled,
        int sleepStartHour,
        int sleepEndHour,
        boolean uninstallGuard,
        long uninstallUnlockAtMs,
        long breakUntilMs,
        boolean routineAllDoneToday,
        String routineDateKey
    ) {
        String dateKey = (routineDateKey != null && !routineDateKey.isEmpty())
            ? routineDateKey
            : todayKey();
        long nowWall = System.currentTimeMillis();
        long nowEl = SystemClock.elapsedRealtime();
        SharedPreferences.Editor ed = prefs(ctx).edit()
            .putBoolean(KEY_FOCUS_ACTIVE, focusActive)
            .putString(KEY_FOCUS_DATE, todayKey())
            .putBoolean(KEY_AUTO_DAILY_FOCUS, autoDailyFocus)
            .putBoolean(KEY_AUTO_FOCUS_AFTER_BREAK, autoFocusAfterBreak)
            .putStringSet(KEY_BLOCKED_PACKAGES, new HashSet<>(blockedPackages))
            .putBoolean(KEY_REELS_SHORTS_BLOCK, reelsShortsBlock)
            .putBoolean(KEY_SAFE_YT_BLOCK, safeYtBlock)
            .putBoolean(KEY_WHATSAPP_STATUS_BLOCK, whatsappStatusBlock)
            .putBoolean(KEY_BROWSER_BLOCK, browserBlock)
            .putBoolean(KEY_BLOCK_ALL_GAMES, blockAllGames)
            .putBoolean(KEY_BLOCK_NEW_INSTALLS, blockNewInstalls)
            .putBoolean(KEY_SLEEP_LOCK_ENABLED, sleepLockEnabled)
            .putInt(KEY_SLEEP_START_HOUR, Math.max(0, Math.min(23, sleepStartHour)))
            .putInt(KEY_SLEEP_END_HOUR, Math.max(0, Math.min(23, sleepEndHour)))
            .putBoolean(KEY_UNINSTALL_GUARD, uninstallGuard)
            .putLong(KEY_UNINSTALL_UNLOCK_AT, uninstallUnlockAtMs)
            .putString(KEY_ROUTINE_ALL_DONE_DATE, routineAllDoneToday ? dateKey : "");

        if (breakUntilMs > nowWall) {
            long rem = breakUntilMs - nowWall;
            long existingEndEl = prefs(ctx).getLong(KEY_BREAK_END_ELAPSED, 0L);
            long existingSetEl = prefs(ctx).getLong(KEY_BREAK_SET_ELAPSED, 0L);
            ed.putLong(KEY_BREAK_UNTIL, breakUntilMs);
            // Keep existing monotonic deadline if already armed so repeated syncs can't extend break via wall clock
            if (!(existingEndEl > 0L && existingSetEl > 0L && nowEl >= existingSetEl && existingEndEl > nowEl)) {
                ed.putLong(KEY_BREAK_SET_ELAPSED, nowEl);
                ed.putLong(KEY_BREAK_END_ELAPSED, nowEl + rem);
            }
        } else {
            ed.putLong(KEY_BREAK_UNTIL, 0L);
            ed.putLong(KEY_BREAK_SET_ELAPSED, 0L);
            ed.putLong(KEY_BREAK_END_ELAPSED, 0L);
        }
        ed.apply();
    }

    public static void recordBlockedAttempt(Context ctx, String pkg) {
        SharedPreferences sp = prefs(ctx);
        ensureStatsDate(sp);
        int current = sp.getInt(KEY_BLOCKED_ATTEMPTS, 0);
        sp.edit()
            .putInt(KEY_BLOCKED_ATTEMPTS, current + 1)
            .putString(KEY_LAST_BLOCKED_PKG, pkg != null ? pkg : "")
            .putLong(KEY_LAST_BLOCKED_AT, System.currentTimeMillis())
            .apply();
    }

    public static int getBlockedAttemptsToday(Context ctx) {
        SharedPreferences sp = prefs(ctx);
        ensureStatsDate(sp);
        return sp.getInt(KEY_BLOCKED_ATTEMPTS, 0);
    }

    public static String getLastBlockedPackage(Context ctx) {
        SharedPreferences sp = prefs(ctx);
        ensureStatsDate(sp);
        return sp.getString(KEY_LAST_BLOCKED_PKG, "");
    }

    public static long getLastBlockedAtMs(Context ctx) {
        SharedPreferences sp = prefs(ctx);
        ensureStatsDate(sp);
        return sp.getLong(KEY_LAST_BLOCKED_AT, 0L);
    }
}
