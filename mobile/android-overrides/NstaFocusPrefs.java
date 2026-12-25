package com.nsta.studyapp;

import android.content.Context;
import android.content.SharedPreferences;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;

/**
 * Shared native preferences for NSTA Focus Guardian (Step 2 Direct APK).
 * Shared between NstaFocusGuardianPlugin, NstaFocusAccessibilityService,
 * FocusBlockerActivity, and MainActivity.
 */
public final class NstaFocusPrefs {
    private static final String PREFS_NAME = "nsta_focus_guardian_prefs";

    private static final String KEY_FOCUS_ACTIVE = "focus_active";
    private static final String KEY_AUTO_FOCUS_AFTER_BREAK = "auto_focus_after_break";
    private static final String KEY_BLOCKED_PACKAGES = "blocked_packages";
    private static final String KEY_REELS_SHORTS_BLOCK = "reels_shorts_block";
    private static final String KEY_SAFE_YT_BLOCK = "safe_yt_block";
    private static final String KEY_UNINSTALL_GUARD = "uninstall_guard";
    private static final String KEY_UNINSTALL_UNLOCK_AT = "uninstall_unlock_at_ms";
    private static final String KEY_BREAK_UNTIL = "break_until_ms";
    private static final String KEY_ROUTINE_ALL_DONE_DATE = "routine_all_done_date";
    private static final String KEY_STATS_DATE = "stats_date";
    private static final String KEY_BLOCKED_ATTEMPTS = "blocked_attempts_today";
    private static final String KEY_LAST_BLOCKED_PKG = "last_blocked_pkg";
    private static final String KEY_LAST_BLOCKED_AT = "last_blocked_at_ms";

    private NstaFocusPrefs() {}

    public static SharedPreferences prefs(Context ctx) {
        return ctx.getApplicationContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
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

    public static boolean isFocusActive(Context ctx) {
        SharedPreferences sp = prefs(ctx);
        if (isRoutineAllDoneToday(ctx)) {
            return false;
        }
        long breakUntil = sp.getLong(KEY_BREAK_UNTIL, 0L);
        long now = System.currentTimeMillis();
        if (breakUntil > 0L && now < breakUntil) {
            return false;
        }
        // Auto-restart Focus Mode as soon as the 10-minute earned break ends
        if (breakUntil > 0L && now >= breakUntil) {
            boolean autoFocus = sp.getBoolean(KEY_AUTO_FOCUS_AFTER_BREAK, true);
            SharedPreferences.Editor ed = sp.edit().putLong(KEY_BREAK_UNTIL, 0L);
            if (autoFocus) {
                ed.putBoolean(KEY_FOCUS_ACTIVE, true);
            }
            ed.apply();
            return autoFocus;
        }
        return sp.getBoolean(KEY_FOCUS_ACTIVE, false);
    }

    public static boolean isBreakActive(Context ctx) {
        long breakUntil = prefs(ctx).getLong(KEY_BREAK_UNTIL, 0L);
        return breakUntil > 0L && System.currentTimeMillis() < breakUntil;
    }

    public static long getBreakUntilMs(Context ctx) {
        long breakUntil = prefs(ctx).getLong(KEY_BREAK_UNTIL, 0L);
        return breakUntil > System.currentTimeMillis() ? breakUntil : 0L;
    }

    public static void setBreak(Context ctx, int minutes, boolean autoFocusAfterBreak) {
        long until = System.currentTimeMillis() + Math.max(1, minutes) * 60_000L;
        prefs(ctx).edit()
            .putLong(KEY_BREAK_UNTIL, until)
            .putBoolean(KEY_AUTO_FOCUS_AFTER_BREAK, autoFocusAfterBreak)
            .putBoolean(KEY_FOCUS_ACTIVE, false)
            .apply();
    }

    public static void clearBreakAndResume(Context ctx) {
        SharedPreferences sp = prefs(ctx);
        boolean autoFocus = sp.getBoolean(KEY_AUTO_FOCUS_AFTER_BREAK, true);
        SharedPreferences.Editor ed = sp.edit().putLong(KEY_BREAK_UNTIL, 0L);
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
            return new HashSet<>();
        }
        return new HashSet<>(raw);
    }

    public static void syncConfig(
        Context ctx,
        boolean focusActive,
        boolean autoFocusAfterBreak,
        Set<String> blockedPackages,
        boolean reelsShortsBlock,
        boolean safeYtBlock,
        boolean uninstallGuard,
        long uninstallUnlockAtMs,
        long breakUntilMs,
        boolean routineAllDoneToday,
        String routineDateKey
    ) {
        String dateKey = (routineDateKey != null && !routineDateKey.isEmpty())
            ? routineDateKey
            : todayKey();
        prefs(ctx).edit()
            .putBoolean(KEY_FOCUS_ACTIVE, focusActive)
            .putBoolean(KEY_AUTO_FOCUS_AFTER_BREAK, autoFocusAfterBreak)
            .putStringSet(KEY_BLOCKED_PACKAGES, new HashSet<>(blockedPackages))
            .putBoolean(KEY_REELS_SHORTS_BLOCK, reelsShortsBlock)
            .putBoolean(KEY_SAFE_YT_BLOCK, safeYtBlock)
            .putBoolean(KEY_UNINSTALL_GUARD, uninstallGuard)
            .putLong(KEY_UNINSTALL_UNLOCK_AT, uninstallUnlockAtMs)
            .putLong(KEY_BREAK_UNTIL, breakUntilMs)
            .putString(KEY_ROUTINE_ALL_DONE_DATE, routineAllDoneToday ? dateKey : "")
            .apply();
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
