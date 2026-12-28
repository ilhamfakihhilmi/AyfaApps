import { buildUpcomingPrayerTriggers } from '../ibadahSchedule';
import { playAdzan } from '../adzanAudio';
import { getNotificationPermissionState, showDeviceNotification } from '../osNotify';
import { hasPrayerFired, markPrayerFired } from './types';

let activeTimers = [];

function clearTimers() {
  for (const id of activeTimers) {
    clearTimeout(id);
  }
  activeTimers = [];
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
    const triggers = buildUpcomingPrayerTriggers(days, prefs, now, 20);
    // Schedule timers within the next 24h (setTimeout max safe limit & avoids idle drift).
    const horizonMs = 24 * 60 * 60 * 1000;
    let scheduled = 0;

    for (const trg of triggers) {
      const delay = trg.triggerAtMs - now;
      if (delay <= 0 || delay > horizonMs) continue;
      if (hasPrayerFired(trg.dedupeKey)) continue;

      const timerId = setTimeout(async () => {
        if (hasPrayerFired(trg.dedupeKey)) return;
        markPrayerFired(trg.dedupeKey);

        if (trg.kind === 'exact' && trg.mode === 'adzan') {
          await playAdzan({ isSubuh: trg.isSubuh, prayerLabel: trg.prayerLabel });
        }
        if (getNotificationPermissionState() === 'granted') {
          await showDeviceNotification({
            id: trg.dedupeKey,
            title: trg.title,
            body: trg.body,
            tag: trg.dedupeKey,
            openPath: '/ibadah',
            category: 'prayer',
            important: trg.kind === 'exact' && trg.mode === 'adzan',
          });
        }
        callbacks.onTrigger?.(trg);
      }, delay);

      activeTimers.push(timerId);
      scheduled++;
    }

    return { platform: 'web', scheduled, maxSlots: 20 };
  },

  async clearPrayerSchedule() {
    clearTimers();
    return { ok: true };
  },
};
