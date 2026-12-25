package com.nsta.studyapp.focus;

import android.accessibilityservice.AccessibilityService;
import android.content.SharedPreferences;
import android.view.accessibility.AccessibilityEvent;
import android.view.accessibility.AccessibilityNodeInfo;
import org.json.JSONArray;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;

/**
 * Step 2 Direct APK Accessibility Service:
 * - Blocks selected distracting apps with OLED Focus Overlay
 * - Detects Instagram Reels & YouTube Shorts via updatable keyword/viewId hints -> GLOBAL_ACTION_BACK
 * - Enforces Safe YouTube Mode by blocking external YouTube app during study hours
 * - Protects NSTA App Info uninstall screen when 24h Uninstall Guard cooldown is active
 */
public class NstaFocusAccessibilityService extends AccessibilityService {
    private long lastBlockEventMs = 0L;
    private long lastReelBackMs = 0L;

    @Override
    public void onAccessibilityEvent(AccessibilityEvent event) {
        if (event == null || event.getPackageName() == null) return;
        String pkg = event.getPackageName().toString();
        String ownPkg = getPackageName();
        if (pkg.equals(ownPkg)) return;

        SharedPreferences prefs = getSharedPreferences(NstaFocusGuardianPlugin.PREFS_NAME, MODE_PRIVATE);

        // 1. 24-Hour Uninstall Guard check on Settings / Package Installer screens
        if (prefs.getBoolean("uninstallGuardEnabled", false)) {
            long unlockAt = prefs.getLong("uninstallUnlockRequestAtMs", 0L);
            boolean stillGuarded = unlockAt == 0L || unlockAt > System.currentTimeMillis();
            if (stillGuarded && isSettingsOrInstaller(pkg) && screenMentionsOwnUninstall(getRootInActiveWindow())) {
                long now = System.currentTimeMillis();
                if (now - lastBlockEventMs > 1200L) {
                    lastBlockEventMs = now;
                    performGlobalAction(GLOBAL_ACTION_BACK);
                    NstaFocusBlockerOverlay.show(
                        this,
                        "24-Hour Uninstall Guard active hai! Parent PIN ya 24h cooldown ke baad hi uninstall hoga.",
                        3500L,
                        false
                    );
                }
                return;
            }
        }

        // 2. Active Focus / Routine Blocker check
        if (!NstaFocusGuardianPlugin.isBlockerCurrentlyActive(this)) return;

        long now = System.currentTimeMillis();
        Set<String> blockedPkgs = parseStringSet(prefs.getString("blockedPackagesJson", "[]"));
        boolean safeYtEnforce = prefs.getBoolean("safeYoutubeNativeEnforce", true);
        boolean blockReels = prefs.getBoolean("reelsShortsBlockEnabled", true);
        String msg = prefs.getString("overlayMessage", "Focus chal raha hai, wapas NSTA mein padhai karo!");

        // Full App Block (including external YouTube when Safe YouTube Mode is enforced)
        boolean isExternalYouTubeBlocked = safeYtEnforce && "com.google.android.youtube".equals(pkg);
        if (blockedPkgs.contains(pkg) || isExternalYouTubeBlocked) {
            if (now - lastBlockEventMs > 1000L) {
                lastBlockEventMs = now;
                NstaFocusGuardianPlugin.recordBlockedAttempt(this, pkg, false);
                performGlobalAction(GLOBAL_ACTION_HOME);
                NstaFocusBlockerOverlay.show(
                    this,
                    isExternalYouTubeBlocked
                        ? "External YouTube study time mein band hai — padhai ke liye NSTA Safe YouTube Mode use karo!"
                        : msg,
                    0L,
                    false
                );
            }
            return;
        }

        // Specific Reels / Shorts Auto-Back inside Instagram or YouTube
        if (blockReels && ("com.instagram.android".equals(pkg) || "com.google.android.youtube".equals(pkg))) {
            Set<String> keywords = parseStringSet(prefs.getString("reelsKeywordsJson", "[]"));
            if (nodeTreeLooksLikeReelsOrShorts(getRootInActiveWindow(), keywords, 0)) {
                if (now - lastReelBackMs > 1200L) {
                    lastReelBackMs = now;
                    NstaFocusGuardianPlugin.recordBlockedAttempt(this, pkg + ":reels", true);
                    performGlobalAction(GLOBAL_ACTION_BACK);
                    NstaFocusBlockerOverlay.show(
                        this,
                        "Reels / Shorts block hain! Wapas NSTA mein padhai karo.",
                        2500L,
                        false
                    );
                }
            }
        }
    }

    private boolean isSettingsOrInstaller(String pkg) {
        return pkg.contains("settings")
            || pkg.contains("packageinstaller")
            || pkg.contains("appinstaller");
    }

    private boolean screenMentionsOwnUninstall(AccessibilityNodeInfo root) {
        if (root == null) return false;
        StringBuilder sb = new StringBuilder();
        collectText(root, sb, 0);
        String text = sb.toString().toLowerCase(Locale.ROOT);
        boolean mentionsApp = text.contains("nsta") || text.contains("national study");
        boolean mentionsDanger = text.contains("uninstall") || text.contains("force stop") || text.contains("clear data");
        return mentionsApp && mentionsDanger;
    }

    private boolean nodeTreeLooksLikeReelsOrShorts(AccessibilityNodeInfo node, Set<String> keywords, int depth) {
        if (node == null || depth > 8) return false;
        String viewId = node.getViewIdResourceName() != null
            ? node.getViewIdResourceName().toLowerCase(Locale.ROOT)
            : "";
        CharSequence desc = node.getContentDescription();
        String descStr = desc != null ? desc.toString().toLowerCase(Locale.ROOT) : "";

        for (String kw : keywords) {
            if (kw.isEmpty()) continue;
            if (viewId.contains(kw) || (node.isSelected() && descStr.contains(kw))) {
                return true;
            }
        }

        int childCount = node.getChildCount();
        for (int i = 0; i < childCount && i < 20; i++) {
            AccessibilityNodeInfo child = node.getChild(i);
            if (child != null) {
                boolean hit = nodeTreeLooksLikeReelsOrShorts(child, keywords, depth + 1);
                child.recycle();
                if (hit) return true;
            }
        }
        return false;
    }

    private void collectText(AccessibilityNodeInfo node, StringBuilder sb, int depth) {
        if (node == null || depth > 6 || sb.length() > 2500) return;
        if (node.getText() != null) {
            sb.append(node.getText()).append(' ');
        }
        int childCount = node.getChildCount();
        for (int i = 0; i < childCount && i < 16; i++) {
            AccessibilityNodeInfo child = node.getChild(i);
            if (child != null) {
                collectText(child, sb, depth + 1);
                child.recycle();
            }
        }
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

    @Override
    public void onInterrupt() {
        // No-op
    }
}
