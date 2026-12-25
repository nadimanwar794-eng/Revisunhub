package com.nsta.studyapp;

import android.accessibilityservice.AccessibilityService;
import android.app.usage.UsageEvents;
import android.app.usage.UsageStatsManager;
import android.content.Context;
import android.content.Intent;
import android.os.Handler;
import android.os.Looper;
import android.view.accessibility.AccessibilityEvent;
import android.view.accessibility.AccessibilityNodeInfo;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;

/**
 * Hardened Step 2 Direct APK Accessibility Service for NSTA Focus Guardian:
 * 1. Uninstall Guard (24h cooldown) — stays active even after Today's Routine completes.
 *    Covers Android Settings, Package Installer, Play Store, Xiaomi, Realme/OPPO, Vivo, Samsung, and Infinix.
 * 2. Distracting App Blocker using BOTH Accessibility events AND UsageStatsManager polling (every 1.5s)
 *    so apps are caught reliably even if an OEM delays window events or when a 10-min break expires mid-scroll.
 * 3. Uses real TYPE_APPLICATION_OVERLAY (FocusOverlayManager) first so Android 10-15 BAL restrictions
 *    cannot hide the blocker; falls back to GLOBAL_ACTION_HOME + FocusBlockerActivity if overlay isn't granted.
 * 4. Instagram Reels / YouTube Shorts / Facebook Reels auto-exit using player/tab view IDs (no nav-bar false positives).
 * 5. Non-educational YouTube filter checking ONLY active video player title nodes (never bottom nav labels).
 */
public class NstaFocusAccessibilityService extends AccessibilityService {
    private static final String OWN_PKG = "com.nsta.studyapp";
    private static final long MIN_BLOCK_GAP_MS = 1200L;
    private static final long MIN_BACK_GAP_MS = 1000L;
    private static final long POLL_INTERVAL_MS = 1500L;

    private static final Set<String> INSTALLER_PACKAGES = new HashSet<>(Arrays.asList(
        "com.google.android.packageinstaller",
        "com.android.packageinstaller",
        "com.android.settings",
        "com.android.vending",
        "com.miui.securitycenter",
        "com.miui.home",
        "com.coloros.safecenter",
        "com.coloros.securitypermission",
        "com.oplus.safecenter",
        "com.vivo.permissionmanager",
        "com.samsung.android.lool",
        "com.sec.android.app.launcher",
        "com.transsion.phonemanager",
        "com.transsion.hilauncher"
    ));

    private static final Set<String> REELS_PACKAGES = new HashSet<>(Arrays.asList(
        "com.instagram.android",
        "com.google.android.youtube",
        "com.facebook.katana"
    ));

    private static final String[] EDU_KEYWORDS = new String[] {
        "class 9", "class 10", "class 11", "class 12", "ncert", "cbse", "bseb",
        "lecture", "physics", "chemistry", "biology", "maths", "mathematics",
        "history", "geography", "polity", "economics", "science", "grammar",
        "chapter", "syllabus", "exam", "jee", "neet", "upsc", "ssc", "mcq",
        "revision", "one shot", "notes", "formula", "solution", "theorem",
        "tutorial", "education", "study", "hindi", "english", "sanskrit"
    };

    private static final String[] NON_EDU_KEYWORDS = new String[] {
        "prank", "roast", "vlog", "funny", "comedy", "meme", "reaction",
        "free fire", "bgmi", "pubg", "gameplay", "gaming", "official music video",
        "dj remix", "full movie", "trailer", "web series", "episode", "standup",
        "dance cover", "whatsapp status"
    };

    private final Handler handler = new Handler(Looper.getMainLooper());
    private long lastBlockAtMs = 0L;
    private long lastBackAtMs = 0L;
    private String lastForegroundPkg = "";

