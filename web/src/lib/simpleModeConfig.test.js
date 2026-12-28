import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_SIMPLE_MODE_CONFIG,
  SIMPLE_MODE_PRESETS,
  isRouteAllowedInSimpleMode,
  loadSimpleModeConfig,
  normalizeSimpleModeConfig,
  resetSimpleModeConfig,
  saveSimpleModeConfig,
} from './simpleModeConfig.js';

function createMemoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  };
}

test('normalizeSimpleModeConfig enforces locked core items', () => {
  const cfg = normalizeSimpleModeConfig({
    nav: { beranda: false, keuangan: false, kalender: true },
    keuanganTabs: { transaksi: false, wallet: false, tagihan: true },
    berandaSections: { ibadah: true },
    extras: { headerSearch: true },
  });
  assert.equal(cfg.nav.beranda, true);
  assert.equal(cfg.nav.keuangan, true);
  assert.equal(cfg.nav.kalender, true);
  assert.equal(cfg.keuanganTabs.transaksi, true);
  assert.equal(cfg.keuanganTabs.wallet, false);
  assert.equal(cfg.keuanganTabs.tagihan, true);
  assert.equal(cfg.berandaSections.ibadah, true);
  assert.equal(cfg.extras.headerSearch, true);
});

test('load, save, and reset simpleModeConfig persist per user', () => {
  const storage = createMemoryStorage();
  const initial = loadSimpleModeConfig('u1', storage);
  assert.deepEqual(initial, DEFAULT_SIMPLE_MODE_CONFIG);

  const custom = saveSimpleModeConfig(
    'u1',
    { nav: { kalender: true }, berandaSections: { siKecil: true } },
    storage
  );
  assert.equal(custom.nav.kalender, true);
  assert.equal(loadSimpleModeConfig('u1', storage).nav.kalender, true);
  assert.equal(loadSimpleModeConfig('u2', storage).nav.kalender, false);

  const reset = resetSimpleModeConfig('u1', storage);
  assert.deepEqual(reset, DEFAULT_SIMPLE_MODE_CONFIG);
  assert.equal(loadSimpleModeConfig('u1', storage).nav.kalender, false);
});

test('isRouteAllowedInSimpleMode reflects user choices', () => {
  assert.equal(isRouteAllowedInSimpleMode('/', DEFAULT_SIMPLE_MODE_CONFIG), true);
  assert.equal(isRouteAllowedInSimpleMode('/keuangan', DEFAULT_SIMPLE_MODE_CONFIG), true);
  assert.equal(isRouteAllowedInSimpleMode('/praktis', DEFAULT_SIMPLE_MODE_CONFIG), true);
  assert.equal(isRouteAllowedInSimpleMode('/kalender', DEFAULT_SIMPLE_MODE_CONFIG), false);
  assert.equal(isRouteAllowedInSimpleMode('/ibadah', DEFAULT_SIMPLE_MODE_CONFIG), false);
  assert.equal(isRouteAllowedInSimpleMode('/si-kecil', DEFAULT_SIMPLE_MODE_CONFIG), false);

  const custom = normalizeSimpleModeConfig({
    nav: { kalender: true, berdua: true },
    berandaSections: { ibadah: true, goals: true },
    extras: { headerNotifBell: true },
  });
  assert.equal(isRouteAllowedInSimpleMode('/kalender', custom), true);
  assert.equal(isRouteAllowedInSimpleMode('/berdua', custom), true);
  assert.equal(isRouteAllowedInSimpleMode('/ibadah', custom), true);
  assert.equal(isRouteAllowedInSimpleMode('/si-kecil', custom), true);
  assert.equal(isRouteAllowedInSimpleMode('/goal', custom), true);
  assert.equal(isRouteAllowedInSimpleMode('/maintenance', custom), false);
});

test('all presets normalize cleanly with core items preserved', () => {
  for (const preset of SIMPLE_MODE_PRESETS) {
    const n = normalizeSimpleModeConfig(preset.config);
    assert.equal(n.nav.beranda, true);
    assert.equal(n.nav.keuangan, true);
    assert.equal(n.keuanganTabs.transaksi, true);
  }
});
