export const HOME_WIDGET_CATALOG = [
  { id: 'weather', label: 'Cuaca Hari Ini', desc: 'Prakiraan Pagi, Siang, Sore & Malam sesuai kota' },
  { id: 'prayerTimes', label: 'Jadwal Sholat & Berikutnya', desc: 'Waktu sholat hari ini, sholat berikutnya & hitung mundur' },
  { id: 'totalBalance', label: 'Total Saldo', desc: 'Gabungan saldo semua wallet keluarga' },
  { id: 'freeCash', label: 'Uang Bebas Bulan Ini', desc: 'Saldo aman dibelanjakan beserta rincian' },
  { id: 'netCashflow', label: 'Sisa Saldo Bulan Ini', desc: 'Selisih pemasukan & pengeluaran bulan ini' },
  { id: 'monthlyIncome', label: 'Saldo Masuk Bulan Ini', desc: 'Total pemasukan bulan berjalan' },
  { id: 'monthlyExpense', label: 'Saldo Keluar Bulan Ini', desc: 'Total pengeluaran bulan berjalan' },
  { id: 'unpaidBills', label: 'Tagihan Belum Dibayar', desc: 'Total tagihan jatuh tempo bulan ini' },
];

export const DEFAULT_HOME_WIDGETS = ['weather', 'prayerTimes', 'totalBalance', 'freeCash'];

export const INDONESIA_CITIES = [
  { name: 'Jakarta', lat: -6.2088, lon: 106.8456 },
  { name: 'Bandung', lat: -6.9175, lon: 107.6191 },
  { name: 'Surabaya', lat: -7.2575, lon: 112.7521 },
  { name: 'Yogyakarta', lat: -7.7956, lon: 110.3695 },
  { name: 'Semarang', lat: -6.9667, lon: 110.4167 },
  { name: 'Bogor', lat: -6.5971, lon: 106.806 },
  { name: 'Depok', lat: -6.4025, lon: 106.7942 },
  { name: 'Tangerang', lat: -6.1783, lon: 106.6319 },
  { name: 'Tangerang Selatan', lat: -6.2886, lon: 106.7179 },
  { name: 'Bekasi', lat: -6.2383, lon: 106.9756 },
  { name: 'Karawang', lat: -6.3227, lon: 107.3376 },
  { name: 'Malang', lat: -7.9666, lon: 112.6326 },
  { name: 'Denpasar', lat: -8.6705, lon: 115.2126 },
  { name: 'Medan', lat: 3.5952, lon: 98.6722 },
  { name: 'Palembang', lat: -2.9761, lon: 104.7754 },
  { name: 'Makassar', lat: -5.1477, lon: 119.4327 },
];

export function getIndonesianGreeting() {
  const h = new Date().getHours();
  if (h >= 4 && h < 11) return 'Selamat pagi';
  if (h >= 11 && h < 15) return 'Selamat siang';
  if (h >= 15 && h < 18) return 'Selamat sore';
  return 'Selamat malam';
}

function mapWMOCode(code) {
  if (code === 0 || code === 1) return 'clear';
  if (code === 2) return 'partly';
  if (code === 3 || code === 45 || code === 48) return 'cloudy';
  if (code >= 95) return 'storm';
  return 'rain';
}

const WEATHER_CACHE_KEY = 'ayfa_weather_cache_v1';
const WEATHER_FRESH_MS = 3 * 60 * 60 * 1000;
const WEATHER_STALE_MS = 24 * 60 * 60 * 1000;

function weatherCacheKey(lat, lon) {
  return `${Number(lat || 0).toFixed(2)},${Number(lon || 0).toFixed(2)}`;
}

export function loadCachedWeather(lat, lon, { allowStale = true } = {}) {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(WEATHER_CACHE_KEY);
    if (!raw) return null;
    const map = JSON.parse(raw);
    const entry = map?.[weatherCacheKey(lat, lon)];
    if (!entry || !Array.isArray(entry.slots) || entry.slots.length === 0) return null;
    const age = Date.now() - Number(entry.savedAt || 0);
    if (age <= WEATHER_FRESH_MS) return entry.slots;
    if (allowStale && age <= WEATHER_STALE_MS) return entry.slots;
    return null;
  } catch {
    return null;
  }
}

