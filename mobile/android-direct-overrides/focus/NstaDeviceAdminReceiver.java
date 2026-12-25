package com.nsta.studyapp.focus;

import android.app.admin.DeviceAdminReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;

/**
 * Optional Device Admin receiver backing the 24-Hour Uninstall Guard.
 * Deactivation is allowed via Parent PIN or after the 24-hour cooldown expires.
 */
public class NstaDeviceAdminReceiver extends DeviceAdminReceiver {
    @Override
    public CharSequence onDisableRequested(Context context, Intent intent) {
        SharedPreferences prefs = context.getSharedPreferences(NstaFocusGuardianPlugin.PREFS_NAME, Context.MODE_PRIVATE);
        boolean guardOn = prefs.getBoolean("uninstallGuardEnabled", false);
        long unlockAt = prefs.getLong("uninstallUnlockRequestAtMs", 0L);
        if (guardOn && (unlockAt == 0L || unlockAt > System.currentTimeMillis())) {
            return "24-Hour Uninstall Guard is active. Open NSTA Focus Guardian and enter Parent PIN or complete the 24-hour cooldown first.";
        }
        return super.onDisableRequested(context, intent);
    }
}
