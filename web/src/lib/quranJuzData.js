export const QURAN_SOURCE_ATTRIBUTION = 'Kementerian Agama RI / LPMQ (via EQuran.id API v2)';
export const QURAN_SOURCE_URL = 'https://equran.id/apidev/v2';

export const QURAN_RECITERS = [
  { id: '05', name: 'Misyari Rasyid Al-Afasi' },
  { id: '01', name: 'Abdullah Al-Juhany' },
  { id: '02', name: 'Abdul Muhsin Al-Qasim' },
  { id: '03', name: 'Abdurrahman As-Sudais' },
  { id: '04', name: 'Ibrahim Al-Dossari' },
  { id: '06', name: 'Yasser Al-Dosari' },
];

// Official 30 Juz boundaries (Mushaf Standar Indonesia / Uthmani)
export const QURAN_JUZ_LIST = [
  { juz: 1, name: 'Alif Lam Mim', startSurah: 1, startAyat: 1, endSurah: 2, endAyat: 141 },
  { juz: 2, name: 'Sayaqul', startSurah: 2, startAyat: 142, endSurah: 2, endAyat: 252 },
  { juz: 3, name: 'Tilkar Rusul', startSurah: 2, startAyat: 253, endSurah: 3, endAyat: 92 },
  { juz: 4, name: 'Lan Tanalu', startSurah: 3, startAyat: 93, endSurah: 4, endAyat: 23 },
  { juz: 5, name: 'Wal Muhsanat', startSurah: 4, startAyat: 24, endSurah: 4, endAyat: 147 },
  { juz: 6, name: 'La Yuhibbullah', startSurah: 4, startAyat: 148, endSurah: 5, endAyat: 81 },
  { juz: 7, name: "Wa Idza Sami'u", startSurah: 5, startAyat: 82, endSurah: 6, endAyat: 110 },
  { juz: 8, name: 'Wa Lau Annana', startSurah: 6, startAyat: 111, endSurah: 7, endAyat: 87 },
  { juz: 9, name: 'Qalal Mala', startSurah: 7, startAyat: 88, endSurah: 8, endAyat: 40 },
  { juz: 10, name: "Wa'lamu", startSurah: 8, startAyat: 41, endSurah: 9, endAyat: 92 },
  { juz: 11, name: "Ya'tadzirun", startSurah: 9, startAyat: 93, endSurah: 11, endAyat: 5 },
  { juz: 12, name: 'Wa Ma Min Dabbah', startSurah: 11, startAyat: 6, endSurah: 12, endAyat: 52 },
  { juz: 13, name: "Wa Ma Ubarri'u", startSurah: 12, startAyat: 53, endSurah: 14, endAyat: 52 },
  { juz: 14, name: 'Rubama', startSurah: 15, startAyat: 1, endSurah: 16, endAyat: 128 },
  { juz: 15, name: 'Subhanalladzi', startSurah: 17, startAyat: 1, endSurah: 18, endAyat: 74 },
  { juz: 16, name: 'Qala Alam', startSurah: 18, startAyat: 75, endSurah: 20, endAyat: 135 },
  { juz: 17, name: 'Iqtaraba Lin Nas', startSurah: 21, startAyat: 1, endSurah: 22, endAyat: 78 },
  { juz: 18, name: 'Qad Aflaha', startSurah: 23, startAyat: 1, endSurah: 25, endAyat: 20 },
  { juz: 19, name: 'Wa Qalalladzina', startSurah: 25, startAyat: 21, endSurah: 27, endAyat: 55 },
  { juz: 20, name: "A'man Khalaqa", startSurah: 27, startAyat: 56, endSurah: 29, endAyat: 45 },
  { juz: 21, name: 'Utlu Ma Uhiya', startSurah: 29, startAyat: 46, endSurah: 33, endAyat: 30 },
  { juz: 22, name: 'Wa Man Yaqnut', startSurah: 33, startAyat: 31, endSurah: 36, endAyat: 27 },
  { juz: 23, name: 'Wa Mali', startSurah: 36, startAyat: 28, endSurah: 39, endAyat: 31 },
  { juz: 24, name: 'Faman Azhlamu', startSurah: 39, startAyat: 32, endSurah: 41, endAyat: 46 },
  { juz: 25, name: 'Ilaihi Yuraddu', startSurah: 41, startAyat: 47, endSurah: 45, endAyat: 37 },
  { juz: 26, name: 'Ha Mim', startSurah: 46, startAyat: 1, endSurah: 51, endAyat: 30 },
  { juz: 27, name: 'Qala Fama Khatbukum', startSurah: 51, startAyat: 31, endSurah: 57, endAyat: 29 },
  { juz: 28, name: "Qad Sami'allah", startSurah: 58, startAyat: 1, endSurah: 66, endAyat: 12 },
  { juz: 29, name: 'Tabarakalladzi', startSurah: 67, startAyat: 1, endSurah: 77, endAyat: 50 },
  { juz: 30, name: 'Amma (Juz Amma)', startSurah: 78, startAyat: 1, endSurah: 114, endAyat: 6 },
];

