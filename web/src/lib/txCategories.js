import {
  ArrowLeftRight,
  Baby,
  Banknote,
  Briefcase,
  Car,
  CreditCard,
  Film,
  Gift,
  HeartPulse,
  Package,
  Receipt,
  ShoppingBag,
  ShoppingCart,
  Store,
  Tag,
  TrendingUp,
  Utensils,
  Zap,
} from 'lucide-react';

export const EXPENSE_CATEGORIES = [
  'Makan & Minum',
  'Belanja Bulanan',
  'Transportasi',
  'Tagihan Utilitas',
  'Kebutuhan Bayi',
  'Kesehatan',
  'Anak & Sekolah',
  'Belanja Online',
  'Bahan Baku',
  'Hiburan Keluarga',
  'Cicilan & Utang',
  'Pengeluaran Lainnya',
];

export const INCOME_CATEGORIES = [
  'Gaji',
  'Bonus',
  'Penjualan',
  'Hasil Investasi',
  'Pelunasan Piutang',
  'Pemasukan Lainnya',
];

export const TRANSFER_CATEGORIES = ['Transfer'];

export function categoriesForType(txType) {
  if (txType === 'income') return INCOME_CATEGORIES;
  if (txType === 'transfer') return TRANSFER_CATEGORIES;
  return EXPENSE_CATEGORIES;
}

const FOOD_DRINK_KEYWORDS = [
  'seblak', 'kebab', 'kopi', 'makan', 'minum', 'bakso', 'mie', 'soto', 'sate',
  'ayam', 'nasi', 'warteg', 'resto', 'cafe', 'kafe', 'jajan', 'boba', 'es teh',
  'jus', 'sarapan', 'gorengan', 'martabak', 'pizza', 'burger', 'sushi', 'roti',
  'kue', 'snack', 'cemilan', 'gofood', 'grabfood', 'shopeefood', 'warung',
  'kantin', 'nongkrong', 'teh', 'geprek', 'padang', 'pecel', 'siomay', 'batagor',
  'cilok', 'cireng', 'bubur', 'dimsum', 'ramen',
];

