import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.nsta.studyapp',
  appName: 'NSTA',
  webDir: 'artifacts/iic-study-app-replit/dist/public',
  server: {
    androidScheme: 'https',
    hostname: 'localhost',
    cleartext: true,
    allowNavigation: [
      '*.firebaseapp.com',
      '*.firebaseio.com',
      '*.googleapis.com',
      '*.google.com',
      '*.googleusercontent.com',
      '*.vercel.app',
      'api.telegram.org',
      '*.cloudinary.com',
      '*.imgbb.com',
      '*.youtube.com',
      '*.youtu.be',
    ],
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
