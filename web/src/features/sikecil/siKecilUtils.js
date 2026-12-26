export const CHECKLIST_CATEGORIES = [
  { id: 'all', label: 'Semua' },
  { id: 'tas_ibu', label: 'Tas Ibu' },
  { id: 'tas_bayi', label: 'Tas Bayi' },
  { id: 'dokumen', label: 'Dokumen RS' },
  { id: 'perlengkapan', label: 'Perlengkapan' },
];

export function computeHPLFromHPHT(hpht) {
  if (!hpht || hpht.length < 10) return '';
  const d = new Date(`${hpht.slice(0, 10)}T00:00:00`);
  if (Number.isNaN(d.getTime())) return '';
  d.setDate(d.getDate() + 280);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function computePregnancyStats(pregnancy) {
  if (!pregnancy) {
    return { hpl: '', weeks: null, days: 0, trimester: null, daysToHpl: null, progressPct: 0 };
  }
  const hpl = pregnancy.hpl || computeHPLFromHPHT(pregnancy.hpht);
  if (!hpl) {
    return { hpl: '', weeks: null, days: 0, trimester: null, daysToHpl: null, progressPct: 0 };
  }
  const hplDate = new Date(`${hpl.slice(0, 10)}T00:00:00`);
  if (Number.isNaN(hplDate.getTime())) {
    return { hpl, weeks: null, days: 0, trimester: null, daysToHpl: null, progressPct: 0 };
  }
  const now = new Date();
  now.setHours(0, 0, 0, 0);
  const msPerDay = 1000 * 60 * 60 * 24;
  const daysToHpl = Math.round((hplDate.getTime() - now.getTime()) / msPerDay);
  const elapsed = Math.max(0, 280 - daysToHpl);
  const weeks = Math.floor(elapsed / 7);
  const days = elapsed % 7;
  const trimester = weeks < 14 ? 1 : weeks < 28 ? 2 : 3;
  const progressPct = Math.min(100, Math.max(0, Math.round((elapsed / 280) * 100)));
  return { hpl, weeks, days, trimester, daysToHpl, progressPct };
}

export function computeChildAgeLabel(birthDate) {
  if (!birthDate || birthDate.length < 10) return 'Bayi/Balita';
  const dob = new Date(`${birthDate.slice(0, 10)}T00:00:00`);
  if (Number.isNaN(dob.getTime())) return 'Bayi/Balita';
  const now = new Date();
  now.setHours(0, 0, 0, 0);
  const totalDays = Math.floor((now.getTime() - dob.getTime()) / (1000 * 60 * 60 * 24));
  if (totalDays < 0) return 'Segera lahir';
  if (totalDays < 30) return `${totalDays} hari`;
  const months = Math.floor(totalDays / 30.4375);
  if (months < 24) return `${months} bln`;
  const years = Math.floor(months / 12);
  const remMonths = months % 12;
  return remMonths > 0 ? `${years} th ${remMonths} bln` : `${years} tahun`;
}

export function averageRating(ratings = {}) {
  const vals = Object.values(ratings || {}).filter((v) => typeof v === 'number' && v >= 1 && v <= 5);
  if (vals.length === 0) return 0;
  return vals.reduce((a, b) => a + b, 0) / vals.length;
}
