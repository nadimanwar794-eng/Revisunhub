package com.nsta.studyapp;

import android.accessibilityservice.AccessibilityService;
import android.app.usage.UsageEvents;
import android.app.usage.UsageStatsManager;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.view.accessibility.AccessibilityEvent;
import android.view.accessibility.AccessibilityNodeInfo;
import java.util.Arrays;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;

/**
 * Hardened Step 2 Direct APK Accessibility Service for NSTA Focus Guardian:
 * 1. Auto-ON daily Focus Mode (until Today's Study Routine completes).
 * 2. Uninstall Guard (24h cooldown) — stays ON even after Today's Routine completes.
 * 3. Manual blocked apps + AUTO-BLOCK ALL GAMES (CATEGORY_GAME + package/label detection)
 *    + AUTO-BLOCK NEWLY INSTALLED APPS (installed after guard baseline).
 * 4. Play Store / App Store / APK Installer download blocker during Focus Mode.
 * 5. Hardened Instagram Reels & Lite Reels, YouTube Shorts, and Facebook Reels auto-exit.
 * 6. WhatsApp Status / Updates / Channels blocker (keeps Chats & Study Groups usable).
 * 7. Strict Study-Only YouTube ALLOWLIST filter (blocks non-study videos & entertainment,
 *    allows genuine study/lecture/NCERT/board/exam videos).
 */
public class NstaFocusAccessibilityService extends AccessibilityService {
    private static final String OWN_PKG = "com.nsta.studyapp";
    private static final long MIN_BLOCK_GAP_MS = 1000L;
    private static final long MIN_BACK_GAP_MS = 850L;
    private static final long POLL_INTERVAL_MS = 1200L;

    private static final Pattern NSTA_WORD_PATTERN = Pattern.compile("\\bnsta\\b", Pattern.CASE_INSENSITIVE);

    private static final Set<String> INSTALLER_PACKAGES = new HashSet<>(Arrays.asList(
        "com.google.android.packageinstaller",
        "com.android.packageinstaller",
        "com.android.settings",
        "com.android.vending",
        "com.miui.securitycenter",
        "com.coloros.safecenter",
        "com.coloros.securitypermission",
        "com.oplus.safecenter",
        "com.vivo.permissionmanager",
        "com.samsung.android.lool",
        "com.transsion.phonemanager"
    ));

    private static final Set<String> STORE_PACKAGES = new HashSet<>(Arrays.asList(
        "com.android.vending",
        "com.google.android.packageinstaller",
        "com.android.packageinstaller",
        "com.xiaomi.mipicks",
        "com.heytap.market",
        "com.oppo.market",
        "com.vivo.appstore",
        "com.sec.android.app.samsungapps",
        "com.transsion.palmstore",
        "com.huawei.appmarket"
    ));

    private static final Set<String> REELS_PACKAGES = new HashSet<>(Arrays.asList(
        "com.instagram.android",
        "com.instagram.lite",
        "com.google.android.youtube",
        "com.facebook.katana",
        "com.facebook.lite"
    ));

    private static final Set<String> WHATSAPP_PACKAGES = new HashSet<>(Arrays.asList(
        "com.whatsapp",
        "com.whatsapp.w4b"
    ));

    private static final Set<String> BROWSER_PACKAGES = new HashSet<>(Arrays.asList(
        "com.android.chrome",
        "com.chrome.beta",
        "com.chrome.dev",
        "com.brave.browser",
        "com.microsoft.emmx",
        "org.mozilla.firefox",
        "com.opera.browser",
        "com.opera.mini.native",
        "com.sec.android.app.sbrowser",
        "com.duckduckgo.mobile.android",
        "com.kiwibrowser.browser",
        "com.UCMobile.intl",
        "com.vivo.browser",
        "com.mi.globalbrowser"
    ));

    private static final String[] BLOCKED_BROWSER_URL_HINTS = new String[] {
        "instagram.com",
        "youtube.com/shorts",
        "m.youtube.com/shorts",
        "facebook.com/reel",
        "facebook.com/watch",
        "m.facebook.com/reel",
        "fb.watch",
        "tiktok.com",
        "snapchat.com",
        "mojapp.in",
        "sharechat.com",
        "reddit.com",
        "twitter.com",
        "x.com/",
        "netflix.com",
        "hotstar.com",
        "jiocinema.com",
        "primevideo.com",
        "twitch.tv",
        "poki.com",
        "crazygames.com",
        "y8.com",
        "friv.com",
        "coolmathgames.com",
        "roblox.com",
        "now.gg",
        "slither.io",
        "krunker.io"
    };

    // Essential phone, study, payment, and system packages never auto-blocked by game/new-app rules.
    private static final Set<String> ESSENTIAL_EXACT_PACKAGES = new HashSet<>(Arrays.asList(
        OWN_PKG,
        "com.android.settings",
        "com.android.systemui",
        "com.android.vending",
        "com.google.android.packageinstaller",
        "com.android.packageinstaller",
        "com.google.android.youtube",
        "com.whatsapp",
        "com.whatsapp.w4b",
        "com.google.android.dialer",
        "com.android.dialer",
        "com.samsung.android.dialer",
        "com.google.android.apps.messaging",
        "com.android.mms",
        "com.android.contacts",
        "com.google.android.contacts",
        "com.google.android.calculator",
        "com.android.calculator2",
        "com.google.android.deskclock",
        "com.android.deskclock",
        "com.google.android.calendar",
        "com.google.android.apps.docs",
        "com.google.android.apps.docs.editors.docs",
        "com.google.android.apps.docs.editors.sheets",
        "com.google.android.apps.docs.editors.slides",
        "com.google.android.apps.classroom",
        "com.google.android.apps.tachyon",
        "com.google.android.apps.meetings",
        "us.zoom.videomeetings",
        "com.google.android.keep",
        "com.google.android.gm",
        "com.google.android.apps.nbu.paisa.user",
        "com.phonepe.app",
        "net.one97.paytm",
        "in.org.npci.upiapp",
        "com.adobe.reader",
        "org.telegram.messenger",
        "com.google.android.inputmethod.latin",
        "com.touchtype.swiftkey",
        "com.android.camera",
        "com.android.camera2",
        "com.google.android.GoogleCamera",
        "com.google.android.apps.photos",
        "com.google.android.apps.nbu.files",
        "com.google.android.documentsui",
        "com.android.documentsui",
        "com.google.android.apps.maps"
    ));

