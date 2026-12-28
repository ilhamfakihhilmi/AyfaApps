import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_BERANDA_PREFS,
  getSectionItemCounts,
  normalizeBerandaPrefs,
  shouldShowBerandaSection,
} from './berandaLayout.js';

test('auto-hides empty sections by default while showing populated goals and core cards', () => {
  const dash = {
    monthlySummary: { totalIncome: 0, totalExpense: 0 },
    upcomingBills: [],
    goals: [{ id: 'g1', name: 'Beli Rumah' }],
    upcomingEvents: [],
    recentActivities: [],
  };
  const counts = getSectionItemCounts(dash);

  assert.equal(shouldShowBerandaSection('shortcuts', DEFAULT_BERANDA_PREFS, counts, false), true);
  assert.equal(shouldShowBerandaSection('siKecil', DEFAULT_BERANDA_PREFS, counts, false), true);
  assert.equal(shouldShowBerandaSection('ibadah', DEFAULT_BERANDA_PREFS, counts, false), true);
  assert.equal(shouldShowBerandaSection('goals', DEFAULT_BERANDA_PREFS, counts, false), true);

  assert.equal(shouldShowBerandaSection('monthlySummary', DEFAULT_BERANDA_PREFS, counts, false), false);
  assert.equal(shouldShowBerandaSection('upcomingBills', DEFAULT_BERANDA_PREFS, counts, false), false);
  assert.equal(shouldShowBerandaSection('upcomingEvents', DEFAULT_BERANDA_PREFS, counts, false), false);
  assert.equal(shouldShowBerandaSection('recentActivities', DEFAULT_BERANDA_PREFS, counts, false), false);
});

test('manual hide overrides populated section', () => {
  const counts = { goals: 3, upcomingBills: 1 };
  const prefs = normalizeBerandaPrefs({
    hideEmpty: true,
    visible: { goals: false },
  });
  assert.equal(shouldShowBerandaSection('goals', prefs, counts, false), false);
  assert.equal(shouldShowBerandaSection('upcomingBills', prefs, counts, false), true);
});

test('disabling hideEmpty reveals empty enabled sections', () => {
  const counts = { upcomingBills: 0, upcomingEvents: 0 };
  const prefs = normalizeBerandaPrefs({ hideEmpty: false });
  assert.equal(shouldShowBerandaSection('upcomingBills', prefs, counts, false), true);
  assert.equal(shouldShowBerandaSection('upcomingEvents', prefs, counts, false), true);
});

test('simpleMode shows only monthlySummary and recentActivities even when hideEmpty is false', () => {
  const counts = {
    monthlySummary: 1,
    upcomingBills: 2,
    goals: 2,
    upcomingEvents: 2,
    recentActivities: 5,
  };
  const prefs = normalizeBerandaPrefs({ hideEmpty: false });
  assert.equal(shouldShowBerandaSection('monthlySummary', prefs, counts, true), true);
  assert.equal(shouldShowBerandaSection('recentActivities', prefs, counts, true), true);

  assert.equal(shouldShowBerandaSection('shortcuts', prefs, counts, true), false);
  assert.equal(shouldShowBerandaSection('siKecil', prefs, counts, true), false);
  assert.equal(shouldShowBerandaSection('ibadah', prefs, counts, true), false);
  assert.equal(shouldShowBerandaSection('upcomingBills', prefs, counts, true), false);
  assert.equal(shouldShowBerandaSection('goals', prefs, counts, true), false);
  assert.equal(shouldShowBerandaSection('upcomingEvents', prefs, counts, true), false);
});

test('custom simpleConfig enables selected sections in simpleMode even if hidden in full mode', () => {
  const counts = { monthlySummary: 1, recentActivities: 2, goals: 1 };
  const prefs = normalizeBerandaPrefs({
    hideEmpty: true,
    visible: { ibadah: false, siKecil: false },
  });
  const simpleConfig = {
    berandaSections: {
      monthlySummary: true,
      recentActivities: false,
      ibadah: true,
      siKecil: true,
      goals: true,
    },
  };
  assert.equal(shouldShowBerandaSection('monthlySummary', prefs, counts, true, simpleConfig), true);
  assert.equal(shouldShowBerandaSection('recentActivities', prefs, counts, true, simpleConfig), false);
  assert.equal(shouldShowBerandaSection('ibadah', prefs, counts, true, simpleConfig), true);
  assert.equal(shouldShowBerandaSection('siKecil', prefs, counts, true, simpleConfig), true);
  assert.equal(shouldShowBerandaSection('goals', prefs, counts, true, simpleConfig), true);
  assert.equal(shouldShowBerandaSection('upcomingEvents', prefs, counts, true, simpleConfig), false);
});
