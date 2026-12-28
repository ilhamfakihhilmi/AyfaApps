export const PRAYER_KEYS = ['subuh', 'dzuhur', 'ashar', 'maghrib', 'isya'];

export const PRAYER_LABELS = {
  imsak: 'Imsak',
  subuh: 'Subuh',
  terbit: 'Terbit',
  dhuha: 'Dhuha',
  dzuhur: 'Dzuhur',
  ashar: 'Ashar',
  maghrib: 'Maghrib',
  isya: 'Isya',
};

export const PRAYER_MODE_LABELS = {
  adzan: 'Adzan singkat',
  notify: 'Notifikasi biasa',
  off: 'Mati',
};

export const DEFAULT_PRAYER_PREFS = {
  locationMode: 'city',
  cityId: '1301',
  cityName: 'KOTA JAKARTA',
  latitude: -6.2088,
  longitude: 106.8456,
  timezone: 'Asia/Jakarta',
  pushEnabled: true,
  nativeLocalActive: false,
  prayers: {
    subuh: { mode: 'adzan', beforeMins: 5 },
    dzuhur: { mode: 'adzan', beforeMins: 5 },
    ashar: { mode: 'adzan', beforeMins: 5 },
    maghrib: { mode: 'adzan', beforeMins: 5 },
    isya: { mode: 'adzan', beforeMins: 5 },
  },
};

export const OFFLINE_CACHE_KEY = 'ayfa_ibadah_schedule_v1';
export const OFFLINE_PREFS_KEY = 'ayfa_ibadah_prefs_v1';
export const OFFLINE_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

export function getTimezoneAbbr(timezone) {
  if (timezone === 'Asia/Makassar') return 'WITA';
  if (timezone === 'Asia/Jayapura') return 'WIT';
  return 'WIB';
}

export function inferTimezoneFromLon(lon) {
  if (lon >= 130.0) return 'Asia/Jayapura';
  if (lon >= 114.5) return 'Asia/Makassar';
  return 'Asia/Jakarta';
}

export function getDatePartsInTimezone(timezone, date = new Date()) {
  const tz = timezone || 'Asia/Jakarta';
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
  const parts = {};
  for (const p of fmt.formatToParts(date)) {
    if (p.type !== 'literal') parts[p.type] = p.value;
  }
  const hour = parts.hour === '24' ? '00' : parts.hour;
  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    hour: Number(hour),
    minute: Number(parts.minute),
    second: Number(parts.second),
    dateKey: `${parts.year}-${parts.month}-${parts.day}`,
    timeKey: `${hour}:${parts.minute}`,
  };
}

export function getTimezoneOffsetMs(timezone, utcMs) {
  const tz = timezone || 'Asia/Jakarta';
  const d = new Date(utcMs);
  const p = getDatePartsInTimezone(tz, d);
  const asUTC = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asUTC - utcMs;
}

export function parsePrayerDateTimeMs(dateStr, hhmm, timezone = 'Asia/Jakarta') {
  if (!dateStr || !hhmm) return NaN;
  const dm = String(dateStr).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const tm = String(hhmm).match(/^(\d{2}):(\d{2})/);
  if (!dm || !tm) return NaN;
  const year = Number(dm[1]);
  const month = Number(dm[2]);
  const day = Number(dm[3]);
  const hour = Number(tm[1]);
  const minute = Number(tm[2]);

  const naiveUtc = Date.UTC(year, month - 1, day, hour, minute, 0);
  const offset = getTimezoneOffsetMs(timezone, naiveUtc);
  return naiveUtc - offset;
}

export function formatCountdown(diffMs) {
  const totalSec = Math.max(0, Math.floor(diffMs / 1000));
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  const pad = (n) => String(n).padStart(2, '0');
  const hhmmss = `${pad(h)}:${pad(m)}:${pad(s)}`;
  let human = '';
  if (h > 0) human = `${h} jam ${m} mnt`;
  else if (m > 0) human = `${m} mnt ${s} dtk`;
  else human = `${s} dtk`;
  return { hhmmss, human, totalSec };
}

