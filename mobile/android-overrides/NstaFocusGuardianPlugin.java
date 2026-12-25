package com.nsta.studyapp;

import android.app.AppOpsManager;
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
import java.util.Collections;
import java.util.Comparator;
import java.util.HashSet;
import java.util.List;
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
        boolean focusActive = Boolean.TRUE.equals(call.getBoolean("focusActive", false));
        boolean autoFocusAfterBreak = Boolean.TRUE.equals(call.getBoolean("autoFocusAfterBreak", true));
        boolean reelsShortsBlock = Boolean.TRUE.equals(call.getBoolean("reelsShortsBlockEnabled", true));
        boolean safeYtBlock = Boolean.TRUE.equals(call.getBoolean("safeYouTubeBlockEnabled", true));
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
        }

        NstaFocusPrefs.syncConfig(
            ctx,
            focusActive,
            autoFocusAfterBreak,
            blocked,
            reelsShortsBlock,
            safeYtBlock,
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
                JSObject obj = new JSObject();
                obj.put("packageName", pkg);
                obj.put("label", label);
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
