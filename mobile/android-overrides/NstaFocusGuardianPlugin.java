package com.nsta.studyapp;

import android.app.AppOpsManager;
import android.app.usage.UsageEvents;
import android.app.usage.UsageStats;
import android.app.usage.UsageStatsManager;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;
import android.os.Process;
import android.provider.Settings;
import android.text.TextUtils;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.ArrayList;
import java.util.Calendar;
import java.util.Collections;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.json.JSONException;

/**
 * Capacitor native bridge plugin for Step 2 Direct APK Focus Guardian.
 */
@CapacitorPlugin(name = "NstaFocusGuardian")
public class NstaFocusGuardianPlugin extends Plugin {

    @PluginMethod
    public void getStatus(PluginCall call) {
        Context ctx = getContext();
        JSObject res = new JSObject();
        res.put("accessibilityEnabled", isAccessibilityServiceEnabled(ctx));
        res.put("usageStatsEnabled", isUsageStatsGranted(ctx));
        res.put("overlayEnabled", isOverlayGranted(ctx));
        res.put("batteryOptimizationIgnored", isBatteryOptimizationIgnored(ctx));
        res.put("isRestrictedSettingsLikely", Build.VERSION.SDK_INT >= 33);
        res.put("focusActive", NstaFocusPrefs.isFocusActive(ctx));
        res.put("autoDailyFocusEnabled", NstaFocusPrefs.isAutoDailyFocusEnabled(ctx));
        res.put("whatsappStatusBlockEnabled", NstaFocusPrefs.isWhatsappStatusBlockEnabled(ctx));
        res.put("browserBlockEnabled", NstaFocusPrefs.isBrowserBlockEnabled(ctx));
        res.put("blockAllGamesEnabled", NstaFocusPrefs.isBlockAllGamesEnabled(ctx));
        res.put("blockNewInstallsEnabled", NstaFocusPrefs.isBlockNewInstallsEnabled(ctx));
        res.put("sleepLockEnabled", NstaFocusPrefs.isSleepLockEnabled(ctx));
        res.put("sleepStartHour", NstaFocusPrefs.getSleepStartHour(ctx));
        res.put("sleepEndHour", NstaFocusPrefs.getSleepEndHour(ctx));
        res.put("sleepLockActiveNow", NstaFocusPrefs.isSleepLockActiveNow(ctx));
        res.put("clockTamperSuspected", NstaFocusPrefs.isClockTamperSuspected(ctx));
        long breakUntil = NstaFocusPrefs.getBreakUntilMs(ctx);
        res.put("breakUntilMs", breakUntil > 0L ? breakUntil : JSONObjectNull());
        res.put("routineAllDoneToday", NstaFocusPrefs.isRoutineAllDoneToday(ctx));
        res.put("uninstallGuardEnabled", NstaFocusPrefs.isUninstallGuardActive(ctx));
        long uninstallUnlock = NstaFocusPrefs.getUninstallUnlockAtMs(ctx);
        res.put("uninstallUnlockAtMs", uninstallUnlock > 0L ? uninstallUnlock : JSONObjectNull());
        res.put("blockedAttemptsToday", NstaFocusPrefs.getBlockedAttemptsToday(ctx));
        res.put("lastBlockedPackage", NstaFocusPrefs.getLastBlockedPackage(ctx));
        res.put("lastBlockedAtMs", NstaFocusPrefs.getLastBlockedAtMs(ctx));
        call.resolve(res);
    }

    private Object JSONObjectNull() {
        return org.json.JSONObject.NULL;
    }