export function saveCachedWeather(lat, lon, slots) {
  if (!Array.isArray(slots) || slots.length === 0) return;
  try {
    if (typeof localStorage === 'undefined') return;
    const raw = localStorage.getItem(WEATHER_CACHE_KEY);
    const map = raw ? JSON.parse(raw) : {};
    map[weatherCacheKey(lat, lon)] = { savedAt: Date.now(), slots };
    // Keep at most 8 cached cities
    const entries = Object.entries(map).sort((a, b) => (b[1]?.savedAt || 0) - (a[1]?.savedAt || 0)).slice(0, 8);
    localStorage.setItem(WEATHER_CACHE_KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch {
    // ignore storage errors
  }
}

export async function fetchTodayWeather(lat, lon) {
  const fresh = loadCachedWeather(lat, lon, { allowStale: false });
  if (fresh) return fresh;

  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), 8000) : null;
  try {
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${encodeURIComponent(lat)}&longitude=${encodeURIComponent(lon)}&current=temperature_2m,weather_code&hourly=temperature_2m,weather_code&timezone=auto&forecast_days=1`;
    const res = await fetch(url, ctrl ? { signal: ctrl.signal } : undefined);
    if (!res.ok) throw new Error('Gagal mengambil data cuaca');
    const json = await res.json();
    const times = json?.hourly?.time || [];
    const temps = json?.hourly?.temperature_2m || [];
    const codes = json?.hourly?.weather_code || [];
    const curTemp = typeof json?.current?.temperature_2m === 'number' ? Math.round(json.current.temperature_2m) : null;
    const curCode = typeof json?.current?.weather_code === 'number' ? json.current.weather_code : 2;

    const slots = [
      { label: 'Pagi', hour: 'T07:00' },
      { label: 'Siang', hour: 'T13:00' },
      { label: 'Sore', hour: 'T17:00' },
      { label: 'Malam', hour: 'T21:00' },
    ];

    const mapped = slots.map((slot, idx) => {
      const found = times.findIndex((t) => typeof t === 'string' && t.endsWith(slot.hour));
      const i = found >= 0 ? found : Math.min(idx * 6, Math.max(0, temps.length - 1));
      const tempVal = typeof temps[i] === 'number' ? Math.round(temps[i]) : curTemp;
      const codeVal = typeof codes[i] === 'number' ? codes[i] : curCode;
      return {
        label: slot.label,
        temp: tempVal,
        condition: mapWMOCode(codeVal),
      };
    });

    if (mapped.some((s) => s.temp !== null)) {
      saveCachedWeather(lat, lon, mapped);
    }
    return mapped;
  } catch (err) {
    const stale = loadCachedWeather(lat, lon, { allowStale: true });
    if (stale) return stale;
    throw err;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function loadImageElement(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('Format gambar tidak didukung.'));
      img.src = reader.result;
    };
    reader.onerror = () => reject(new Error('Gagal membaca file gambar.'));
    reader.readAsDataURL(file);
  });
}

export async function compressImageToDataUrl(file, maxWidth = 960, quality = 0.78) {
  if (!file) return '';
  if (!file.type.startsWith('image/')) {
    throw new Error('Pilih file gambar (JPG, PNG, atau WebP).');
  }
  const img = await loadImageElement(file);
  const scale = Math.min(1, maxWidth / (img.width || maxWidth));
  const width = Math.max(1, Math.round((img.width || maxWidth) * scale));
  const height = Math.max(1, Math.round((img.height || maxWidth) * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(img, 0, 0, width, height);

  let dataUrl = canvas.toDataURL('image/jpeg', quality);
  if (dataUrl.length > 500000) {
    dataUrl = canvas.toDataURL('image/jpeg', 0.62);
  }
  if (dataUrl.length > 620000) {
    const smallerCanvas = document.createElement('canvas');
    const s = 0.75;
    smallerCanvas.width = Math.max(1, Math.round(width * s));
    smallerCanvas.height = Math.max(1, Math.round(height * s));
    smallerCanvas.getContext('2d').drawImage(canvas, 0, 0, smallerCanvas.width, smallerCanvas.height);
    dataUrl = smallerCanvas.toDataURL('image/jpeg', 0.6);
  }
  return dataUrl;
}