export const JUZ_30_SURAH_NUMBERS = Array.from({ length: 114 - 78 + 1 }, (_, i) => 78 + i);

function versePos(surah, ayat) {
  return surah * 1000 + ayat;
}

export function getJuzForVerse(surah, ayat = 1) {
  const pos = versePos(Number(surah) || 1, Number(ayat) || 1);
  for (const j of QURAN_JUZ_LIST) {
    if (pos >= versePos(j.startSurah, j.startAyat) && pos <= versePos(j.endSurah, j.endAyat)) {
      return j.juz;
    }
  }
  return 1;
}

export function getJuzMeta(juzNumber) {
  const n = Number(juzNumber);
  return QURAN_JUZ_LIST.find((j) => j.juz === n) || QURAN_JUZ_LIST[0];
}

export function getSurahsInJuz(juzNumber, surahs = []) {
  const j = getJuzMeta(juzNumber);
  return (Array.isArray(surahs) ? surahs : []).filter(
    (s) => s.nomor >= j.startSurah && s.nomor <= j.endSurah
  );
}

export function getTodayYMD(tz = 'Asia/Jakarta', now = new Date()) {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(now);
    const get = (t) => parts.find((p) => p.type === t)?.value || '';
    return `${get('year')}-${get('month')}-${get('day')}`;
  } catch {
    return now.toISOString().slice(0, 10);
  }
}

function daysBetweenYMD(fromYMD, toYMD) {
  const a = Date.parse(`${fromYMD}T00:00:00Z`);
  const b = Date.parse(`${toYMD}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 0;
  return Math.round((b - a) / 86400000);
}

export function computeKhatamStats(khatam, todayYMD = getTodayYMD()) {
  const totalJuz = 30;
  const completedMap = khatam?.completedJuz && typeof khatam.completedJuz === 'object' ? khatam.completedJuz : {};
  const entries = Object.values(completedMap).filter((e) => e && e.completed);
  const completedCount = entries.length;
  const remainingJuz = Math.max(0, totalJuz - completedCount);
  const percent = Math.round((completedCount / totalJuz) * 100);

  const memberCounts = {};
  for (const e of entries) {
    const name = (e.completedByName || 'Anggota').trim();
    memberCounts[name] = (memberCounts[name] || 0) + 1;
  }

  let totalDays = 0;
  let daysLeft = 0;
  let isOverdue = false;
  if (khatam?.startDate && khatam?.targetDate) {
    totalDays = Math.max(1, daysBetweenYMD(khatam.startDate, khatam.targetDate) + 1);
    const diff = daysBetweenYMD(todayYMD, khatam.targetDate) + 1;
    if (diff < 0 && remainingJuz > 0) {
      isOverdue = true;
      daysLeft = 0;
    } else {
      daysLeft = Math.max(0, diff);
    }
  }

  const dailyTargetJuz =
    remainingJuz === 0
      ? 0
      : daysLeft > 0
        ? Number((remainingJuz / daysLeft).toFixed(2))
        : remainingJuz;

  return {
    completedCount,
    totalJuz,
    remainingJuz,
    percent,
    totalDays,
    daysLeft,
    dailyTargetJuz,
    isOverdue,
    memberCounts,
  };
}
