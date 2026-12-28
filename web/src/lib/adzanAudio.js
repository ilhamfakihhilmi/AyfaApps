const UNLOCK_KEY = 'ayfa_adzan_audio_unlocked';

export const ADZAN_AUDIO_REGULAR = '/audio/adzan-short.wav';
export const ADZAN_AUDIO_SUBUH = '/audio/adzan-subuh.wav';

let currentAudio = null;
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
  if (currentAudio) {
    try {
      currentAudio.pause();
      currentAudio.currentTime = 0;
    } catch {
      // ignore
    }
    currentAudio = null;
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
    const a = new Audio(ADZAN_AUDIO_REGULAR);
    a.muted = true;
    a.volume = 0.01;
    await a.play();
    a.pause();
    a.currentTime = 0;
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

export async function playAdzan({ isSubuh = false, prayerLabel = '' } = {}) {
  stopAdzan();
  const src = isSubuh ? ADZAN_AUDIO_SUBUH : ADZAN_AUDIO_REGULAR;
  const audio = new Audio(src);
  audio.volume = isSubuh ? 0.85 : 0.95;
  currentAudio = audio;

  const label = prayerLabel || (isSubuh ? 'Adzan Subuh' : 'Adzan Singkat');

  audio.addEventListener('ended', () => {
    if (currentAudio === audio) {
      currentAudio = null;
      state = { ...state, playing: false, label: '', pendingPrayer: null };
      emit();
    }
  });
  audio.addEventListener('error', () => {
    if (currentAudio === audio) {
      currentAudio = null;
      state = {
        ...state,
        playing: false,
        blocked: true,
        blockedReason: 'Gagal memuat file audio adzan.',
        pendingPrayer: { isSubuh, prayerLabel: label },
      };
      emit();
    }
  });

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
    currentAudio = null;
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