    private final Runnable foregroundWatcher = new Runnable() {
        @Override
        public void run() {
            try {
                String usagePkg = queryForegroundPackageFromUsageStats();
                if (usagePkg != null && !usagePkg.isEmpty()) {
                    lastForegroundPkg = usagePkg;
                }

                if (OWN_PKG.equals(lastForegroundPkg)) {
                    FocusOverlayManager.dismiss();
                } else if (NstaFocusPrefs.isFocusActive(NstaFocusAccessibilityService.this)) {
                    Set<String> blocked = NstaFocusPrefs.getBlockedPackages(NstaFocusAccessibilityService.this);
                    if (!lastForegroundPkg.isEmpty() && blocked.contains(lastForegroundPkg)) {
                        NstaFocusPrefs.recordBlockedAttempt(NstaFocusAccessibilityService.this, lastForegroundPkg);
                        blockNow(FocusBlockerActivity.REASON_APP_BLOCKED, lastForegroundPkg, true);
                    }
                }
            } catch (Exception ignored) {}
            handler.postDelayed(this, POLL_INTERVAL_MS);
        }
    };

    @Override
    protected void onServiceConnected() {
        super.onServiceConnected();
        handler.removeCallbacks(foregroundWatcher);
        handler.postDelayed(foregroundWatcher, POLL_INTERVAL_MS);
    }

    @Override
    public void onAccessibilityEvent(AccessibilityEvent event) {
        if (event == null || event.getPackageName() == null) return;
        String pkg = event.getPackageName().toString();

        if (OWN_PKG.equals(pkg)) {
            lastForegroundPkg = OWN_PKG;
            FocusOverlayManager.dismiss();
            return;
        }

        if (event.getEventType() == AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED) {
            lastForegroundPkg = pkg;
        }

        if (NstaFocusPrefs.isUninstallGuardActive(this) && INSTALLER_PACKAGES.contains(pkg)) {
            if (isTryingToUninstallOwnApp()) {
                blockNow(FocusBlockerActivity.REASON_UNINSTALL_GUARD, OWN_PKG, true);
                return;
            }
        }

        boolean focusActive = NstaFocusPrefs.isFocusActive(this);

        if (focusActive) {
            Set<String> blocked = NstaFocusPrefs.getBlockedPackages(this);
            if (blocked.contains(pkg)) {
                NstaFocusPrefs.recordBlockedAttempt(this, pkg);
                blockNow(FocusBlockerActivity.REASON_APP_BLOCKED, pkg, true);
                return;
            }
        }

        if (NstaFocusPrefs.isReelsShortsBlockEnabled(this)
            && !NstaFocusPrefs.isRoutineAllDoneToday(this)
            && !NstaFocusPrefs.isBreakActive(this)
            && REELS_PACKAGES.contains(pkg)) {
            if (detectReelsOrShorts(pkg)) {
                long now = System.currentTimeMillis();
                if (now - lastBackAtMs > MIN_BACK_GAP_MS) {
                    lastBackAtMs = now;
                    NstaFocusPrefs.recordBlockedAttempt(this, pkg);
                    performGlobalAction(GLOBAL_ACTION_BACK);
                    blockNow(FocusBlockerActivity.REASON_REELS_BLOCKED, pkg, false);
                }
                return;
            }
        }

        if ("com.google.android.youtube".equals(pkg)
            && NstaFocusPrefs.isSafeYouTubeBlockEnabled(this)
            && !NstaFocusPrefs.isRoutineAllDoneToday(this)
            && !NstaFocusPrefs.isBreakActive(this)) {
            if (detectNonEducationalYouTubeVideo()) {
                long now = System.currentTimeMillis();
                if (now - lastBlockAtMs > MIN_BLOCK_GAP_MS) {
                    NstaFocusPrefs.recordBlockedAttempt(this, pkg);
                    performGlobalAction(GLOBAL_ACTION_BACK);
                    blockNow(FocusBlockerActivity.REASON_YT_NON_EDU, pkg, false);
                }
            }
        }
    }

