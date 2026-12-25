package com.nsta.studyapp.focus;

import android.app.AppOpsManager;
import android.app.admin.DevicePolicyManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;
import android.os.Process;
import android.provider.Settings;
import android.text.TextUtils;
import androidx.core.app.NotificationManagerCompat;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;

/**
 * Step 2 Direct Full-Protection APK Capacitor Plugin.
 * Syncs blocker rules, 10m break state, daily unlock state, and 24h Uninstall Guard
 * to SharedPreferences consumed by NstaFocusAccessibilityService & NstaFocusMonitorService.
 */
@CapacitorPlugin(name = "NstaFocusGuardian")
public class NstaFocusGuardianPlugin extends Plugin {
    public static final String PREFS_NAME = "nsta_focus_guardian_native";

    public static String todayKey() {
        return new SimpleDateFormat("yyyy-MM-dd", Locale.US).format(new Date());
    }

    @PluginMethod
    public void syncConfig(PluginCall call) {
        Context ctx = getContext();
        SharedPreferences prefs = ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        SharedPreferences.Editor ed = prefs.edit();

        ed.putBoolean("blockerEnabled", Boolean.TRUE.equals(call.getBoolean("blockerEnabled", false)));
        ed.putBoolean("sessionActive", Boolean.TRUE.equals(call.getBoolean("sessionActive", false)));
        ed.putBoolean("strictLockActive", Boolean.TRUE.equals(call.getBoolean("strictLockActive", false)));
        ed.putBoolean("reelsShortsBlockEnabled", Boolean.TRUE.equals(call.getBoolean("reelsShortsBlockEnabled", true)));
        ed.putBoolean("safeYoutubeNativeEnforce", Boolean.TRUE.equals(call.getBoolean("safeYoutubeNativeEnforce", true)));
        ed.putString("overlayMessage", call.getString("overlayMessage", "Focus chal raha hai, wapas NSTA mein padhai karo!"));
        ed.putLong("sessionEndAtMs", call.getLong("sessionEndAtMs", 0L));
        ed.putLong("breakUntilMs", call.getLong("breakUntilMs", 0L));
        ed.putString("dailyUnlockedDateKey", call.getString("dailyUnlockedDateKey", ""));
        ed.putBoolean("uninstallGuardEnabled", Boolean.TRUE.equals(call.getBoolean("uninstallGuardEnabled", false)));
        ed.putLong("uninstallUnlockRequestAtMs", call.getLong("uninstallUnlockRequestAtMs", 0L));
        ed.putInt("subjectsCompleted", call.getInt("subjectsCompleted", 0));
        ed.putInt("dailyTarget", Math.max(1, call.getInt("dailyTarget", 1)));

        JSArray blocked = call.getArray("blockedPackages");
        if (blocked != null) {
            ed.putString("blockedPackagesJson", blocked.toString());
        }
        JSArray reelsKw = call.getArray("reelsKeywords");
        if (reelsKw != null) {
            ed.putString("reelsKeywordsJson", reelsKw.toString());
        }
        ed.apply();

        // Keep UsageStatsManager fallback foreground service running when blocker is enabled
        try {
            Intent svc = new Intent(ctx, NstaFocusMonitorService.class);
            if (Boolean.TRUE.equals(call.getBoolean("blockerEnabled", false))) {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    ctx.startForegroundService(svc);
                } else {
                    ctx.startService(svc);
                }
            }
        } catch (Exception ignored) {}

