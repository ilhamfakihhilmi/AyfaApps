const UNLOCK_KEY = 'ayfa_adzan_audio_unlocked';

export const ADZAN_AUDIO_REGULAR = '/audio/adzan-short.wav';
export const ADZAN_AUDIO_SUBUH = '/audio/adzan-subuh.wav';

let sharedAudio = null;
let globalUnlockAttached = false;
let endedHandler = null;
let errorHandler = null;
let state = {
  unlocked: (() => {
    try {
      return localStorage.getItem(UNLOCK_KEY) === 'true';
    } catch {
      return false;
    }
  })(),
  playing: false,
  isSubuh: false,
  label: '',
  blocked: false,
  blockedReason: '',
  pendingPrayer: null,
};

function ensureSharedAudio() {
  if (!sharedAudio && typeof Audio !== 'undefined') {
    sharedAudio = new Audio(ADZAN_AUDIO_REGULAR);
    sharedAudio.preload = 'auto';
  }
  return sharedAudio;
}

const listeners = new Set();

function emit() {
  const snap = { ...state };
  for (const fn of listeners) {
    try {
      fn(snap);
    } catch {
      // ignore listener errors
    }
  }
}

export function subscribeAdzanAudio(listener) {
  listeners.add(listener);
  listener({ ...state });
  return () => listeners.delete(listener);
}

export function getAdzanAudioState() {
  return { ...state };
}

export function isAdzanAudioUnlocked() {
  return Boolean(state.unlocked);
}

export function stopAdzan() {
  if (sharedAudio) {
    try {
      sharedAudio.pause();
      sharedAudio.currentTime = 0;
    } catch {
      // ignore
    }
  }
  state = {
    ...state,
    playing: false,
    blocked: false,
    blockedReason: '',
    pendingPrayer: null,
    label: '',
  };
  emit();
}

export async function unlockAdzanAudio() {
  try {
    const a = ensureSharedAudio();
    if (!a) return { ok: false, reason: 'Audio tidak tersedia.' };
    if (!a.src || !a.src.includes('adzan-')) {
      a.src = ADZAN_AUDIO_REGULAR;
    }
    a.muted = true;
    a.volume = 0.01;
    await a.play();
    a.pause();
    a.currentTime = 0;
    a.muted = false;
    state = { ...state, unlocked: true, blocked: false, blockedReason: '' };
    try {
      localStorage.setItem(UNLOCK_KEY, 'true');
    } catch {
      // ignore
    }
    emit();
    return { ok: true };
  } catch (err) {
    state = {
      ...state,
      blocked: true,
      blockedReason: 'Browser menahan pemutaran audio otomatis. Ketuk tombol putar sekali untuk mengizinkan.',
    };
    emit();
    return { ok: false, reason: err?.message || 'Audio diblokir browser.' };
  }
}

export function attachGlobalAudioUnlockOnce() {
  if (globalUnlockAttached || typeof window === 'undefined') return;
  globalUnlockAttached = true;

  const unlockHandler = () => {
    const a = ensureSharedAudio();
    if (!a || state.playing) return;
    const prevMuted = a.muted;
    const prevVol = a.volume;
    a.muted = true;
    a.volume = 0.01;
    const p = a.play();
    if (p && typeof p.then === 'function') {
      p.then(() => {
        if (!state.playing) {
          a.pause();
          a.currentTime = 0;
        }
        a.muted = prevMuted;
        a.volume = prevVol;
        if (!state.unlocked) {
          state = { ...state, unlocked: true };
          try {
            localStorage.setItem(UNLOCK_KEY, 'true');
          } catch {
            // ignore
          }
          emit();
        }
      }).catch(() => {
        a.muted = prevMuted;
        a.volume = prevVol;
      });
    }
    window.removeEventListener('pointerdown', unlockHandler, true);
    window.removeEventListener('keydown', unlockHandler, true);
  };

  window.addEventListener('pointerdown', unlockHandler, { capture: true, passive: true });
  window.addEventListener('keydown', unlockHandler, { capture: true, passive: true });
}

export async function playAdzan({ isSubuh = false, prayerLabel = '' } = {}) {
  const audio = ensureSharedAudio();
  if (!audio) return { ok: false, blocked: true };

  if (endedHandler) {
    audio.removeEventListener('ended', endedHandler);
    endedHandler = null;
  }
  if (errorHandler) {
    audio.removeEventListener('error', errorHandler);
    errorHandler = null;
  }

  try {
    audio.pause();
    audio.currentTime = 0;
  } catch {
    // ignore
  }

  const src = isSubuh ? ADZAN_AUDIO_SUBUH : ADZAN_AUDIO_REGULAR;
  if (!String(audio.src || '').endsWith(src)) {
    audio.src = src;
  }
  audio.muted = false;
  audio.volume = isSubuh ? 0.85 : 0.95;

  const label = prayerLabel || (isSubuh ? 'Adzan Subuh' : 'Adzan Singkat');

  endedHandler = () => {
    state = { ...state, playing: false, label: '', pendingPrayer: null };
    emit();
  };
  errorHandler = () => {
    state = {
      ...state,
      playing: false,
      blocked: true,
      blockedReason: 'Gagal memuat file audio adzan.',
      pendingPrayer: { isSubuh, prayerLabel: label },
    };
    emit();
  };
  audio.addEventListener('ended', endedHandler, { once: true });
  audio.addEventListener('error', errorHandler, { once: true });

  try {
    await audio.play();
    state = {
      ...state,
      unlocked: true,
      playing: true,
      isSubuh,
      label,
      blocked: false,
      blockedReason: '',
      pendingPrayer: null,
    };
    try {
      localStorage.setItem(UNLOCK_KEY, 'true');
    } catch {
      // ignore
    }
    emit();
    return { ok: true };
  } catch {
    state = {
      ...state,
      playing: false,
      blocked: true,
      isSubuh,
      label,
      blockedReason: `Browser memblokir suara adzan otomatis untuk ${label}. Ketuk Putar untuk mendengarkan.`,
      pendingPrayer: { isSubuh, prayerLabel: label },
    };
    emit();
    return { ok: false, blocked: true };
  }
}
