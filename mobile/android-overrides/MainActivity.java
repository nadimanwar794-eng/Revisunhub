package com.nsta.studyapp;

import android.app.ActivityManager;
import android.content.Context;
import android.media.AudioAttributes;
import android.media.AudioManager;
import android.os.Build;
import android.os.Bundle;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.speech.tts.Voice;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.WebSettings;
import android.webkit.WebView;
import androidx.core.view.WindowCompat;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;
import java.util.Set;

public class MainActivity extends BridgeActivity {
    private volatile boolean isScreenSecurityEnabled = true;
    private volatile boolean isExamPinningActive = false;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        // Enforce FLAG_SECURE before super.onCreate so even splash/initial frame is protected
        Window preWindow = getWindow();
        if (preWindow != null && isScreenSecurityEnabled) {
            preWindow.setFlags(
                WindowManager.LayoutParams.FLAG_SECURE,
                WindowManager.LayoutParams.FLAG_SECURE
            );
        }

        // Register native plugins BEFORE super.onCreate so they are
        // guaranteed to be available to the WebView on the very first page load.
        registerPlugin(NstaTtsPlugin.class);
        registerPlugin(NstaCallAudioPlugin.class);
        registerPlugin(NstaScreenSecurityPlugin.class);
        registerPlugin(NstaFocusGuardianPlugin.class);
        super.onCreate(savedInstanceState);