    private String queryForegroundPackageFromUsageStats() {
        try {
            UsageStatsManager usm = (UsageStatsManager) getSystemService(Context.USAGE_STATS_SERVICE);
            if (usm == null) return null;
            long end = System.currentTimeMillis();
            long begin = end - 10_000L;
            UsageEvents events = usm.queryEvents(begin, end);
            if (events == null) return null;
            UsageEvents.Event ev = new UsageEvents.Event();
            String lastPkg = null;
            long lastTs = 0L;
            while (events.hasNextEvent()) {
                events.getNextEvent(ev);
                if (ev.getEventType() == UsageEvents.Event.MOVE_TO_FOREGROUND
                    || ev.getEventType() == UsageEvents.Event.ACTIVITY_RESUMED) {
                    if (ev.getTimeStamp() >= lastTs) {
                        lastTs = ev.getTimeStamp();
                        lastPkg = ev.getPackageName();
                    }
                }
            }
            return lastPkg;
        } catch (Exception ignored) {
            return null;
        }
    }

    private boolean isTryingToUninstallOwnApp() {
        AccessibilityNodeInfo root = getRootInActiveWindow();
        if (root == null) return false;
        try {
            StringBuilder buf = new StringBuilder();
            collectText(root, buf, 0, 120);
            String combined = buf.toString().toLowerCase(Locale.ROOT);
            boolean mentionsNsta = combined.contains("nsta") || combined.contains(OWN_PKG);
            if (!mentionsNsta) return false;
            String[] dangerWords = new String[] {
                "uninstall", "force stop", "clear data", "clear storage",
                "disable", "app info", "delete app", "हटाएँ", "अनइंस्टॉल", "फोर्स स्टॉप"
            };
            for (String w : dangerWords) {
                if (combined.contains(w)) return true;
            }
            return false;
        } catch (Exception ignored) {
            return false;
        } finally {
            try { root.recycle(); } catch (Exception ignored) {}
        }
    }

    private boolean detectReelsOrShorts(String pkg) {
        AccessibilityNodeInfo root = getRootInActiveWindow();
        if (root == null) return false;
        try {
            if ("com.instagram.android".equals(pkg)) {
                return hasNodeWithViewIdSubstring(root, "clips_viewer")
                    || hasNodeWithViewIdSubstring(root, "reel_viewer")
                    || hasNodeWithViewIdSubstring(root, "clips_video")
                    || hasSelectedTabWithLabel(root, "reels");
            }
            if ("com.google.android.youtube".equals(pkg)) {
                return hasNodeWithViewIdSubstring(root, "reel_player")
                    || hasNodeWithViewIdSubstring(root, "reel_recycler")
                    || hasNodeWithViewIdSubstring(root, "shorts_player")
                    || hasNodeWithViewIdSubstring(root, "shorts_video")
                    || hasSelectedTabWithLabel(root, "shorts");
            }
            if ("com.facebook.katana".equals(pkg)) {
                return hasNodeWithViewIdSubstring(root, "reels_viewer")
                    || hasNodeWithViewIdSubstring(root, "fb_shorts")
                    || hasSelectedTabWithLabel(root, "reels");
            }
            return false;
        } catch (Exception ignored) {
            return false;
        } finally {
            try { root.recycle(); } catch (Exception ignored) {}
        }
    }

    private boolean detectNonEducationalYouTubeVideo() {
        AccessibilityNodeInfo root = getRootInActiveWindow();
        if (root == null) return false;
        try {
            StringBuilder titleBuf = new StringBuilder();
            collectYouTubeVideoTitleText(root, titleBuf, 0);
            String title = titleBuf.toString().toLowerCase(Locale.ROOT).trim();
            if (title.length() < 6) return false;

            boolean hasNonEdu = false;
            for (String kw : NON_EDU_KEYWORDS) {
                if (title.contains(kw)) {
                    hasNonEdu = true;
                    break;
                }
            }
            if (!hasNonEdu) return false;

            for (String kw : EDU_KEYWORDS) {
                if (title.contains(kw)) {
                    return false;
                }
            }
            return true;
        } catch (Exception ignored) {
            return false;
        } finally {
            try { root.recycle(); } catch (Exception ignored) {}
        }
    }

