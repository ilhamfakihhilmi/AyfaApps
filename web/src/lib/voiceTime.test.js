import test from 'node:test';
import assert from 'node:assert/strict';
import { parseVoiceAutoLocal, parseVoiceTime } from './voiceTx.js';

test('parseVoiceTime parses Indonesian spoken and receipt timestamps', () => {
  assert.equal(parseVoiceTime('makan malam Rp20.000 jam 08.30 malam'), '20:30');
  assert.equal(parseVoiceTime('sarapan 15rb pukul 7 pagi'), '07:00');
  assert.equal(parseVoiceTime('kopi 25rb jam 2 siang'), '14:00');
  assert.equal(parseVoiceTime('jajan 10rb jam 5 sore'), '17:00');
  assert.equal(parseVoiceTime('beli mie jam setengah 9 malam'), '20:30');
  assert.equal(parseVoiceTime('kopi begadang jam 12 malam'), '00:00');
  assert.equal(parseVoiceTime('27 Des 2026 • 20:34'), '20:34');
  assert.equal(parseVoiceTime('beli sayur 25rb'), '');
});

test('parseVoiceAutoLocal keeps spoken transaction with time as transaction', () => {
  const res = parseVoiceAutoLocal('makan malam Rp20.000 jam 08.30 malam', [
    { id: 'w-kas', name: 'Kas Keluarga' },
  ]);
  assert.equal(res.intent, 'transaction');
  assert.equal(res.group, 'transaction');
  assert.equal(res.transaction.amount, 20000);
  assert.equal(res.transaction.time, '20:30');
});
