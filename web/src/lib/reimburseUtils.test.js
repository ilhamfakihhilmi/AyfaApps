import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getReimburseMeta,
  nextReimburseStatus,
  normalizeReimburseStatus,
  shouldShowReimburseRecap,
} from './reimburseUtils.js';

test('normalizeReimburseStatus maps valid states and clears unknown values', () => {
  assert.equal(normalizeReimburseStatus('pending'), 'pending');
  assert.equal(normalizeReimburseStatus('REIMBURSED'), 'reimbursed');
  assert.equal(normalizeReimburseStatus(''), '');
  assert.equal(normalizeReimburseStatus('invalid'), '');
  assert.equal(normalizeReimburseStatus(null), '');
});

test('nextReimburseStatus cycles normal -> pending -> reimbursed -> normal', () => {
  assert.equal(nextReimburseStatus(''), 'pending');
  assert.equal(nextReimburseStatus('pending'), 'reimbursed');
  assert.equal(nextReimburseStatus('reimbursed'), '');
});

test('getReimburseMeta returns clear swipe-right next labels and toast messages', () => {
  const normal = getReimburseMeta('');
  assert.equal(normal.nextStatus, 'pending');
  assert.equal(normal.nextLabel, 'Harus Diganti');

  const pending = getReimburseMeta('pending');
  assert.equal(pending.label, 'Harus Diganti');
  assert.equal(pending.nextStatus, 'reimbursed');
  assert.equal(pending.nextLabel, 'Sudah Diganti');

  const done = getReimburseMeta('reimbursed');
  assert.equal(done.label, 'Sudah Diganti');
  assert.equal(done.nextStatus, '');
  assert.equal(done.nextLabel, 'Batal Talangan');
});

test('shouldShowReimburseRecap hides card once all talangan are reimbursed', () => {
  assert.equal(shouldShowReimburseRecap({ pendingCount: 0, activeFilter: 'all' }), false);
  assert.equal(shouldShowReimburseRecap({ pendingCount: 2, activeFilter: 'all' }), true);
  assert.equal(shouldShowReimburseRecap({ pendingCount: 0, activeFilter: 'reimbursed' }), true);
  assert.equal(shouldShowReimburseRecap({ pendingCount: 0, activeFilter: 'pending' }), true);
});