export function getNextPrayerInfo(days, timezone = 'Asia/Jakarta', nowMs = Date.now()) {
  if (!Array.isArray(days) || days.length === 0) {
    return { todaySchedule: null, currentPrayer: null, nextPrayer: null, isTomorrow: false };
  }
  const nowParts = getDatePartsInTimezone(timezone, new Date(nowMs));
  const todayIdx = days.findIndex((d) => d.date === nowParts.dateKey);
  const todaySchedule = todayIdx >= 0 ? days[todayIdx] : days[0];
  const tomorrowSchedule = todayIdx >= 0 && todayIdx + 1 < days.length ? days[todayIdx + 1] : null;

  let currentPrayer = null;
  for (const key of PRAYER_KEYS) {
    const timeStr = todaySchedule[key];
    const atMs = parsePrayerDateTimeMs(todaySchedule.date, timeStr, timezone);
    if (Number.isNaN(atMs)) continue;
    if (atMs > nowMs) {
      const cd = formatCountdown(atMs - nowMs);
      return {
        todaySchedule,
        currentPrayer,
        nextPrayer: {
          key,
          label: PRAYER_LABELS[key],
          time: timeStr,
          date: todaySchedule.date,
          atMs,
          diffMs: atMs - nowMs,
          ...cd,
        },
        isTomorrow: false,
      };
    }
    currentPrayer = { key, label: PRAYER_LABELS[key], time: timeStr, date: todaySchedule.date };
  }

  // After Isya -> wrap to tomorrow's Subuh
  if (tomorrowSchedule?.subuh) {
    const atMs = parsePrayerDateTimeMs(tomorrowSchedule.date, tomorrowSchedule.subuh, timezone);
    if (!Number.isNaN(atMs)) {
      const cd = formatCountdown(atMs - nowMs);
      return {
        todaySchedule,
        currentPrayer,
        nextPrayer: {
          key: 'subuh',
          label: PRAYER_LABELS.subuh,
          time: tomorrowSchedule.subuh,
          date: tomorrowSchedule.date,
          atMs,
          diffMs: Math.max(0, atMs - nowMs),
          ...cd,
        },
        isTomorrow: true,
      };
    }
  }

  return { todaySchedule, currentPrayer, nextPrayer: null, isTomorrow: false };
}

export function buildPrayerDedupeKey(date, prayerKey, kind = 'exact') {
  return `prayer:${date}:${prayerKey}:${kind}`;
}

export function buildUpcomingPrayerTriggers(days, prefs, nowMs = Date.now(), maxSlots = 50) {
  if (!Array.isArray(days) || days.length === 0) return [];
  const tz = prefs?.timezone || 'Asia/Jakarta';
  const prayersCfg = prefs?.prayers || DEFAULT_PRAYER_PREFS.prayers;
  const triggers = [];

  for (const day of days) {
    for (const key of PRAYER_KEYS) {
      const cfg = prayersCfg[key] || { mode: 'adzan', beforeMins: 0 };
      if (cfg.mode === 'off') continue;
      const timeStr = day[key];
      const exactMs = parsePrayerDateTimeMs(day.date, timeStr, tz);
      if (Number.isNaN(exactMs)) continue;

      const beforeMins = Number(cfg.beforeMins || 0);
      if (beforeMins > 0) {
        const beforeMs = exactMs - beforeMins * 60 * 1000;
        if (beforeMs > nowMs) {
          triggers.push({
            id: `${day.date}-${key}-before`,
            dedupeKey: buildPrayerDedupeKey(day.date, key, 'before'),
            prayerKey: key,
            prayerLabel: PRAYER_LABELS[key],
            kind: 'before',
            mode: cfg.mode,
            isSubuh: key === 'subuh',
            timeStr,
            beforeMins,
            exactMs,
            triggerAtMs: beforeMs,
            date: day.date,
            title: `${beforeMins} Menit Menuju ${PRAYER_LABELS[key]} (${timeStr})`,
            body: `Bersiap untuk sholat ${PRAYER_LABELS[key]} di ${prefs?.cityName || 'lokasi Anda'}.`,
          });
        }
      }

      if (exactMs > nowMs) {
        triggers.push({
          id: `${day.date}-${key}-exact`,
          dedupeKey: buildPrayerDedupeKey(day.date, key, 'exact'),
          prayerKey: key,
          prayerLabel: PRAYER_LABELS[key],
          kind: 'exact',
          mode: cfg.mode,
          isSubuh: key === 'subuh',
          timeStr,
          beforeMins: 0,
          exactMs,
          triggerAtMs: exactMs,
          date: day.date,
          title: `Waktu Sholat ${PRAYER_LABELS[key]} • ${timeStr}`,
          body: `Saatnya menunaikan sholat ${PRAYER_LABELS[key]} untuk ${prefs?.cityName || 'lokasi Anda'}.`,
        });
      }
    }
  }

  triggers.sort((a, b) => a.triggerAtMs - b.triggerAtMs);
  return maxSlots > 0 ? triggers.slice(0, maxSlots) : triggers;
}

