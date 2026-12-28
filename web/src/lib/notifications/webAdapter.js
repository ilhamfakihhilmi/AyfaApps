import { buildPrayerDedupeKey, buildUpcomingPrayerTriggers } from '../ibadahSchedule';
import { playAdzan } from '../adzanAudio';
import { getNotificationPermissionState, showDeviceNotification } from '../osNotify';
import { hasPrayerFired, markPrayerFired } from './types';

let activeTimers = [];
let driftInterval = null;

function clearTimers() {
  for (const id of activeTimers) {
    clearTimeout(id);
  }
  activeTimers = [];
  if (driftInterval) {
    clearInterval(driftInterval);
    driftInterval = null;
  }
}

async function closeStaleBeforeNotification(date, prayerKey) {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
  try {
    const reg = await navigator.serviceWorker.ready;
    const staleTag = buildPrayerDedupeKey(date, prayerKey, 'before');
    const existing = await reg.getNotifications({ tag: staleTag });
    for (const n of existing || []) {
      try {
        n.close();
      } catch {
        // ignore
      }
    }
  } catch {
    // ignore
  }
}

async function firePrayerTrigger(trg, callbacks) {
  const now = Date.now();
  if (hasPrayerFired(trg.dedupeKey)) return;

  // Anti-stale guard for "before" notifications
  if (trg.kind === 'before') {
    if (trg.exactMs && now >= trg.exactMs) return;
    if (now - trg.triggerAtMs > 3 * 60 * 1000) return;
  } else if (now - trg.triggerAtMs > 10 * 60 * 1000) {
    return;
  }

  markPrayerFired(trg.dedupeKey);

  let title = trg.title;
  if (trg.kind === 'before' && trg.exactMs) {
    const remMins = Math.max(1, Math.min(trg.beforeMins || 5, Math.round((trg.exactMs - now) / 60000)));
    title = `${remMins} Menit Menuju ${trg.prayerLabel} (${trg.timeStr})`;
  }

  const playNow = trg.kind === 'exact' && trg.mode === 'adzan';
  if (trg.kind === 'exact') {
    await closeStaleBeforeNotification(trg.date, trg.prayerKey);
  }
  if (playNow) {
    await playAdzan({ isSubuh: trg.isSubuh, prayerLabel: trg.prayerLabel });
  }
  if (getNotificationPermissionState() === 'granted') {
    const openPath = playNow
      ? `/ibadah?playAdzan=1&prayer=${encodeURIComponent(trg.prayerKey)}&subuh=${String(Boolean(trg.isSubuh))}`
      : '/ibadah';
    await showDeviceNotification({
      id: trg.dedupeKey,
      title,
      body: trg.body,
      tag: trg.dedupeKey,
      openPath,
      category: 'prayer',
      important: playNow,
      data: {
        category: 'prayer',
        prayerKey: trg.prayerKey,
        prayerLabel: trg.prayerLabel,
        prayerDate: trg.date,
        kind: trg.kind,
        mode: trg.mode,
        playAdzan: String(playNow),
        isSubuh: String(Boolean(trg.isSubuh)),
        dedupeKey: trg.dedupeKey,
      },
    });
  }
  callbacks?.onTrigger?.({ ...trg, title });
}

export const webNotificationAdapter = {
  platform: 'web',
  shouldSuppressServerPush: () => false,

  async requestPermission() {
    if (typeof Notification === 'undefined') {
      return { granted: false, reason: 'Peramban tidak mendukung notifikasi.' };
    }
    const perm = await Notification.requestPermission();
    return {
      granted: perm === 'granted',
      state: perm,
      reason: perm === 'granted' ? 'Izin notifikasi aktif.' : 'Izin notifikasi belum diberikan.',
    };
  },

  getPermissionState() {
    return getNotificationPermissionState();
  },

  async syncPrayerSchedule(days, prefs, callbacks = {}) {
    clearTimers();
    const now = Date.now();
    // Look back 2 minutes so exact prayer alerts aren't skipped right after wake-up
    const triggers = buildUpcomingPrayerTriggers(days, prefs, now - 2 * 60 * 1000, 20);
    // Schedule timers within the next 24h (setTimeout max safe limit & avoids idle drift).
    const horizonMs = 24 * 60 * 60 * 1000;
    const watched = [];
    let scheduled = 0;

    for (const trg of triggers) {
      const delay = trg.triggerAtMs - now;
      if (delay > horizonMs) continue;
      if (hasPrayerFired(trg.dedupeKey)) continue;
      if (trg.kind === 'before' && trg.exactMs && now >= trg.exactMs) continue;

      watched.push(trg);
      if (delay <= 0) {
        firePrayerTrigger(trg, callbacks);
      } else {
        const timerId = setTimeout(() => {
          firePrayerTrigger(trg, callbacks);
        }, delay);
        activeTimers.push(timerId);
      }
      scheduled++;
    }

    // Drift recovery: check every 15s in case mobile browser throttled setTimeout
    if (watched.length > 0) {
      driftInterval = setInterval(() => {
        const curNow = Date.now();
        for (const trg of watched) {
          if (curNow >= trg.triggerAtMs && !hasPrayerFired(trg.dedupeKey)) {
            firePrayerTrigger(trg, callbacks);
          }
        }
      }, 15000);
    }

    return { platform: 'web', scheduled, maxSlots: 20 };
  },

  async clearPrayerSchedule() {
    clearTimers();
    return { ok: true };
  },
};
