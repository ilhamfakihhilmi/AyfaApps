import { normalizeSimpleModeConfig } from './simpleModeConfig.js';

export const BERANDA_SECTION_CATALOG = [
  { id: 'shortcuts', label: 'Pintasan Cepat', desc: 'Goal, Chat AI, Scan Struk & Praktis', autoHideIfEmpty: false },
  { id: 'siKecil', label: 'Kartu Si Kecil', desc: 'Ringkasan kehamilan & tumbuh kembang anak', autoHideIfEmpty: false },
  { id: 'ibadah', label: 'Kartu Ibadah', desc: 'Waktu sholat berikutnya & hitung mundur', autoHideIfEmpty: false },
  { id: 'monthlySummary', label: 'Ringkasan Bulan Ini', desc: 'Pemasukan, pengeluaran & arus kas bersih', autoHideIfEmpty: true },
  { id: 'upcomingBills', label: 'Tagihan Jatuh Tempo', desc: 'Tagihan belum dibayar bulan ini', autoHideIfEmpty: true },
  { id: 'goals', label: 'Progres Goal', desc: 'Target tabungan bersama keluarga', autoHideIfEmpty: true },
  { id: 'upcomingEvents', label: 'Agenda Terdekat', desc: 'Jadwal kalender keluarga mendatang', autoHideIfEmpty: true },
  { id: 'recentActivities', label: 'Aktivitas Pasangan', desc: 'Catatan transaksi terbaru keluarga', autoHideIfEmpty: true },
];

export const DEFAULT_BERANDA_PREFS = {
  hideEmpty: true,
  visible: {
    shortcuts: true,
    siKecil: true,
    ibadah: true,
    monthlySummary: true,
    upcomingBills: true,
    goals: true,
    upcomingEvents: true,
    recentActivities: true,
  },
};

function storageKey(uid) {
  return `ayfa_beranda_prefs_v1_${uid || 'anon'}`;
}

export function normalizeBerandaPrefs(raw) {
  const base = {
    hideEmpty: DEFAULT_BERANDA_PREFS.hideEmpty,
    visible: { ...DEFAULT_BERANDA_PREFS.visible },
  };
  if (!raw || typeof raw !== 'object') return base;
  if (typeof raw.hideEmpty === 'boolean') base.hideEmpty = raw.hideEmpty;
  if (raw.visible && typeof raw.visible === 'object') {
    for (const item of BERANDA_SECTION_CATALOG) {
      if (typeof raw.visible[item.id] === 'boolean') {
        base.visible[item.id] = raw.visible[item.id];
      }
    }
  }
  return base;
}

export function loadBerandaPrefs(uid) {
  try {
    if (typeof localStorage === 'undefined') return normalizeBerandaPrefs(null);
    const raw = localStorage.getItem(storageKey(uid));
    if (!raw) return normalizeBerandaPrefs(null);
    return normalizeBerandaPrefs(JSON.parse(raw));
  } catch {
    return normalizeBerandaPrefs(null);
  }
}

export function saveBerandaPrefs(uid, prefs) {
  const norm = normalizeBerandaPrefs(prefs);
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(storageKey(uid), JSON.stringify(norm));
    }
  } catch {
    // ignore storage errors
  }
  return norm;
}

export function getSectionItemCounts(dash) {
  const income = Number(dash?.monthlySummary?.totalIncome || 0);
  const expense = Number(dash?.monthlySummary?.totalExpense || 0);
  return {
    monthlySummary: income !== 0 || expense !== 0 ? 1 : 0,
    upcomingBills: Array.isArray(dash?.upcomingBills) ? dash.upcomingBills.length : 0,
    goals: Array.isArray(dash?.goals) ? dash.goals.length : 0,
    upcomingEvents: Array.isArray(dash?.upcomingEvents) ? dash.upcomingEvents.length : 0,
    recentActivities: Array.isArray(dash?.recentActivities) ? dash.recentActivities.length : 0,
  };
}

export const SIMPLE_MODE_SECTIONS = new Set(['monthlySummary', 'recentActivities']);

export function shouldShowBerandaSection(sectionId, prefs, counts, simpleMode = false, simpleConfig = null) {
  const norm = normalizeBerandaPrefs(prefs);
  const meta = BERANDA_SECTION_CATALOG.find((s) => s.id === sectionId);
  if (simpleMode) {
    const sCfg = normalizeSimpleModeConfig(simpleConfig);
    if (!sCfg.berandaSections[sectionId]) return false;
    if (meta?.autoHideIfEmpty && norm.hideEmpty && Number(counts?.[sectionId] || 0) === 0) {
      return false;
    }
    return true;
  }
  if (!norm.visible[sectionId]) return false;
  if (meta?.autoHideIfEmpty && norm.hideEmpty && Number(counts?.[sectionId] || 0) === 0) {
    return false;
  }
  return true;
}