export function buildLocationCacheKey(prefs) {
  if (!prefs) return 'city:1301';
  if (prefs.locationMode === 'gps') {
    return `gps:${Number(prefs.latitude || 0).toFixed(2)},${Number(prefs.longitude || 0).toFixed(2)}`;
  }
  return `city:${prefs.cityId || '1301'}`;
}

export function loadCachedPrayerSchedule(prefs) {
  try {
    const raw = localStorage.getItem(OFFLINE_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || parsed.locKey !== buildLocationCacheKey(prefs)) return null;
    if (!Array.isArray(parsed.data?.days) || parsed.data.days.length === 0) return null;
    const age = Date.now() - (parsed.savedAtMs || 0);
    if (age > OFFLINE_MAX_AGE_MS) return null;
    return parsed.data;
  } catch {
    return null;
  }
}

export function saveCachedPrayerSchedule(prefs, data) {
  try {
    localStorage.setItem(
      OFFLINE_CACHE_KEY,
      JSON.stringify({
        locKey: buildLocationCacheKey(prefs),
        savedAtMs: Date.now(),
        data,
      })
    );
  } catch {
    // ignore quota errors
  }
}

export function loadLocalPrayerPrefs() {
  try {
    const raw = localStorage.getItem(OFFLINE_PREFS_KEY);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export function saveLocalPrayerPrefs(prefs) {
  try {
    localStorage.setItem(OFFLINE_PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // ignore
  }
}

export async function getPrayerScheduleWithOfflineCache(apiClient, prefs) {
  const cached = loadCachedPrayerSchedule(prefs);
  const nowParts = getDatePartsInTimezone(prefs?.timezone || 'Asia/Jakarta');
  const hasTodayInCache = cached?.days?.some((d) => d.date === nowParts.dateKey);
  const freshEnough =
    cached?.fetchedAt && Date.now() - Date.parse(cached.fetchedAt) < 12 * 60 * 60 * 1000 && hasTodayInCache;

  if (freshEnough && cached.days.length >= 25) {
    return { ...cached, fromCache: true };
  }

  try {
    const params = new URLSearchParams();
    if (prefs?.locationMode === 'gps') {
      params.set('lat', String(prefs.latitude));
      params.set('lon', String(prefs.longitude));
      if (prefs.cityName) params.set('cityName', prefs.cityName);
    } else {
      params.set('cityId', prefs?.cityId || '1301');
      if (prefs?.cityName) params.set('cityName', prefs.cityName);
    }
    if (prefs?.timezone) params.set('tz', prefs.timezone);

    const fresh = await apiClient.get(`/ibadah/schedule?${params.toString()}`);
    if (fresh?.days?.length > 0) {
      saveCachedPrayerSchedule(prefs, fresh);
      return { ...fresh, fromCache: false };
    }
  } catch {
    if (cached) return { ...cached, fromCache: true, offlineFallback: true };
  }

  if (cached) return { ...cached, fromCache: true };
  return null;
}
