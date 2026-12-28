export const MIC_PREPROMPT_KEY = 'ayfa:mic-preprompt-ack:v1';
export const PREFER_AUDIO_RECORDER_KEY = 'ayfa:prefer-audio-recorder:v1';

function safeStorage(storage) {
  if (storage) return storage;
  if (typeof window !== 'undefined' && window.localStorage) return window.localStorage;
  return null;
}

export function hasAckedMicPrePrompt(storage) {
  try {
    return safeStorage(storage)?.getItem(MIC_PREPROMPT_KEY) === '1';
  } catch {
    return false;
  }
}

export function markMicPrePromptAcked(storage) {
  try {
    safeStorage(storage)?.setItem(MIC_PREPROMPT_KEY, '1');
  } catch {
    // ignore quota / private browsing errors
  }
}

export function prefersAudioRecorder(storage) {
  try {
    return safeStorage(storage)?.getItem(PREFER_AUDIO_RECORDER_KEY) === '1';
  } catch {
    return false;
  }
}

export function markPreferAudioRecorder(enabled, storage) {
  try {
    const s = safeStorage(storage);
    if (!s) return;
    if (enabled) s.setItem(PREFER_AUDIO_RECORDER_KEY, '1');
    else s.removeItem(PREFER_AUDIO_RECORDER_KEY);
  } catch {
    // ignore
  }
}

export function detectVoicePlatform(nav, win) {
  const n = nav ?? (typeof navigator !== 'undefined' ? navigator : {});
  const w = win ?? (typeof window !== 'undefined' ? window : {});
  const ua = String(n.userAgent || '');
  const isIOS =
    /iPad|iPhone|iPod/i.test(ua) ||
    (String(n.platform || '') === 'MacIntel' && Number(n.maxTouchPoints || 0) > 1);

  if (isIOS) {
    const standalone =
      Boolean(n.standalone) ||
      Boolean(w.matchMedia && w.matchMedia('(display-mode: standalone)').matches);
    return standalone ? 'ios-pwa' : 'ios-safari';
  }
  if (/Android/i.test(ua)) return 'android';
  return 'desktop';
}

export function isMediaRecorderSupported() {
  return (
    typeof window !== 'undefined' &&
    typeof navigator !== 'undefined' &&
    Boolean(navigator.mediaDevices?.getUserMedia) &&
    typeof window.MediaRecorder !== 'undefined'
  );
}

export function pickAudioRecorderMimeType(MediaRecorderCtor) {
  const MR = MediaRecorderCtor ?? (typeof window !== 'undefined' ? window.MediaRecorder : null);
  if (!MR || typeof MR.isTypeSupported !== 'function') return '';
  const candidates = [
    'audio/mp4',
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/ogg;codecs=opus',
  ];
  for (const type of candidates) {
    try {
      if (MR.isTypeSupported(type)) return type;
    } catch {
      // try next candidate
    }
  }
  return '';
}

export function shouldFallbackToAudioRecorder(errorCode) {
  return (
    errorCode === 'service-not-allowed' ||
    errorCode === 'unsupported' ||
    errorCode === 'network'
  );
}

export function getVoicePermissionGuide(platform, reason = 'mic-denied') {
  const isServiceBlocked = reason === 'service-not-allowed';

  if (platform === 'ios-pwa') {
    return {
      title: isServiceBlocked
        ? 'Dikte Browser Tidak Aktif di iPhone'
        : 'Izin Mikrofon Belum Aktif',
      subtitle:
        'Popup izin bawaan HP tidak bisa dimunculkan otomatis setelah ditolak. Aktifkan lagi sekali, atau pakai mikrofon keyboard iPhone di bawah:',
      steps: isServiceBlocked
        ? [
            'Buka Pengaturan iPhone → Umum → Papan Ketik → aktifkan Dikte.',
            'Cek juga Pengaturan iPhone → Safari → Mikrofon → pilih Tanya atau Izinkan.',
            'Tutup lalu buka ulang AyFa dari layar utama.',
          ]
        : [
            'Buka Pengaturan iPhone → Safari → Mikrofon → pilih Tanya atau Izinkan.',
            'Tutup lalu buka ulang aplikasi AyFa dari layar utama.',
          ],
      canRetryOsPrompt: true,
    };
  }

  if (platform === 'ios-safari') {
    return {
      title: isServiceBlocked
        ? 'Layanan Suara Safari Ditolak'
        : 'Izin Mikrofon Safari Ditolak',
      subtitle:
        'Di Safari kamu tidak perlu membuka Pengaturan HP — cukup ubah langsung dari ikon di sebelah alamat web:',
      steps: [
        'Ketuk ikon aA (atau ikon pengaturan) di kiri kolom alamat Safari.',
        'Pilih Pengaturan Situs Web → Mikrofon → Izinkan (atau Tanya).',
        'Kembali ke AyFa lalu ketuk "Coba Minta Izin Lagi".',
      ],
      canRetryOsPrompt: true,
    };
  }

  if (platform === 'android') {
    return {
      title: 'Izin Mikrofon Diblokir Browser',
      subtitle:
        'Kamu bisa mengaktifkan kembali tanpa membuka Pengaturan HP — langsung dari bilah alamat browser:',
      steps: [
        'Ketuk ikon gembok / pengaturan di kiri alamat web.',
        'Pilih Izin (Permissions) → aktifkan Mikrofon.',
        'Muat ulang halaman atau ketuk "Coba Minta Izin Lagi".',
      ],
      canRetryOsPrompt: true,
    };
  }

  return {
    title: 'Izin Mikrofon Diblokir Browser',
    subtitle: 'Izinkan mikrofon dari bilah alamat browser, atau langsung ketik/gunakan dikte keyboard:',
    steps: [
      'Klik ikon gembok / pengaturan di kiri kolom URL browser.',
      'Ubah izin Mikrofon menjadi Izinkan (Allow).',
      'Klik "Coba Minta Izin Lagi" di bawah.',
    ],
    canRetryOsPrompt: true,
  };
}
