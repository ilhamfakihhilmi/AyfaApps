import test from 'node:test';
import assert from 'node:assert/strict';
import { createNativeNotificationAdapter } from './nativeAdapter.js';
import {
  ANDROID_PRAYER_CHANNEL_NOTIFY,
  ANDROID_PRAYER_CHANNEL_REGULAR,
  ANDROID_PRAYER_CHANNEL_SUBUH,
  IOS_MAX_PENDING_NOTIFICATIONS,
  IOS_RESERVED_OTHER_REMINDERS,
  PRAYER_MAX_NATIVE_SLOTS,
} from './types.js';

function make30DaysSchedule(startYMD = '2026-12-28') {
  const days = [];
  const startMs = Date.parse(`${startYMD}T12:00:00Z`);
  for (let i = 0; i < 30; i += 1) {
    const d = new Date(startMs + i * 86400000).toISOString().slice(0, 10);
    days.push({
      date: d,
      imsak: '04:05',
      subuh: '04:15',
      terbit: '05:35',
      dhuha: '06:00',
      dzuhur: '11:55',
      ashar: '15:20',
      maghrib: '18:08',
      isya: '19:22',
    });
  }
  return days;
}

function makeMockPlugin(initialPending = []) {
  const createdChannels = [];
  let pending = [...initialPending];
  const cancelledIds = [];
  const scheduledCalls = [];

  return {
    createdChannels,
    cancelledIds,
    scheduledCalls,
    getPendingList: () => pending,
    plugin: {
      async createChannel(ch) {
        createdChannels.push(ch);
      },
      async checkPermissions() {
        return { display: 'granted' };
      },
      async requestPermissions() {
        return { display: 'granted' };
      },
      async getPending() {
        return { notifications: pending };
      },
      async cancel({ notifications }) {
        const ids = notifications.map((n) => n.id);
        cancelledIds.push(...ids);
        pending = pending.filter((n) => !ids.includes(n.id));
      },
      async schedule({ notifications }) {
        scheduledCalls.push(...notifications);
        pending.push(...notifications);
      },
    },
  };
}

test('native adapter respects iOS 64 limit (50 prayer + 14 reserved) and configures 3 Android channels', async () => {
  const mock = makeMockPlugin([
    { id: 999, extra: { dedupeKey: 'sikecil:diaper:1' } },
    { id: 1001, extra: { dedupeKey: 'prayer:2026-12-27:isya:exact' } },
  ]);
  const adapter = createNativeNotificationAdapter({ plugin: mock.plugin });

  assert.equal(PRAYER_MAX_NATIVE_SLOTS, IOS_MAX_PENDING_NOTIFICATIONS - IOS_RESERVED_OTHER_REMINDERS);
  assert.equal(adapter.shouldSuppressServerPush(), true);

  const days = make30DaysSchedule('2026-12-28');
  const prefs = {
    timezone: 'Asia/Jakarta',
    prayers: {
      subuh: { mode: 'adzan', beforeMins: 5 },
      dzuhur: { mode: 'adzan', beforeMins: 5 },
      ashar: { mode: 'adzan', beforeMins: 5 },
      maghrib: { mode: 'notify', beforeMins: 5 },
      isya: { mode: 'adzan', beforeMins: 5 },
    },
  };

  // 2026-12-28 00:00 WIB = 2026-12-27 17:00 UTC
  const nowMs = Date.parse('2026-12-27T17:00:00Z');
  const res = await adapter.syncPrayerSchedule(days, prefs, { nowMs });

  assert.equal(res.platform, 'capacitor');
  assert.equal(res.scheduled, 50);
  assert.equal(res.maxSlots, 50);
  assert.equal(res.reservedSlots, 14);

  // Verify 3 distinct channels created with proper raw sound names
  assert.equal(mock.createdChannels.length, 3);
  const subuhCh = mock.createdChannels.find((c) => c.id === ANDROID_PRAYER_CHANNEL_SUBUH);
  const regCh = mock.createdChannels.find((c) => c.id === ANDROID_PRAYER_CHANNEL_REGULAR);
  const notifyCh = mock.createdChannels.find((c) => c.id === ANDROID_PRAYER_CHANNEL_NOTIFY);
  assert.equal(subuhCh.sound, 'adzan_subuh');
  assert.equal(regCh.sound, 'adzan_short');
  assert.equal(notifyCh.sound, undefined);

  // Verify clearPrayerSchedule cancelled old prayer item but KEPT Si Kecil reminder
  assert.deepEqual(mock.cancelledIds, [1001]);
  assert.ok(mock.getPendingList().some((n) => n.id === 999));

  // Verify exact Subuh uses Subuh sound/channel, exact Dzuhur uses regular, before/notify uses notify channel with no custom sound
  const subuhExact = mock.scheduledCalls.find(
    (n) => n.extra.prayerKey === 'subuh' && n.extra.kind === 'exact'
  );
  const subuhBefore = mock.scheduledCalls.find(
    (n) => n.extra.prayerKey === 'subuh' && n.extra.kind === 'before'
  );
  const dzuhurExact = mock.scheduledCalls.find(
    (n) => n.extra.prayerKey === 'dzuhur' && n.extra.kind === 'exact'
  );
  const maghribExact = mock.scheduledCalls.find(
    (n) => n.extra.prayerKey === 'maghrib' && n.extra.kind === 'exact'
  );

  assert.equal(subuhExact.channelId, ANDROID_PRAYER_CHANNEL_SUBUH);
  assert.equal(subuhExact.sound, 'adzan_subuh.wav');
  assert.equal(subuhBefore.channelId, ANDROID_PRAYER_CHANNEL_NOTIFY);
  assert.equal(subuhBefore.sound, undefined);
  assert.equal(dzuhurExact.channelId, ANDROID_PRAYER_CHANNEL_REGULAR);
  assert.equal(dzuhurExact.sound, 'adzan_short.wav');
  assert.equal(maghribExact.channelId, ANDROID_PRAYER_CHANNEL_NOTIFY);
  assert.equal(maghribExact.sound, undefined);
});
