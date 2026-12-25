package com.nsta.studyapp;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Bundle;
import android.view.Gravity;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;

/**
 * Full-screen OLED focus blocker screen shown when a student opens a blocked app,
 * hits Reels/Shorts, opens non-educational YouTube, or tries to uninstall NSTA while
 * the 24-hour Uninstall Guard is active.
 */
public class FocusBlockerActivity extends Activity {
    public static final String EXTRA_REASON = "reason";
    public static final String EXTRA_TARGET_PKG = "target_pkg";

    public static final String REASON_APP_BLOCKED = "APP_BLOCKED";
    public static final String REASON_REELS_BLOCKED = "REELS_BLOCKED";
    public static final String REASON_YT_NON_EDU = "YT_NON_EDU";
    public static final String REASON_UNINSTALL_GUARD = "UNINSTALL_GUARD";

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        Window window = getWindow();
        if (window != null) {
            window.addFlags(
                WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON
                    | WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS
            );
            window.setStatusBarColor(Color.parseColor("#020617"));
            window.setNavigationBarColor(Color.parseColor("#020617"));
        }

        String reason = getIntent().getStringExtra(EXTRA_REASON);
        if (reason == null) reason = REASON_APP_BLOCKED;
        String targetPkg = getIntent().getStringExtra(EXTRA_TARGET_PKG);

        String badgeText;
        String titleText;
        String bodyText;
        String accentHex;

        switch (reason) {
            case REASON_UNINSTALL_GUARD:
                badgeText = "UNINSTALL GUARD ACTIVE";
                titleText = "App Delete Locked";
                bodyText = "NSTA Uninstall Guard active hai (24-hour cooldown). Study discipline bachane ke liye abhi uninstall ya force-stop block hai.";
                accentHex = "#F59E0B";
                break;
            case REASON_REELS_BLOCKED:
                badgeText = "REELS & SHORTS BLOCKED";
                titleText = "No Doom-Scrolling";
                bodyText = "Reels / Shorts abhi blocked hain. Ek subject ka daily work complete karo → 10 minute ka break milega, phir Focus Mode auto-start hoga.";
                accentHex = "#F43F5E";
                break;
            case REASON_YT_NON_EDU:
                badgeText = "STUDY-ONLY YOUTUBE";
                titleText = "Study Video Mode";
                bodyText = "Non-educational video blocked hai. Padhai ke liye NSTA ke andar Safe YouTube Mode use karein.";
                accentHex = "#6366F1";
                break;
            default:
                badgeText = "FOCUS MODE ON";
                titleText = "Wapas Padhai Par Jao!";
                bodyText = "Ye app abhi locked hai. 1 subject ka daily work (Notes + MCQ) complete karo → 10 min break milega, phir Focus Mode auto-start ho jayega.";
                accentHex = "#6366F1";
                break;
        }

        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setGravity(Gravity.CENTER);
        root.setBackgroundColor(Color.parseColor("#020617"));
        int pad = dp(28);
        root.setPadding(pad, pad, pad, pad);

        LinearLayout card = new LinearLayout(this);
        card.setOrientation(LinearLayout.VERTICAL);
        card.setGravity(Gravity.CENTER_HORIZONTAL);
        int cardPad = dp(24);
        card.setPadding(cardPad, cardPad, cardPad, cardPad);
        GradientDrawable cardBg = new GradientDrawable();
        cardBg.setColor(Color.parseColor("#0F172A"));
        cardBg.setCornerRadius(dp(24));
        cardBg.setStroke(dp(1), Color.parseColor("#1E293B"));
        card.setBackground(cardBg);

        TextView badge = new TextView(this);
        badge.setText(badgeText);
        badge.setTextSize(11);
        badge.setTypeface(Typeface.DEFAULT_BOLD);
        badge.setTextColor(Color.parseColor(accentHex));
        badge.setPadding(dp(12), dp(5), dp(12), dp(5));
        GradientDrawable badgeBg = new GradientDrawable();
        badgeBg.setColor(Color.parseColor("#1E293B"));
        badgeBg.setCornerRadius(dp(999));
        badge.setBackground(badgeBg);
        card.addView(badge);

