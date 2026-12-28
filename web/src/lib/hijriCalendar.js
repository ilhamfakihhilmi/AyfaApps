export const HIJRI_MONTH_NAMES_ID = [
  'Muharram',
  'Safar',
  'Rabiul Awal',
  'Rabiul Akhir',
  'Jumadil Awal',
  'Jumadil Akhir',
  'Rajab',
  "Sya'ban",
  'Ramadan',
  'Syawal',
  'Dzulqaidah',
  'Dzulhijjah',
];

export const GREGORIAN_MONTH_NAMES_ID = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
];

export const WEEKDAY_SHORT_ID = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];

const WEEKDAY_EN_MAP = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

function toSafeDate(ymdOrDate) {
  if (ymdOrDate instanceof Date) return ymdOrDate;
  if (typeof ymdOrDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(ymdOrDate)) {
    // Use UTC noon so local/IANA timezone conversion never shifts the intended calendar day.
    return new Date(`${ymdOrDate}T12:00:00Z`);
  }
  const parsed = new Date(ymdOrDate);
  return Number.isNaN(parsed.getTime()) ? new Date() : parsed;
}

export function getHijriDateParts(ymdOrDate, tz = 'Asia/Jakarta') {
  const dateObj = toSafeDate(ymdOrDate);
  let day = 1;
  let month = 1;
  let year = 1447;
  let weekday = dateObj.getUTCDay();

  try {
    const parts = new Intl.DateTimeFormat('en-u-ca-islamic-umalqura', {
      timeZone: tz,
      day: 'numeric',
      month: 'numeric',
      year: 'numeric',
      weekday: 'short',
    }).formatToParts(dateObj);

    const dayPart = parts.find((p) => p.type === 'day')?.value;
    const monthPart = parts.find((p) => p.type === 'month')?.value;
    const yearPart = parts.find((p) => p.type === 'year')?.value;
    const wdPart = parts.find((p) => p.type === 'weekday')?.value;

    const dNum = parseInt(String(dayPart || '').replace(/[^\d]/g, ''), 10);
    const mNum = parseInt(String(monthPart || '').replace(/[^\d]/g, ''), 10);
    const yNum = parseInt(String(yearPart || '').replace(/[^\d]/g, ''), 10);

    if (Number.isFinite(dNum) && dNum >= 1 && dNum <= 30) day = dNum;
    if (Number.isFinite(mNum) && mNum >= 1 && mNum <= 12) month = mNum;
    if (Number.isFinite(yNum) && yNum >= 1300) year = yNum;
    if (wdPart && wdPart in WEEKDAY_EN_MAP) weekday = WEEKDAY_EN_MAP[wdPart];
  } catch {
    // Graceful fallback if Intl Islamic calendar is unavailable
  }

  const monthName = HIJRI_MONTH_NAMES_ID[month - 1] || 'Muharram';
  return {
    day,
    month,
    year,
    monthName,
    weekday,
    formatted: `${day} ${monthName} ${year} H`,
  };
}

export function getIslamicDayMarkers(ymd, tz = 'Asia/Jakarta') {
  const hijri = getHijriDateParts(ymd, tz);
  const { day, month, weekday } = hijri;

  const isRamadan = month === 9;
  const isIdulFitri = month === 10 && day === 1;
  const isIdulAdha = month === 12 && day === 10;
  const isTasyrik = month === 12 && day >= 11 && day <= 13;
  const isFastingForbidden = isIdulFitri || isIdulAdha || isTasyrik;

  const holidays = [];
  if (month === 1 && day === 1) holidays.push('Tahun Baru Islam 1 Muharram');
  if (month === 1 && day === 10) holidays.push('Hari Asyura');
  if (month === 3 && day === 12) holidays.push('Maulid Nabi Muhammad SAW');
  if (month === 7 && day === 27) holidays.push("Isra Mi'raj");
  if (month === 8 && day === 15) holidays.push("Nisfu Sya'ban");
  if (month === 9 && day === 1) holidays.push('Awal Ramadan');
  if (month === 9 && day === 17) holidays.push("Nuzulul Qur'an");
  if (isIdulFitri) holidays.push('Hari Raya Idul Fitri');
  if (month === 12 && day === 9) holidays.push('Hari Arafah');
  if (isIdulAdha) holidays.push('Hari Raya Idul Adha');
  if (isTasyrik) holidays.push('Hari Tasyrik (Dilarang Puasa)');

  const sunnahFasts = [];
  if (!isRamadan && !isFastingForbidden) {
    if (month === 12 && day === 9) {
      sunnahFasts.push({ code: 'arafah', label: 'Puasa Arafah' });
    }
    if (month === 1 && day === 9) {
      sunnahFasts.push({ code: 'asyura', label: "Puasa Tasu'a" });
    }
    if (month === 1 && day === 10) {
      sunnahFasts.push({ code: 'asyura', label: 'Puasa Asyura' });
    }
    if (day === 13 || day === 14 || day === 15) {
      sunnahFasts.push({ code: 'ayyamul_bidh', label: `Ayyamul Bidh (${day} ${hijri.monthName})` });
    }
    if (month === 10 && day >= 2 && day <= 7) {
      sunnahFasts.push({ code: 'syawal', label: 'Puasa Syawal (anjuran 6 hari)' });
    }
    if (weekday === 1) {
      sunnahFasts.push({ code: 'senin_kamis', label: 'Puasa Senin' });
    } else if (weekday === 4) {
      sunnahFasts.push({ code: 'senin_kamis', label: 'Puasa Kamis' });
    }
  }

  return {
    ymd,
    hijri,
    isRamadan,
    isFastingForbidden,
    holidays,
    sunnahFasts,
  };
}

