package com.nsta.studyapp.focus;

import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.graphics.PixelFormat;
import android.graphics.Typeface;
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
import com.nsta.studyapp.MainActivity;

/**
 * OLED Full-Screen Focus Blocker Overlay shown over distracting apps.
 */
public final class NstaFocusBlockerOverlay {
    private static View currentOverlay;
    private static final Handler MAIN = new Handler(Looper.getMainLooper());

    private NstaFocusBlockerOverlay() {}

    public static boolean show(Context ctx, String message, long autoDismissMs, boolean isTestPreview) {
        if (ctx == null) return false;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && !Settings.canDrawOverlays(ctx)) {
            return false;
        }

        MAIN.post(() -> {
            try {
                dismiss(ctx);
                WindowManager wm = (WindowManager) ctx.getSystemService(Context.WINDOW_SERVICE);
                if (wm == null) return;

                SharedPreferences prefs = ctx.getSharedPreferences(NstaFocusGuardianPlugin.PREFS_NAME, Context.MODE_PRIVATE);
                int done = prefs.getInt("subjectsCompleted", 0);
                int target = Math.max(1, prefs.getInt("dailyTarget", 1));

                LinearLayout root = new LinearLayout(ctx);
                root.setOrientation(LinearLayout.VERTICAL);
                root.setGravity(Gravity.CENTER);
                root.setBackgroundColor(Color.parseColor("#000000"));
                root.setPadding(64, 64, 64, 64);

                TextView badge = new TextView(ctx);
                badge.setText(isTestPreview ? "NSTA BLOCKER TEST" : "NSTA FOCUS GUARDIAN");
                badge.setTextColor(Color.parseColor("#818CF8"));
                badge.setTextSize(12f);
                badge.setTypeface(Typeface.DEFAULT_BOLD);
                badge.setGravity(Gravity.CENTER);
                root.addView(badge);

                TextView title = new TextView(ctx);
                title.setText(message != null ? message : "Focus chal raha hai, wapas NSTA mein padhai karo!");
                title.setTextColor(Color.WHITE);
                title.setTextSize(22f);
                title.setTypeface(Typeface.DEFAULT_BOLD);
                title.setGravity(Gravity.CENTER);
                title.setPadding(0, 32, 0, 20);
                root.addView(title);

                TextView sub = new TextView(ctx);
                sub.setText("Aaj ke subjects: " + done + "/" + target + "\n1 subject complete = 10 min break");
                sub.setTextColor(Color.parseColor("#94A3B8"));
                sub.setTextSize(14f);
                sub.setGravity(Gravity.CENTER);
                sub.setPadding(0, 0, 0, 52);
                root.addView(sub);

                Button btn = new Button(ctx);
                btn.setText(isTestPreview ? "Close Preview" : "Wapas NSTA Kholo");
                btn.setTextColor(Color.WHITE);
                btn.setBackgroundColor(Color.parseColor("#4F46E5"));
                btn.setPadding(56, 28, 56, 28);
                btn.setOnClickListener(v -> {
                    dismiss(ctx);
                    if (!isTestPreview) {
                        Intent back = new Intent(ctx, MainActivity.class);
                        back.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_REORDER_TO_FRONT);
                        ctx.startActivity(back);
                    }
                });
                root.addView(btn);

                int overlayType = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                    ? WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
                    : WindowManager.LayoutParams.TYPE_PHONE;

                WindowManager.LayoutParams lp = new WindowManager.LayoutParams(
                    WindowManager.LayoutParams.MATCH_PARENT,
                    WindowManager.LayoutParams.MATCH_PARENT,
                    overlayType,
                    WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN
                        | WindowManager.LayoutParams.FLAG_FULLSCREEN,
                    PixelFormat.OPAQUE
                );
                lp.gravity = Gravity.CENTER;

                wm.addView(root, lp);
                currentOverlay = root;

                if (autoDismissMs > 0L) {
                    MAIN.postDelayed(() -> dismiss(ctx), autoDismissMs);
                }
            } catch (Exception ignored) {}
        });
        return true;
    }

    public static void dismiss(Context ctx) {
        MAIN.post(() -> {
            if (currentOverlay != null && ctx != null) {
                try {
                    WindowManager wm = (WindowManager) ctx.getSystemService(Context.WINDOW_SERVICE);
                    if (wm != null) wm.removeView(currentOverlay);
                } catch (Exception ignored) {}
                currentOverlay = null;
            }
        });
    }
}