    private void collectYouTubeVideoTitleText(AccessibilityNodeInfo node, StringBuilder out, int depth) {
        if (node == null || depth > 10 || out.length() > 600) return;
        String id = node.getViewIdResourceName();
        if (id != null) {
            String low = id.toLowerCase(Locale.ROOT);
            if (low.contains("video_title") || low.contains("watch_player") || low.contains("video_metadata")) {
                CharSequence txt = node.getText();
                if (txt != null && txt.length() > 0) {
                    out.append(txt).append(' ');
                }
            }
        }
        int count = node.getChildCount();
        for (int i = 0; i < count; i++) {
            AccessibilityNodeInfo child = node.getChild(i);
            if (child != null) {
                collectYouTubeVideoTitleText(child, out, depth + 1);
                try { child.recycle(); } catch (Exception ignored) {}
            }
        }
    }

    private boolean hasSelectedTabWithLabel(AccessibilityNodeInfo node, String labelLower) {
        if (node == null) return false;
        if (node.isSelected()) {
            CharSequence desc = node.getContentDescription();
            CharSequence txt = node.getText();
            if ((desc != null && desc.toString().toLowerCase(Locale.ROOT).contains(labelLower))
                || (txt != null && txt.toString().toLowerCase(Locale.ROOT).equals(labelLower))) {
                return true;
            }
        }
        int count = node.getChildCount();
        for (int i = 0; i < count; i++) {
            AccessibilityNodeInfo child = node.getChild(i);
            if (child != null) {
                boolean found = hasSelectedTabWithLabel(child, labelLower);
                try { child.recycle(); } catch (Exception ignored) {}
                if (found) return true;
            }
        }
        return false;
    }

    private void collectText(AccessibilityNodeInfo node, StringBuilder out, int depth, int limit) {
        if (node == null || depth > 8 || out.length() > 2500) return;
        CharSequence text = node.getText();
        if (text != null && text.length() > 0) {
            out.append(text).append(' ');
        }
        CharSequence desc = node.getContentDescription();
        if (desc != null && desc.length() > 0) {
            out.append(desc).append(' ');
        }
        int count = Math.min(node.getChildCount(), limit);
        for (int i = 0; i < count; i++) {
            AccessibilityNodeInfo child = node.getChild(i);
            if (child != null) {
                collectText(child, out, depth + 1, limit);
                try { child.recycle(); } catch (Exception ignored) {}
            }
        }
    }

    private boolean hasNodeWithViewIdSubstring(AccessibilityNodeInfo node, String substring) {
        if (node == null) return false;
        String id = node.getViewIdResourceName();
        if (id != null && id.toLowerCase(Locale.ROOT).contains(substring)) {
            return true;
        }
        int count = node.getChildCount();
        for (int i = 0; i < count; i++) {
            AccessibilityNodeInfo child = node.getChild(i);
            if (child != null) {
                boolean found = hasNodeWithViewIdSubstring(child, substring);
                try { child.recycle(); } catch (Exception ignored) {}
                if (found) return true;
            }
        }
        return false;
    }

    private void blockNow(String reason, String pkg, boolean sendHomeFirst) {
        long now = System.currentTimeMillis();
        if (now - lastBlockAtMs < MIN_BLOCK_GAP_MS) return;
        lastBlockAtMs = now;

        if (sendHomeFirst) {
            performGlobalAction(GLOBAL_ACTION_HOME);
        }

        if (FocusOverlayManager.canDrawOverlay(this)) {
            FocusOverlayManager.show(this, reason, pkg);
            return;
        }

        try {
            Intent i = new Intent(this, FocusBlockerActivity.class);
            i.putExtra(FocusBlockerActivity.EXTRA_REASON, reason);
            i.putExtra(FocusBlockerActivity.EXTRA_TARGET_PKG, pkg);
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
            startActivity(i);
        } catch (Exception ignored) {}
    }

    @Override
    public void onInterrupt() {}

    @Override
    public void onDestroy() {
        handler.removeCallbacks(foregroundWatcher);
        FocusOverlayManager.dismiss();
        super.onDestroy();
    }
}
