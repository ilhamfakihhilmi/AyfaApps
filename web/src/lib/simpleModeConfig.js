export const SIMPLE_NAV_CATALOG = [
  { id: 'beranda', label: 'Beranda', desc: 'Saldo utama & ringkasan pilihan', locked: true },
  { id: 'keuangan', label: 'Transaksi / Keuangan', desc: 'Daftar transaksi, wallet & laporan', locked: true },
  { id: 'kalender', label: 'Kalender', desc: 'Agenda, to-do & daftar belanja', locked: false },
  { id: 'maintenance', label: 'Maintenance', desc: 'Kendaraan, servis & aset rumah', locked: false },
  { id: 'berdua', label: 'Berdua', desc: 'Goal, momen & ruang pasangan', locked: false },
];

export const SIMPLE_KEUANGAN_TAB_CATALOG = [
  { id: 'transaksi', label: 'Transaksi', desc: 'Pencatatan masuk, keluar & transfer', locked: true },
  { id: 'wallet', label: 'Wallet', desc: 'Daftar saldo rekening & e-wallet', locked: false },
  { id: 'laporan', label: 'Laporan', desc: 'Grafik, saran & ekspor PDF bulanan', locked: false },
  { id: 'anggaran', label: 'Anggaran', desc: 'Batas belanja per kategori', locked: false },
  { id: 'tagihan', label: 'Tagihan', desc: 'Tagihan rutin & jatuh tempo', locked: false },
  { id: 'utang', label: 'Utang', desc: 'Utang, cicilan & piutang', locked: false },
  { id: 'aset', label: 'Aset', desc: 'Daftar aset & kekayaan bersih', locked: false },
];

export const SIMPLE_BERANDA_CATALOG = [
  { id: 'monthlySummary', label: 'Ringkasan Bulan Ini', desc: 'Pemasukan, pengeluaran & arus kas' },
  { id: 'recentActivities', label: 'Aktivitas / Transaksi Terbaru', desc: 'Catatan transaksi terbaru keluarga' },
  { id: 'ibadah', label: 'Kartu Ibadah', desc: 'Waktu sholat berikutnya & hitung mundur' },
  { id: 'siKecil', label: 'Kartu Si Kecil', desc: 'Kehamilan, tumbuh kembang & jadwal anak' },
  { id: 'upcomingBills', label: 'Tagihan Jatuh Tempo', desc: 'Tagihan belum dibayar bulan ini' },
  { id: 'goals', label: 'Progres Goal', desc: 'Target tabungan bersama' },
  { id: 'upcomingEvents', label: 'Agenda Terdekat', desc: 'Jadwal kalender keluarga mendatang' },
  { id: 'shortcuts', label: 'Pintasan Cepat', desc: 'Goal, Chat AI, Scan Struk & Praktis' },
];

export const SIMPLE_EXTRAS_CATALOG = [
  { id: 'headerSearch', label: 'Ikon Cari di Header', desc: 'Akses cepat pencarian transaksi & catatan' },
  { id: 'headerNotifBell', label: 'Ikon Lonceng di Header', desc: 'Pusat notifikasi Si Kecil & keluarga' },
  { id: 'quickAddMultiDest', label: 'Tujuan Kalender & Maintenance di (+)', desc: 'Izinkan Catat Cepat memilih selain Transaksi' },
];

export const DEFAULT_SIMPLE_MODE_CONFIG = {
  nav: {
    beranda: true,
    keuangan: true,
    kalender: false,
    maintenance: false,
    berdua: false,
  },
  keuanganTabs: {
    transaksi: true,
    wallet: true,
    laporan: true,
    anggaran: false,
    tagihan: false,
    utang: false,
    aset: false,
  },
  berandaSections: {
    monthlySummary: true,
    recentActivities: true,
    siKecil: false,
    ibadah: false,
    upcomingBills: false,
    goals: false,
    upcomingEvents: false,
    shortcuts: false,
  },
  extras: {
    headerSearch: false,
    headerNotifBell: false,
    quickAddMultiDest: false,
  },
};

