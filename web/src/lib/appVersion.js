export const APP_VERSION = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '1.2.0';
export const BUILD_ID = typeof __BUILD_ID__ !== 'undefined' ? __BUILD_ID__ : 'dev';
export const BUILD_TIME = typeof __BUILD_TIME__ !== 'undefined' ? __BUILD_TIME__ : '';

export const RELEASE_NOTES = [
  {
    version: '1.2.0',
    date: '2026-12-28',
    title: 'Modul Ibadah Lengkap (Tahap 1–4)',
    highlights: [
      'Jadwal sholat Kemenag RI 30 hari offline (GPS / pilih kota), countdown zona waktu lokasi, & suara adzan singkat CC0 (<30 detik, khusus Subuh).',
      "Al-Qur'an lengkap 114 surah & 30 juz verbatim Kemenag/LPMQ (EQuran.id API v2), audio per ayat 6 qari, bookmark, lanjut baca, offline IndexedDB & Target Khatam Bersama.",
      'Arah kiblat kompas sensor + jarak Ka\'bah, 227 doa harian resmi Hisnul Muslim, kalender Hijriah, jadwal puasa sunnah, mode Ramadan & checklist ibadah privat.',
      'Bungkus Capacitor (Android/iOS) dengan 3 channel suara kustom, kuota aman 50/64 notifikasi iOS, auto-refresh saat resume & anti-dobel push FCM.',
    ],
  },
  {
    version: '1.1.0',
    date: '2026-12-28',
    title: 'Neon Postgres, Versioning & Web Push Otomatis',
    highlights: [
      'Versioning aplikasi, API (/api/v1), skema DB (schema_migrations), dan banner update PWA otomatis.',
      'Database production berpindah ke Neon Postgres (login tetap menggunakan Firebase Auth).',
      'Hapus massal transaksi (per tanggal, bulan, tahun, atau semua) di Pengaturan.',
      'Pengingat Si Kecil otomatis masuk saat aplikasi ditutup via Vercel Queues & Schedules.',
      'Desain ulang tab Transaksi dengan ringkasan bulanan, filter sheet, geser hapus + Urungkan.',
      'Smart Voice AI (Gemini) untuk memilah Transaksi, Kalender, dan Maintenance.',
    ],
  },
  {
    version: '1.0.0',
    date: '2026-12-26',
    title: 'Rilis Awal AyFa',
    highlights: [
      'Beranda keluarga, Keuangan multi-wallet, Kalender, Maintenance, dan ruang Berdua.',
      'Modul Si Kecil (kehamilan, harian, ASIP FIFO, WHO, imunisasi IDAI, MPASI, PDF).',
      'Chat AI, Tempel Rekap WA, Scan Struk Vision, Import/Ekspor Excel/CSV, dan PWA offline.',
    ],
  },
];

export async function checkForAppUpdate() {
  try {
    if (typeof navigator !== 'undefined' && navigator.serviceWorker) {
      navigator.serviceWorker
        .getRegistration()
        .then((reg) => reg?.update())
        .catch(() => {});
    }
    const res = await fetch(`/version.json?t=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) {
      return { ok: false, hasUpdate: false, latestVersion: APP_VERSION, latestBuildId: BUILD_ID, builtAt: BUILD_TIME };
    }
    const info = await res.json();
    const latestVersion = String(info?.version || APP_VERSION);
    const latestBuildId = String(info?.buildId || '');
    const isDev = BUILD_ID === 'dev';
    const hasUpdate = !isDev && Boolean((latestBuildId && latestBuildId !== BUILD_ID) || latestVersion !== APP_VERSION);
    return {
      ok: true,
      hasUpdate,
      latestVersion,
      latestBuildId,
      builtAt: info?.builtAt || '',
    };
  } catch {
    return { ok: false, hasUpdate: false, latestVersion: APP_VERSION, latestBuildId: BUILD_ID, builtAt: BUILD_TIME };
  }
}

export async function applyAppUpdate() {
  try {
    if (typeof navigator !== 'undefined' && navigator.serviceWorker) {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg?.waiting) {
        reg.waiting.postMessage({ type: 'SKIP_WAITING' });
      }
      await reg?.update().catch(() => {});
    }
    if (typeof caches !== 'undefined') {
      await caches.delete('ayfa-api-cache').catch(() => {});
    }
  } catch {
    // ignore cleanup failures and proceed to reload
  }
  window.location.reload();
}