export function extractLearnKeywordClient(note) {
  const cleaned = String(note || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .trim();
  if (!cleaned) return '';
  const stops = new Set(['beli', 'bayar', 'uang', 'biaya', 'belanja', 'ongkos', 'pembayaran', 'untuk', 'tf', 'transfer', 'di', 'ke', 'pakai']);
  const tokens = cleaned.split(/\s+/).filter((t) => t.length >= 2 && !stops.has(t));
  return tokens[0] || '';
}

export function suggestCategoryFromNote(note, rules = {}, txType = 'expense') {
  if (txType === 'transfer') return { category: 'Transfer', allocationGroup: 'savings', source: 'default' };
  const text = String(note || '').trim();
  const lower = text.toLowerCase();
  if (!lower) return null;

  // 1. Learned family rules always win (longest matching keyword first)
  const entries = Object.entries(rules || {}).sort((a, b) => b[0].length - a[0].length);
  for (const [kw, cat] of entries) {
    const cleanKw = String(kw || '').trim().toLowerCase();
    if (cleanKw.length >= 2 && lower.includes(cleanKw)) {
      return { category: cat, allocationGroup: txType === 'income' ? 'needs' : 'needs', source: 'rule', keyword: kw };
    }
  }

  if (txType === 'income') {
    if (lower.includes('gaji')) return { category: 'Gaji', allocationGroup: 'needs', source: 'keyword' };
    if (lower.includes('bonus') || lower.includes('thr')) return { category: 'Bonus', allocationGroup: 'wants', source: 'keyword' };
    if (lower.includes('jual') || lower.includes('omzet') || lower.includes('kue')) return { category: 'Penjualan', allocationGroup: 'needs', source: 'keyword' };
    if (lower.includes('dividen') || lower.includes('bunga') || lower.includes('investasi')) return { category: 'Hasil Investasi', allocationGroup: 'savings', source: 'keyword' };
    return null;
  }

  // 2. Indonesian food & drink keywords -> Makan & Minum
  if (FOOD_DRINK_KEYWORDS.some((kw) => lower.includes(kw))) {
    return { category: 'Makan & Minum', allocationGroup: 'wants', source: 'keyword' };
  }
  if (lower.includes('popok') || lower.includes('diapers') || lower.includes('pampers') || lower.includes('bayi') || lower.includes('sufor')) {
    return { category: 'Kebutuhan Bayi', allocationGroup: 'needs', source: 'keyword' };
  }
  if (lower.includes('bensin') || lower.includes('pertamina') || lower.includes('spbu') || lower.includes('tol') || lower.includes('parkir') || lower.includes('ojol') || lower.includes('grab') || lower.includes('gojek')) {
    return { category: 'Transportasi', allocationGroup: 'needs', source: 'keyword' };
  }
  if (lower.includes('listrik') || lower.includes('pln') || lower.includes('wifi') || lower.includes('internet') || lower.includes('indihome') || lower.includes('pdam') || lower.includes('pulsa') || lower.includes('kuota')) {
    return { category: 'Tagihan Utilitas', allocationGroup: 'needs', source: 'keyword' };
  }
  if (lower.includes('obat') || lower.includes('dokter') || lower.includes('apotek') || lower.includes('klinik') || lower.includes('rumah sakit')) {
    return { category: 'Kesehatan', allocationGroup: 'needs', source: 'keyword' };
  }
  if (lower.includes('sekolah') || lower.includes('spp') || lower.includes('les')) {
    return { category: 'Anak & Sekolah', allocationGroup: 'needs', source: 'keyword' };
  }
  if (lower.includes('indomaret') || lower.includes('alfamart') || lower.includes('superindo') || lower.includes('sayur') || lower.includes('beras') || lower.includes('sembako')) {
    return { category: 'Belanja Bulanan', allocationGroup: 'needs', source: 'keyword' };
  }
  if (lower.includes('bahan') || lower.includes('tepung') || lower.includes('mentega')) {
    return { category: 'Bahan Baku', allocationGroup: 'needs', source: 'keyword' };
  }
  if (lower.includes('shopee') || lower.includes('tokopedia') || lower.includes('lazada') || lower.includes('blibli')) {
    return { category: 'Belanja Online', allocationGroup: 'wants', source: 'keyword' };
  }
  if (lower.includes('nonton') || lower.includes('bioskop') || lower.includes('liburan') || lower.includes('mainan') || lower.includes('hiburan')) {
    return { category: 'Hiburan Keluarga', allocationGroup: 'wants', source: 'keyword' };
  }
  return null;
}

export function getCategoryVisual(category, txType = 'expense') {
  const c = String(category || '').toLowerCase();
  if (txType === 'transfer' || c === 'transfer') {
    return {
      icon: ArrowLeftRight,
      bg: 'bg-teal-soft dark:bg-teal-deep/45',
      text: 'text-teal-deep dark:text-teal-200',
    };
  }
  if (c.includes('makan') || c.includes('minum') || c.includes('kopi') || c.includes('jajan')) {
    return {
      icon: Utensils,
      bg: 'bg-orange-50 dark:bg-orange-950/50',
      text: 'text-orange-700 dark:text-orange-300',
    };
  }
  if (c.includes('bayi') || c.includes('anak') || c.includes('sekolah') || c.includes('popok')) {
    return {
      icon: Baby,
      bg: 'bg-pink-50 dark:bg-pink-950/50',
      text: 'text-pink-700 dark:text-pink-300',
    };
  }
  if (c.includes('transport') || c.includes('bensin') || c.includes('servis')) {
    return {
      icon: Car,
      bg: 'bg-sky-50 dark:bg-sky-950/50',
      text: 'text-sky-700 dark:text-sky-300',
    };
  }
  if (c.includes('utilitas') || c.includes('listrik') || c.includes('tagihan')) {
    return {
      icon: Zap,
      bg: 'bg-amber-50 dark:bg-amber-950/50',
      text: 'text-amber-700 dark:text-amber-300',
    };
  }
  if (c.includes('kesehatan') || c.includes('obat') || c.includes('dokter')) {
    return {
      icon: HeartPulse,
      bg: 'bg-rose-50 dark:bg-rose-950/50',
      text: 'text-rose-700 dark:text-rose-300',
    };
  }
  if (c.includes('online')) {
    return {
      icon: ShoppingBag,
      bg: 'bg-violet-50 dark:bg-violet-950/50',
      text: 'text-violet-700 dark:text-violet-300',
    };
  }
  if (c.includes('belanja')) {
    return {
      icon: ShoppingCart,
      bg: 'bg-teal-soft/80 dark:bg-teal-deep/40',
      text: 'text-teal-deep dark:text-teal-200',
    };
  }
  if (c.includes('bahan')) {
    return {
      icon: Package,
      bg: 'bg-amber-50 dark:bg-amber-950/50',
      text: 'text-amber-800 dark:text-amber-300',
    };
  }
  if (c.includes('hiburan') || c.includes('liburan')) {
    return {
      icon: Film,
      bg: 'bg-fuchsia-50 dark:bg-fuchsia-950/50',
      text: 'text-fuchsia-700 dark:text-fuchsia-300',
    };
  }
  if (c.includes('cicilan') || c.includes('utang')) {
    return {
      icon: CreditCard,
      bg: 'bg-slate-100 dark:bg-slate-800',
      text: 'text-slate-700 dark:text-slate-300',
    };
  }
  if (c.includes('gaji')) {
    return {
      icon: Briefcase,
      bg: 'bg-emerald-50 dark:bg-emerald-950/50',
      text: 'text-emerald-700 dark:text-emerald-300',
    };
  }
  if (c.includes('bonus')) {
    return {
      icon: Gift,
      bg: 'bg-emerald-50 dark:bg-emerald-950/50',
      text: 'text-emerald-700 dark:text-emerald-300',
    };
  }
  if (c.includes('penjualan') || c.includes('omzet')) {
    return {
      icon: Store,
      bg: 'bg-emerald-50 dark:bg-emerald-950/50',
      text: 'text-emerald-700 dark:text-emerald-300',
    };
  }
  if (c.includes('investasi') || c.includes('tabungan')) {
    return {
      icon: TrendingUp,
      bg: 'bg-emerald-50 dark:bg-emerald-950/50',
      text: 'text-emerald-700 dark:text-emerald-300',
    };
  }
  if (txType === 'income') {
    return {
      icon: Banknote,
      bg: 'bg-emerald-50 dark:bg-emerald-950/50',
      text: 'text-emerald-700 dark:text-emerald-300',
    };
  }
  if (c.includes('pajak') || c.includes('admin')) {
    return {
      icon: Receipt,
      bg: 'bg-slate-100 dark:bg-slate-800',
      text: 'text-slate-700 dark:text-slate-300',
    };
  }
  return {
    icon: Tag,
    bg: 'bg-coral-soft/80 dark:bg-coral/20',
    text: 'text-coral-dark dark:text-coral',
  };
}

export function currentMonthInTz(timezone = 'Asia/Jakarta') {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone || 'Asia/Jakarta',
      year: 'numeric',
      month: '2-digit',
    }).formatToParts(new Date());
    const y = parts.find((p) => p.type === 'year')?.value;
    const m = parts.find((p) => p.type === 'month')?.value;
    if (y && m) return `${y}-${m}`;
  } catch {
    // fallback below
  }
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

