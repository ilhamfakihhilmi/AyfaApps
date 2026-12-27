const SHOWN_KEY = 'ayfa_shown_os_notifs_v1';
const MAX_SHOWN = 120;

export function getNotificationPermissionState() {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  return Notification.permission || 'default';
}

function readShownIds() {
  try {
    const raw = localStorage.getItem(SHOWN_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

export function hasShownOSNotif(id) {
  if (!id) return false;
  return readShownIds().includes(id);
}

export function markShownOSNotif(id) {
  if (!id) return;
  const list = readShownIds();
  if (list.includes(id)) return;
  list.push(id);
  const trimmed = list.length > MAX_SHOWN ? list.slice(list.length - MAX_SHOWN) : list;
  try {
    localStorage.setItem(SHOWN_KEY, JSON.stringify(trimmed));
  } catch {
    // ignore quota errors
  }
}

export async function subscribeToWebPush(vapidPublicKey) {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator) || !('PushManager' in window)) {
    return { ok: false, reason: 'Peramban ini belum mendukung Web Push.' };
  }
  const key = String(vapidPublicKey || '').trim();
  if (!key) {
    return { ok: false, reason: 'Server belum memiliki VAPID key.' };
  }
  const perm = getNotificationPermissionState();
  if (perm !== 'granted') {
    return { ok: false, reason: 'Izin notifikasi belum diberikan.' };
  }

  try {
    const reg = await Promise.race([
      navigator.serviceWorker.ready,
      new Promise((_, reject) => setTimeout(() => reject(new Error('Service worker belum siap.')), 4000)),
    ]);

    const appKeyBytes = urlBase64ToUint8Array(key);
    let sub = await reg.pushManager.getSubscription();
    if (sub) {
      const existingKey = sub.options?.applicationServerKey;
      let sameKey = false;
      if (existingKey) {
        const existingBytes = new Uint8Array(existingKey);
        sameKey =
          existingBytes.length === appKeyBytes.length &&
          existingBytes.every((b, idx) => b === appKeyBytes[idx]);
      }
      if (!sameKey) {
        await sub.unsubscribe().catch(() => {});
        sub = null;
      }
    }

    if (!sub) {
      sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: appKeyBytes,
      });
    }

    const json = sub.toJSON ? sub.toJSON() : {};
    const endpoint = json.endpoint || sub.endpoint || '';
    const p256dh = json.keys?.p256dh || '';
    const auth = json.keys?.auth || '';
    if (!endpoint || !p256dh || !auth) {
      return { ok: false, reason: 'Gagal membaca kunci langganan Web Push.' };
    }
    return { ok: true, endpoint, p256dh, auth };
  } catch (err) {
    return { ok: false, reason: err?.message || 'Gagal berlangganan Web Push.' };
  }
}

function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export async function showDeviceNotification({
  id,
  title,
  body,
  tag,
  openPath = '/si-kecil?openNotif=1',
  actions = [],
  important = false,
  category = 'general',
  data = {},
}) {
  const perm = getNotificationPermissionState();
  if (perm === 'unsupported') {
    return { ok: false, reason: 'Peramban ini belum mendukung notifikasi sistem.' };
  }
  if (perm !== 'granted') {
    return {
      ok: false,
      reason:
        perm === 'denied'
          ? 'Izin notifikasi diblokir di pengaturan Chrome / HP Anda.'
          : 'Izin notifikasi belum diaktifkan.',
    };
  }

  const options = {
    body: body || 'Ada pengingat baru di ruang keluarga AyFa.',
    icon: '/icons/icon-192.png',
    badge: '/icons/icon-192.png',
    tag: tag || id || 'ayfa-notif',
    renotify: true,
    vibrate: [200, 100, 200],
    requireInteraction: Boolean(important),
    data: {
      ...data,
      notifId: id || '',
      openPath,
      category,
    },
  };
  if (Array.isArray(actions) && actions.length > 0) {
    options.actions = actions;
  }

  // Prefer Service Worker registration (required on Android Chrome / installed PWA)
  if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
    try {
      const reg = await Promise.race([
        navigator.serviceWorker.ready,
        new Promise((_, reject) => setTimeout(() => reject(new Error('sw-timeout')), 2500)),
      ]);
      if (reg && typeof reg.showNotification === 'function') {
        await reg.showNotification(title || 'AyFa • Si Kecil', options);
        return { ok: true, via: 'sw' };
      }
    } catch {
      // Fallback to direct Notification API below
    }
  }

  try {
    const n = new Notification(title || 'AyFa • Si Kecil', {
      body: options.body,
      icon: options.icon,
      tag: options.tag,
    });
    n.onclick = () => {
      window.focus();
      if (openPath) window.location.assign(openPath);
    };
    return { ok: true, via: 'window' };
  } catch (err) {
    return { ok: false, reason: err?.message || 'Gagal menampilkan notifikasi di perangkat.' };
  }
}
