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
  { name: 'Bekasi', lat: -6.2383, lon: 106.9756 },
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

export async function fetchTodayWeather(lat, lon) {
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${encodeURIComponent(lat)}&longitude=${encodeURIComponent(lon)}&hourly=temperature_2m,weather_code&timezone=auto&forecast_days=1`;
  const res = await fetch(url);
  if (!res.ok) throw new Error('Gagal mengambil data cuaca');
  const json = await res.json();
  const times = json?.hourly?.time || [];
  const temps = json?.hourly?.temperature_2m || [];
  const codes = json?.hourly?.weather_code || [];

  const slots = [
    { label: 'Pagi', hour: 'T07:00' },
    { label: 'Siang', hour: 'T13:00' },
    { label: 'Sore', hour: 'T17:00' },
    { label: 'Malam', hour: 'T21:00' },
  ];

  return slots.map((slot, idx) => {
    const found = times.findIndex((t) => typeof t === 'string' && t.endsWith(slot.hour));
    const i = found >= 0 ? found : Math.min(idx * 6, Math.max(0, temps.length - 1));
    return {
      label: slot.label,
      temp: typeof temps[i] === 'number' ? Math.round(temps[i]) : null,
      condition: mapWMOCode(codes[i] ?? 2),
    };
  });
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
