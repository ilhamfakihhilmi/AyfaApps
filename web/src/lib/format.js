const rupiahFormatter = new Intl.NumberFormat('id-ID', {
  style: 'currency',
  currency: 'IDR',
  maximumFractionDigits: 0,
});

export function formatRupiah(amount) {
  const n = Math.trunc(Number(amount) || 0);
  return rupiahFormatter.format(n);
}

export function formatCurrency(amount, currency = 'IDR') {
  const n = Math.trunc(Number(amount) || 0);
  if (currency === 'IDR' || !currency) {
    return rupiahFormatter.format(n);
  }
  // Foreign currencies are stored in minor units (cents)
  const major = Math.trunc(n / 100);
  const cents = String(Math.abs(n % 100)).padStart(2, '0');
  const symbols = { USD: '$', SGD: 'S$', MYR: 'RM ', EUR: '€' };
  const prefix = symbols[currency] || `${currency} `;
  return `${n < 0 ? '-' : ''}${prefix}${Math.abs(major).toLocaleString('id-ID')},${cents}`;
}

export function formatDate(dateStr, options) {
  if (!dateStr) return '-';
  const d = new Date(dateStr.length === 10 ? `${dateStr}T00:00:00` : dateStr);
  if (Number.isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString('id-ID', options || { day: 'numeric', month: 'short', year: 'numeric' });
}

export function formatMonthLabel(monthKey) {
  if (!monthKey || monthKey.length < 7) return monthKey;
  const [y, m] = monthKey.split('-');
  const d = new Date(Number(y), Number(m) - 1, 1);
  return d.toLocaleDateString('id-ID', { month: 'long', year: 'numeric' });
}

export function currentMonthKey() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

export function todayKey() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

export function currentTimeKey(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(d.getTime())) return '00:00';
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function formatTxTime(tx) {
  const raw = String(tx?.time || '').trim();
  if (/^\d{2}:\d{2}$/.test(raw)) return raw;
  if (tx?.createdAt) {
    const d = new Date(tx.createdAt);
    if (!Number.isNaN(d.getTime())) return currentTimeKey(d);
  }
  return '';
}

export function daysUntil(dateStr) {
  if (!dateStr) return null;
  const target = new Date(dateStr.length === 10 ? `${dateStr}T00:00:00` : dateStr);
  if (Number.isNaN(target.getTime())) return null;
  const now = new Date();
  now.setHours(0, 0, 0, 0);
  target.setHours(0, 0, 0, 0);
  return Math.round((target.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
}

export function parseIntStrict(raw) {
  const digits = String(raw || '').replace(/[^\d]/g, '');
  if (!digits) return 0;
  return parseInt(digits, 10);
}
