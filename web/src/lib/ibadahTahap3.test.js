import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeQiblaBearing,
  computeDistanceToKaabaKm,
  normalizeAngleDelta,
  computeCompassRotation,
  formatCompassDirectionID,
} from './qiblaMath.js';
import {
  addDaysToYMD,
  getHijriDateParts,
  getIslamicDayMarkers,
  buildHijriMonthGrid,
  getRamadanStatus,
} from './hijriCalendar.js';

test('computeQiblaBearing and distance match Indonesian reference cities', () => {
  const jktDeg = computeQiblaBearing(-6.2088, 106.8456);
  const jktKm = computeDistanceToKaabaKm(-6.2088, 106.8456);
  assert.ok(jktDeg >= 294.5 && jktDeg <= 295.8, `Jakarta bearing unexpected: ${jktDeg}`);
  assert.ok(jktKm >= 7850 && jktKm <= 8000, `Jakarta distance unexpected: ${jktKm}`);
  assert.equal(formatCompassDirectionID(jktDeg), 'Barat Laut');

  const acehDeg = computeQiblaBearing(5.5483, 95.3238);
  assert.ok(acehDeg >= 291.5 && acehDeg <= 294.0, `Banda Aceh bearing unexpected: ${acehDeg}`);

  const mksDeg = computeQiblaBearing(-5.1477, 119.4327);
  assert.ok(mksDeg >= 291.5 && mksDeg <= 293.5, `Makassar bearing unexpected: ${mksDeg}`);
});

test('compass wrap-around delta and alignment work cleanly across 0/360', () => {
  assert.equal(normalizeAngleDelta(1, 359), 2);
  assert.equal(normalizeAngleDelta(359, 1), -2);
  const aligned = computeCompassRotation(1, 359);
  assert.equal(aligned.absDelta, 2);
  assert.equal(aligned.isAligned, true);

  const off = computeCompassRotation(295, 200);
  assert.equal(off.isAligned, false);
  assert.equal(off.delta, 95);
});

test('getHijriDateParts and buildHijriMonthGrid produce valid Hijri dates', () => {
  const h = getHijriDateParts('2026-12-28', 'Asia/Jakarta');
  assert.ok(h.day >= 1 && h.day <= 30, `invalid day: ${h.day}`);
  assert.ok(h.month >= 1 && h.month <= 12, `invalid month: ${h.month}`);
  assert.ok(h.year >= 1440, `invalid year: ${h.year}`);
  assert.ok(h.monthName.length > 0);
  assert.match(h.formatted, / H$/);

  const grid = buildHijriMonthGrid(2026, 12, 'Asia/Jakarta');
  assert.equal(grid.days.length, 31);
  assert.ok(grid.leadingBlanks >= 0 && grid.leadingBlanks <= 6);
});

test('getIslamicDayMarkers enforces Ramadan, forbidden days, and sunnah fast rules across a full year', () => {
  let sawRamadan = false;
  let sawTasyrik13 = false;
  let sawSeninKamis = false;
  let sawAyyamulBidh = false;

  for (let i = 0; i < 370; i += 1) {
    const ymd = addDaysToYMD('2026-01-01', i);
    const m = getIslamicDayMarkers(ymd, 'Asia/Jakarta');
    if (m.isRamadan) {
      sawRamadan = true;
      assert.equal(m.sunnahFasts.length, 0, `Ramadan day ${ymd} must not list sunnah fasts`);
    }
    if (m.hijri.month === 12 && m.hijri.day === 13) {
      sawTasyrik13 = true;
      assert.equal(m.isFastingForbidden, true);
      assert.equal(
        m.sunnahFasts.some((f) => f.code === 'ayyamul_bidh'),
        false,
        '13 Dzulhijjah must NEVER list ayyamul_bidh'
      );
    }
    if (!m.isRamadan && !m.isFastingForbidden) {
      if (m.hijri.weekday === 1 || m.hijri.weekday === 4) {
        assert.ok(m.sunnahFasts.some((f) => f.code === 'senin_kamis'));
        sawSeninKamis = true;
      }
      if (m.hijri.day === 13 || m.hijri.day === 14 || m.hijri.day === 15) {
        assert.ok(m.sunnahFasts.some((f) => f.code === 'ayyamul_bidh'));
        sawAyyamulBidh = true;
      }
    }
  }
  assert.ok(sawRamadan && sawTasyrik13 && sawSeninKamis && sawAyyamulBidh);
});

test('getRamadanStatus computes sahur and berpuasa countdown in location timezone', () => {
  const sched = { imsak: '04:20', subuh: '04:30', maghrib: '18:05' };

  // 12:00 WIB = 05:00 UTC
  const noonStatus = getRamadanStatus(sched, 'Asia/Jakarta', Date.parse('2026-12-28T05:00:00Z'), 'on');
  assert.equal(noonStatus.active, true);
  assert.equal(noonStatus.phase, 'berpuasa');
  assert.equal(noonStatus.targetLabel, 'Berbuka (Maghrib)');
  assert.equal(noonStatus.hhmmss, '06:05:00');

  // 03:30 WIB = 20:30 UTC prev day
  const sahurStatus = getRamadanStatus(sched, 'Asia/Jakarta', Date.parse('2026-12-27T20:30:00Z'), 'on');
  assert.equal(sahurStatus.phase, 'sahur');
  assert.equal(sahurStatus.targetLabel, 'Imsak');
  assert.equal(sahurStatus.hhmmss, '00:50:00');
});
