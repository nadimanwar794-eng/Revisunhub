package com.nsta.studyapp;

import android.content.Context;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.PixelFormat;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import android.view.Gravity;
import android.view.View;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;

/**
 * Draws a real SYSTEM_ALERT_WINDOW (TYPE_APPLICATION_OVERLAY) blocker directly on top
 * of blocked apps. This works reliably on Android 10-15 where background startActivity()
 * calls are restricted by OS Background Activity Launch (BAL) rules.
 */
public final class FocusOverlayManager {
    private static final Handler MAIN = new Handler(Looper.getMainLooper());
    private static View activeOverlayView = null;
    private static WindowManager activeWindowManager = null;

    private FocusOverlayManager() {}

    public static boolean canDrawOverlay(Context ctx) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            return Settings.canDrawOverlays(ctx);
        }
        return true;
    }

    public static void show(final Context ctx, final String reason, final String targetPkg) {
        final Context appCtx = ctx.getApplicationContext();
        MAIN.post(new Runnable() {
            @Override
            public void run() {
                if (!canDrawOverlay(appCtx)) {
                    return;
                }
                dismissInternal();

                try {
                    WindowManager wm = (WindowManager) appCtx.getSystemService(Context.WINDOW_SERVICE);
                    if (wm == null) return;

                    int layoutType = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                        ? WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
                        : WindowManager.LayoutParams.TYPE_PHONE;

                    WindowManager.LayoutParams params = new WindowManager.LayoutParams(
                        WindowManager.LayoutParams.MATCH_PARENT,
                        WindowManager.LayoutParams.MATCH_PARENT,
                        layoutType,
                        WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN
                            | WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON,
                        PixelFormat.TRANSLUCENT
                    );
                    params.gravity = Gravity.CENTER;

                    View view = buildOverlayView(appCtx, reason, targetPkg);
                    wm.addView(view, params);
                    activeWindowManager = wm;
                    activeOverlayView = view;
                } catch (Exception ignored) {
                    activeWindowManager = null;
                    activeOverlayView = null;
                }
            }
        });
    }

    public static void dismiss() {
        MAIN.post(new Runnable() {
            @Override
            public void run() {
                dismissInternal();
            }
        });
    }

    private static void dismissInternal() {
        if (activeWindowManager != null && activeOverlayView != null) {
            try {
                activeWindowManager.removeView(activeOverlayView);
            } catch (Exception ignored) {}
        }
        activeWindowManager = null;
        activeOverlayView = null;
    }

    private static int dp(Context ctx, int value) {
        return Math.round(value * ctx.getResources().getDisplayMetrics().density);
    }

    private static View buildOverlayView(final Context ctx, String reason, String targetPkg) {
        String badgeText;
        String titleText;
        String bodyText;
        String accentHex;

        boolean isUninstallNotice = FocusBlockerActivity.REASON_UNINSTALL_GUARD.equals(reason);

        if (isUninstallNotice) {
            badgeText = "APP PROTECTED";
            titleText = "Ye App Delete Nahi Ho Sakti";
            bodyText = "Is app ko Uninstall, Force Stop ya Clear Data nahi kiya ja sakta.\n\nSirf Clear Cache allowed hai — baaki sab apps aur Settings normal kaam karenge.";
            accentHex = "#F59E0B";
        } else if (FocusBlockerActivity.REASON_REELS_BLOCKED.equals(reason)) {
            badgeText = "REELS & SHORTS BLOCKED";
            titleText = "No Doom-Scrolling";
            bodyText = "Instagram Reels, YouTube Shorts aur FB Reels abhi blocked hain. 1 subject ka daily work complete karo -> 10 min break milega, phir Focus Mode auto-start hoga.";
            accentHex = "#F43F5E";
        } else if (FocusBlockerActivity.REASON_WHATSAPP_STATUS_BLOCKED.equals(reason)) {
            badgeText = "WHATSAPP STATUS BLOCKED";
            titleText = "Chats Open · Status Locked";
            bodyText = "Padhai ke liye WhatsApp Chats aur Study Groups khule hain, lekin Status / Updates / Channels aaj ka routine complete hone tak blocked hain.";
            accentHex = "#10B981";
        } else if (FocusBlockerActivity.REASON_YT_NON_EDU.equals(reason)) {
            badgeText = "STUDY-ONLY YOUTUBE";
            titleText = "Sirf Study Videos Allowed";
            bodyText = "Ye video padhai se related nahi lag raha isliye block kiya gaya. Notes, Lecture, NCERT, JEE/NEET ya subject videos search karke dekhein.";
            accentHex = "#6366F1";
        } else if (FocusBlockerActivity.REASON_GAME_BLOCKED.equals(reason)) {
            badgeText = "ALL GAMES AUTO-BLOCKED";
            titleText = "Game Locked Till Routine Done";
            bodyText = "Saare games automatically blocked hain — naye downloaded games bhi. 1 subject complete karo -> 10 min break, aaj ka poora task complete hone par auto-unlock!";
            accentHex = "#F59E0B";
        } else if (FocusBlockerActivity.REASON_NEW_DOWNLOAD_BLOCKED.equals(reason)) {
            badgeText = "DOWNLOAD GUARD ACTIVE";
            titleText = "Naya Game/App Download Blocked";
            bodyText = "Focus Mode active hai isliye naye games ya apps install karna blocked hai. Aaj ka study routine complete hote hi Play Store unlock ho jayega.";
            accentHex = "#F43F5E";
        } else if (FocusBlockerActivity.REASON_BROWSER_BLOCKED.equals(reason)) {
            badgeText = "BROWSER BYPASS BLOCKED";
            titleText = "Sirf Study Sites Allowed";
            bodyText = "Browser mein Reels, Shorts, social media ya online game website blocked hai. Google search, NCERT aur study PDFs khule rahenge.";
            accentHex = "#F43F5E";
        } else if (FocusBlockerActivity.REASON_SLEEP_LOCK.equals(reason)) {
            badgeText = "SLEEP LOCK ACTIVE";
            titleText = "Ab Sone Ka Time Hai";
            bodyText = "Night Lock (" + NstaFocusPrefs.formatSleepWindow(ctx) + ") active hai. Calls, Alarms aur NSTA khule hain — baaki distracting apps subah unlock honge.";
            accentHex = "#818CF8";
        } else {
            badgeText = "AUTO FOCUS MODE ON";
            titleText = "Wapas Padhai Par Jao!";
            bodyText = "Ye app abhi locked hai. 1 subject ka daily work (Notes + MCQ) complete karo -> 10 min break milega. Aaj ka poora task complete hote hi saare apps auto-unlock ho jayenge.";
            accentHex = "#6366F1";
        }

        LinearLayout root = new LinearLayout(ctx);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setGravity(Gravity.CENTER);
        root.setBackgroundColor(Color.parseColor(isUninstallNotice ? "#B8020617" : "#F5020617"));
        int pad = dp(ctx, 28);
        root.setPadding(pad, pad, pad, pad);
        root.setClickable(true);
        root.setFocusable(true);
        if (isUninstallNotice) {
            root.setOnClickListener(new View.OnClickListener() {
                @Override
                public void onClick(View v) {
                    dismissInternal();
                }
            });
        }

        LinearLayout card = new LinearLayout(ctx);
        card.setOrientation(LinearLayout.VERTICAL);
        card.setGravity(Gravity.CENTER_HORIZONTAL);
        int cardPad = dp(ctx, 24);
        card.setPadding(cardPad, cardPad, cardPad, cardPad);
        GradientDrawable cardBg = new GradientDrawable();
        cardBg.setColor(Color.parseColor("#0F172A"));
        cardBg.setCornerRadius(dp(ctx, 24));
        cardBg.setStroke(dp(ctx, 1), Color.parseColor(isUninstallNotice ? "#92400E" : "#334155"));
        card.setBackground(cardBg);
        card.setClickable(true);

        TextView badge = new TextView(ctx);
        badge.setText(badgeText);
        badge.setTextSize(11);
        badge.setTypeface(Typeface.DEFAULT_BOLD);
        badge.setTextColor(Color.parseColor(accentHex));
        badge.setPadding(dp(ctx, 12), dp(ctx, 5), dp(ctx, 12), dp(ctx, 5));
        GradientDrawable badgeBg = new GradientDrawable();
        badgeBg.setColor(Color.parseColor("#1E293B"));
        badgeBg.setCornerRadius(dp(ctx, 999));
        badge.setBackground(badgeBg);
        card.addView(badge);

        TextView title = new TextView(ctx);
        title.setText(titleText);
        title.setTextSize(isUninstallNotice ? 20 : 22);
        title.setTypeface(Typeface.DEFAULT_BOLD);
        title.setTextColor(Color.WHITE);
        title.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams titleLp = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.WRAP_CONTENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        );
        titleLp.topMargin = dp(ctx, 18);
        card.addView(title, titleLp);

        TextView body = new TextView(ctx);
        body.setText(bodyText);
        body.setTextSize(14);
        body.setTextColor(Color.parseColor("#CBD5E1"));
        body.setGravity(Gravity.CENTER);
        body.setLineSpacing(dp(ctx, 4), 1.0f);
        LinearLayout.LayoutParams bodyLp = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        );
        bodyLp.topMargin = dp(ctx, 10);
        card.addView(body, bodyLp);

        if (!isUninstallNotice) {
            if (targetPkg != null && !targetPkg.isEmpty()) {
                TextView pkgView = new TextView(ctx);
                pkgView.setText("Blocked: " + targetPkg);
                pkgView.setTextSize(11);
                pkgView.setTextColor(Color.parseColor("#64748B"));
                LinearLayout.LayoutParams pkgLp = new LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.WRAP_CONTENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT
                );
                pkgLp.topMargin = dp(ctx, 10);
                card.addView(pkgView, pkgLp);
            }

            int blockedToday = NstaFocusPrefs.getBlockedAttemptsToday(ctx);
            TextView statsView = new TextView(ctx);
            statsView.setText("Aaj distraction block kiye: " + blockedToday + " baar");
            statsView.setTextSize(12);
            statsView.setTextColor(Color.parseColor("#94A3B8"));
            LinearLayout.LayoutParams statsLp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            );
            statsLp.topMargin = dp(ctx, 14);
            card.addView(statsView, statsLp);
        }

        Button primaryBtn = new Button(ctx);
        primaryBtn.setText(isUninstallNotice ? "OK, Samajh Gaya" : "Wapas NSTA Study Mein Jao");
        primaryBtn.setAllCaps(false);
        primaryBtn.setTextSize(14);
        primaryBtn.setTypeface(Typeface.DEFAULT_BOLD);
        primaryBtn.setTextColor(Color.WHITE);
        GradientDrawable btnBg = new GradientDrawable();
        btnBg.setColor(Color.parseColor(isUninstallNotice ? "#D97706" : "#4F46E5"));
        btnBg.setCornerRadius(dp(ctx, 14));
        primaryBtn.setBackground(btnBg);
        LinearLayout.LayoutParams btnLp = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            dp(ctx, 48)
        );
        btnLp.topMargin = dp(ctx, 22);
        primaryBtn.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                dismissInternal();
                if (!isUninstallNotice) {
                    try {
                        Intent i = new Intent(ctx, MainActivity.class);
                        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
                        ctx.startActivity(i);
                    } catch (Exception ignored) {}
                }
            }
        });
        card.addView(primaryBtn, btnLp);

        if (!isUninstallNotice) {
            Button homeBtn = new Button(ctx);
            homeBtn.setText("Home Screen");
            homeBtn.setAllCaps(false);
            homeBtn.setTextSize(13);
            homeBtn.setTextColor(Color.parseColor("#94A3B8"));
            homeBtn.setBackgroundColor(Color.TRANSPARENT);
            LinearLayout.LayoutParams homeLp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                dp(ctx, 42)
            );
            homeLp.topMargin = dp(ctx, 8);
            homeBtn.setOnClickListener(new View.OnClickListener() {
                @Override
                public void onClick(View v) {
                    dismissInternal();
                    try {
                        Intent home = new Intent(Intent.ACTION_MAIN);
                        home.addCategory(Intent.CATEGORY_HOME);
                        home.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                        ctx.startActivity(home);
                    } catch (Exception ignored) {}
                }
            });
            card.addView(homeBtn, homeLp);
        }

        root.addView(card, new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        ));
        return root;
    }
}