    private static final String[] GAME_HINTS = new String[] {
        "freefire", "free fire", "bgmi", "pubg", "battlegrounds", "ludo", "carrom",
        "roblox", "minecraft", "clashofclans", "clashroyale", "clash of clans", "clash royale",
        "callofduty", "call of duty", "codmobile", "garena", "supercell", "miniclip",
        "dream11", "mpl", "rummy", "teenpatti", "teen patti", "casino", "fantasy",
        "candycrush", "candy crush", "subwaysurf", "subway surfers", "templerun", "temple run",
        "stumbleguys", "stumble guys", "fallbuddies", "eightballpool", "8 ball pool",
        "shadowfight", "shadow fight", "asphalt", "efootball", "fifa", "brawlstars",
        "amongus", "among us", "valorant", "blockblast", "block blast", "drdriving", "dr. driving",
        "hillclimb", "hill climb", "stickman", "shooter", "sniper", "racing", "drift"
    };

    // Strict Study-Only YouTube ALLOWLIST (English, Hinglish, and Hindi Devanagari)
    private static final String[] EDU_ALLOWLIST_KEYWORDS = new String[] {
        "class 1", "class 2", "class 3", "class 4", "class 5", "class 6",
        "class 7", "class 8", "class 9", "class 10", "class 11", "class 12",
        "class ix", "class x", "class xi", "class xii", "9th", "10th", "11th", "12th",
        "ncert", "cbse", "bseb", "icse", "up board", "mp board", "rbse", "jac board",
        "bihar board", "board exam", "half yearly", "pre board", "annual exam",
        "lecture", "lec ", "chapter", "ch ", "one shot", "oneshot", "full chapter",
        "revision", "marathon", "crash course", "syllabus", "blueprint",
        "physics", "chemistry", "biology", "maths", "math ", "mathematics",
        "science", "social science", "sst", "history", "geography", "civics",
        "polity", "political science", "economics", "accountancy", "business studies",
        "hindi", "english", "sanskrit", "urdu", "grammar", "vyakaran", "sahitya",
        "essay", "letter writing", "translation", "comprehension",
        "jee", "neet", "cuet", "upsc", "bpsc", "ssc", "railway", "nda", "ctet", "tet",
        "mcq", "objective", "subjective", "pyq", "vvi", "most important",
        "question answer", "q&a", "solution", "exercise", "ex ", "theorem", "formula",
        "derivation", "numerical", "concept", "explanation", "explained", "notes",
        "sample paper", "model paper", "guess paper", "previous year", "test series",
        "quiz", "tutorial", "course", "coding", "programming", "python", "java",
        "javascript", "c++", "html", "css", "sql", "computer", "excel", "ms office",
        "study", "padhai", "padhna", "pariksha", "kaksha", "adhyay", "prashn", "uttar",
        "ganit", "vigyan", "bhautik", "rasayan", "jeev", "itihas", "bhugol",
        "nagrik", "arthshastra", "sutra", "samikaran", "trigonometry", "calculus",
        "algebra", "geometry", "quadratic", "polynomial", "probability", "statistics",
        "matrices", "determinants", "vector", "optics", "electricity", "magnetism",
        "thermodynamics", "electrostatics", "kinematics", "gravitation", "motion",
        "organic", "inorganic", "periodic table", "mole concept", "acid base", "carbon",
        "cell", "dna", "genetics", "photosynthesis", "ecosystem", "reproduction",
        "khan sir", "physics wallah", "alakh pandey", "pw ", "magnet brains",
        "vedantu", "unacademy", "adda247", "dear sir", "study iq", "target board",
        "disha online", "ask class", "pankaj study", "apna college", "codewithharry",
        "learn", "education", "educational", "teacher", "coaching", "tuition",
        "spok", "spoken english", "vocabulary", "tense", "active passive",
        "कक्षा", "अध्याय", "प्रश्न", "उत्तर", "गणित", "विज्ञान", "भौतिक",
        "रसायन", "जीव", "इतिहास", "भूगोल", "नागरिक", "अर्थशास्त्र", "हिंदी",
        "अंग्रेजी", "संस्कृत", "व्याकरण", "पढ़ाई", "परीक्षा", "मॉडल पेपर",
        "ऑब्जेक्टिव", "सूत्र", "नोट्स", "समीकरण", "लेक्चर", "रिवीजन"
    };

    // Hard deny override even if clickbait title contains "exam", "school", or "class 10".
    private static final String[] HARD_NON_EDU_KEYWORDS = new String[] {
        "prank", "roast", "comedy", "funny", "meme", "vlog", "daily vlog",
        "free fire", "bgmi", "pubg", "gameplay", "gaming", "live stream game",
        "official music video", "dj remix", "full movie", "movie scene", "bhojpuri",
        "trailer", "teaser", "web series", "standup", "stand up comedy",
        "dance cover", "love song", "sad song", "romantic song", "status video",
        "whatsapp status", "reaction video", "bigg boss", "biggboss", "ipl",
        "match highlights", "cricket live", "carryminati", "elvish", "mrbeast",
        "fukra", "triggered insaan", "techno gamerz", "total gaming",
        "cartoon", "anime episode", "kiss", "hot ", "sexy", "tiktok", "shorts"
    };

