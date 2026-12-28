import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPrayerDedupeKey,
  buildUpcomingPrayerTriggers,
  formatCountdown,
  getNextPrayerInfo,
  parsePrayerDateTimeMs,
} from './ibadahSchedule.js';

const SAMPLE_DAYS = [
  {
    date: '2026-12-28',
    imsak: '04:04',
    subuh: '04:14',
    terbit: '05:39',
    dhuha: '06:04',
    dzuhur: '11:54',
    ashar: '15:21',
    maghrib: '18:09',
    isya: '19:25',
  },
  {
    date: '2026-12-29',
    imsak: '04:05',
    subuh: '04:15',
    terbit: '05:40',
    dhuha: '06:05',
    dzuhur: '11:55',
    ashar: '15:22',
    maghrib: '18:10',
    isya: '19:26',
  },
];

test('parsePrayerDateTimeMs respects WIB vs WITA timezone offsets', () => {
  const wibMs = parsePrayerDateTimeMs('2026-12-28', '12:00', 'Asia/Jakarta');
  const witaMs = parsePrayerDateTimeMs('2026-12-28', '12:00', 'Asia/Makassar');
  assert.equal(new Date(wibMs).toISOString(), '2026-12-28T05:00:00.000Z');
  assert.equal(new Date(witaMs).toISOString(), '2026-12-28T04:00:00.000Z');
});

test('getNextPrayerInfo picks next prayer and wraps to tomorrow Subuh after Isya', () => {
  const beforeDzuhur = Date.parse('2026-12-28T04:00:00Z'); // 11:00 WIB
  const info1 = getNextPrayerInfo(SAMPLE_DAYS, 'Asia/Jakarta', beforeDzuhur);
  assert.equal(info1.nextPrayer.key, 'dzuhur');
  assert.equal(info1.nextPrayer.time, '11:54');
  assert.equal(info1.isTomorrow, false);
  assert.equal(info1.nextPrayer.hhmmss, '00:54:00');

  const afterIsya = Date.parse('2026-12-28T13:30:00Z'); // 20:30 WIB
  const info2 = getNextPrayerInfo(SAMPLE_DAYS, 'Asia/Jakarta', afterIsya);
  assert.equal(info2.nextPrayer.key, 'subuh');
  assert.equal(info2.nextPrayer.date, '2026-12-29');
  assert.equal(info2.isTomorrow, true);
});

test('formatCountdown formats hours, minutes, and seconds cleanly', () => {
  const cd = formatCountdown((2 * 3600 + 14 * 60 + 5) * 1000);
  assert.equal(cd.hhmmss, '02:14:05');
  assert.equal(cd.human, '2 jam 14 mnt');
});

test('buildUpcomingPrayerTriggers respects off mode and iOS 50-slot cap', () => {
  const manyDays = [];
  for (let d = 1; d <= 20; d++) {
    manyDays.push({
      date: `2026-12-${String(d).padStart(2, '0')}`,
      subuh: '04:14',
      dzuhur: '11:54',
      ashar: '15:21',
      maghrib: '18:09',
      isya: '19:25',
    });
  }
  const prefs = {
    cityName: 'KOTA JAKARTA',
    timezone: 'Asia/Jakarta',
    prayers: {
      subuh: { mode: 'off', beforeMins: 5 },
      dzuhur: { mode: 'adzan', beforeMins: 10 },
      ashar: { mode: 'notify', beforeMins: 0 },
      maghrib: { mode: 'adzan', beforeMins: 5 },
      isya: { mode: 'adzan', beforeMins: 5 },
    },
  };
  const triggers = buildUpcomingPrayerTriggers(manyDays, prefs, Date.parse('2026-12-01T00:00:00Z'), 50);
  assert.equal(triggers.length, 50);
  assert.equal(triggers.some((t) => t.prayerKey === 'subuh'), false);
  assert.equal(buildPrayerDedupeKey('2026-12-28', 'subuh', 'exact'), 'prayer:2026-12-28:subuh:exact');
});