export function formatYMD(year, month1To12, day) {
  return `${year}-${String(month1To12).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function addDaysToYMD(ymd, deltaDays) {
  const ms = Date.parse(`${ymd}T12:00:00Z`);
  if (!Number.isFinite(ms)) return ymd;
  return new Date(ms + deltaDays * 86400000).toISOString().slice(0, 10);
}

export function buildHijriMonthGrid(year, month1To12, tz = 'Asia/Jakarta') {
  const daysInMonth = new Date(Date.UTC(year, month1To12, 0)).getUTCDate();
  const firstYMD = formatYMD(year, month1To12, 1);
  const leadingBlanks = new Date(`${firstYMD}T12:00:00Z`).getUTCDay();

  const days = [];
  for (let d = 1; d <= daysInMonth; d += 1) {
    const ymd = formatYMD(year, month1To12, d);
    const markers = getIslamicDayMarkers(ymd, tz);
    days.push({
      gDay: d,
      weekday: markers.hijri.weekday,
      ...markers,
    });
  }

  const hijriMonths = Array.from(new Set(days.map((d) => `${d.hijri.monthName} ${d.hijri.year} H`)));
  return {
    year,
    month: month1To12,
    gregorianLabel: `${GREGORIAN_MONTH_NAMES_ID[month1To12 - 1]} ${year}`,
    hijriSpanLabel: hijriMonths.join(' – '),
    leadingBlanks,
    days,
  };
}

export function getUpcomingSunnahFasts(fromYMD, daysAhead = 30, tz = 'Asia/Jakarta') {
  const out = [];
  for (let i = 0; i <= daysAhead; i += 1) {
    const ymd = addDaysToYMD(fromYMD, i);
    const markers = getIslamicDayMarkers(ymd, tz);
    if (markers.sunnahFasts.length > 0) {
      out.push(markers);
    }
  }
  return out;
}

function parseTimeToSeconds(hhmm) {
  if (typeof hhmm !== 'string') return null;
  const m = hhmm.trim().match(/^(\d{1,2}):(\d{2})/);
  if (!m) return null;
  return parseInt(m[1], 10) * 3600 + parseInt(m[2], 10) * 60;
}

function formatDurationHHMMSS(sec) {
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  return [h, m, r].map((n) => String(n).padStart(2, '0')).join(':');
}

function getLocalClockInTZ(tz, nowMs) {
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).formatToParts(new Date(nowMs));
    const get = (t) => parts.find((p) => p.type === t)?.value || '00';
    let h = parseInt(get('hour'), 10);
    if (h === 24) h = 0;
    const min = parseInt(get('minute'), 10);
    const sec = parseInt(get('second'), 10);
    return {
      ymd: `${get('year')}-${get('month')}-${get('day')}`,
      secOfDay: h * 3600 + min * 60 + sec,
    };
  } catch {
    const d = new Date(nowMs);
    return {
      ymd: d.toISOString().slice(0, 10),
      secOfDay: d.getUTCHours() * 3600 + d.getUTCMinutes() * 60 + d.getUTCSeconds(),
    };
  }
}

export function getRamadanStatus(todaySchedule, tz = 'Asia/Jakarta', nowMs = Date.now(), ramadanMode = 'auto') {
  const clock = getLocalClockInTZ(tz, nowMs);
  const hijri = getHijriDateParts(clock.ymd, tz);
  const isActualRamadan = hijri.month === 9;
  const active = ramadanMode === 'on' || (ramadanMode !== 'off' && isActualRamadan);

  const imsakSec = parseTimeToSeconds(todaySchedule?.imsak);
  const subuhSec = parseTimeToSeconds(todaySchedule?.subuh);
  const maghribSec = parseTimeToSeconds(todaySchedule?.maghrib);

  let phase = 'malam';
  let targetLabel = 'Imsak Besok';
  let targetTime = todaySchedule?.imsak || '--:--';
  let remainingSec = 0;

  if (imsakSec !== null && clock.secOfDay < imsakSec) {
    phase = 'sahur';
    targetLabel = 'Imsak';
    targetTime = todaySchedule.imsak;
    remainingSec = imsakSec - clock.secOfDay;
  } else if (subuhSec !== null && clock.secOfDay < subuhSec) {
    phase = 'sahur';
    targetLabel = 'Subuh';
    targetTime = todaySchedule.subuh;
    remainingSec = subuhSec - clock.secOfDay;
  } else if (maghribSec !== null && clock.secOfDay < maghribSec) {
    phase = 'berpuasa';
    targetLabel = 'Berbuka (Maghrib)';
    targetTime = todaySchedule.maghrib;
    remainingSec = maghribSec - clock.secOfDay;
  } else if (imsakSec !== null) {
    phase = 'malam';
    targetLabel = 'Imsak Besok';
    targetTime = todaySchedule.imsak;
    remainingSec = 86400 - clock.secOfDay + imsakSec;
  }

  return {
    active,
    isActualRamadan,
    ramadanMode,
    todayYMD: clock.ymd,
    hijri,
    phase,
    targetLabel,
    targetTime,
    remainingSec,
    hhmmss: formatDurationHHMMSS(remainingSec),
  };
}
