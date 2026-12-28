import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_AI_GREETING,
  MAX_SAVED_MESSAGES,
  clearChatMessages,
  getFollowUpSuggestions,
  loadChatMessages,
  saveChatMessages,
} from './chatStorage.js';

function installMemoryLocalStorage() {
  const store = new Map();
  globalThis.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
  };
}

test('save/load/clear chat messages respect MAX_SAVED_MESSAGES cap', () => {
  installMemoryLocalStorage();
  const initial = loadChatMessages('fam1', 'u1');
  assert.deepEqual(initial, [DEFAULT_AI_GREETING]);

  const many = Array.from({ length: 55 }, (_, i) => ({
    role: i % 2 === 0 ? 'user' : 'assistant',
    text: `Pesan ${i}`,
  }));
  saveChatMessages('fam1', 'u1', many);
  const loaded = loadChatMessages('fam1', 'u1');
  assert.equal(loaded.length, MAX_SAVED_MESSAGES);
  assert.equal(loaded[loaded.length - 1].text, 'Pesan 54');

  const cleared = clearChatMessages('fam1', 'u1');
  assert.deepEqual(cleared, [DEFAULT_AI_GREETING]);
  assert.deepEqual(loadChatMessages('fam1', 'u1'), [DEFAULT_AI_GREETING]);
});

test('getFollowUpSuggestions adapts contextually', () => {
  const fresh = getFollowUpSuggestions([DEFAULT_AI_GREETING]);
  assert.equal(fresh.length, 3);
  assert.ok(fresh.some((s) => s.toLowerCase().includes('uang bebas')));

  const draft = getFollowUpSuggestions([
    DEFAULT_AI_GREETING,
    { role: 'user', text: 'beli kopi 45rb' },
    { role: 'assistant', text: 'Saya menyiapkan draf expense sebesar Rp 45.000. Tekan Konfirmasi & Simpan.' },
  ]);
  assert.equal(draft.length, 3);
  assert.ok(draft.some((s) => s.toLowerCase().includes('pengeluaran')));

  const consult = getFollowUpSuggestions([
    DEFAULT_AI_GREETING,
    { role: 'user', text: 'pos mana yang boros?' },
    { role: 'assistant', text: 'Pos terbesar adalah Makanan sebesar Rp 1.600.000.' },
  ]);
  assert.equal(consult.length, 3);
  assert.ok(consult.some((s) => s.toLowerCase().includes('anggaran')));
});
