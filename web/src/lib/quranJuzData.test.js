import test from 'node:test';
import assert from 'node:assert/strict';
import {
  QURAN_JUZ_LIST,
  JUZ_30_SURAH_NUMBERS,
  getJuzForVerse,
  getSurahsInJuz,
  computeKhatamStats,
} from './quranJuzData.js';

function pos(s, a) {
  return s * 1000 + a;
}

test('QURAN_JUZ_LIST has 30 contiguous official Juz boundaries', () => {
  assert.equal(QURAN_JUZ_LIST.length, 30);
  assert.equal(QURAN_JUZ_LIST[0].juz, 1);
  assert.equal(QURAN_JUZ_LIST[0].startSurah, 1);
  assert.equal(QURAN_JUZ_LIST[0].startAyat, 1);
  assert.equal(QURAN_JUZ_LIST[29].juz, 30);
  assert.equal(QURAN_JUZ_LIST[29].endSurah, 114);
  assert.equal(QURAN_JUZ_LIST[29].endAyat, 6);

  for (let i = 0; i < QURAN_JUZ_LIST.length; i += 1) {
    const j = QURAN_JUZ_LIST[i];
    assert.equal(j.juz, i + 1);
    assert.ok(
      pos(j.startSurah, j.startAyat) <= pos(j.endSurah, j.endAyat),
      `Juz ${j.juz} start must be <= end`
    );
    if (i > 0) {
      const prev = QURAN_JUZ_LIST[i - 1];
      assert.ok(
        pos(j.startSurah, j.startAyat) > pos(prev.endSurah, prev.endAyat),
        `Juz ${j.juz} must start strictly after Juz ${prev.juz}`
      );
      if (j.startSurah === prev.endSurah) {
        assert.equal(
          j.startAyat,
          prev.endAyat + 1,
          `Juz ${j.juz} same-surah boundary must be contiguous with Juz ${prev.juz}`
        );
      } else {
        assert.equal(j.startAyat, 1, `Juz ${j.juz} crossing surah should start at ayat 1`);
      }
    }
  }
});

test('getJuzForVerse maps key boundary verses accurately', () => {
  assert.equal(getJuzForVerse(1, 1), 1);
  assert.equal(getJuzForVerse(2, 141), 1);
  assert.equal(getJuzForVerse(2, 142), 2);
  assert.equal(getJuzForVerse(2, 253), 3);
  assert.equal(getJuzForVerse(36, 27), 22);
  assert.equal(getJuzForVerse(36, 28), 23);
  assert.equal(getJuzForVerse(77, 50), 29);
  assert.equal(getJuzForVerse(78, 1), 30);
  assert.equal(getJuzForVerse(114, 6), 30);
});

test('JUZ_30_SURAH_NUMBERS and getSurahsInJuz cover surah 78..114', () => {
  assert.equal(JUZ_30_SURAH_NUMBERS.length, 37);
  assert.equal(JUZ_30_SURAH_NUMBERS[0], 78);
  assert.equal(JUZ_30_SURAH_NUMBERS[36], 114);
  const mockSurahs = Array.from({ length: 114 }, (_, i) => ({ nomor: i + 1 }));
  assert.equal(getSurahsInJuz(30, mockSurahs).length, 37);
});

test('computeKhatamStats calculates progress, daily pace, and member counts', () => {
  const khatam = {
    active: true,
    startDate: '2026-03-01',
    targetDate: '2026-03-30',
    completedJuz: {
      1: { juz: 1, completed: true, completedByName: 'Fakih' },
      2: { juz: 2, completed: true, completedByName: 'Intan' },
      3: { juz: 3, completed: true, completedByName: 'Fakih' },
    },
  };
  const stats = computeKhatamStats(khatam, '2026-03-04');
  assert.equal(stats.completedCount, 3);
  assert.equal(stats.remainingJuz, 27);
  assert.equal(stats.percent, 10);
  assert.equal(stats.totalDays, 30);
  assert.equal(stats.daysLeft, 27);
  assert.equal(stats.dailyTargetJuz, 1);
  assert.equal(stats.isOverdue, false);
  assert.deepEqual(stats.memberCounts, { Fakih: 2, Intan: 1 });
});