export const SIMPLE_MODE_PRESETS = [
  {
    id: 'fokus-transaksi',
    label: 'Fokus Transaksi',
    config: DEFAULT_SIMPLE_MODE_CONFIG,
  },
  {
    id: 'transaksi-keluarga',
    label: 'Transaksi + Ibadah & Anak',
    config: {
      ...DEFAULT_SIMPLE_MODE_CONFIG,
      berandaSections: {
        ...DEFAULT_SIMPLE_MODE_CONFIG.berandaSections,
        ibadah: true,
        siKecil: true,
      },
      extras: {
        ...DEFAULT_SIMPLE_MODE_CONFIG.extras,
        headerNotifBell: true,
      },
    },
  },
  {
    id: 'harian-ringkas',
    label: 'Harian Ringkas',
    config: {
      ...DEFAULT_SIMPLE_MODE_CONFIG,
      nav: {
        ...DEFAULT_SIMPLE_MODE_CONFIG.nav,
        kalender: true,
      },
      keuanganTabs: {
        ...DEFAULT_SIMPLE_MODE_CONFIG.keuanganTabs,
        tagihan: true,
      },
      berandaSections: {
        ...DEFAULT_SIMPLE_MODE_CONFIG.berandaSections,
        ibadah: true,
        upcomingBills: true,
        upcomingEvents: true,
      },
    },
  },
];

function storageKey(uid) {
  return `ayfa_simple_mode_cfg_v1_${uid || 'anon'}`;
}

function resolveStorage(storage) {
  if (storage) return storage;
  if (typeof localStorage !== 'undefined') return localStorage;
  return null;
}

export function normalizeSimpleModeConfig(raw) {
  const out = {
    nav: { ...DEFAULT_SIMPLE_MODE_CONFIG.nav },
    keuanganTabs: { ...DEFAULT_SIMPLE_MODE_CONFIG.keuanganTabs },
    berandaSections: { ...DEFAULT_SIMPLE_MODE_CONFIG.berandaSections },
    extras: { ...DEFAULT_SIMPLE_MODE_CONFIG.extras },
  };
  if (raw && typeof raw === 'object') {
    for (const item of SIMPLE_NAV_CATALOG) {
      if (typeof raw.nav?.[item.id] === 'boolean') out.nav[item.id] = raw.nav[item.id];
    }
    for (const item of SIMPLE_KEUANGAN_TAB_CATALOG) {
      if (typeof raw.keuanganTabs?.[item.id] === 'boolean') {
        out.keuanganTabs[item.id] = raw.keuanganTabs[item.id];
      }
    }
    for (const item of SIMPLE_BERANDA_CATALOG) {
      if (typeof raw.berandaSections?.[item.id] === 'boolean') {
        out.berandaSections[item.id] = raw.berandaSections[item.id];
      }
    }
    for (const item of SIMPLE_EXTRAS_CATALOG) {
      if (typeof raw.extras?.[item.id] === 'boolean') {
        out.extras[item.id] = raw.extras[item.id];
      }
    }
  }
  // Enforce locked core items so the app is always usable
  out.nav.beranda = true;
  out.nav.keuangan = true;
  out.keuanganTabs.transaksi = true;
  return out;
}

export function loadSimpleModeConfig(uid, storage) {
  const s = resolveStorage(storage);
  if (!s) return normalizeSimpleModeConfig(null);
  try {
    const raw = s.getItem(storageKey(uid));
    if (!raw) return normalizeSimpleModeConfig(null);
    return normalizeSimpleModeConfig(JSON.parse(raw));
  } catch {
    return normalizeSimpleModeConfig(null);
  }
}

export function saveSimpleModeConfig(uid, cfg, storage) {
  const norm = normalizeSimpleModeConfig(cfg);
  const s = resolveStorage(storage);
  if (s) {
    try {
      s.setItem(storageKey(uid), JSON.stringify(norm));
    } catch {
      // ignore storage errors
    }
  }
  return norm;
}

export function resetSimpleModeConfig(uid, storage) {
  const norm = normalizeSimpleModeConfig(null);
  const s = resolveStorage(storage);
  if (s) {
    try {
      s.removeItem(storageKey(uid));
    } catch {
      // ignore storage errors
    }
  }
  return norm;
}

export function isRouteAllowedInSimpleMode(pathname, config) {
  const cfg = normalizeSimpleModeConfig(config);
  const p = String(pathname || '/');
  if (p === '/' || p.startsWith('/keuangan') || p.startsWith('/praktis')) return true;
  if (p.startsWith('/kalender')) return Boolean(cfg.nav.kalender);
  if (p.startsWith('/maintenance')) return Boolean(cfg.nav.maintenance);
  if (p.startsWith('/berdua')) return Boolean(cfg.nav.berdua);
  if (p.startsWith('/si-kecil')) return Boolean(cfg.berandaSections.siKecil || cfg.extras.headerNotifBell);
  if (p.startsWith('/ibadah')) return Boolean(cfg.berandaSections.ibadah);
  if (p.startsWith('/goal')) return Boolean(cfg.berandaSections.goals || cfg.berandaSections.shortcuts);
  return false;
}
