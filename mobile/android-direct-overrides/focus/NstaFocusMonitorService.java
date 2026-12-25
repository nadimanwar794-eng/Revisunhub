package com.nsta.studyapp.focus;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.app.usage.UsageEvents;
import android.app.usage.UsageStatsManager;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import androidx.annotation.Nullable;
import androidx.core.app.NotificationCompat;
import com.nsta.studyapp.MainActivity;
import org.json.JSONArray;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;

/**
 * Foreground fallback monitor using UsageStatsManager for OEM phones
 * (Realme/Samsung/Infinix/Xiaomi) where Accessibility events may throttle.
 */
public class NstaFocusMonitorService extends Service {
    private static final String CHANNEL_ID = "nsta_focus_guardian_channel";
    private static final int NOTIF_ID = 7401;
    private static final long POLL_MS = 1800L;

    private final Handler handler = new Handler(Looper.getMainLooper());
    private long lastBlockedMs = 0L;

    private final Runnable pollTask = new Runnable() {
        @Override
        public void run() {
            try {
                if (NstaFocusGuardianPlugin.isBlockerCurrentlyActive(NstaFocusMonitorService.this)
                    && NstaFocusGuardianPlugin.hasUsageStatsPermission(NstaFocusMonitorService.this)) {
                    String fgPkg = queryForegroundPackage();
                    if (fgPkg != null && !fgPkg.equals(getPackageName())) {
                        SharedPreferences prefs = getSharedPreferences(
                            NstaFocusGuardianPlugin.PREFS_NAME,
                            MODE_PRIVATE
                        );
                        Set<String> blocked = parseStringSet(prefs.getString("blockedPackagesJson", "[]"));
                        boolean safeYt = prefs.getBoolean("safeYoutubeNativeEnforce", true);
                        boolean hit = blocked.contains(fgPkg.toLowerCase(Locale.ROOT))
                            || (safeYt && "com.google.android.youtube".equals(fgPkg));
                        if (hit && System.currentTimeMillis() - lastBlockedMs > 1800L) {
                            lastBlockedMs = System.currentTimeMillis();
                            NstaFocusGuardianPlugin.recordBlockedAttempt(NstaFocusMonitorService.this, fgPkg, false);
                            String msg = prefs.getString("overlayMessage", "Focus chal raha hai, wapas NSTA mein padhai karo!");
                            NstaFocusBlockerOverlay.show(NstaFocusMonitorService.this, msg, 0L, false);
                        }
                    }
                }
            } catch (Exception ignored) {}
            handler.postDelayed(this, POLL_MS);
        }
    };

    @Override
    public void onCreate() {
        super.onCreate();
        ensureChannel();
        startForeground(NOTIF_ID, buildNotification());
        handler.post(pollTask);
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        return START_STICKY;
    }

    @Override
    public void onDestroy() {
        handler.removeCallbacks(pollTask);
        super.onDestroy();
    }

    @Nullable
    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    private String queryForegroundPackage() {
        UsageStatsManager usm = (UsageStatsManager) getSystemService(Context.USAGE_STATS_SERVICE);
        if (usm == null) return null;
        long end = System.currentTimeMillis();
        long start = end - 10_000L;
        UsageEvents events = usm.queryEvents(start, end);
        UsageEvents.Event ev = new UsageEvents.Event();
        String lastPkg = null;
        while (events.hasNextEvent()) {
            events.getNextEvent(ev);
            if (ev.getEventType() == UsageEvents.Event.MOVE_TO_FOREGROUND
                || ev.getEventType() == UsageEvents.Event.ACTIVITY_RESUMED) {
                lastPkg = ev.getPackageName();
            }
        }
        return lastPkg;
    }

    private Set<String> parseStringSet(String json) {
        Set<String> set = new HashSet<>();
        try {
            JSONArray arr = new JSONArray(json);
            for (int i = 0; i < arr.length(); i++) {
                set.add(arr.optString(i, "").toLowerCase(Locale.ROOT));
            }
        } catch (Exception ignored) {}
        return set;
    }

    private void ensureChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel ch = new NotificationChannel(
                CHANNEL_ID,
                "NSTA Focus Guardian",
                NotificationManager.IMPORTANCE_LOW
            );
            ch.setDescription("Keeps Study Focus App Blocker active during study hours");
            NotificationManager nm = getSystemService(NotificationManager.class);
            if (nm != null) nm.createNotificationChannel(ch);
        }
    }

    private Notification buildNotification() {
        Intent open = new Intent(this, MainActivity.class);
        PendingIntent pi = PendingIntent.getActivity(
            this,
            0,
            open,
            PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT
        );
        return new NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(android.R.drawable.ic_lock_lock)
            .setContentTitle("NSTA Focus Guardian Active")
            .setContentText("Routine complete hone tak distractions locked hain")
            .setContentIntent(pi)
            .setOngoing(true)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .build();
    }
}
