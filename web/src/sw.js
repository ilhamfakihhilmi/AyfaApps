import { clientsClaim } from 'workbox-core';
import { precacheAndRoute, cleanupOutdatedCaches, createHandlerBoundToURL } from 'workbox-precaching';
import { registerRoute, NavigationRoute } from 'workbox-routing';
import { CacheFirst, NetworkFirst } from 'workbox-strategies';
import { ExpirationPlugin } from 'workbox-expiration';

const SHARE_CACHE = 'ayfa-share-target-v1';

self.skipWaiting();
clientsClaim();
self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});
cleanupOutdatedCaches();
precacheAndRoute(self.__WB_MANIFEST);

// Intercept Android Web Share Target POST multipart/form-data (gambar bukti m-banking / struk)
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method === 'POST' && url.pathname === '/share-target') {
    event.respondWith(
      (async () => {
        try {
          const formData = await event.request.formData();
          const cache = await caches.open(SHARE_CACHE);

          await cache.delete('/__shared_receipt__');
          await cache.delete('/__shared_meta__');

          const title = String(formData.get('shared_title') || '').trim();
          const text = String(formData.get('shared_text') || '').trim();
          const sharedUrl = String(formData.get('shared_url') || '').trim();
          const fileEntry = formData.get('receipt');

          let hasFile = false;
          let fileName = '';
          if (fileEntry && typeof fileEntry !== 'string' && fileEntry.size > 0) {
            hasFile = true;
            fileName = fileEntry.name || 'bukti-transfer.jpg';
            const headers = new Headers({
              'Content-Type': fileEntry.type || 'image/jpeg',
              'X-Filename': encodeURIComponent(fileName),
            });
            await cache.put('/__shared_receipt__', new Response(fileEntry, { headers }));
          }

          const meta = JSON.stringify({ title, text, url: sharedUrl, hasFile, fileName, receivedAt: Date.now() });
          await cache.put(
            '/__shared_meta__',
            new Response(meta, { headers: { 'Content-Type': 'application/json' } })
          );
        } catch {
          // Ignore malformed share payloads and still redirect to Scan page
        }
        return Response.redirect('/praktis?tab=scan&shared=1', 303);
      })()
    );
  }
});

// SPA navigation fallback
registerRoute(
  new NavigationRoute(createHandlerBoundToURL('/index.html'), {
    denylist: [/^\/api\//, /^\/share-target/],
  })
);

// Google Fonts cache
registerRoute(
  ({ url }) => url.origin === 'https://fonts.googleapis.com',
  new CacheFirst({
    cacheName: 'google-fonts-css',
    plugins: [new ExpirationPlugin({ maxEntries: 10, maxAgeSeconds: 60 * 60 * 24 * 365 })],
  })
);

registerRoute(
  ({ url }) => url.origin === 'https://fonts.gstatic.com',
  new CacheFirst({
    cacheName: 'google-fonts-woff2',
    plugins: [new ExpirationPlugin({ maxEntries: 20, maxAgeSeconds: 60 * 60 * 24 * 365 })],
  })
);

// Read-only API cache (exclude SSE stream, auth/me, sensitive documents, and private endpoints)
registerRoute(
  ({ url }) =>
    url.pathname.startsWith('/api/v1/') &&
    !url.pathname.includes('/stream') &&
    !url.pathname.includes('/private') &&
    !url.pathname.includes('/documents') &&
    !url.pathname.startsWith('/api/v1/auth/') &&
    url.pathname !== '/api/v1/me',
  new NetworkFirst({
    cacheName: 'ayfa-api-cache',
    networkTimeoutSeconds: 4,
    plugins: [new ExpirationPlugin({ maxEntries: 60, maxAgeSeconds: 60 * 30 })],
  })
);

// Push notifications with non-sensitive lock-screen text and Sudah / Tunda 15m actions
self.addEventListener('push', (event) => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch {
    payload = { title: 'AyFa • Si Kecil', body: 'Ada pembaruan baru di ruang keluarga.' };
  }
  const data = payload.data || {};
  const title = payload.notification?.title || payload.title || 'AyFa • Si Kecil';
  const body = payload.notification?.body || payload.body || 'Ada pembaruan baru di ruang keluarga.';
  const tag = data.dedupeKey || data.reminderId || data.notifId || 'ayfa-sikecil';
  const isPrayer = data.category === 'prayer';
  const options = {
    body,
    icon: '/icons/icon-192.png',
    badge: '/icons/icon-192.png',
    data,
    renotify: isPrayer ? data.kind === 'exact' : true,
    vibrate: isPrayer && data.kind === 'exact' ? [300, 120, 300, 120, 300] : [200, 100, 200],
    requireInteraction: data.important === 'true',
    tag,
  };
  if (data.actions === 'done,snooze') {
    options.actions = [
      { action: 'done', title: 'Sudah' },
      { action: 'snooze', title: 'Tunda 15 menit' },
    ];
  }
  event.waitUntil(
    (async () => {
      if (isPrayer) {
        try {
          // Skip if notification with the exact same dedupe tag is already visible.
          const existing = await self.registration.getNotifications({ tag });
          if (existing && existing.length > 0) {
            return;
          }
          // When exact prayer arrives, close any lingering "Menuju ..." notification.
          if (data.kind === 'exact' && data.prayerDate && data.prayerKey) {
            const staleTag = `prayer:${data.prayerDate}:${data.prayerKey}:before`;
            const staleList = await self.registration.getNotifications({ tag: staleTag });
            for (const n of staleList || []) {
              try {
                n.close();
              } catch {
                // ignore
              }
            }
          }
          // Trigger live adzan audio in any open AyFa window client.
          if (data.kind === 'exact' && data.playAdzan === 'true') {
            const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
            for (const client of clients) {
              try {
                client.postMessage({
                  type: 'AYFA_PLAY_ADZAN',
                  prayerKey: data.prayerKey || '',
                  prayerLabel: data.prayerLabel || data.prayerKey || 'Sholat',
                  isSubuh: data.isSubuh === 'true',
                  dedupeKey: data.dedupeKey || tag,
                });
              } catch {
                // ignore
              }
            }
          }
        } catch {
          // Always proceed to showNotification even if cleanup fails
        }
      }
      await self.registration.showNotification(title, options);
    })()
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const data = event.notification.data || {};
  let targetUrl = data.openPath || '';
  if (!targetUrl) {
    const params = new URLSearchParams();
    if (data.notifId) params.set('notifId', data.notifId);
    if (event.action) params.set('action', event.action);
    targetUrl = `/si-kecil${params.toString() ? `?${params.toString()}` : ''}`;
  }
  const shouldPlayAdzan =
    data.category === 'prayer' && data.kind === 'exact' && data.playAdzan === 'true';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ('focus' in client) {
          client.navigate?.(targetUrl);
          if (shouldPlayAdzan) {
            try {
              client.postMessage({
                type: 'AYFA_PLAY_ADZAN',
                prayerKey: data.prayerKey || '',
                prayerLabel: data.prayerLabel || data.prayerKey || 'Sholat',
                isSubuh: data.isSubuh === 'true',
                dedupeKey: data.dedupeKey || '',
                fromClick: true,
              });
            } catch {
              // ignore
            }
          }
          return client.focus();
        }
      }
      return self.clients.openWindow?.(targetUrl);
    })
  );
});