        Window window = getWindow();
        if (window != null) {
            // Keep WebView strictly below the Android status bar and above the nav bar
            WindowCompat.setDecorFitsSystemWindows(window, true);
            window.clearFlags(WindowManager.LayoutParams.FLAG_FULLSCREEN);
            window.clearFlags(WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS);
            window.addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS);
            // Block screenshots, screen recording, and recent-apps preview thumbnails
            if (isScreenSecurityEnabled) {
                window.setFlags(
                    WindowManager.LayoutParams.FLAG_SECURE,
                    WindowManager.LayoutParams.FLAG_SECURE
                );
            }
        }

        try {
            if (getBridge() != null && getBridge().getWebView() != null) {
                WebView webView = getBridge().getWebView();
                WebSettings settings = webView.getSettings();
                settings.setCacheMode(WebSettings.LOAD_DEFAULT);
                settings.setDomStorageEnabled(true);
                settings.setMediaPlaybackRequiresUserGesture(false);
            }
        } catch (Exception ignored) {}
    }

    @Override
    public void onStart() {
        super.onStart();
        applyScreenSecurityFlag(isScreenSecurityEnabled);
    }

    @Override
    public void onResume() {
        super.onResume();
        applyScreenSecurityFlag(isScreenSecurityEnabled);
        try {
            // Re-evaluates whether an earned 10-min subject break ended while away
            NstaFocusPrefs.isFocusActive(this);
        } catch (Exception ignored) {}
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        applyScreenSecurityFlag(isScreenSecurityEnabled);
    }

    public void applyScreenSecurityFlag(boolean enabled) {
        isScreenSecurityEnabled = enabled;
        runOnUiThread(() -> {
            Window window = getWindow();
            if (window == null) return;
            if (enabled) {
                window.setFlags(
                    WindowManager.LayoutParams.FLAG_SECURE,
                    WindowManager.LayoutParams.FLAG_SECURE
                );
            } else {
                window.clearFlags(WindowManager.LayoutParams.FLAG_SECURE);
            }
        });
    }

    private boolean isInLockTaskModeSafe() {
        try {
            ActivityManager am = (ActivityManager) getSystemService(Context.ACTIVITY_SERVICE);
            if (am != null) {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                    return am.getLockTaskModeState() != ActivityManager.LOCK_TASK_MODE_NONE;
                }
                return am.isInLockTaskMode();
            }
        } catch (Exception ignored) {}
        return false;
    }

    public void applyExamPinning(boolean enabled) {
        isExamPinningActive = enabled;
        runOnUiThread(() -> {
            try {
                if (enabled) {
                    if (!isInLockTaskModeSafe() && !isFinishing() && !isDestroyed()) {
                        startLockTask();
                    }
                } else {
                    if (isInLockTaskModeSafe()) {
                        stopLockTask();
                    }
                }
            } catch (Exception ignored) {}
        });
    }

    @Override
    public void onDestroy() {
        if (isExamPinningActive || isInLockTaskModeSafe()) {
            try {
                stopLockTask();
            } catch (Exception ignored) {}
            isExamPinningActive = false;
        }
        super.onDestroy();
    }

    /**
     * Native Android TextToSpeech plugin backing window.speechSynthesis inside the APK.
     * Android System WebView does not implement the Web Speech API, so this bridges
     * all Notes, Audio Studio, MCQ, and Pedro voice playback directly to Android's
     * built-in TextToSpeech engine (Google Speech Services / device TTS).
     */
    @CapacitorPlugin(name = "NstaTts")
    public static class NstaTtsPlugin extends Plugin implements TextToSpeech.OnInitListener {
        private final Object ttsLock = new Object();
        private TextToSpeech tts;
        private boolean isReady = false;
        private boolean triedGoogleFallback = false;
        private PendingSpeakRequest pendingSpeak = null;

        private static final class PendingSpeakRequest {
            final String id;
            final String text;
            final String lang;
            final float rate;
            final float pitch;
            final float volume;
            final String voiceURI;
            final boolean flush;

            PendingSpeakRequest(
                String id,
                String text,
                String lang,
                float rate,
                float pitch,
                float volume,
                String voiceURI,
                boolean flush
            ) {
                this.id = id;
                this.text = text;
                this.lang = lang;
                this.rate = rate;
                this.pitch = pitch;
                this.volume = volume;
                this.voiceURI = voiceURI;
                this.flush = flush;
            }
        }

        public NstaTtsPlugin() {}

        @Override
        public void load() {
            super.load();
            initEngine(null);
        }

        private void initEngine(String enginePackage) {
            synchronized (ttsLock) {
                try {
                    if (tts != null) {
                        try {
                            tts.stop();
                            tts.shutdown();
                        } catch (Exception ignored) {}
                        tts = null;
                    }
                    isReady = false;
                    if (enginePackage != null && !enginePackage.isEmpty()) {
                        tts = new TextToSpeech(getContext().getApplicationContext(), this, enginePackage);
                    } else {
                        tts = new TextToSpeech(getContext().getApplicationContext(), this);
                    }
                } catch (Exception e) {
                    isReady = false;
                }
            }
        }

        @Override
        public void onInit(int status) {
            PendingSpeakRequest queuedToRun = null;
            JSObject readyPayload = null;

            synchronized (ttsLock) {
                if (status == TextToSpeech.SUCCESS && tts != null) {
                    try {
                        AudioAttributes attrs = new AudioAttributes.Builder()
                            .setUsage(AudioAttributes.USAGE_MEDIA)
                            .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                            .build();
                        tts.setAudioAttributes(attrs);
                    } catch (Exception ignored) {}

                    tts.setOnUtteranceProgressListener(new UtteranceProgressListener() {
                        @Override
                        public void onStart(String utteranceId) {
                            JSObject ev = new JSObject();
                            ev.put("type", "start");
                            ev.put("id", utteranceId != null ? utteranceId : "");
                            notifyListeners("ttsEvent", ev);
                        }

                        @Override
                        public void onRangeStart(String utteranceId, int start, int end, int frame) {
                            JSObject ev = new JSObject();
                            ev.put("type", "boundary");
                            ev.put("id", utteranceId != null ? utteranceId : "");
                            ev.put("charIndex", Math.max(0, start));
                            ev.put("charLength", Math.max(0, end - start));
                            notifyListeners("ttsEvent", ev);
                        }

                        @Override
                        public void onDone(String utteranceId) {
                            JSObject ev = new JSObject();
                            ev.put("type", "end");
                            ev.put("id", utteranceId != null ? utteranceId : "");
                            notifyListeners("ttsEvent", ev);
                        }

                        @Override
                        public void onStop(String utteranceId, boolean interrupted) {
                            JSObject ev = new JSObject();
                            ev.put("type", "cancel");
                            ev.put("id", utteranceId != null ? utteranceId : "");
                            ev.put("interrupted", interrupted);
                            notifyListeners("ttsEvent", ev);
                        }

                        @Override
                        @Deprecated
                        public void onError(String utteranceId) {
                            emitError(utteranceId, -1);
                        }

                        @Override
                        public void onError(String utteranceId, int errorCode) {
                            emitError(utteranceId, errorCode);
                        }
                    });

                    isReady = true;
                    readyPayload = new JSObject();
                    readyPayload.put("ready", true);
                    readyPayload.put("voices", buildVoicesArrayLocked());

                    if (pendingSpeak != null) {
                        queuedToRun = pendingSpeak;
                        pendingSpeak = null;
                    }
                } else if (!triedGoogleFallback) {
                    triedGoogleFallback = true;
                    initEngine("com.google.android.tts");
                    return;
                } else {
                    isReady = false;
                    if (pendingSpeak != null) {
                        String failedId = pendingSpeak.id;
                        pendingSpeak = null;
                        emitError(failedId, status);
                    }
                }
            }

            if (readyPayload != null) {
                notifyListeners("ttsReady", readyPayload, true);
            }

            if (queuedToRun != null) {
                speakNow(queuedToRun);
            }
        }

        private void emitError(String utteranceId, int errorCode) {
            JSObject ev = new JSObject();
            ev.put("type", "error");
            ev.put("id", utteranceId != null ? utteranceId : "");
            ev.put("errorCode", errorCode);
            notifyListeners("ttsEvent", ev);
        }

        @PluginMethod
        public void getVoices(PluginCall call) {
            JSObject ret = new JSObject();
            synchronized (ttsLock) {
                ret.put("ready", isReady);
                ret.put("voices", buildVoicesArrayLocked());
            }
            call.resolve(ret);
        }

        @PluginMethod
        public void speak(PluginCall call) {
            String id = call.getString("id", "utt_" + System.currentTimeMillis());
            String text = call.getString("text", "");
            String lang = call.getString("lang", "");
            Float rateObj = call.getFloat("rate", 1.0f);
            Float pitchObj = call.getFloat("pitch", 1.0f);
            Float volumeObj = call.getFloat("volume", 1.0f);
            String voiceURI = call.getString("voiceURI", "");
            Boolean flushObj = call.getBoolean("flush", true);

            if (text == null || text.trim().isEmpty()) {
                JSObject ok = new JSObject();
                ok.put("started", false);
                call.resolve(ok);
                JSObject ev = new JSObject();
                ev.put("type", "end");
                ev.put("id", id);
                notifyListeners("ttsEvent", ev);
                return;
            }

            PendingSpeakRequest req = new PendingSpeakRequest(
                id != null ? id : "utt_" + System.currentTimeMillis(),
                text,
                lang != null ? lang : "",
                clamp(rateObj != null ? rateObj : 1.0f, 0.25f, 3.0f),
                clamp(pitchObj != null ? pitchObj : 1.0f, 0.5f, 2.0f),
                clamp(volumeObj != null ? volumeObj : 1.0f, 0.0f, 1.0f),
                voiceURI != null ? voiceURI : "",
                flushObj == null || flushObj
            );

            synchronized (ttsLock) {
                if (tts == null) {
                    initEngine(null);
                }
                if (!isReady) {
                    pendingSpeak = req;
                    JSObject queued = new JSObject();
                    queued.put("started", true);
                    queued.put("queued", true);
                    call.resolve(queued);
                    return;
                }
            }

            boolean ok = speakNow(req);
            JSObject res = new JSObject();
            res.put("started", ok);
            call.resolve(res);
        }

        @PluginMethod
        public void stop(PluginCall call) {
            synchronized (ttsLock) {
                pendingSpeak = null;
                if (tts != null) {
                    try {
                        tts.stop();
                    } catch (Exception ignored) {}
                }
            }
            call.resolve();
        }

        private boolean speakNow(PendingSpeakRequest req) {
            synchronized (ttsLock) {
                if (tts == null || !isReady) {
                    emitError(req.id, -2);
                    return false;
                }

                try {
                    String effectiveLang = req.lang;
                    if (effectiveLang == null || effectiveLang.trim().isEmpty()) {
                        effectiveLang = containsDevanagari(req.text) ? "hi-IN" : "en-IN";
                    }

                    applyVoiceOrLanguageLocked(effectiveLang, req.voiceURI);
                    tts.setSpeechRate(req.rate);
                    tts.setPitch(req.pitch);

                    Bundle params = new Bundle();
                    params.putFloat(TextToSpeech.Engine.KEY_PARAM_VOLUME, req.volume);
                    params.putString(TextToSpeech.Engine.KEY_PARAM_UTTERANCE_ID, req.id);

                    int queueMode = req.flush ? TextToSpeech.QUEUE_FLUSH : TextToSpeech.QUEUE_ADD;
                    int result = tts.speak(req.text, queueMode, params, req.id);
                    if (result == TextToSpeech.ERROR) {
                        emitError(req.id, result);
                        return false;
                    }
                    return true;
                } catch (Exception e) {
                    emitError(req.id, -3);
                    return false;
                }
            }
        }

        private void applyVoiceOrLanguageLocked(String langTag, String voiceURI) {
            if (tts == null) return;

            Locale targetLocale = parseLocale(langTag);
            String targetLang = targetLocale.getLanguage().toLowerCase(Locale.ROOT);
            String targetCountry = targetLocale.getCountry().toLowerCase(Locale.ROOT);

            try {
                Set<Voice> voices = tts.getVoices();
                if (voices != null && !voices.isEmpty()) {
                    // 1. Exact requested voiceURI match
                    if (voiceURI != null && !voiceURI.isEmpty()) {
                        for (Voice v : voices) {
                            if (v != null && voiceURI.equals(v.getName())) {
                                tts.setVoice(v);
                                return;
                            }
                        }
                    }

                    // 2. Best voice matching requested language/country, preferring offline local voices
                    Voice bestVoice = null;
                    int bestScore = -1;
                    for (Voice v : voices) {
                        if (v == null || v.getLocale() == null) continue;
                        Locale vl = v.getLocale();
                        String vLang = vl.getLanguage().toLowerCase(Locale.ROOT);
                        if (!vLang.equals(targetLang)) continue;

                        int score = 10;
                        String vCountry = vl.getCountry().toLowerCase(Locale.ROOT);
                        if (!targetCountry.isEmpty() && vCountry.equals(targetCountry)) {
                            score += 20;
                        } else if (targetLang.equals("hi") && vCountry.equals("in")) {
                            score += 18;
                        } else if (targetLang.equals("en") && vCountry.equals("in")) {
                            score += 12;
                        }
                        if (!v.isNetworkConnectionRequired()) {
                            score += 15;
                        }
                        if (v.getQuality() >= Voice.QUALITY_HIGH) {
                            score += 6;
                        } else if (v.getQuality() >= Voice.QUALITY_NORMAL) {
                            score += 3;
                        }
                        if (v.getLatency() <= Voice.LATENCY_NORMAL) {
                            score += 2;
                        }

                        if (score > bestScore) {
                            bestScore = score;
                            bestVoice = v;
                        }
                    }

                    if (bestVoice != null) {
                        tts.setVoice(bestVoice);
                        return;
                    }
                }
            } catch (Exception ignored) {}

            // 3. Fallback to setLanguage with graceful locale degradation
            int res = tts.setLanguage(targetLocale);
            if (res == TextToSpeech.LANG_MISSING_DATA || res == TextToSpeech.LANG_NOT_SUPPORTED) {
                res = tts.setLanguage(new Locale("hi", "IN"));
            }
            if (res == TextToSpeech.LANG_MISSING_DATA || res == TextToSpeech.LANG_NOT_SUPPORTED) {
                res = tts.setLanguage(new Locale("en", "IN"));
            }
            if (res == TextToSpeech.LANG_MISSING_DATA || res == TextToSpeech.LANG_NOT_SUPPORTED) {
                tts.setLanguage(Locale.US);
            }
        }

        private JSArray buildVoicesArrayLocked() {
            JSArray arr = new JSArray();
            if (tts == null || !isReady) {
                return arr;
            }

            try {
                Set<Voice> voiceSet = tts.getVoices();
                if (voiceSet == null || voiceSet.isEmpty()) {
                    // Provide synthetic default voice entries for installed languages
                    addFallbackVoice(arr, "Hindi (India)", "hi-IN", true);
                    addFallbackVoice(arr, "English (India)", "en-IN", false);
                    return arr;
                }

                Voice defaultVoice = null;
                try {
                    defaultVoice = tts.getDefaultVoice();
                } catch (Exception ignored) {}

                List<Voice> list = new ArrayList<>();
                for (Voice v : voiceSet) {
                    if (v != null && v.getLocale() != null) {
                        list.add(v);
                    }
                }

                Collections.sort(list, new Comparator<Voice>() {
                    @Override
                    public int compare(Voice a, Voice b) {
                        int pa = voicePriority(a);
                        int pb = voicePriority(b);
                        if (pa != pb) return Integer.compare(pb, pa);
                        return a.getName().compareToIgnoreCase(b.getName());
                    }
                });

                int count = 0;
                for (Voice v : list) {
                    if (count >= 40) break;
                    Locale loc = v.getLocale();
                    String langTag = Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP
                        ? loc.toLanguageTag()
                        : loc.getLanguage() + (loc.getCountry().isEmpty() ? "" : "-" + loc.getCountry());
                    String display = loc.getDisplayName(Locale.ENGLISH);
                    String label = (display != null && !display.isEmpty() ? display : langTag)
                        + (v.isNetworkConnectionRequired() ? " (Online)" : " (Offline)");

                    JSObject item = new JSObject();
                    item.put("name", label);
                    item.put("lang", langTag);
                    item.put("voiceURI", v.getName());
                    item.put("localService", !v.isNetworkConnectionRequired());
                    item.put("default", defaultVoice != null && v.getName().equals(defaultVoice.getName()));
                    arr.put(item);
                    count++;
                }
            } catch (Exception ignored) {}

            return arr;
        }

        private void addFallbackVoice(JSArray arr, String name, String lang, boolean isDefault) {
            JSObject item = new JSObject();
            item.put("name", name);
            item.put("lang", lang);
            item.put("voiceURI", lang);
            item.put("localService", true);
            item.put("default", isDefault);
            arr.put(item);
        }

        private int voicePriority(Voice v) {
            if (v == null || v.getLocale() == null) return 0;
            String lang = v.getLocale().getLanguage().toLowerCase(Locale.ROOT);
            String country = v.getLocale().getCountry().toLowerCase(Locale.ROOT);
            int p = 0;
            if (lang.equals("hi") && country.equals("in")) p += 100;
            else if (lang.equals("hi")) p += 85;
            else if (lang.equals("en") && country.equals("in")) p += 75;
            else if (lang.equals("en")) p += 50;
            if (!v.isNetworkConnectionRequired()) p += 20;
            if (v.getQuality() >= Voice.QUALITY_HIGH) p += 5;
            return p;
        }

        private static Locale parseLocale(String langTag) {
            if (langTag == null || langTag.trim().isEmpty()) {
                return new Locale("hi", "IN");
            }
            String normalized = langTag.trim().replace('_', '-');
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                Locale loc = Locale.forLanguageTag(normalized);
                if (loc != null && loc.getLanguage() != null && !loc.getLanguage().isEmpty() && !"und".equals(loc.getLanguage())) {
                    return loc;
                }
            }
            String[] parts = normalized.split("-");
            if (parts.length >= 2) {
                return new Locale(parts[0], parts[1]);
            }
            return new Locale(parts[0]);
        }

        private static boolean containsDevanagari(String text) {
            if (text == null) return false;
            for (int i = 0; i < text.length(); i++) {
                char c = text.charAt(i);
                if (c >= '\u0900' && c <= '\u097F') {
                    return true;
                }
            }
            return false;
        }

        private static float clamp(float value, float min, float max) {
            return Math.max(min, Math.min(max, value));
        }

        @Override
        protected void handleOnDestroy() {
            synchronized (ttsLock) {
                pendingSpeak = null;
                isReady = false;
                if (tts != null) {
                    try {
                        tts.stop();
                        tts.shutdown();
                    } catch (Exception ignored) {}
                    tts = null;
                }
            }
            super.handleOnDestroy();
        }
    }

    /**
     * Routes Android WebView audio properly during NSTA Messenger Audio/Video Calls
     * (toggles communication mode and speakerphone / earpiece).
     */
    @CapacitorPlugin(name = "NstaCallAudio")
    public static class NstaCallAudioPlugin extends Plugin {
        @PluginMethod
        public void setAudioMode(PluginCall call) {
            boolean inCall = Boolean.TRUE.equals(call.getBoolean("inCall", false));
            boolean speakerOn = Boolean.TRUE.equals(call.getBoolean("speakerOn", true));
            try {
                AudioManager am = (AudioManager) getContext().getSystemService(Context.AUDIO_SERVICE);
                if (am != null) {
                    if (inCall) {
                        am.setMode(AudioManager.MODE_IN_COMMUNICATION);
                        am.setSpeakerphoneOn(speakerOn);
                    } else {
                        am.setSpeakerphoneOn(false);
                        am.setMode(AudioManager.MODE_NORMAL);
                    }
                }
            } catch (Exception ignored) {}
            call.resolve();
        }
    }

    /**
     * Controls Android FLAG_SECURE dynamically from WebView JS to block
     * screenshots, screen recording, and recent-apps preview thumbnails.
     */
    @CapacitorPlugin(name = "NstaScreenSecurity")
    public static class NstaScreenSecurityPlugin extends Plugin {
        @PluginMethod
        public void setSecure(PluginCall call) {
            boolean enabled = Boolean.TRUE.equals(call.getBoolean("enabled", true));
            if (getActivity() instanceof MainActivity) {
                ((MainActivity) getActivity()).applyScreenSecurityFlag(enabled);
            }
            JSObject res = new JSObject();
            res.put("enabled", enabled);
            call.resolve(res);
        }

        @PluginMethod
        public void isSecure(PluginCall call) {
            boolean enabled = false;
            if (getActivity() instanceof MainActivity) {
                enabled = ((MainActivity) getActivity()).isScreenSecurityEnabled;
            }
            JSObject res = new JSObject();
            res.put("enabled", enabled);
            call.resolve(res);
        }

        @PluginMethod
        public void setExamPinning(PluginCall call) {
            boolean enabled = Boolean.TRUE.equals(call.getBoolean("enabled", false));
            boolean inLockTask = false;
            if (getActivity() instanceof MainActivity) {
                MainActivity activity = (MainActivity) getActivity();
                activity.applyExamPinning(enabled);
                inLockTask = activity.isInLockTaskModeSafe();
            }
            JSObject res = new JSObject();
            res.put("enabled", enabled);
            res.put("inLockTask", inLockTask);
            call.resolve(res);
        }

        @PluginMethod
        public void isExamPinned(PluginCall call) {
            boolean pinned = false;
            if (getActivity() instanceof MainActivity) {
                pinned = ((MainActivity) getActivity()).isInLockTaskModeSafe();
            }
            JSObject res = new JSObject();
            res.put("pinned", pinned);
            call.resolve(res);
        }
    }
}
