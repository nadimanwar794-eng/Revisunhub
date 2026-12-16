import React, { useEffect, useRef, useState } from 'react';
import { Download, Smartphone, Sparkles, Volume2, ShieldCheck, X } from 'lucide-react';
import { SystemSettings } from '../types';
import { isNativeApp } from '../utils/nativeAndroid';

interface Props {
  settings?: SystemSettings;
  appName?: string;
}

const SESSION_KEY = 'nst_apk_popup_seen';

function sanitizeExternalHttpUrl(raw?: string): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    // Invalid URL
  }
  return null;
}

export const ApkDownloadPopup: React.FC<Props> = ({ settings, appName }) => {
  const [isVisible, setIsVisible] = useState(false);
  const shownThisMountRef = useRef(false);

  const safeDownloadUrl = sanitizeExternalHttpUrl(settings?.apkDownloadUrl);
  const isEnabled = settings?.apkDownloadPopupEnabled !== false && Boolean(safeDownloadUrl);

  useEffect(() => {
    // Never show inside native Android/iOS APK
    if (isNativeApp()) return;
    if (!isEnabled || !safeDownloadUrl) return;
    if (shownThisMountRef.current) return;

    try {
      if (sessionStorage.getItem(SESSION_KEY) === '1') {
        return;
      }
    } catch {
      // Ignore storage errors
    }

    shownThisMountRef.current = true;
    try {
      sessionStorage.setItem(SESSION_KEY, '1');
    } catch {
      // Ignore storage errors
    }
    setIsVisible(true);
  }, [isEnabled, safeDownloadUrl]);

  const handleDismiss = () => {
    try {
      sessionStorage.setItem(SESSION_KEY, '1');
    } catch {
      // Ignore storage errors
    }
    setIsVisible(false);
  };

  if (isNativeApp() || !isVisible || !safeDownloadUrl) {
    return null;
  }

  const displayName = (appName || settings?.appName || 'NSTA').trim();
  const title = (settings?.apkDownloadTitle || '').trim() || 'Install & Unlock Full Potential';
  const subtitle =
    (settings?.apkDownloadSubtitle || '').trim() ||
    `Download the official ${displayName} Android app for faster performance, crystal-clear native voice reading, and full features.`;

  return (
    <div
      className="fixed inset-0 z-[9998] flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-sm animate-in fade-in"
      role="dialog"
      aria-modal="true"
      aria-labelledby="apk-download-popup-title"
    >
      <div className="bg-white dark:bg-slate-900 w-full max-w-sm rounded-3xl shadow-2xl overflow-hidden border border-slate-200 dark:border-slate-700 relative animate-in zoom-in-95 duration-200">
        <button
          type="button"
          onClick={handleDismiss}
          aria-label="Close"
          className="absolute top-3.5 right-3.5 z-20 p-2 rounded-full bg-black/20 hover:bg-black/35 text-white transition-colors"
        >
          <X size={18} />
        </button>

        <div
          className="px-6 pt-7 pb-6 text-center text-white relative overflow-hidden"
          style={{
            background:
              'linear-gradient(135deg, var(--nst-btn-start, #4f46e5) 0%, var(--nst-btn-end, #7c3aed) 100%)',
          }}
        >
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/15 border border-white/25 text-[10px] font-black uppercase tracking-widest mb-3">
            <Smartphone size={12} />
            Official Android APK
          </div>
          <div className="w-16 h-16 mx-auto rounded-2xl bg-white/20 border border-white/30 backdrop-blur-md flex items-center justify-center shadow-lg mb-3">
            <Download size={32} className="text-white" />
          </div>
          <h2 id="apk-download-popup-title" className="text-xl font-black leading-snug">
            {title}
          </h2>
        </div>

        <div className="p-5 space-y-4">
          <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 text-center leading-relaxed">
            {subtitle}
          </p>

          <div className="space-y-2 bg-slate-50 dark:bg-slate-800/70 rounded-2xl p-3.5 border border-slate-100 dark:border-slate-700/70">
            <div className="flex items-center gap-2.5 text-xs font-semibold text-slate-700 dark:text-slate-200">
              <Volume2 size={15} className="text-indigo-600 dark:text-indigo-400 shrink-0" />
              <span>Native Hindi & English Voice Reading (TTS)</span>
            </div>
            <div className="flex items-center gap-2.5 text-xs font-semibold text-slate-700 dark:text-slate-200">
              <Sparkles size={15} className="text-purple-600 dark:text-purple-400 shrink-0" />
              <span>Smooth, fast app experience without browser lag</span>
            </div>
            <div className="flex items-center gap-2.5 text-xs font-semibold text-slate-700 dark:text-slate-200">
              <ShieldCheck size={15} className="text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span>Full APK features & instant updates unlocked</span>
            </div>
          </div>

          <div className="space-y-2 pt-1">
            <a
              href={safeDownloadUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={handleDismiss}
              className="w-full text-white font-black text-sm py-3.5 rounded-xl shadow-lg transition-all flex items-center justify-center gap-2 hover:opacity-95 active:scale-[0.98]"
              style={{
                background:
                  'linear-gradient(135deg, var(--nst-btn-start, #4f46e5) 0%, var(--nst-btn-end, #7c3aed) 100%)',
              }}
            >
              <Download size={18} />
              Download APK
            </a>

            <button
              type="button"
              onClick={handleDismiss}
              className="w-full py-2.5 rounded-xl text-xs font-bold text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors"
            >
              Continue in Browser
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
