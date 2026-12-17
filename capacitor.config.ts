import fs from 'fs';
import path from 'path';
import type { CapacitorConfig } from '@capacitor/cli';

const LIVE_APP_URL = (
  process.env.CAPACITOR_SERVER_URL ||
  process.env.VITE_API_BASE_URL ||
  'https://nsta20-xi.vercel.app'
)
  .trim()
  .replace(/\/+$/, '');

let liveHost = 'nsta20-xi.vercel.app';
try {
  liveHost = new URL(LIVE_APP_URL).hostname;
} catch {
  // Keep default host
}

const useFullOfflineBundle = process.env.CAPACITOR_BUNDLE_OFFLINE === '1';
const shellWebDir = 'mobile/android-web-shell';
const fullWebDir = 'artifacts/iic-study-app-replit/dist/public';
const resolvedWebDir =
  !useFullOfflineBundle && fs.existsSync(path.resolve(process.cwd(), shellWebDir))
    ? shellWebDir
    : fullWebDir;

const config: CapacitorConfig = {
  appId: 'com.nsta.studyapp',
  appName: 'NSTA',
  webDir: resolvedWebDir,
  server: {
    url: LIVE_APP_URL,
    errorPath: 'offline.html',
    androidScheme: 'https',
    hostname: 'localhost',
    cleartext: true,
    allowNavigation: Array.from(
      new Set([
        liveHost,
        'nsta20-xi.vercel.app',
        '*.vercel.app',
        '*.run.app',
        '*.firebaseapp.com',
        '*.firebaseio.com',
        '*.googleapis.com',
        '*.google.com',
        '*.googleusercontent.com',
        'api.telegram.org',
        '*.cloudinary.com',
        '*.imgbb.com',
        '*.youtube.com',
        '*.youtu.be',
      ])
    ),
  },
  android: {
    allowMixedContent: true,
    captureInput: false,
    webContentsDebuggingEnabled: false,
    backgroundColor: '#030717',
    appendUserAgent: 'NSTA-Android-App',
  },
  plugins: {
    SplashScreen: {
      launchShowDuration: 1500,
      launchAutoHide: true,
      launchFadeOutDuration: 300,
      backgroundColor: '#030717',
      androidSplashResourceName: 'splash',
      androidScaleType: 'CENTER_CROP',
      showSpinner: false,
      splashFullScreen: false,
      splashImmersive: false,
    },
    StatusBar: {
      style: 'DARK',
      backgroundColor: '#030717',
      overlaysWebView: false,
    },
  },
};

export default config;