        TextView title = new TextView(this);
        title.setText(titleText);
        title.setTextSize(22);
        title.setTypeface(Typeface.DEFAULT_BOLD);
        title.setTextColor(Color.WHITE);
        title.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams titleLp = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.WRAP_CONTENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        );
        titleLp.topMargin = dp(18);
        card.addView(title, titleLp);

        TextView body = new TextView(this);
        body.setText(bodyText);
        body.setTextSize(14);
        body.setTextColor(Color.parseColor("#CBD5E1"));
        body.setGravity(Gravity.CENTER);
        body.setLineSpacing(dp(4), 1.0f);
        LinearLayout.LayoutParams bodyLp = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        );
        bodyLp.topMargin = dp(10);
        card.addView(body, bodyLp);

        if (targetPkg != null && !targetPkg.isEmpty() && !REASON_UNINSTALL_GUARD.equals(reason)) {
            TextView pkgView = new TextView(this);
            pkgView.setText("Blocked: " + targetPkg);
            pkgView.setTextSize(11);
            pkgView.setTextColor(Color.parseColor("#64748B"));
            LinearLayout.LayoutParams pkgLp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            );
            pkgLp.topMargin = dp(10);
            card.addView(pkgView, pkgLp);
        }

        int blockedToday = NstaFocusPrefs.getBlockedAttemptsToday(this);
        TextView statsView = new TextView(this);
        statsView.setText("Aaj distraction block kiye: " + blockedToday + " baar");
        statsView.setTextSize(12);
        statsView.setTextColor(Color.parseColor("#94A3B8"));
        LinearLayout.LayoutParams statsLp = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.WRAP_CONTENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        );
        statsLp.topMargin = dp(14);
        card.addView(statsView, statsLp);

        Button primaryBtn = new Button(this);
        primaryBtn.setText("Wapas NSTA Study Mein Jao");
        primaryBtn.setAllCaps(false);
        primaryBtn.setTextSize(14);
        primaryBtn.setTypeface(Typeface.DEFAULT_BOLD);
        primaryBtn.setTextColor(Color.WHITE);
        GradientDrawable btnBg = new GradientDrawable();
        btnBg.setColor(Color.parseColor("#4F46E5"));
        btnBg.setCornerRadius(dp(14));
        primaryBtn.setBackground(btnBg);
        LinearLayout.LayoutParams btnLp = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            dp(48)
        );
        btnLp.topMargin = dp(22);
        primaryBtn.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                Intent i = new Intent(FocusBlockerActivity.this, MainActivity.class);
                i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
                startActivity(i);
                finish();
            }
        });
        card.addView(primaryBtn, btnLp);

        Button homeBtn = new Button(this);
        homeBtn.setText("Home Screen");
        homeBtn.setAllCaps(false);
        homeBtn.setTextSize(13);
        homeBtn.setTextColor(Color.parseColor("#94A3B8"));
        homeBtn.setBackgroundColor(Color.TRANSPARENT);
        LinearLayout.LayoutParams homeLp = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            dp(42)
        );
        homeLp.topMargin = dp(8);
        homeBtn.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                Intent home = new Intent(Intent.ACTION_MAIN);
                home.addCategory(Intent.CATEGORY_HOME);
                home.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                startActivity(home);
                finish();
            }
        });
        card.addView(homeBtn, homeLp);

        root.addView(card, new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        ));
        setContentView(root);
    }

    @Override
    public void onBackPressed() {
        Intent home = new Intent(Intent.ACTION_MAIN);
        home.addCategory(Intent.CATEGORY_HOME);
        home.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        startActivity(home);
        finish();
    }

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }
}