        JSObject res = new JSObject();
        res.put("ok", true);
        call.resolve(res);
    }

    @PluginMethod
    public void getPermissionStatus(PluginCall call) {
        Context ctx = getContext();
        JSObject res = new JSObject();
        res.put("usageStats", hasUsageStatsPermission(ctx));
        res.put("accessibility", isAccessibilityServiceEnabled(ctx));
        res.put("overlay", Build.VERSION.SDK_INT < Build.VERSION_CODES.M || Settings.canDrawOverlays(ctx));
        res.put("batteryOptimizationIgnored", isBatteryOptimizationIgnored(ctx));
        res.put("deviceAdmin", isDeviceAdminActive(ctx));
        res.put("notifications", NotificationManagerCompat.from(ctx).areNotificationsEnabled());
        res.put("androidSdk", Build.VERSION.SDK_INT);
        call.resolve(res);
    }

    @PluginMethod
    public void openPermissionSettings(PluginCall call) {
        Context ctx = getContext();
        String type = call.getString("type", "");
        boolean opened = false;
        try {
            Intent intent = null;
            if ("usageStats".equals(type)) {
                intent = new Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS);
            } else if ("accessibility".equals(type)) {
                intent = new Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS);
            } else if ("overlay".equals(type) && Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                intent = new Intent(
                    Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                    Uri.parse("package:" + ctx.getPackageName())
                );
            } else if ("battery".equals(type) && Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                intent = new Intent(
                    Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS,
                    Uri.parse("package:" + ctx.getPackageName())
                );
            } else if ("restrictedSettings".equals(type)) {
                intent = new Intent(
                    Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                    Uri.parse("package:" + ctx.getPackageName())
                );
            } else if ("deviceAdmin".equals(type)) {
                ComponentName admin = new ComponentName(ctx, NstaDeviceAdminReceiver.class);
                intent = new Intent(DevicePolicyManager.ACTION_ADD_DEVICE_ADMIN);
                intent.putExtra(DevicePolicyManager.EXTRA_DEVICE_ADMIN, admin);
                intent.putExtra(
                    DevicePolicyManager.EXTRA_ADD_EXPLANATION,
                    "Prevents accidental or rage-uninstall of NSTA during study. Protected by Parent PIN or 24-hour cooldown."
                );
            } else if ("notifications".equals(type) && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                intent = new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS);
                intent.putExtra(Settings.EXTRA_APP_PACKAGE, ctx.getPackageName());
            }

            if (intent != null) {
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                ctx.startActivity(intent);
                opened = true;
            }
        } catch (Exception ignored) {}

        JSObject res = new JSObject();
        res.put("ok", opened);
        call.resolve(res);
    }

    @PluginMethod
    public void getDailyNativeStats(PluginCall call) {
        Context ctx = getContext();
        SharedPreferences prefs = ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String today = todayKey();
        String storedDay = prefs.getString("statsDateKey", "");
        JSObject res = new JSObject();
        if (!today.equals(storedDay)) {
            res.put("blockedAttempts", 0);
            res.put("reelsBlocked", 0);
            res.put("lastAttemptApp", "");
        } else {
            res.put("blockedAttempts", prefs.getInt("blockedAttempts", 0));
            res.put("reelsBlocked", prefs.getInt("reelsBlocked", 0));
            res.put("lastAttemptApp", prefs.getString("lastAttemptApp", ""));
        }
        call.resolve(res);
    }

    @PluginMethod
    public void showTestOverlay(PluginCall call) {
        String msg = call.getString("message", "Focus chal raha hai, wapas NSTA mein padhai karo!");
        int sec = Math.max(2, Math.min(10, call.getInt("durationSec", 5)));
        boolean ok = NstaFocusBlockerOverlay.show(getContext(), msg, sec * 1000L, true);
        JSObject res = new JSObject();
        res.put("ok", ok);
        call.resolve(res);
    }

    public static void recordBlockedAttempt(Context ctx, String appPackage, boolean isReelOrShort) {
        SharedPreferences prefs = ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String today = todayKey();
        String storedDay = prefs.getString("statsDateKey", "");
        int attempts = today.equals(storedDay) ? prefs.getInt("blockedAttempts", 0) : 0;
        int reels = today.equals(storedDay) ? prefs.getInt("reelsBlocked", 0) : 0;

        SharedPreferences.Editor ed = prefs.edit();
        ed.putString("statsDateKey", today);
        if (isReelOrShort) {
            ed.putInt("reelsBlocked", reels + 1);
        } else {
            ed.putInt("blockedAttempts", attempts + 1);
        }
        ed.putString("lastAttemptApp", appPackage != null ? appPackage : "");
        ed.apply();
    }

    public static boolean isBlockerCurrentlyActive(Context ctx) {
        SharedPreferences prefs = ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        if (!prefs.getBoolean("blockerEnabled", false)) return false;
        String unlockedDay = prefs.getString("dailyUnlockedDateKey", "");
        if (todayKey().equals(unlockedDay)) return false;
        long breakUntil = prefs.getLong("breakUntilMs", 0L);
        return breakUntil <= System.currentTimeMillis();
    }

    public static boolean hasUsageStatsPermission(Context ctx) {
        try {
            AppOpsManager appOps = (AppOpsManager) ctx.getSystemService(Context.APP_OPS_SERVICE);
            if (appOps == null) return false;
            int mode = appOps.checkOpNoThrow(
                AppOpsManager.OPSTR_GET_USAGE_STATS,
                Process.myUid(),
                ctx.getPackageName()
            );
            return mode == AppOpsManager.MODE_ALLOWED;
        } catch (Exception e) {
            return false;
        }
    }

    public static boolean isAccessibilityServiceEnabled(Context ctx) {
        try {
            String expected = new ComponentName(ctx, NstaFocusAccessibilityService.class).flattenToString();
            String enabled = Settings.Secure.getString(
                ctx.getContentResolver(),
                Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES
            );
            if (TextUtils.isEmpty(enabled)) return false;
            return enabled.toLowerCase(Locale.ROOT).contains(expected.toLowerCase(Locale.ROOT));
        } catch (Exception e) {
            return false;
        }
    }

    public static boolean isBatteryOptimizationIgnored(Context ctx) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return true;
        try {
            PowerManager pm = (PowerManager) ctx.getSystemService(Context.POWER_SERVICE);
            return pm != null && pm.isIgnoringBatteryOptimizations(ctx.getPackageName());
        } catch (Exception e) {
            return false;
        }
    }

    public static boolean isDeviceAdminActive(Context ctx) {
        try {
            DevicePolicyManager dpm = (DevicePolicyManager) ctx.getSystemService(Context.DEVICE_POLICY_SERVICE);
            ComponentName admin = new ComponentName(ctx, NstaDeviceAdminReceiver.class);
            return dpm != null && dpm.isAdminActive(admin);
        } catch (Exception e) {
            return false;
        }
    }
}
