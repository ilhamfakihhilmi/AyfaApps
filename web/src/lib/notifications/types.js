export const ANDROID_PRAYER_CHANNEL_REGULAR = 'ayfa_prayer_regular';
export const ANDROID_PRAYER_CHANNEL_SUBUH = 'ayfa_prayer_subuh';
export const ANDROID_PRAYER_CHANNEL_NOTIFY = 'ayfa_prayer_notify';

export const IOS_MAX_PENDING_NOTIFICATIONS = 64;
export const IOS_RESERVED_OTHER_REMINDERS = 14;
export const PRAYER_MAX_NATIVE_SLOTS = IOS_MAX_PENDING_NOTIFICATIONS - IOS_RESERVED_OTHER_REMINDERS; // 50

const FIRED_STORAGE_KEY = 'ayfa_prayer_fired_v1';

export function hasPrayerFired(dedupeKey) {
  if (!dedupeKey) return false;
  try {
    const raw = localStorage.getItem(FIRED_STORAGE_KEY);
    if (!raw) return false;
    const map = JSON.parse(raw);
    return Boolean(map[dedupeKey]);
  } catch {
    return false;
  }
}

export function markPrayerFired(dedupeKey) {
  if (!dedupeKey) return;
  try {
    const raw = localStorage.getItem(FIRED_STORAGE_KEY);
    const map = raw ? JSON.parse(raw) : {};
    map[dedupeKey] = Date.now();
    // Prune entries older than 7 days
    const cutoff = Date.now() - 7 * 24 * 60 * 60 * 1000;
    for (const k of Object.keys(map)) {
      if (map[k] < cutoff) delete map[k];
    }
    localStorage.setItem(FIRED_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore storage errors
  }
}