    private static final String[] YT_CHROME_SKIP_WORDS = new String[] {
        "home", "shorts", "subscriptions", "you", "library", "share", "remix",
        "download", "clip", "save", "subscribe", "subscribed", "comments",
        "like", "dislike", "report", "thanks", "ask", "pause video", "play video",
        "enter fullscreen", "exit fullscreen", "captions", "more video settings",
        "auto-play", "search", "notifications", "create", "cast", "more options"
    };

    private final Handler handler = new Handler(Looper.getMainLooper());
    private final Map<String, Boolean> gamePkgCache = new HashMap<>();
    private final Map<String, Boolean> newInstallCache = new HashMap<>();

    private long lastBlockAtMs = 0L;
    private long lastBackAtMs = 0L;
    private String lastForegroundPkg = "";
    private String lastClassName = "";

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
                } else if (!lastForegroundPkg.isEmpty()) {
                    boolean sleepActive = NstaFocusPrefs.isSleepLockActiveNow(NstaFocusAccessibilityService.this);
                    boolean focusActive = NstaFocusPrefs.isFocusActive(NstaFocusAccessibilityService.this);
                    if (sleepActive || focusActive) {
                        String blockReason = getAppBlockReason(lastForegroundPkg);
                        if (blockReason != null) {
                            String finalReason = sleepActive ? FocusBlockerActivity.REASON_SLEEP_LOCK : blockReason;
                            NstaFocusPrefs.recordBlockedAttempt(NstaFocusAccessibilityService.this, lastForegroundPkg);
                            blockNow(finalReason, lastForegroundPkg, true);
                        }
                    }
                }
            } catch (Exception ignored) {}
            handler.postDelayed(this, POLL_INTERVAL_MS);
        }
    };

    @Override
    protected void onServiceConnected() {
        super.onServiceConnected();
        gamePkgCache.clear();
        newInstallCache.clear();
        handler.removeCallbacks(foregroundWatcher);
        handler.postDelayed(foregroundWatcher, POLL_INTERVAL_MS);
    }

    @Override
    public void onAccessibilityEvent(AccessibilityEvent event) {
        if (event == null || event.getPackageName() == null) return;
        String pkg = event.getPackageName().toString();
        String cls = event.getClassName() != null ? event.getClassName().toString().toLowerCase(Locale.ROOT) : "";

        if (OWN_PKG.equals(pkg)) {
            lastForegroundPkg = OWN_PKG;
            lastClassName = cls;
            FocusOverlayManager.dismiss();
            return;
        }

        if (event.getEventType() == AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED) {
            lastForegroundPkg = pkg;
            lastClassName = cls;
        }

        // 1. Uninstall / Force-Stop / Clear-Data Guard for NSTA ONLY (allows Clear Cache & all other apps!)
        if (NstaFocusPrefs.isUninstallGuardActive(this) && INSTALLER_PACKAGES.contains(pkg)) {
            int guardAction = checkOwnAppProtectionAction(event);
            if (guardAction == GUARD_ACTION_DIALOG_BACK) {
                long now = System.currentTimeMillis();
                if (now - lastBackAtMs > MIN_BACK_GAP_MS) {
                    lastBackAtMs = now;
                    performGlobalAction(GLOBAL_ACTION_BACK);
                }
                blockNow(FocusBlockerActivity.REASON_UNINSTALL_GUARD, OWN_PKG, false);
                return;
            } else if (guardAction == GUARD_ACTION_NOTICE_ONLY) {
                blockNow(FocusBlockerActivity.REASON_UNINSTALL_GUARD, OWN_PKG, false);
                return;
            }
        }

        boolean sleepActive = NstaFocusPrefs.isSleepLockActiveNow(this);
        boolean focusActive = NstaFocusPrefs.isFocusActive(this);
        if (!focusActive && !sleepActive) {
            return;
        }

        // 2. Play Store / App Store / APK Installer Download Guard (blocks downloading new games/apps)
        if (NstaFocusPrefs.isBlockNewInstallsEnabled(this) && STORE_PACKAGES.contains(pkg)) {
            if (isTryingToDownloadNewApp(pkg)) {
                long now = System.currentTimeMillis();
                if (now - lastBackAtMs > MIN_BACK_GAP_MS) {
                    lastBackAtMs = now;
                    NstaFocusPrefs.recordBlockedAttempt(this, pkg);
                    performGlobalAction(GLOBAL_ACTION_BACK);
                    blockNow(sleepActive ? FocusBlockerActivity.REASON_SLEEP_LOCK : FocusBlockerActivity.REASON_NEW_DOWNLOAD_BLOCKED, pkg, false);
                }
                return;
            }
        }

        // 3. Manual blocked apps + Auto-block ALL Games + Auto-block Newly Installed Apps
        String appBlockReason = getAppBlockReason(pkg);
        if (appBlockReason != null) {
            NstaFocusPrefs.recordBlockedAttempt(this, pkg);
            blockNow(sleepActive ? FocusBlockerActivity.REASON_SLEEP_LOCK : appBlockReason, pkg, true);
            return;
        }

        // 4. Browser Bypass Blocker (blocks Reels/Shorts/social/gaming URLs inside Chrome/Brave/etc.)
        if (NstaFocusPrefs.isBrowserBlockEnabled(this) && BROWSER_PACKAGES.contains(pkg)) {
            if (detectBlockedBrowserUrl()) {
                long now = System.currentTimeMillis();
                if (now - lastBackAtMs > MIN_BACK_GAP_MS) {
                    lastBackAtMs = now;
                    NstaFocusPrefs.recordBlockedAttempt(this, pkg);
                    performGlobalAction(GLOBAL_ACTION_BACK);
                    blockNow(sleepActive ? FocusBlockerActivity.REASON_SLEEP_LOCK : FocusBlockerActivity.REASON_BROWSER_BLOCKED, pkg, false);
                }
                return;
            }
        }

        // 5. WhatsApp Status / Updates / Channels Blocker (keeps Chats & Study Groups usable)
        if (NstaFocusPrefs.isWhatsappStatusBlockEnabled(this) && WHATSAPP_PACKAGES.contains(pkg)) {
            if (detectWhatsAppStatusOrChannels(cls)) {
                long now = System.currentTimeMillis();
                if (now - lastBackAtMs > MIN_BACK_GAP_MS) {
                    lastBackAtMs = now;
                    NstaFocusPrefs.recordBlockedAttempt(this, pkg);
                    performGlobalAction(GLOBAL_ACTION_BACK);
                    blockNow(sleepActive ? FocusBlockerActivity.REASON_SLEEP_LOCK : FocusBlockerActivity.REASON_WHATSAPP_STATUS_BLOCKED, pkg, false);
                }
                return;
            }
        }

        // 6. Reels & Shorts Blocker (Instagram, Instagram Lite, YouTube Shorts, Facebook, FB Lite)
        if (NstaFocusPrefs.isReelsShortsBlockEnabled(this) && REELS_PACKAGES.contains(pkg)) {
            if (detectReelsOrShorts(pkg, cls)) {
                long now = System.currentTimeMillis();
                if (now - lastBackAtMs > MIN_BACK_GAP_MS) {
                    lastBackAtMs = now;
                    NstaFocusPrefs.recordBlockedAttempt(this, pkg);
                    performGlobalAction(GLOBAL_ACTION_BACK);
                    blockNow(sleepActive ? FocusBlockerActivity.REASON_SLEEP_LOCK : FocusBlockerActivity.REASON_REELS_BLOCKED, pkg, false);
                }
                return;
            }
        }

        // 7. Strict Study-Only YouTube ALLOWLIST Filter
        if ("com.google.android.youtube".equals(pkg) && NstaFocusPrefs.isSafeYouTubeBlockEnabled(this)) {
            if (detectNonStudyYouTubeVideo(cls)) {
                long now = System.currentTimeMillis();
                if (now - lastBlockAtMs > MIN_BLOCK_GAP_MS) {
                    lastBackAtMs = now;
                    NstaFocusPrefs.recordBlockedAttempt(this, pkg);
                    performGlobalAction(GLOBAL_ACTION_BACK);
                    blockNow(sleepActive ? FocusBlockerActivity.REASON_SLEEP_LOCK : FocusBlockerActivity.REASON_YT_NON_EDU, pkg, false);
                }
            }
        }
    }

    private boolean detectBlockedBrowserUrl() {
        AccessibilityNodeInfo root = getRootInActiveWindow();
        if (root == null) return false;
        try {
            String url = findBrowserAddressBarUrl(root, 0);
            if (url == null || url.isEmpty()) return false;
            String low = url.toLowerCase(Locale.ROOT).trim();
            // Always allow search result pages so students can search freely
            if (low.contains("google.com/search") || low.contains("bing.com/search") || low.contains("duckduckgo.com/?q=")) {
                return false;
            }
            for (String hint : BLOCKED_BROWSER_URL_HINTS) {
                if (low.contains(hint)) {
                    return true;
                }
            }
            return false;
        } catch (Exception ignored) {
            return false;
        } finally {
            try { root.recycle(); } catch (Exception ignored) {}
        }
    }

    private String findBrowserAddressBarUrl(AccessibilityNodeInfo node, int depth) {
        if (node == null || depth > 12) return null;
        String id = node.getViewIdResourceName();
        if (id != null && !node.isFocused()) {
            String lowId = id.toLowerCase(Locale.ROOT);
            if (lowId.contains("url_bar")
                || lowId.contains("location_bar")
                || lowId.contains("address_bar")
                || lowId.contains("omnibox")
                || lowId.contains("mozac_browser_toolbar_url_view")
                || lowId.contains("url_field")) {
                CharSequence txt = node.getText();
                if (txt != null && txt.length() > 3) {
                    return txt.toString();
                }
            }
        }
        int count = node.getChildCount();
        for (int i = 0; i < count; i++) {
            AccessibilityNodeInfo child = node.getChild(i);
            if (child != null) {
                String found = findBrowserAddressBarUrl(child, depth + 1);
                try { child.recycle(); } catch (Exception ignored) {}
                if (found != null) return found;
            }
        }
        return null;
    }

    private String getAppBlockReason(String pkg) {
        if (pkg == null || pkg.isEmpty() || OWN_PKG.equals(pkg)) return null;

        // Manual block list always wins
        Set<String> blocked = NstaFocusPrefs.getBlockedPackages(this);
        if (blocked.contains(pkg)) {
            return FocusBlockerActivity.REASON_APP_BLOCKED;
        }

        if (isEssentialOrSystemApp(pkg)) {
            return null;
        }

        // Auto-block ALL installed games (including newly downloaded games)
        if (NstaFocusPrefs.isBlockAllGamesEnabled(this) && isGamePackage(pkg)) {
            return FocusBlockerActivity.REASON_GAME_BLOCKED;
        }

        // Auto-block ANY newly installed non-essential app after guard baseline
        if (NstaFocusPrefs.isBlockNewInstallsEnabled(this) && isNewlyInstalledPackage(pkg)) {
            return FocusBlockerActivity.REASON_NEW_DOWNLOAD_BLOCKED;
        }

        return null;
    }

    private boolean isEssentialOrSystemApp(String pkg) {
        if (ESSENTIAL_EXACT_PACKAGES.contains(pkg)) return true;
        String low = pkg.toLowerCase(Locale.ROOT);
        if (low.contains("launcher") || low.contains("home") || low.contains("inputmethod")
            || low.contains("keyboard") || low.contains("systemui") || low.contains("settings")
            || low.contains("dialer") || low.contains("telecom") || low.contains("phone")
            || low.contains("permission") || low.contains("packageinstaller")
            || low.contains("documentsui") || low.contains("accessibility")
            || low.contains("securitycenter") || low.contains("safecenter")
            || low.contains("classroom") || low.contains("ncert") || low.contains("diksha")
            || low.contains("pw.live") || low.contains("physicswallah") || low.contains("allen")
            || low.contains("doubtnut") || low.contains("toppr") || low.contains("byjus")
            || low.contains("unacademy") || low.contains("vedantu") || low.contains("brainly")
            || low.contains("pdf")) {
            return true;
        }
        return false;
    }

    private boolean isGamePackage(String pkg) {
        Boolean cached = gamePkgCache.get(pkg);
        if (cached != null) return cached;
        boolean isGame = false;
        try {
            PackageManager pm = getPackageManager();
            ApplicationInfo ai = pm.getApplicationInfo(pkg, 0);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                if (ai.category == ApplicationInfo.CATEGORY_GAME) {
                    isGame = true;
                }
            }
            if (!isGame && (ai.flags & ApplicationInfo.FLAG_IS_GAME) != 0) {
                isGame = true;
            }
            if (!isGame) {
                CharSequence labelSeq = pm.getApplicationLabel(ai);
                String combined = (pkg + " " + (labelSeq != null ? labelSeq.toString() : "")).toLowerCase(Locale.ROOT);
                for (String hint : GAME_HINTS) {
                    if (combined.contains(hint)) {
                        isGame = true;
                        break;
                    }
                }
            }
        } catch (Exception ignored) {}
        gamePkgCache.put(pkg, isGame);
        return isGame;
    }

    private boolean isNewlyInstalledPackage(String pkg) {
        Boolean cached = newInstallCache.get(pkg);
        if (cached != null) return cached;
        boolean isNew = false;
        try {
            long baseline = NstaFocusPrefs.getGuardBaselineMs(this);
            if (baseline > 0L) {
                PackageManager pm = getPackageManager();
                ApplicationInfo ai = pm.getApplicationInfo(pkg, 0);
                boolean isSystem = (ai.flags & ApplicationInfo.FLAG_SYSTEM) != 0
                    || (ai.flags & ApplicationInfo.FLAG_UPDATED_SYSTEM_APP) != 0;
                if (!isSystem) {
                    PackageInfo pi = pm.getPackageInfo(pkg, 0);
                    if (pi != null && pi.firstInstallTime > baseline + 60_000L) {
                        isNew = true;
                    }
                }
            }
        } catch (Exception ignored) {}
        newInstallCache.put(pkg, isNew);
        return isNew;
    }

    private boolean isTryingToDownloadNewApp(String pkg) {
        AccessibilityNodeInfo root = getRootInActiveWindow();
        if (root == null) return false;
        try {
            StringBuilder buf = new StringBuilder();
            collectText(root, buf, 0, 120);
            String combined = buf.toString().toLowerCase(Locale.ROOT);

            // Never interfere with uninstalling OTHER apps
            if (combined.contains("do you want to uninstall")
                || combined.contains("uninstall this app")
                || combined.contains("अनइंस्टॉल")) {
                return false;
            }

            // Always allow updating or managing NSTA itself (uninstall guard handles deletion separately)
            if (mentionsOwnApp(combined)) {
                return false;
            }

            if (pkg.contains("packageinstaller")) {
                return combined.contains("do you want to install")
                    || combined.contains("install this app")
                    || combined.contains("इंस्टॉल")
                    || (hasClickableButtonWithExactLabel(root, "install") && !combined.contains("uninstall"));
            }

            // Play Store / OEM App Stores: block Games tab or clicking Install/Download on any new app
            if (hasSelectedTabWithLabel(root, "games") || hasSelectedTabWithLabel(root, "game")) {
                return true;
            }
            if (hasClickableButtonWithExactLabel(root, "install")
                || hasClickableButtonWithExactLabel(root, "download")
                || hasClickableButtonWithExactLabel(root, "get")
                || hasClickableButtonWithExactLabel(root, "इंस्टॉल")
                || hasClickableButtonWithExactLabel(root, "डाउनलोड")) {
                return true;
            }
            return false;
        } catch (Exception ignored) {
            return false;
        } finally {
            try { root.recycle(); } catch (Exception ignored) {}
        }
    }

    private static final int GUARD_ACTION_NONE = 0;
    private static final int GUARD_ACTION_NOTICE_ONLY = 1;
    private static final int GUARD_ACTION_DIALOG_BACK = 2;

    private long lastOwnAppSettingsSeenMs = 0L;
    private String cachedOwnAppLabelLower = "";

    private boolean mentionsOwnApp(String textLower) {
        if (textLower == null || textLower.isEmpty()) return false;
        if (textLower.contains(OWN_PKG)) return true;
        if (NSTA_WORD_PATTERN.matcher(textLower).find()) return true;
        if (cachedOwnAppLabelLower.isEmpty()) {
            try {
                CharSequence lbl = getPackageManager().getApplicationLabel(getApplicationInfo());
                if (lbl != null) {
                    cachedOwnAppLabelLower = lbl.toString().trim().toLowerCase(Locale.ROOT);
                }
            } catch (Exception ignored) {}
        }
        if (cachedOwnAppLabelLower.length() >= 4
            && !cachedOwnAppLabelLower.equals("nsta")
            && textLower.contains(cachedOwnAppLabelLower)) {
            return true;
        }
        return false;
    }

    private boolean isCacheLabel(String textLower) {
        return textLower.contains("cache") || textLower.contains("कैश");
    }

    private boolean isDangerousButtonLabel(String textLower) {
        if (textLower.isEmpty() || isCacheLabel(textLower)) return false;
        String[] dangerLabels = new String[] {
            "uninstall", "delete app", "remove app", "force stop",
            "clear data", "clear storage", "clear all data", "manage space",
            "erase data", "disable", "अनइंस्टॉल", "फोर्स स्टॉप",
            "डेटा साफ़", "डेटा मिटाएँ", "स्टोरेज साफ़", "ऐप हटाएँ"
        };
        for (String w : dangerLabels) {
            if (textLower.contains(w)) return true;
        }
        return false;
    }

    private boolean isDangerousConfirmationDialog(String textLower) {
        if (textLower.isEmpty()) return false;
        if (isCacheLabel(textLower) && !textLower.contains("all of this app") && !textLower.contains("all data")) {
            return false;
        }
        String[] confirmPhrases = new String[] {
            "do you want to uninstall",
            "uninstall this app",
            "remove this app",
            "delete this app",
            "if you force stop",
            "force stop this app",
            "force stop?",
            "delete app data",
            "clear all data",
            "all of this app's data",
            "all data will be deleted",
            "permanently deleted",
            "disable this app",
            "क्या आप इस ऐप को अनइंस्टॉल",
            "अनइंस्टॉल करना चाहते हैं",
            "सभी डेटा हटाएँ",
            "फोर्स स्टॉप करने से"
        };
        for (String phrase : confirmPhrases) {
            if (textLower.contains(phrase)) return true;
        }
        return false;
    }

    private String getEventClickedText(AccessibilityEvent event) {
        StringBuilder sb = new StringBuilder();
        try {
            if (event.getText() != null) {
                for (CharSequence cs : event.getText()) {
                    if (cs != null && cs.length() > 0) sb.append(cs).append(' ');
                }
            }
            if (event.getContentDescription() != null && event.getContentDescription().length() > 0) {
                sb.append(event.getContentDescription()).append(' ');
            }
            AccessibilityNodeInfo src = event.getSource();
            if (src != null) {
                try {
                    if (src.getText() != null) sb.append(src.getText()).append(' ');
                    if (src.getContentDescription() != null) sb.append(src.getContentDescription()).append(' ');
                } finally {
                    try { src.recycle(); } catch (Exception ignored) {}
                }
            }
        } catch (Exception ignored) {}
        return sb.toString().toLowerCase(Locale.ROOT).trim();
    }

    private int checkOwnAppProtectionAction(AccessibilityEvent event) {
        AccessibilityNodeInfo root = getRootInActiveWindow();
        if (root == null) return GUARD_ACTION_NONE;
        try {
            StringBuilder buf = new StringBuilder();
            collectText(root, buf, 0, 120);
            String combined = buf.toString().toLowerCase(Locale.ROOT);
            long now = System.currentTimeMillis();

            boolean mentionsOwn = mentionsOwnApp(combined);
            boolean isDialog = isDangerousConfirmationDialog(combined);

            if (mentionsOwn) {
                lastOwnAppSettingsSeenMs = now;
            } else if (!isDialog
                && (combined.contains("app info")
                    || combined.contains("all apps")
                    || combined.contains("manage apps")
                    || combined.contains("installed apps"))) {
                // User moved to app list or ANOTHER app's App Info screen -> clear tracking immediately
                lastOwnAppSettingsSeenMs = 0L;
            }

            boolean recentOwnAppContext = mentionsOwn || (now - lastOwnAppSettingsSeenMs < 20_000L);

            // 1. Confirmation dialog for Uninstall / Force Stop / Clear Data / Disable on NSTA
            if (isDialog && recentOwnAppContext) {
                return GUARD_ACTION_DIALOG_BACK;
            }

            // 2. Direct click on Uninstall / Force Stop / Clear Data / Clear Storage button inside NSTA Settings
            //    (Clear Cache is explicitly allowed!)
            if (event.getEventType() == AccessibilityEvent.TYPE_VIEW_CLICKED && recentOwnAppContext) {
                String clicked = getEventClickedText(event);
                if (isCacheLabel(clicked)) {
                    return GUARD_ACTION_NONE;
                }
                if (isDangerousButtonLabel(clicked)) {
                    return GUARD_ACTION_NOTICE_ONLY;
                }
            }

            return GUARD_ACTION_NONE;
        } catch (Exception ignored) {
            return GUARD_ACTION_NONE;
        } finally {
            try { root.recycle(); } catch (Exception ignored) {}
        }
    }

    private boolean detectWhatsAppStatusOrChannels(String cls) {
        if (cls.contains("statusplayback")
            || cls.contains("textstatuscomposer")
            || cls.contains("newsletter")
            || cls.contains("channelactivity")
            || cls.contains("mystatusesactivity")
            || cls.contains("statusrecipients")) {
            return true;
        }

        AccessibilityNodeInfo root = getRootInActiveWindow();
        if (root == null) return false;
        try {
            // Never block inside a normal Chat/Study Group message screen
            if (hasNodeWithViewIdSubstring(root, ":id/entry")
                || hasNodeWithViewIdSubstring(root, "conversation_text_row")
                || hasNodeWithViewIdSubstring(root, "conversation_contact_name")) {
                return false;
            }

            if (hasNodeWithViewIdSubstring(root, "status_playback")
                || hasNodeWithViewIdSubstring(root, "status_container")
                || hasNodeWithViewIdSubstring(root, "status_progress")
                || hasNodeWithViewIdSubstring(root, "status_reply")
                || hasNodeWithViewIdSubstring(root, "status_viewer")
                || hasNodeWithViewIdSubstring(root, "newsletter_")) {
                return true;
            }

            if (hasSelectedTabWithLabel(root, "updates")
                || hasSelectedTabWithLabel(root, "status")
                || hasSelectedTabWithLabel(root, "channels")
                || hasSelectedTabWithLabel(root, "अपडेट")
                || hasSelectedTabWithLabel(root, "स्टेटस")
                || hasSelectedTabWithLabel(root, "चैनल")) {
                return true;
            }

            StringBuilder buf = new StringBuilder();
            collectText(root, buf, 0, 120);
            String text = buf.toString().toLowerCase(Locale.ROOT);
            if (text.contains("my status")
                || text.contains("recent updates")
                || text.contains("viewed updates")
                || text.contains("muted updates")
                || text.contains("find channels")
                || text.contains("reply to status")
                || text.contains("मेरा स्टेटस")
                || text.contains("हाल के अपडेट")) {
                return true;
            }
            return false;
        } catch (Exception ignored) {
            return false;
        } finally {
            try { root.recycle(); } catch (Exception ignored) {}
        }
    }

    private boolean detectReelsOrShorts(String pkg, String cls) {
        if ("com.instagram.android".equals(pkg) || "com.instagram.lite".equals(pkg)) {
            if (cls.contains("clipsviewer") || cls.contains("reelviewer") || cls.contains("clips")) {
                return true;
            }
        }

        AccessibilityNodeInfo root = getRootInActiveWindow();
        if (root == null) return false;
        try {
            if ("com.instagram.android".equals(pkg) || "com.instagram.lite".equals(pkg)) {
                // Keep DMs usable if user removed Instagram from full-block
                if (hasNodeWithViewIdSubstring(root, "row_thread_composer_edittext")
                    || hasNodeWithViewIdSubstring(root, "direct_thread_")) {
                    return false;
                }
                if (hasNodeWithViewIdSubstring(root, "clips_viewer")
                    || hasNodeWithViewIdSubstring(root, "reel_viewer")
                    || hasNodeWithViewIdSubstring(root, "clips_video")
                    || hasNodeWithViewIdSubstring(root, "clips_media")
                    || hasNodeWithViewIdSubstring(root, "ig_clips")
                    || hasNodeWithViewIdSubstring(root, "swipeable_reels")
                    || hasSelectedTabWithLabel(root, "reels")
                    || hasSelectedTabWithLabel(root, "reel")
                    || hasSelectedTabWithLabel(root, "रील्स")) {
                    return true;
                }
                // Fallback obfuscation-proof Instagram Reels UI signature
                StringBuilder buf = new StringBuilder();
                collectText(root, buf, 0, 120);
                String text = buf.toString().toLowerCase(Locale.ROOT);
                if (text.contains("original audio")
                    || text.contains("use audio")
                    || text.contains("see original")
                    || text.contains("watch again on reels")
                    || text.contains("ओरिजिनल ऑडियो")) {
                    return true;
                }
                int cues = 0;
                if (text.contains("reels") || text.contains("reel")) cues++;
                if (text.contains("remix")) cues++;
                if (text.contains("follow")) cues++;
                if (text.contains("audio")) cues++;
                if (text.contains("comment")) cues++;
                if (text.contains("share")) cues++;
                return (text.contains("reels") || text.contains("remix")) && cues >= 3;
            }

            if ("com.google.android.youtube".equals(pkg)) {
                if (hasNodeWithViewIdSubstring(root, "reel_player")
                    || hasNodeWithViewIdSubstring(root, "reel_recycler")
                    || hasNodeWithViewIdSubstring(root, "shorts_player")
                    || hasNodeWithViewIdSubstring(root, "shorts_video")
                    || hasNodeWithViewIdSubstring(root, "shorts_pivot")
                    || hasSelectedTabWithLabel(root, "shorts")
                    || hasSelectedTabWithLabel(root, "शॉर्ट्स")) {
                    return true;
                }
                // Fallback Shorts player signature
                StringBuilder buf = new StringBuilder();
                collectText(root, buf, 0, 120);
                String text = buf.toString().toLowerCase(Locale.ROOT);
                boolean hasShortCue = text.contains("use this sound")
                    || text.contains("original sound")
                    || (text.contains("remix") && text.contains("subscribe") && text.contains("dislike")
                        && !text.contains("enter fullscreen") && !text.contains("exit fullscreen"));
                return hasShortCue;
            }

            if ("com.facebook.katana".equals(pkg) || "com.facebook.lite".equals(pkg)) {
                if (hasNodeWithViewIdSubstring(root, "reels_viewer")
                    || hasNodeWithViewIdSubstring(root, "fb_shorts")
                    || hasSelectedTabWithLabel(root, "reels")
                    || hasSelectedTabWithLabel(root, "रील्स")) {
                    return true;
                }
                StringBuilder buf = new StringBuilder();
                collectText(root, buf, 0, 100);
                String text = buf.toString().toLowerCase(Locale.ROOT);
                return text.contains("original audio") || (text.contains("reels") && text.contains("follow") && text.contains("comment"));
            }
            return false;
        } catch (Exception ignored) {
            return false;
        } finally {
            try { root.recycle(); } catch (Exception ignored) {}
        }
    }

    /**
     * Strict Study-Only YouTube ALLOWLIST:
     * When a student is watching a video inside YouTube, ONLY videos whose title/metadata
     * match genuine educational keywords (and don't match entertainment override keywords)
     * are allowed to play. Home/Search screens are left alone so students can search freely.
     */
    private boolean detectNonStudyYouTubeVideo(String cls) {
        AccessibilityNodeInfo root = getRootInActiveWindow();
        if (root == null) return false;
        try {
            // Skip if user is typing in Search box
            if (isSearchInputFocused(root)) {
                return false;
            }

            boolean onWatchScreen = cls.contains("watch")
                || hasNodeWithViewIdSubstring(root, "watch_player")
                || hasNodeWithViewIdSubstring(root, "player_overlays")
                || hasNodeWithViewIdSubstring(root, "watch_while_time_bar")
                || hasNodeWithViewIdSubstring(root, "next_gen_watch")
                || hasNodeWithViewIdSubstring(root, "single_column_watch")
                || hasNodeWithViewIdSubstring(root, "watch_metadata")
                || hasNodeWithViewIdSubstring(root, "engagement_panel");

            StringBuilder allBuf = new StringBuilder();
            collectText(root, allBuf, 0, 140);
            String allText = allBuf.toString().toLowerCase(Locale.ROOT);

            if (!onWatchScreen) {
                int playerCues = 0;
                if (allText.contains("pause video") || allText.contains("play video")) playerCues++;
                if (allText.contains("enter fullscreen") || allText.contains("exit fullscreen")) playerCues++;
                if (allText.contains("more video settings")) playerCues++;
                if (allText.contains("captions")) playerCues++;
                if (allText.contains("auto-play")) playerCues++;
                if (allText.contains("rewind") || allText.contains("fast forward")) playerCues++;
                onWatchScreen = playerCues >= 2;
            }

            // Do not block Home/Search feeds or collapsed miniplayer
            if (!onWatchScreen) {
                return false;
            }
            if (allText.contains("expand miniplayer") && !allText.contains("enter fullscreen") && !allText.contains("exit fullscreen")) {
                return false;
            }

            StringBuilder titleBuf = new StringBuilder();
            collectYouTubeVideoTitleText(root, titleBuf, 0);
            String title = titleBuf.toString().toLowerCase(Locale.ROOT).trim();

            // Fallback when YouTube obfuscates resource IDs on newer app versions
            if (title.length() < 6) {
                StringBuilder fbBuf = new StringBuilder();
                collectFallbackWatchTitleText(root, fbBuf, 0);
                title = fbBuf.toString().toLowerCase(Locale.ROOT).trim();
            }

            // Wait while video title is still loading
            if (title.length() < 6) {
                return false;
            }

            // 1. Hard deny override (entertainment clickbait even with "exam"/"school" in title)
            for (String bad : HARD_NON_EDU_KEYWORDS) {
                if (title.contains(bad)) {
                    return true;
                }
            }

            // 2. Strict Study-Only ALLOWLIST check
            for (String edu : EDU_ALLOWLIST_KEYWORDS) {
                if (title.contains(edu)) {
                    return false;
                }
            }

            // Not in educational allowlist -> BLOCK!
            return true;
        } catch (Exception ignored) {
            return false;
        } finally {
            try { root.recycle(); } catch (Exception ignored) {}
        }
    }

    private boolean isSearchInputFocused(AccessibilityNodeInfo node) {
        if (node == null) return false;
        if (node.isEditable() && node.isFocused()) {
            return true;
        }
        String id = node.getViewIdResourceName();
        if (id != null && id.toLowerCase(Locale.ROOT).contains("search_edit_text") && node.isFocused()) {
            return true;
        }
        int count = node.getChildCount();
        for (int i = 0; i < count; i++) {
            AccessibilityNodeInfo child = node.getChild(i);
            if (child != null) {
                boolean found = isSearchInputFocused(child);
                try { child.recycle(); } catch (Exception ignored) {}
                if (found) return true;
            }
        }
        return false;
    }

    private void collectYouTubeVideoTitleText(AccessibilityNodeInfo node, StringBuilder out, int depth) {
        if (node == null || depth > 12 || out.length() > 700) return;
        String id = node.getViewIdResourceName();
        if (id != null) {
            String low = id.toLowerCase(Locale.ROOT);
            if (low.contains("video_title")
                || low.contains("watch_metadata")
                || low.contains("video_metadata")
                || low.contains("owner_text")
                || low.contains("channel_name")
                || low.contains("player_header")) {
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

    private void collectFallbackWatchTitleText(AccessibilityNodeInfo node, StringBuilder out, int depth) {
        if (node == null || depth > 10 || out.length() > 500) return;
        CharSequence txtSeq = node.getText();
        if (txtSeq != null && !node.isSelected() && !node.isEditable()) {
            String s = txtSeq.toString().trim();
            String low = s.toLowerCase(Locale.ROOT);
            if (s.length() >= 10 && s.length() <= 160 && !isYtChromeLabel(low)) {
                out.append(s).append(' ');
            }
        }
        int count = Math.min(node.getChildCount(), 40);
        for (int i = 0; i < count; i++) {
            AccessibilityNodeInfo child = node.getChild(i);
            if (child != null) {
                collectFallbackWatchTitleText(child, out, depth + 1);
                try { child.recycle(); } catch (Exception ignored) {}
            }
        }
    }

    private boolean isYtChromeLabel(String low) {
        for (String w : YT_CHROME_SKIP_WORDS) {
            if (low.equals(w)) return true;
        }
        return low.endsWith("ago") || low.endsWith("views") || low.startsWith("skip ad");
    }

    private boolean hasClickableButtonWithExactLabel(AccessibilityNodeInfo node, String labelLower) {
        if (node == null) return false;
        if (node.isClickable()) {
            CharSequence txt = node.getText();
            CharSequence desc = node.getContentDescription();
            String t = txt != null ? txt.toString().trim().toLowerCase(Locale.ROOT) : "";
            String d = desc != null ? desc.toString().trim().toLowerCase(Locale.ROOT) : "";
            if (t.equals(labelLower) || d.equals(labelLower)) {
                return true;
            }
        }
        int count = node.getChildCount();
        for (int i = 0; i < count; i++) {
            AccessibilityNodeInfo child = node.getChild(i);
            if (child != null) {
                boolean found = hasClickableButtonWithExactLabel(child, labelLower);
                try { child.recycle(); } catch (Exception ignored) {}
                if (found) return true;
            }
        }
        return false;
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
        if (node == null || depth > 9 || out.length() > 3000) return;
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
