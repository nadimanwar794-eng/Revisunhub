/// <reference lib="webworker" />

import { clientsClaim } from 'workbox-core';
import { ExpirationPlugin } from 'workbox-expiration';
import { cleanupOutdatedCaches, precacheAndRoute } from 'workbox-precaching';
import { registerRoute } from 'workbox-routing';
import { CacheFirst, NetworkFirst, StaleWhileRevalidate } from 'workbox-strategies';

declare const self: ServiceWorkerGlobalScope & {
  __WB_MANIFEST: Array<unknown>;
};

const MCQ_BANK_CACHE_NAME = 'nsta-mcq-bank-v1';

const safeCacheOnlyOkPlugin = {
  cacheWillUpdate: async ({ response }: { response: Response }) => {
    if (response && (response.status === 200 || response.type === 'opaque')) {
      return response;
    }
    return null;
  },
};

/*
 * Single production service worker for BOTH the NSTA Web/PWA and Android APK
 * (live URL shell). Updates wait until the active page sends SKIP_WAITING
 * (after any running exam finishes), so students never hit mid-exam crashes.
 *
 * Offline-first strategy (NO APK rebuild needed when MCQs or UI update):
 * - Navigation (index.html): NetworkFirst (picks up new deploys online, opens offline from cache)
 * - Default MCQ Bank (/data/mcq-bank/*.json): StaleWhileRevalidate (instant offline + auto-updates in background)
 * - Lazy JS/CSS chunks & local assets: StaleWhileRevalidate (cached once visited)
 * - Fonts & branding logos: CacheFirst (fast & offline ready)
 * - /api/* (Auth, OTP, Payments, LiveKit, etc.): Never cached (always live network)
 */
cleanupOutdatedCaches();
precacheAndRoute(self.__WB_MANIFEST);
clientsClaim();

// 1. App Navigation (HTML shell) — always check network for fresh updates when online, fallback to cache offline
registerRoute(
  ({ request, url }) =>
    request.mode === 'navigate' && !url.pathname.startsWith('/api/'),
  new NetworkFirst({
    cacheName: 'nsta-pages-v1',
    networkTimeoutSeconds: 4,
    plugins: [
      safeCacheOnlyOkPlugin,
      new ExpirationPlugin({
        maxEntries: 20,
        maxAgeSeconds: 30 * 24 * 60 * 60,
      }),
    ],
  }),
);

// 2. Default MCQ Bank & static JSON data — works 100% offline AND silently refreshes when new MCQs are deployed
registerRoute(
  ({ url }) => url.pathname.startsWith('/data/mcq-bank/') || url.pathname.startsWith('/data/'),
  new StaleWhileRevalidate({
    cacheName: MCQ_BANK_CACHE_NAME,
    plugins: [
      safeCacheOnlyOkPlugin,
      new ExpirationPlugin({
        maxEntries: 300,
        maxAgeSeconds: 120 * 24 * 60 * 60,
      }),
    ],
  }),
);

// 3. Google Fonts CSS & Font files — CacheFirst for crisp offline Hindi/English typography
registerRoute(
  ({ url }) =>
    url.origin === 'https://fonts.googleapis.com' ||
    url.origin === 'https://fonts.gstatic.com',
  new CacheFirst({
    cacheName: 'nsta-fonts-v1',
    plugins: [
      safeCacheOnlyOkPlugin,
      new ExpirationPlugin({
        maxEntries: 40,
        maxAgeSeconds: 365 * 24 * 60 * 60,
      }),
    ],
  }),
);

// 4. Same-origin branding images & app icons — CacheFirst
registerRoute(
  ({ url, request }) =>
    url.origin === self.location.origin &&
    !url.pathname.startsWith('/api/') &&
    (url.pathname.startsWith('/branding/') ||
      url.pathname.startsWith('/icons/') ||
      request.destination === 'image'),
  new CacheFirst({
    cacheName: 'nsta-images-v1',
    plugins: [
      safeCacheOnlyOkPlugin,
      new ExpirationPlugin({
        maxEntries: 120,
        maxAgeSeconds: 90 * 24 * 60 * 60,
      }),
    ],
  }),
);

// 5. Same-origin lazy JS/CSS/font bundles — StaleWhileRevalidate so visited screens work offline
registerRoute(
  ({ url, request }) =>
    url.origin === self.location.origin &&
    !url.pathname.startsWith('/api/') &&
    (request.destination === 'script' ||
      request.destination === 'style' ||
      request.destination === 'font'),
  new StaleWhileRevalidate({
    cacheName: 'nsta-static-assets-v1',
    plugins: [
      safeCacheOnlyOkPlugin,
      new ExpirationPlugin({
        maxEntries: 160,
        maxAgeSeconds: 60 * 24 * 60 * 60,
      }),
    ],
  }),
);

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    void self.skipWaiting();
  }
});

type NstaPushPayload = {
  data?: Record<string, string>;
  notification?: { title?: string; body?: string; icon?: string };
  from?: string;
  messageId?: string;
  collapse_key?: string;
  fcmOptions?: unknown;
};

const showNstaNotification = (payload: NstaPushPayload) => {
  const data = payload.data || {};
  const notification = payload.notification || {};
  const title = notification.title || data.title || 'NSTA Study App';
  const body = notification.body || data.body || 'New notification received!';
  const type = data.type || 'DEFAULT';
  const url = data.url || '/';
  const urgent = type === 'CHAT' || type === 'FRIEND_REQUEST' || type === 'DIRECT_MESSAGE';

  const rawIcon = notification.icon || data.icon || data.senderPhoto;
  const icon = (rawIcon && !rawIcon.endsWith('.svg')) ? rawIcon : '/icons/icon-192.png';

  const options = {
    body,
    icon,
    badge: '/icons/icon-192.png',
    tag: data.senderId ? `nsta-${type}-${data.senderId}` : `nsta-${type}-${Date.now()}`,
    renotify: urgent,
    requireInteraction: urgent,
    vibrate: urgent ? [200, 100, 200] : [80],
    data: { url, ...data },
    actions: [
      { action: 'open', title: 'Open App' },
      { action: 'dismiss', title: 'Dismiss' },
    ],
  } as NotificationOptions & {
    renotify?: boolean;
    vibrate?: number[];
  };

  return self.registration.showNotification(title, options).catch(() => {
    // Graceful fallback for mobile browsers that reject actions/vibrate
    return self.registration.showNotification(title, {
      body,
      icon: '/icons/icon-192.png',
      badge: '/icons/icon-192.png',
      data: { url, ...data },
    });
  });
};

// Handle all background push notifications (Web Push + Firebase Cloud Messaging)
// Displays alert banner and sound/vibration even when app is closed or phone is locked
self.addEventListener('push', (event: PushEvent) => {
  if (!event.data) return;

  let payload: NstaPushPayload;
  try {
    payload = event.data.json() as NstaPushPayload;
  } catch {
    payload = { data: { body: event.data.text() } };
  }

  event.waitUntil(showNstaNotification(payload));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  if (event.action === 'dismiss') return;
  const targetUrl = event.notification.data?.url || '/';

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windowClients) => {
      for (const client of windowClients) {
        if ('focus' in client) {
          if ('navigate' in client) void client.navigate(targetUrl);
          return client.focus();
        }
      }
      return self.clients.openWindow ? self.clients.openWindow(targetUrl) : undefined;
    }),
  );
});