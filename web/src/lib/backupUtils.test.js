import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatBackupTimestamp,
  formatBytes,
  isRestoreConfirmValid,
  summarizeTableCounts,
} from './backupUtils.js';

test('formatBytes formats byte sizes cleanly in Indonesian locale', () => {
  assert.equal(formatBytes(0), '0 B');
  assert.equal(formatBytes(512), '512 B');
  assert.equal(formatBytes(2048), '2,0 KB');
  assert.equal(formatBytes(1572864), '1,50 MB');
});

test('formatBackupTimestamp formats valid ISO strings in WIB and handles invalid input', () => {
  assert.equal(formatBackupTimestamp(''), '-');
  assert.equal(formatBackupTimestamp('bukan-tanggal'), '-');
  const formatted = formatBackupTimestamp('2026-12-28T19:00:00Z');
  assert.match(formatted, /WIB$/);
  assert.match(formatted, /2026/);
});

test('isRestoreConfirmValid requires exact PULIHKAN keyword (case-insensitive)', () => {
  assert.equal(isRestoreConfirmValid(''), false);
  assert.equal(isRestoreConfirmValid('HAPUS'), false);
  assert.equal(isRestoreConfirmValid('pulihkan'), true);
  assert.equal(isRestoreConfirmValid('  PULIHKAN  '), true);
});

test('summarizeTableCounts maps labels, drops zeros, and sorts descending', () => {
  const result = summarizeTableCounts({
    users: 2,
    transactions: 45,
    invite_codes: 0,
    wallets: 4,
    child_docs: 12,
  });
  assert.equal(result.length, 4);
  assert.deepEqual(result[0], { key: 'transactions', label: 'Transaksi', count: 45 });
  assert.deepEqual(result[1], { key: 'child_docs', label: 'Si Kecil', count: 12 });
  assert.deepEqual(result[2], { key: 'wallets', label: 'Wallet', count: 4 });
  assert.deepEqual(result[3], { key: 'users', label: 'Akun', count: 2 });
});