    @PluginMethod
    public void syncConfig(PluginCall call) {
        Context ctx = getContext();
        boolean focusActive = Boolean.TRUE.equals(call.getBoolean("focusActive", true));
        boolean autoDailyFocus = Boolean.TRUE.equals(call.getBoolean("autoDailyFocusEnabled", true));
        boolean autoFocusAfterBreak = Boolean.TRUE.equals(call.getBoolean("autoFocusAfterBreak", true));
        boolean reelsShortsBlock = Boolean.TRUE.equals(call.getBoolean("reelsShortsBlockEnabled", true));
        boolean safeYtBlock = Boolean.TRUE.equals(call.getBoolean("safeYouTubeBlockEnabled", true));
        boolean whatsappStatusBlock = Boolean.TRUE.equals(call.getBoolean("whatsappStatusBlockEnabled", true));
        boolean browserBlock = Boolean.TRUE.equals(call.getBoolean("browserBlockEnabled", true));
        boolean blockAllGames = Boolean.TRUE.equals(call.getBoolean("blockAllGamesEnabled", true));
        boolean blockNewInstalls = Boolean.TRUE.equals(call.getBoolean("blockNewInstallsEnabled", true));
        boolean sleepLockEnabled = Boolean.TRUE.equals(call.getBoolean("sleepLockEnabled", true));
        int sleepStartHour = call.getInt("sleepStartHour", 23);
        int sleepEndHour = call.getInt("sleepEndHour", 5);
        boolean uninstallGuard = Boolean.TRUE.equals(call.getBoolean("uninstallGuardEnabled", false));
        long uninstallUnlockAtMs = call.getDouble("uninstallUnlockAtMs") != null
            ? call.getDouble("uninstallUnlockAtMs").longValue()
            : 0L;
        long breakUntilMs = call.getDouble("breakUntilMs") != null
            ? call.getDouble("breakUntilMs").longValue()
            : 0L;
        boolean routineAllDoneToday = Boolean.TRUE.equals(call.getBoolean("routineAllDoneToday", false));
        String routineDateKey = call.getString("routineDateKey", NstaFocusPrefs.todayKey());

        Set<String> blocked = new HashSet<>();
        JSArray arr = call.getArray("blockedPackages");
        if (arr != null) {
            for (int i = 0; i < arr.length(); i++) {
                try {
                    String pkg = arr.getString(i);
                    if (pkg != null && !pkg.trim().isEmpty()) {
                        blocked.add(pkg.trim());
                    }
                } catch (JSONException ignored) {}
            }
        } else {
            blocked.addAll(NstaFocusPrefs.DEFAULT_BLOCKED_PACKAGES);
        }

        NstaFocusPrefs.syncConfig(
            ctx,
            focusActive,
            autoDailyFocus,
            autoFocusAfterBreak,
            blocked,
            reelsShortsBlock,
            safeYtBlock,
            whatsappStatusBlock,
            browserBlock,
            blockAllGames,
            blockNewInstalls,
            sleepLockEnabled,
            sleepStartHour,
            sleepEndHour,
            uninstallGuard,
            uninstallUnlockAtMs,
            breakUntilMs,
            routineAllDoneToday,
            routineDateKey
        );

        JSObject res = new JSObject();
        res.put("ok", true);
        call.resolve(res);
    }

