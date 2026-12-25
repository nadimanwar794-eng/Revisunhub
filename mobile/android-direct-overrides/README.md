# NSTA Step 2 — Direct Full-Protection APK Overrides

Keep **Step 1 (Play Store-safe build)** separate from **Step 2 (Direct Full-Protection APK)**:

- `npm run android:sync` → Uses `mobile/android-overrides/` (Play Store-safe; no Accessibility, UsageStats, Overlay, or Device Admin).
- `npm run android:sync:direct` → Uses `mobile/android-direct-overrides/` to bundle:
  - `NstaFocusGuardianPlugin` (Capacitor bridge)
  - `NstaFocusAccessibilityService` (App Blocker + Instagram Reels / YouTube Shorts auto-back + Safe YouTube enforcement + 24h Uninstall Guard)
  - `NstaFocusMonitorService` (`UsageStatsManager` foreground fallback for Realme/Samsung/Infinix/Xiaomi)
  - `NstaFocusBlockerOverlay` (OLED full-screen focus screen)
  - `NstaDeviceAdminReceiver` (Optional 24-Hour Uninstall Guard)

After running `npm run android:sync:direct`, register `NstaFocusGuardianPlugin.class` inside `MainActivity.onCreate()` alongside the existing plugins:

```java
registerPlugin(com.nsta.studyapp.focus.NstaFocusGuardianPlugin.class);
```
