export const TABLE_LABELS = {
  users: 'Akun',
  families: 'Keluarga',
  family_members: 'Anggota',
  invite_codes: 'Undangan',
  wallets: 'Wallet',
  transactions: 'Transaksi',
  family_docs: 'Data Keluarga',
  child_docs: 'Si Kecil',
  user_private_items: 'Ruang Pribadi',
  user_notification_prefs: 'Pref. Notifikasi',
  user_device_tokens: 'Perangkat Push',
  user_notifications: 'Notifikasi',
};

export function formatBytes(bytes) {
  const n = Number(bytes) || 0;
  if (n <= 0) return '0 B';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1).replace('.', ',')} KB`;
  return `${(n / (1024 * 1024)).toFixed(2).replace('.', ',')} MB`;
}

export function formatBackupTimestamp(iso) {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '-';
  return d.toLocaleString('id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Jakarta',
  }) + ' WIB';
}

export function isRestoreConfirmValid(text) {
  return String(text || '').trim().toUpperCase() === 'PULIHKAN';
}

export function summarizeTableCounts(tableCounts) {
  if (!tableCounts || typeof tableCounts !== 'object') return [];
  return Object.entries(tableCounts)
    .filter(([, count]) => Number(count) > 0)
    .map(([key, count]) => ({
      key,
      label: TABLE_LABELS[key] || key,
      count: Number(count),
    }))
    .sort((a, b) => b.count - a.count);
}