    @PluginMethod
    public void getDailyUsageReport(PluginCall call) {
        Context ctx = getContext();
        JSObject res = new JSObject();
        boolean granted = isUsageStatsGranted(ctx);
        res.put("usageStatsEnabled", granted);
        if (!granted) {
            res.put("studyMinutesToday", 0);
            res.put("distractingMinutesToday", 0);
            res.put("totalScreenMinutesToday", 0);
            res.put("topApps", new JSArray());
            call.resolve(res);
            return;
        }

        Calendar cal = Calendar.getInstance();
        cal.set(Calendar.HOUR_OF_DAY, 0);
        cal.set(Calendar.MINUTE, 0);
        cal.set(Calendar.SECOND, 0);
        cal.set(Calendar.MILLISECOND, 0);
        long startOfDay = cal.getTimeInMillis();
        long now = System.currentTimeMillis();
        String selfPkg = ctx.getPackageName();

        Map<String, Long> totalsMs = new HashMap<>();
        try {
            UsageStatsManager usm = (UsageStatsManager) ctx.getSystemService(Context.USAGE_STATS_SERVICE);
            if (usm != null) {
                UsageEvents events = usm.queryEvents(startOfDay, now);
                if (events != null) {
                    Map<String, Long> activeStart = new HashMap<>();
                    UsageEvents.Event ev = new UsageEvents.Event();
                    while (events.hasNextEvent()) {
                        events.getNextEvent(ev);
                        String p = ev.getPackageName();
                        if (p == null || p.isEmpty()) continue;
                        int type = ev.getEventType();
                        long ts = ev.getTimeStamp();
                        if (type == UsageEvents.Event.ACTIVITY_RESUMED
                            || type == UsageEvents.Event.MOVE_TO_FOREGROUND) {
                            activeStart.put(p, ts);
                        } else if (type == UsageEvents.Event.ACTIVITY_PAUSED
                            || type == UsageEvents.Event.MOVE_TO_BACKGROUND) {
                            Long st = activeStart.remove(p);
                            if (st != null && ts > st) {
                                long delta = Math.min(ts - st, 4L * 3600_000L);
                                totalsMs.put(p, (totalsMs.containsKey(p) ? totalsMs.get(p) : 0L) + delta);
                            }
                        }
                    }
                    // Add ongoing foreground session if recent (< 3 hours)
                    for (Map.Entry<String, Long> entry : activeStart.entrySet()) {
                        long st = entry.getValue();
                        if (now > st && now - st < 3L * 3600_000L) {
                            String p = entry.getKey();
                            totalsMs.put(p, (totalsMs.containsKey(p) ? totalsMs.get(p) : 0L) + (now - st));
                        }
                    }
                }

                // Fallback to daily buckets if events returned nothing
                if (totalsMs.isEmpty()) {
                    List<UsageStats> stats = usm.queryUsageStats(UsageStatsManager.INTERVAL_DAILY, startOfDay, now);
                    if (stats != null) {
                        for (UsageStats us : stats) {
                            if (us == null || us.getPackageName() == null) continue;
                            long fg = us.getTotalTimeInForeground();
                            if (fg > 0L) {
                                String p = us.getPackageName();
                                totalsMs.put(p, Math.max(totalsMs.containsKey(p) ? totalsMs.get(p) : 0L, fg));
                            }
                        }
                    }
                }
            }
        } catch (Exception ignored) {}

        PackageManager pm = ctx.getPackageManager();
        Set<String> blockedSet = NstaFocusPrefs.getBlockedPackages(ctx);
        long studyMs = 0L;
        long distractingMs = 0L;
        long totalMs = 0L;
        List<JSObject> rows = new ArrayList<>();

        for (Map.Entry<String, Long> entry : totalsMs.entrySet()) {
            String pkg = entry.getKey();
            long ms = entry.getValue();
            if (ms < 60_000L) continue;
            if (pkg.contains("launcher") || pkg.contains("systemui") || pkg.equals("android") || pkg.contains("inputmethod")) {
                continue;
            }
            boolean isStudy = selfPkg.equals(pkg);
            boolean isGame = false;
            String label = pkg;
            try {
                ApplicationInfo ai = pm.getApplicationInfo(pkg, 0);
                CharSequence lblSeq = pm.getApplicationLabel(ai);
                if (lblSeq != null) label = lblSeq.toString();
                isGame = (ai.flags & ApplicationInfo.FLAG_IS_GAME) != 0;
                if (!isGame && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    isGame = ai.category == ApplicationInfo.CATEGORY_GAME;
                }
            } catch (Exception ignored) {}

            int mins = (int) Math.round(ms / 60_000.0);
            if (mins <= 0) continue;

            totalMs += ms;
            if (isStudy) {
                studyMs += ms;
            } else if (isGame || blockedSet.contains(pkg) || pkg.contains("youtube") || pkg.contains("instagram") || pkg.contains("facebook")) {
                distractingMs += ms;
            }

            JSObject row = new JSObject();
            row.put("packageName", pkg);
            row.put("label", label);
            row.put("minutes", mins);
            row.put("isStudy", isStudy);
            row.put("isGame", isGame);
            rows.add(row);
        }

        Collections.sort(rows, new Comparator<JSObject>() {
            @Override
            public int compare(JSObject a, JSObject b) {
                return Integer.compare(b.getInteger("minutes", 0), a.getInteger("minutes", 0));
            }
        });

        JSArray topApps = new JSArray();
        int limit = Math.min(6, rows.size());
        for (int i = 0; i < limit; i++) {
            topApps.put(rows.get(i));
        }

        res.put("studyMinutesToday", (int) Math.round(studyMs / 60_000.0));
        res.put("distractingMinutesToday", (int) Math.round(distractingMs / 60_000.0));
        res.put("totalScreenMinutesToday", (int) Math.round(totalMs / 60_000.0));
        res.put("topApps", topApps);
        call.resolve(res);
    }

    @PluginMethod
    public void getInstalledApps(PluginCall call) {
        Context ctx = getContext();
        PackageManager pm = ctx.getPackageManager();
        String selfPkg = ctx.getPackageName();

        Intent launcherIntent = new Intent(Intent.ACTION_MAIN, null);
        launcherIntent.addCategory(Intent.CATEGORY_LAUNCHER);

        List<ResolveInfo> resolved = pm.queryIntentActivities(launcherIntent, 0);
        Set<String> seen = new HashSet<>();
        List<JSObject> items = new ArrayList<>();

        for (ResolveInfo ri : resolved) {
            if (ri == null || ri.activityInfo == null) continue;
            String pkg = ri.activityInfo.packageName;
            if (pkg == null || pkg.equals(selfPkg) || seen.contains(pkg)) continue;
            seen.add(pkg);
            try {
                ApplicationInfo ai = pm.getApplicationInfo(pkg, 0);
                CharSequence labelSeq = pm.getApplicationLabel(ai);
                String label = labelSeq != null ? labelSeq.toString() : pkg;
                boolean isGame = (ai.flags & ApplicationInfo.FLAG_IS_GAME) != 0;
                if (!isGame && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    isGame = ai.category == ApplicationInfo.CATEGORY_GAME;
                }
                JSObject obj = new JSObject();
                obj.put("packageName", pkg);
                obj.put("label", label);
                obj.put("isGame", isGame);
                items.add(obj);
            } catch (Exception ignored) {}
        }

        Collections.sort(items, new Comparator<JSObject>() {
            @Override
            public int compare(JSObject a, JSObject b) {
                return a.getString("label", "").compareToIgnoreCase(b.getString("label", ""));
            }
        });

        JSArray out = new JSArray();
        for (JSObject item : items) {
            out.put(item);
        }

        JSObject res = new JSObject();
        res.put("apps", out);
        call.resolve(res);
    }

