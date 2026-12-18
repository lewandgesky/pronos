/// <reference lib="esnext" />
/// <reference lib="webworker" />
import {
  CacheFirst,
  ExpirationPlugin,
  NetworkOnly,
  Serwist,
  StaleWhileRevalidate,
  type PrecacheEntry,
  type SerwistGlobalConfig,
} from 'serwist';

/**
 * Service worker (§11):
 * - the shell (hashed build assets, icons, offline page) is cache-first;
 * - /api/* is network-only;
 * - HTML documents are network-only, with the offline page as fallback. Pages are never cached,
 *   so no authenticated or VIP response can ever land in the Cache Storage (INV-02).
 */
declare global {
  interface WorkerGlobalScope extends SerwistGlobalConfig {
    __SW_MANIFEST: (PrecacheEntry | string)[] | undefined;
  }
}

declare const self: ServiceWorkerGlobalScope;

const serwist = new Serwist({
  precacheEntries: self.__SW_MANIFEST ?? [],
  skipWaiting: true,
  clientsClaim: true,
  navigationPreload: false,
  runtimeCaching: [
    {
      matcher: ({ url, sameOrigin }) => sameOrigin && url.pathname.startsWith('/api/'),
      handler: new NetworkOnly(),
    },
    {
      matcher: ({ request }) => request.mode === 'navigate' || request.destination === 'document',
      handler: new NetworkOnly(),
    },
    {
      matcher: ({ url, sameOrigin }) => sameOrigin && url.pathname.startsWith('/_next/static/'),
      handler: new CacheFirst({
        cacheName: 'static-assets',
        plugins: [new ExpirationPlugin({ maxEntries: 200, maxAgeSeconds: 60 * 60 * 24 * 365 })],
      }),
    },
    {
      // Background pictures: downloaded once each, when first shown (never precached).
      matcher: ({ url, sameOrigin }) => sameOrigin && url.pathname.startsWith('/backgrounds/'),
      handler: new CacheFirst({
        cacheName: 'backgrounds',
        plugins: [new ExpirationPlugin({ maxEntries: 20, maxAgeSeconds: 60 * 60 * 24 * 30 })],
      }),
    },
    {
      matcher: ({ url, sameOrigin }) =>
        sameOrigin &&
        (url.pathname.startsWith('/icons/') || url.pathname === '/manifest.webmanifest'),
      handler: new StaleWhileRevalidate({ cacheName: 'shell' }),
    },
  ],
  fallbacks: {
    entries: [
      {
        url: '/~offline',
        matcher: ({ request }) => request.destination === 'document',
      },
    ],
  },
});

serwist.addEventListeners();

/**
 * Web Push (M7). The payload is decrypted by the browser (RFC 8291) and only carries a title, a
 * text, a link inside the app and a tag; never VIP content (INV-02). A click opens the link, or
 * focuses an open window of the app.
 */
interface PushData {
  title: string;
  body: string;
  url: string;
  tag: string;
}

function parsePush(data: PushMessageData | null): PushData | null {
  try {
    const raw: unknown = data?.json();
    if (typeof raw !== 'object' || raw === null) return null;
    const { title, body, url, tag } = raw as Record<string, unknown>;
    if (typeof title !== 'string' || typeof body !== 'string') return null;
    return {
      title,
      body,
      url: typeof url === 'string' && url.startsWith('/') ? url : '/',
      tag: typeof tag === 'string' ? tag : 'tip',
    };
  } catch {
    return null;
  }
}

self.addEventListener('push', (event) => {
  const message = parsePush(event.data);
  if (!message) return;
  event.waitUntil(
    self.registration.showNotification(message.title, {
      body: message.body,
      tag: message.tag,
      icon: '/icons/icon-192.png',
      badge: '/icons/icon-192.png',
      data: { url: message.url },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const data = event.notification.data as { url?: unknown } | null;
  const path = typeof data?.url === 'string' && data.url.startsWith('/') ? data.url : '/';
  const target = new URL(path, self.location.origin).href;
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      for (const client of windows) {
        if ('focus' in client) {
          await client.navigate(target);
          await client.focus();
          return;
        }
      }
      await self.clients.openWindow(target);
    })(),
  );
});