export function todayInTz(timezone = 'Asia/Jakarta') {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone || 'Asia/Jakarta',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

export function shiftMonth(monthKey, delta) {
  const [y, m] = String(monthKey || '').split('-').map(Number);
  if (!y || !m) return currentMonthInTz();
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

export function formatMonthLabel(monthKey) {
  const [y, m] = String(monthKey || '').split('-').map(Number);
  if (!y || !m) return monthKey;
  return new Intl.DateTimeFormat('id-ID', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(y, m - 1, 1)));
}

export function formatGroupDateHeader(isoDate, timezone = 'Asia/Jakarta') {
  if (!isoDate || isoDate.length < 10) return isoDate || 'Tanpa Tanggal';
  const key = isoDate.slice(0, 10);
  const today = todayInTz(timezone);
  const [ty, tm, td] = today.split('-').map(Number);
  const yestObj = new Date(Date.UTC(ty, tm - 1, td - 1));
  const yesterday = `${yestObj.getUTCFullYear()}-${String(yestObj.getUTCMonth() + 1).padStart(2, '0')}-${String(yestObj.getUTCDate()).padStart(2, '0')}`;

  const [y, m, d] = key.split('-').map(Number);
  const dateObj = new Date(Date.UTC(y, m - 1, d));
  const shortFmt = new Intl.DateTimeFormat('id-ID', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  }).format(dateObj);

  if (key === today) return `Hari ini • ${shortFmt}`;
  if (key === yesterday) return `Kemarin • ${shortFmt}`;

  if (y !== ty) {
    return new Intl.DateTimeFormat('id-ID', {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      timeZone: 'UTC',
    }).format(dateObj);
  }
  return shortFmt;
}
