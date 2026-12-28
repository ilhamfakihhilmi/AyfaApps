import { buildUpcomingPrayerTriggers } from '../ibadahSchedule.js';
import {
  ANDROID_PRAYER_CHANNEL_NOTIFY,
  ANDROID_PRAYER_CHANNEL_REGULAR,
  ANDROID_PRAYER_CHANNEL_SUBUH,
  IOS_RESERVED_OTHER_REMINDERS,
  PRAYER_MAX_NATIVE_SLOTS,
} from './types.js';

let cachedPermissionState = 'prompt';

function resolvePlugin(pluginOverride) {
  if (pluginOverride) return pluginOverride;
  if (typeof window !== 'undefined' && window.Capacitor?.Plugins?.LocalNotifications) {
    return window.Capacitor.Plugins.LocalNotifications;
  }
  return null;
}

export function stableNotificationId(str) {
  let hash = 0;
  for (let i = 0; i < str.length; i += 1) {
    hash = (hash * 31 + str.charCodeAt(i)) | 0;
  }
  return Math.abs(hash % 900000) + 100000;
}

export function mapTriggerToNativeNotification(trg) {
  const isExactAdzan = trg.kind === 'exact' && trg.mode === 'adzan';
  const channelId = isExactAdzan
    ? (trg.isSubuh ? ANDROID_PRAYER_CHANNEL_SUBUH : ANDROID_PRAYER_CHANNEL_REGULAR)
    : ANDROID_PRAYER_CHANNEL_NOTIFY;
  const sound = isExactAdzan
    ? (trg.isSubuh ? 'adzan_subuh.wav' : 'adzan_short.wav')
    : undefined;

  return {
    id: stableNotificationId(trg.dedupeKey),
    title: trg.title,
    body: trg.body,
    schedule: { at: new Date(trg.triggerAtMs) },
    channelId,
    ...(sound ? { sound } : {}),
    extra: {
      openPath: '/ibadah',
      dedupeKey: trg.dedupeKey,
      prayerKey: trg.prayerKey,
      kind: trg.kind,
      isSubuh: Boolean(trg.isSubuh),
    },
  };
}

export function createNativeNotificationAdapter({ plugin: pluginOverride = null } = {}) {
  return {
    platform: 'capacitor',
    shouldSuppressServerPush: () => Boolean(resolvePlugin(pluginOverride)),

    async ensureChannels() {
      const plugin = resolvePlugin(pluginOverride);
      if (!plugin?.createChannel) return [];
      const channels = [
        {
          id: ANDROID_PRAYER_CHANNEL_REGULAR,
          name: 'Waktu Sholat (Adzan)',
          description: 'Pengingat waktu sholat dengan Takbir pembuka adzan singkat (10,7 detik).',
          sound: 'adzan_short',
          importance: 5,
          visibility: 1,
          vibration: true,
        },
        {
          id: ANDROID_PRAYER_CHANNEL_SUBUH,
          name: 'Waktu Sholat Subuh (Adzan Subuh)',
          description: 'Pengingat waktu Subuh dengan Takbir pembuka bernuansa tenang (16,2 detik).',
          sound: 'adzan_subuh',
          importance: 5,
          visibility: 1,
          vibration: true,
        },
        {
          id: ANDROID_PRAYER_CHANNEL_NOTIFY,
          name: 'Pengingat Waktu Sholat',
          description: 'Pengingat biasa sebelum atau saat waktu sholat tanpa suara adzan.',
          importance: 4,
          visibility: 1,
          vibration: true,
        },
      ];
      for (const ch of channels) {
        await plugin.createChannel(ch);
      }
      return channels;
    },

    async checkPermission() {
      const plugin = resolvePlugin(pluginOverride);
      if (!plugin?.checkPermissions) {
        cachedPermissionState = plugin ? 'prompt' : 'unsupported';
        return cachedPermissionState;
      }
      const res = await plugin.checkPermissions();
      cachedPermissionState = res?.display || 'prompt';
      return cachedPermissionState;
    },

    async requestPermission() {
      const plugin = resolvePlugin(pluginOverride);
      if (!plugin?.requestPermissions) {
        return {
          granted: false,
          state: 'unsupported',
          reason: 'Plugin notifikasi native aktif saat aplikasi dibungkus Capacitor.',
        };
      }
      const res = await plugin.requestPermissions();
      const granted = res?.display === 'granted';
      cachedPermissionState = granted ? 'granted' : 'denied';
      return {
        granted,
        state: cachedPermissionState,
        reason: granted ? 'Izin notifikasi native aktif.' : 'Izin notifikasi native ditolak.',
      };
    },

    getPermissionState() {
      if (!resolvePlugin(pluginOverride)) return 'unsupported';
      return cachedPermissionState;
    },

    async syncPrayerSchedule(days, prefs, options = {}) {
      const plugin = resolvePlugin(pluginOverride);
      const nowMs = Number.isFinite(options.nowMs) ? options.nowMs : Date.now();
      const triggers = buildUpcomingPrayerTriggers(days, prefs, nowMs, PRAYER_MAX_NATIVE_SLOTS);
      if (!plugin?.schedule) {
        return {
          platform: 'capacitor-planned',
          scheduled: 0,
          plannedCount: triggers.length,
          maxSlots: PRAYER_MAX_NATIVE_SLOTS,
          reservedSlots: IOS_RESERVED_OTHER_REMINDERS,
        };
      }

      await this.ensureChannels();
      await this.clearPrayerSchedule();

      const notifications = triggers.map(mapTriggerToNativeNotification);
      if (notifications.length > 0) {
        await plugin.schedule({ notifications });
      }
      return {
        platform: 'capacitor',
        scheduled: notifications.length,
        maxSlots: PRAYER_MAX_NATIVE_SLOTS,
        reservedSlots: IOS_RESERVED_OTHER_REMINDERS,
      };
    },

    async clearPrayerSchedule() {
      const plugin = resolvePlugin(pluginOverride);
      if (!plugin?.getPending || !plugin?.cancel) return { ok: true, cancelled: 0 };
      const pending = await plugin.getPending();
      const prayerItems = (pending?.notifications || []).filter((n) =>
        String(n?.extra?.dedupeKey || '').startsWith('prayer:')
      );
      if (prayerItems.length > 0) {
        await plugin.cancel({ notifications: prayerItems.map((n) => ({ id: n.id })) });
      }
      return { ok: true, cancelled: prayerItems.length };
    },

    registerActionListener(onNavigate) {
      const plugin = resolvePlugin(pluginOverride);
      if (!plugin?.addListener || typeof onNavigate !== 'function') return () => {};
      let handle = null;
      let disposed = false;
      Promise.resolve(
        plugin.addListener('localNotificationActionPerformed', (action) => {
          const openPath = action?.notification?.extra?.openPath || '/ibadah';
          onNavigate(openPath);
        })
      )
        .then((h) => {
          if (disposed) h?.remove?.();
          else handle = h;
        })
        .catch(() => {});
      return () => {
        disposed = true;
        handle?.remove?.();
      };
    },
  };
}

export const nativeNotificationAdapter = createNativeNotificationAdapter();