    @PluginMethod
    public void openPermissionSettings(PluginCall call) {
        String target = call.getString("target", "accessibility");
        Context ctx = getContext();
        try {
            Intent intent;
            if ("usage".equals(target)) {
                intent = new Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS);
            } else if ("overlay".equals(target)) {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                    intent = new Intent(
                        Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                        Uri.parse("package:" + ctx.getPackageName())
                    );
                } else {
                    intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + ctx.getPackageName()));
                }
            } else if ("battery".equals(target)) {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                    intent = new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS);
                    intent.setData(Uri.parse("package:" + ctx.getPackageName()));
                } else {
                    intent = new Intent(Settings.ACTION_SETTINGS);
                }
            } else if ("app_info".equals(target)) {
                intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
                intent.setData(Uri.parse("package:" + ctx.getPackageName()));
            } else {
                intent = new Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS);
            }
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            ctx.startActivity(intent);
            JSObject ok = new JSObject();
            ok.put("ok", true);
            call.resolve(ok);
        } catch (Exception e) {
            JSObject fail = new JSObject();
            fail.put("ok", false);
            call.resolve(fail);
        }
    }

    @PluginMethod
    public void startBreak(PluginCall call) {
        int minutes = call.getInt("minutes", 10);
        boolean autoFocusAfterBreak = Boolean.TRUE.equals(call.getBoolean("autoFocusAfterBreak", true));
        NstaFocusPrefs.setBreak(getContext(), minutes, autoFocusAfterBreak);
        JSObject res = new JSObject();
        res.put("breakUntilMs", NstaFocusPrefs.getBreakUntilMs(getContext()));
        call.resolve(res);
    }

    @PluginMethod
    public void endBreakNow(PluginCall call) {
        NstaFocusPrefs.clearBreakAndResume(getContext());
        JSObject res = new JSObject();
        res.put("ok", true);
        call.resolve(res);
    }

    private boolean isAccessibilityServiceEnabled(Context ctx) {
        try {
            int enabled = Settings.Secure.getInt(
                ctx.getContentResolver(),
                Settings.Secure.ACCESSIBILITY_ENABLED,
                0
            );
            if (enabled != 1) return false;
            String settingVal = Settings.Secure.getString(
                ctx.getContentResolver(),
                Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES
            );
            if (settingVal == null || settingVal.isEmpty()) return false;
            String expected = ctx.getPackageName() + "/" + NstaFocusAccessibilityService.class.getName();
            TextUtils.SimpleStringSplitter splitter = new TextUtils.SimpleStringSplitter(':');
            splitter.setString(settingVal);
            while (splitter.hasNext()) {
                String svc = splitter.next();
                if (expected.equalsIgnoreCase(svc) || svc.contains(NstaFocusAccessibilityService.class.getSimpleName())) {
                    return true;
                }
            }
        } catch (Exception ignored) {}
        return false;
    }

    private boolean isUsageStatsGranted(Context ctx) {
        try {
            AppOpsManager appOps = (AppOpsManager) ctx.getSystemService(Context.APP_OPS_SERVICE);
            if (appOps == null) return false;
            int mode;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                mode = appOps.unsafeCheckOpNoThrow(
                    AppOpsManager.OPSTR_GET_USAGE_STATS,
                    Process.myUid(),
                    ctx.getPackageName()
                );
            } else {
                mode = appOps.checkOpNoThrow(
                    AppOpsManager.OPSTR_GET_USAGE_STATS,
                    Process.myUid(),
                    ctx.getPackageName()
                );
            }
            return mode == AppOpsManager.MODE_ALLOWED;
        } catch (Exception ignored) {
            return false;
        }
    }

    private boolean isOverlayGranted(Context ctx) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            return Settings.canDrawOverlays(ctx);
        }
        return true;
    }

    private boolean isBatteryOptimizationIgnored(Context ctx) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            try {
                PowerManager pm = (PowerManager) ctx.getSystemService(Context.POWER_SERVICE);
                return pm != null && pm.isIgnoringBatteryOptimizations(ctx.getPackageName());
            } catch (Exception ignored) {
                return false;
            }
        }
        return true;
    }
}
