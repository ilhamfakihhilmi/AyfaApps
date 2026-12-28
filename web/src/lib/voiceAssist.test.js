import test from 'node:test';
import assert from 'node:assert/strict';
import {
  detectVoicePlatform,
  getVoicePermissionGuide,
  hasAckedMicPrePrompt,
  markMicPrePromptAcked,
  markPreferAudioRecorder,
  pickAudioRecorderMimeType,
  prefersAudioRecorder,
  shouldFallbackToAudioRecorder,
} from './voiceAssist.js';

function createMemoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  };
}

test('storage helpers persist pre-prompt and audio recorder preference', () => {
  const storage = createMemoryStorage();
  assert.equal(hasAckedMicPrePrompt(storage), false);
  markMicPrePromptAcked(storage);
  assert.equal(hasAckedMicPrePrompt(storage), true);

  assert.equal(prefersAudioRecorder(storage), false);
  markPreferAudioRecorder(true, storage);
  assert.equal(prefersAudioRecorder(storage), true);
  markPreferAudioRecorder(false, storage);
  assert.equal(prefersAudioRecorder(storage), false);
});

test('detectVoicePlatform identifies ios-pwa, ios-safari, android, and desktop', () => {
  const iphoneUA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15';
  assert.equal(detectVoicePlatform({ userAgent: iphoneUA, standalone: true }, {}), 'ios-pwa');
  assert.equal(
    detectVoicePlatform({ userAgent: iphoneUA, standalone: false }, { matchMedia: () => ({ matches: true }) }),
    'ios-pwa'
  );
  assert.equal(
    detectVoicePlatform({ userAgent: iphoneUA, standalone: false }, { matchMedia: () => ({ matches: false }) }),
    'ios-safari'
  );
  assert.equal(
    detectVoicePlatform({ userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8)' }, {}),
    'android'
  );
  assert.equal(
    detectVoicePlatform({ userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' }, {}),
    'desktop'
  );
});

test('getVoicePermissionGuide returns tailored steps per platform and reason', () => {
  const iosPwa = getVoicePermissionGuide('ios-pwa', 'service-not-allowed');
  assert.ok(iosPwa.steps.some((s) => s.includes('Dikte')));
  assert.equal(iosPwa.canRetryOsPrompt, true);

  const iosSafari = getVoicePermissionGuide('ios-safari', 'mic-denied');
  assert.ok(iosSafari.steps.some((s) => s.includes('aA')));

  const android = getVoicePermissionGuide('android', 'mic-denied');
  assert.ok(android.steps.some((s) => s.toLowerCase().includes('mikrofon')));

  const desktop = getVoicePermissionGuide('desktop', 'mic-denied');
  assert.ok(desktop.steps.length >= 2);
});

test('shouldFallbackToAudioRecorder and pickAudioRecorderMimeType', () => {
  assert.equal(shouldFallbackToAudioRecorder('service-not-allowed'), true);
  assert.equal(shouldFallbackToAudioRecorder('unsupported'), true);
  assert.equal(shouldFallbackToAudioRecorder('network'), true);
  assert.equal(shouldFallbackToAudioRecorder('not-allowed'), false);
  assert.equal(shouldFallbackToAudioRecorder('no-speech'), false);

  const mime = pickAudioRecorderMimeType({
    isTypeSupported: (t) => t === 'audio/webm;codecs=opus',
  });
  assert.equal(mime, 'audio/webm;codecs=opus');
});
