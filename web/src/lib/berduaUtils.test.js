import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeSplitPreview,
  getDailyReflectionPrompt,
  loadDiscussedCardIds,
  pickNextRandomCardIndex,
  privateSessionStorageKey,
  toggleDiscussedCard,
} from './berduaUtils.js';

function createMemoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  };
}

test('pickNextRandomCardIndex never repeats current index when length > 1', () => {
  assert.equal(pickNextRandomCardIndex(0, 0), 0);
  assert.equal(pickNextRandomCardIndex(1, 0), 0);
  for (let i = 0; i < 10; i++) {
    const next = pickNextRandomCardIndex(10, i, () => 0);
    assert.notEqual(next, i);
    const nextEnd = pickNextRandomCardIndex(10, i, () => 0.999);
    assert.notEqual(nextEnd, i);
  }
});

test('computeSplitPreview keeps exact integer sum including 0% and 100%', () => {
  assert.deepEqual(computeSplitPreview(100001, 50), {
    husbandPct: 50,
    wifePct: 50,
    husbandShare: 50000,
    wifeShare: 50001,
  });
  assert.deepEqual(computeSplitPreview(250000, 0), {
    husbandPct: 0,
    wifePct: 100,
    husbandShare: 0,
    wifeShare: 250000,
  });
  assert.deepEqual(computeSplitPreview(250000, 100), {
    husbandPct: 100,
    wifePct: 0,
    husbandShare: 250000,
    wifeShare: 0,
  });
});

test('discussed cards and private session key are scoped per family/user', () => {
  const storage = createMemoryStorage();
  assert.deepEqual(loadDiscussedCardIds('fam-1', storage), []);
  assert.deepEqual(toggleDiscussedCard('fam-1', 'cc-1', storage), ['cc-1']);
  assert.deepEqual(toggleDiscussedCard('fam-1', 'cc-2', storage), ['cc-1', 'cc-2']);
  assert.deepEqual(loadDiscussedCardIds('fam-2', storage), []);
  assert.deepEqual(toggleDiscussedCard('fam-1', 'cc-1', storage), ['cc-2']);

  assert.notEqual(privateSessionStorageKey('u1'), privateSessionStorageKey('u2'));
  assert.equal(privateSessionStorageKey(''), 'ayfa_private_session_anon');
});

test('getDailyReflectionPrompt returns deterministic non-empty Indonesian prompt', () => {
  const p1 = getDailyReflectionPrompt(new Date('2026-12-28T00:00:00Z'));
  const p2 = getDailyReflectionPrompt(new Date('2026-12-28T12:00:00Z'));
  assert.equal(typeof p1, 'string');
  assert.ok(p1.length > 10);
  assert.equal(p1, p2);
});
