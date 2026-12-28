import { todayKey } from './format.js';
import { isMediaRecorderSupported, pickAudioRecorderMimeType } from './voiceAssist.js';

export function isSpeechRecognitionSupported() {
  return typeof window !== 'undefined' && Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);
}

const ERROR_MESSAGES = {
  'not-allowed': 'Izin mikrofon ditolak. Izinkan akses mikrofon di pengaturan browser.',
  'service-not-allowed': 'Layanan suara tidak diizinkan pada perangkat ini.',
  'no-speech': 'Suara tidak terdengar. Coba ucapkan lebih dekat ke mikrofon.',
  'audio-capture': 'Mikrofon tidak ditemukan pada perangkat ini.',
  network: 'Koneksi jaringan bermasalah saat mengenali suara.',
};

export function createSpeechSession({ lang = 'id-ID', onInterim, onFinal, onError, onEnd } = {}) {
  if (!isSpeechRecognitionSupported()) {
    onError?.('Browser ini belum mendukung perekaman suara langsung. Gunakan tombol mikrofon pada keyboard HP Anda.', 'unsupported');
    return null;
  }
  const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  const rec = new Recognition();
  rec.lang = lang;
  rec.interimResults = true;
  rec.continuous = false;
  rec.maxAlternatives = 1;

  let finalText = '';
  let errorEmitted = false;

  rec.onresult = (event) => {
    let interim = '';
    for (let i = event.resultIndex; i < event.results.length; i++) {
      const chunk = event.results[i][0]?.transcript || '';
      if (event.results[i].isFinal) {
        finalText += (finalText ? ' ' : '') + chunk.trim();
      } else {
        interim += chunk;
      }
    }
    const combined = [finalText, interim.trim()].filter(Boolean).join(' ').trim();
    if (combined) onInterim?.(combined);
  };

  rec.onerror = (event) => {
    const code = event?.error || '';
    if (code === 'aborted' || errorEmitted) return;
    errorEmitted = true;
    onError?.(ERROR_MESSAGES[code] || `Gagal mengenali suara (${code || 'unknown'}).`, code || 'unknown');
  };

  rec.onend = () => {
    if (finalText.trim()) {
      onFinal?.(finalText.trim());
    }
    onEnd?.(finalText.trim());
  };

  return {
    start: () => rec.start(),
    stop: () => {
      try {
        rec.stop();
      } catch {
        // ignore if already stopped
      }
    },
    abort: () => {
      try {
        rec.abort();
      } catch {
        // ignore
      }
    },
  };
}

export function createAudioRecordSession({
  maxDurationMs = 30000,
  onStart,
  onTick,
  onAudioReady,
  onError,
  onEnd,
} = {}) {
  if (!isMediaRecorderSupported()) {
    onError?.('Browser ini belum mendukung perekaman audio langsung.', 'unsupported');
    return null;
  }

  let stream = null;
  let recorder = null;
  let chunks = [];
  let aborted = false;
  let finished = false;
  let tickTimer = null;
  let maxTimer = null;
  let startedAt = 0;

  const cleanup = () => {
    if (tickTimer) {
      clearInterval(tickTimer);
      tickTimer = null;
    }
    if (maxTimer) {
      clearTimeout(maxTimer);
      maxTimer = null;
    }
    if (stream) {
      try {
        stream.getTracks().forEach((t) => t.stop());
      } catch {
        // ignore
      }
      stream = null;
    }
  };

  const finishOnce = () => {
    if (finished) return;
    finished = true;
    cleanup();
    onEnd?.();
  };

  const start = async () => {
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (aborted) {
        finishOnce();
        return;
      }
      const mimeType = pickAudioRecorderMimeType();
      recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      chunks = [];

      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) chunks.push(e.data);
      };

      recorder.onerror = () => {
        if (aborted) return;
        aborted = true;
        onError?.('Gagal merekam audio. Coba ulangi lagi.', 'record-failed');
        finishOnce();
      };

      recorder.onstop = () => {
        const finalMime = recorder?.mimeType || mimeType || 'audio/webm';
        const blob = new Blob(chunks, { type: finalMime });
        cleanup();
        if (!aborted && blob.size > 0) {
          onAudioReady?.(blob, finalMime);
        }
        finishOnce();
      };

      recorder.start();
      startedAt = Date.now();
      onStart?.();
      onTick?.(0);
      tickTimer = setInterval(() => {
        const secs = Math.max(0, Math.floor((Date.now() - startedAt) / 1000));
        onTick?.(secs);
      }, 500);
      maxTimer = setTimeout(() => {
        stop();
      }, maxDurationMs);
    } catch (err) {
      if (aborted) {
        finishOnce();
        return;
      }
      const name = String(err?.name || '');
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError') {
        onError?.('Izin mikrofon ditolak. Izinkan mikrofon untuk merekam suara.', 'mic-denied');
      } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
        onError?.('Mikrofon tidak ditemukan pada perangkat ini.', 'audio-capture');
      } else {
        onError?.('Gagal membuka mikrofon. Coba lagi.', 'record-failed');
      }
      finishOnce();
    }
  };

  const stop = () => {
    if (recorder && recorder.state !== 'inactive') {
      try {
        recorder.stop();
        return;
      } catch {
        // fall through to cleanup
      }
    }
    finishOnce();
  };

  const abort = () => {
    aborted = true;
    if (recorder && recorder.state !== 'inactive') {
      try {
        recorder.stop();
        return;
      } catch {
        // fall through to cleanup
      }
    }
    finishOnce();
  };

  return { start, stop, abort };
}

const WORD_NUMS = {
  nol: 0,
  satu: 1,
  se: 1,
  dua: 2,
  tiga: 3,
  empat: 4,
  lima: 5,
  enam: 6,
  tujuh: 7,
  delapan: 8,
  sembilan: 9,
  sepuluh: 10,
  sebelas: 11,
  seratus: 100,
  seribu: 1000,
  sejuta: 1000000,
};

const WORD_MULTS = new Set(['belas', 'puluh', 'ratus', 'ribu', 'juta', 'setengah']);

function parseSpokenAmount(text) {
  const words = String(text || '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
  let best = 0;
  let i = 0;
  while (i < words.length) {
    const w = words[i];
    if (!(w in WORD_NUMS) && !WORD_MULTS.has(w)) {
      i++;
      continue;
    }
    let total = 0;
    let current = 0;
    let matched = false;
    while (i < words.length) {
      const tok = words[i];
      if (tok in WORD_NUMS) {
        if (tok === 'seribu') {
          total += 1000;
          current = 0;
        } else if (tok === 'sejuta') {
          total += 1000000;
          current = 0;
        } else if (tok === 'seratus') {
          current += 100;
        } else {
          current += WORD_NUMS[tok];
        }
        matched = true;
        i++;
        continue;
      }
      if (tok === 'belas') {
        current = current === 0 ? 10 : current + 10;
        matched = true;
        i++;
      } else if (tok === 'puluh') {
        if (current === 0) {
          current = 10;
        } else {
          const hundreds = Math.floor(current / 100) * 100;
          const rem = current % 100 || 1;
          current = hundreds + rem * 10;
        }
        matched = true;
        i++;
      } else if (tok === 'ratus') {
        current = current === 0 ? 100 : current * 100;
        matched = true;
        i++;
      } else if (tok === 'setengah') {
        if (words[i + 1] === 'juta') {
          total += current * 1000000 + 500000;
          current = 0;
          i += 2;
          matched = true;
          continue;
        }
        if (words[i + 1] === 'ribu') {
          total += current * 1000 + 500;
          current = 0;
          i += 2;
          matched = true;
          continue;
        }
        i++;
      } else if (tok === 'ribu') {
        total += (current || 1) * 1000;
        current = 0;
        matched = true;
        i++;
      } else if (tok === 'juta') {
        total += (current || 1) * 1000000;
        current = 0;
        matched = true;
        i++;
      } else {
        break;
      }
    }
    const val = total + current;
    if (matched && val > best) best = val;
  }
  return best;
}

function parseAmount(text) {
  // Strip clock times (e.g. "jam 7 malam", "pukul 14.30") and dates so small hour/day numbers are never mistaken for money
  const cleaned = String(text || '')
    .replace(/(?:jam|pukul)\s*\d{1,2}(?:[:.]\d{2})?\s*(?:pagi|siang|sore|malam)?/gi, ' ')
    .replace(/\b20\d{2}[-/]\d{1,2}[-/]\d{1,2}\b/g, ' ')
    .replace(/\b\d{1,2}[/-]\d{1,2}[/-]20\d{2}\b/g, ' ')
    .replace(/\b(?:tanggal|tgl)\s+\d{1,2}\b/gi, ' ')
    .replace(/\b\d+(?:[.,]\d+)?\s*(?:kg|kilo|kilogram|gram|g|liter|l|pcs|buah|pouch|dus|kotak|bungkus|botol|ikat|pack|kaleng|renceng)\b/gi, ' ');

  const all = [...cleaned.matchAll(/(?:rp\.?\s*)?(\d+(?:[.,]\d{3})*(?:[.,]\d+)?)\s*(juta|jt|ribu|rb|k)?/gi)];
  const toVal = (m) => {
    const numStr = m[1].trim();
    const unit = (m[2] || '').toLowerCase();
    if (unit === 'jt' || unit === 'juta') {
      if (/[.,]/.test(numStr)) {
        const [whole, frac] = numStr.split(/[.,]/);
        return parseInt(whole, 10) * 1000000 + parseInt(frac, 10) * Math.pow(10, 6 - frac.length);
      }
      return parseInt(numStr, 10) * 1000000;
    }
    if (unit === 'rb' || unit === 'ribu' || unit === 'k') {
      if (/[.,]/.test(numStr)) {
        const [whole, frac] = numStr.split(/[.,]/);
        if (frac.length <= 2) {
          return parseInt(whole, 10) * 1000 + parseInt(frac, 10) * Math.pow(10, 3 - frac.length);
        }
      }
      return parseInt(numStr.replace(/[.,]/g, ''), 10) * 1000;
    }
    return parseInt(numStr.replace(/[.,]/g, ''), 10);
  };

  // Priority 1: matches with explicit currency prefix or unit (rb/ribu/jt/juta/k)
  for (const m of all) {
    if (m[2] || /^rp/i.test(m[0].trim())) {
      const v = toVal(m);
      if (v >= 100) return v;
    }
  }
  // Priority 2: any bare numeric value >= 100
  for (const m of all) {
    const v = toVal(m);
    if (v >= 100) return v;
  }
  // Priority 3: spoken Indonesian words (e.g. "lima puluh ribu", "dua setengah juta")
  return parseSpokenAmount(cleaned);
}

function parseDate(text) {
  const lower = String(text || '').toLowerCase();
  const d = new Date();
  if (lower.includes('kemarin')) {
    d.setDate(d.getDate() - 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }
  if (lower.includes('lusa')) {
    d.setDate(d.getDate() + 2);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }
  const rel = lower.match(/(\d+)\s+hari\s+(?:yang\s+)?lalu/);
  if (rel) {
    d.setDate(d.getDate() - parseInt(rel[1], 10));
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }
  if (lower.includes('dua hari lalu') || lower.includes('dua hari yang lalu')) {
    d.setDate(d.getDate() - 2);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }
  return todayKey();
}

const STOP_WORDS = new Set(['kas', 'harian', 'keluarga', 'bersama', 'bank', 'rekening', 'dompet', 'akun', 'kue', 'utama', 'saldo']);

function matchWallets(text, wallets = []) {
  const lower = String(text || '').toLowerCase();
  const hits = [];
  for (const w of wallets) {
    const words = w.name.toLowerCase().split(/[^a-z0-9]+/).filter((x) => x.length >= 3 && !STOP_WORDS.has(x));
    let best = -1;
    for (const kw of words) {
      const idx = lower.search(new RegExp(`\\b${kw}\\b`, 'i'));
      if (idx >= 0 && (best === -1 || idx < best)) best = idx;
    }
    if (best >= 0) hits.push({ pos: best, id: w.id });
  }
  hits.sort((a, b) => a.pos - b.pos);
  return hits.map((h) => h.id);
}

function applyIdHourPeriod(hour, period) {
  const p = String(period || '').toLowerCase();
  if ((p === 'pagi' || p === 'subuh') && hour === 12) return 0;
  if (p === 'siang' && hour >= 1 && hour <= 5) return hour + 12;
  if (p === 'sore' && hour >= 1 && hour <= 11) return hour + 12;
  if (p === 'malam') {
    if (hour === 12) return 0;
    if (hour >= 1 && hour <= 11) return hour + 12;
  }
  return hour;
}

function stripSpokenTimePhrases(text) {
  return String(text || '')
    .replace(/(?:jam|pukul)\s+setengah\s+\d{1,2}\s*(?:pagi|siang|sore|malam|subuh)?\b/gi, ' ')
    .replace(/(?:jam|pukul)\s*\d{1,2}(?:[:.]\d{2})?\s*(?:pagi|siang|sore|malam|subuh|wib|wita|wit)?\b/gi, ' ');
}

export function parseVoiceTime(text) {
  const s = String(text || '');
  if (!s.trim()) return '';
  const halfMatch = s.match(/(?:jam|pukul)\s+setengah\s+(\d{1,2})\s*(pagi|siang|sore|malam|subuh)?\b/i);
  if (halfMatch) {
    const nextH = parseInt(halfMatch[1], 10);
    if (nextH >= 1 && nextH <= 24) {
      let h = nextH === 1 ? (String(halfMatch[2] || '').toLowerCase() === 'siang' ? 12 : 0) : nextH - 1;
      if (nextH !== 1) h = applyIdHourPeriod(h, halfMatch[2]);
      if (h >= 0 && h <= 23) return `${String(h).padStart(2, '0')}:30`;
    }
  }
  const clockMatch = s.match(/(?:jam|pukul)\s*(\d{1,2})(?:[:.](\d{2}))?\s*(pagi|siang|sore|malam|subuh|wib|wita|wit)?\b/i);
  if (clockMatch) {
    let h = parseInt(clockMatch[1], 10);
    const min = clockMatch[2] ? parseInt(clockMatch[2], 10) : 0;
    if (min >= 0 && min <= 59) {
      h = applyIdHourPeriod(h, clockMatch[3]);
      if (h >= 0 && h <= 23) return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
    }
  }
  const tzMatch = s.match(/\b([01]?\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?\s*(?:wib|wita|wit)\b/i);
  if (tzMatch) {
    return `${String(parseInt(tzMatch[1], 10)).padStart(2, '0')}:${tzMatch[2]}`;
  }
  const bareMatch = s.match(/(?:^|[\s•|,;])([01]?\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?(?:\s|$|[,;|•])/);
  if (bareMatch) {
    return `${String(parseInt(bareMatch[1], 10)).padStart(2, '0')}:${bareMatch[2]}`;
  }
  return '';
}

export function parseVoiceTransactionLocal(text, wallets = []) {
  const msg = String(text || '').trim();
  const amount = parseAmount(stripSpokenTimePhrases(msg));
  if (!amount || amount <= 0) return null;

  const lower = msg.toLowerCase();
  let type = 'expense';
  let category = 'Belanja Bulanan';
  let allocationGroup = 'needs';

  if (lower.includes('transfer') || lower.includes('pindah') || lower.includes('sisih') || lower.includes('top up') || lower.includes('topup')) {
    type = 'transfer';
    category = 'Transfer';
    allocationGroup = 'savings';
  } else if (
    lower.includes('gaji') ||
    lower.includes('bonus') ||
    lower.includes('pemasukan') ||
    lower.includes('uang masuk') ||
    lower.includes('dana masuk') ||
    lower.includes('jual') ||
    lower.includes('omzet') ||
    lower.includes('terima') ||
    lower.includes('masuk')
  ) {
    type = 'income';
    if (lower.includes('gaji')) category = 'Gaji';
    else if (lower.includes('bonus')) category = 'Bonus';
    else if (lower.includes('jual') || lower.includes('omzet')) category = 'Penjualan';
    else if (lower.includes('dividen') || lower.includes('bunga') || lower.includes('investasi')) category = 'Hasil Investasi';
    else category = 'Pemasukan Lainnya';
  } else if (
    lower.includes('seblak') ||
    lower.includes('kebab') ||
    lower.includes('kopi') ||
    lower.includes('makan') ||
    lower.includes('minum') ||
    lower.includes('nongkrong') ||
    lower.includes('resto') ||
    lower.includes('bakso') ||
    lower.includes('sarapan') ||
    lower.includes('jajan') ||
    lower.includes('soto') ||
    lower.includes('sate') ||
    lower.includes('ayam') ||
    lower.includes('nasi') ||
    lower.includes('boba') ||
    lower.includes('es teh') ||
    lower.includes('gofood') ||
    lower.includes('grabfood') ||
    lower.includes('shopeefood') ||
    /\bmie\b/.test(lower)
  ) {
    category = 'Makan & Minum';
    allocationGroup = 'wants';
  } else if (lower.includes('bensin') || lower.includes('tol') || lower.includes('ojol') || lower.includes('transport') || lower.includes('parkir') || lower.includes('grab') || lower.includes('gojek')) {
    category = 'Transportasi';
  } else if (lower.includes('listrik') || lower.includes('internet') || lower.includes('pln') || lower.includes('wifi') || lower.includes('pdam') || lower.includes('pulsa')) {
    category = 'Tagihan Utilitas';
  } else if (lower.includes('obat') || lower.includes('dokter') || lower.includes('apotek') || lower.includes('klinik') || lower.includes('kesehatan')) {
    category = 'Kesehatan';
  } else if (lower.includes('sekolah') || lower.includes('spp') || lower.includes('susu') || lower.includes('popok') || lower.includes('anak')) {
    category = 'Anak & Sekolah';
  } else if (lower.includes('bahan')) {
    category = 'Bahan Baku';
  } else if (lower.includes('nonton') || lower.includes('bioskop') || lower.includes('liburan') || lower.includes('hiburan') || lower.includes('mainan')) {
    category = 'Hiburan Keluarga';
    allocationGroup = 'wants';
  }

  const matched = matchWallets(msg, wallets);
  const walletId = matched[0] || wallets[0]?.id || '';
  let toWalletId = '';
  if (type === 'transfer' && wallets.length > 1) {
    toWalletId = matched.find((id) => id !== walletId) || wallets.find((w) => w.id !== walletId)?.id || '';
  }

  const book =
    lower.includes('usaha') || lower.includes('bahan') || lower.includes('kue') || lower.includes('jualan') || lower.includes('omzet')
      ? 'usaha'
      : 'keluarga';

  return {
    type,
    book,
    walletId,
    toWalletId,
    category,
    allocationGroup,
    amount,
    note: msg,
    date: parseDate(msg),
    time: parseVoiceTime(msg),
  };
}

function toDateKey(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function toDateTimeLocal(d) {
  return `${toDateKey(d)}T${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

const MONTH_MAP = {
  jan: 0, januari: 0, january: 0,
  feb: 1, februari: 1, february: 1,
  mar: 2, maret: 2, march: 2,
  apr: 3, april: 3,
  mei: 4, may: 4,
  jun: 5, juni: 5, june: 5,
  jul: 6, juli: 6, july: 6,
  agu: 7, agustus: 7, aug: 7, august: 7,
  sep: 8, sept: 8, september: 8,
  okt: 9, oktober: 9, oct: 9, october: 9,
  nov: 10, november: 10,
  des: 11, desember: 11, dec: 11, december: 11,
};

const DAY_NAMES = {
  minggu: 0, senin: 1, selasa: 2, rabu: 3, kamis: 4, jumat: 5, sabtu: 6,
};

export function parseVoiceDate(text, now = new Date()) {
  const lower = String(text || '').toLowerCase();
  const base = new Date(now.getFullYear(), now.getMonth(), now.getDate());

  const iso = lower.match(/\b(20\d{2})[-/](0?[1-9]|1[0-2])[-/](0?[1-9]|[12]\d|3[01])\b/);
  if (iso) {
    return { date: `${iso[1]}-${iso[2].padStart(2, '0')}-${iso[3].padStart(2, '0')}`, found: true };
  }
  const dmy = lower.match(/\b(0?[1-9]|[12]\d|3[01])[/-](0?[1-9]|1[0-2])[/-](20\d{2})\b/);
  if (dmy) {
    return { date: `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`, found: true };
  }
  const mName = lower.match(/\b(0?[1-9]|[12]\d|3[01])\s+(jan|januari|january|feb|februari|february|mar|maret|march|apr|april|mei|may|jun|juni|june|jul|juli|july|agu|agustus|aug|august|sep|sept|september|okt|oktober|oct|october|nov|november|des|desember|dec|december)(?:\s+(20\d{2}))?\b/i);
  if (mName) {
    const day = parseInt(mName[1], 10);
    const mo = MONTH_MAP[mName[2].toLowerCase()];
    const yr = mName[3] ? parseInt(mName[3], 10) : base.getFullYear();
    const dt = new Date(yr, mo, day);
    if (!mName[3] && dt < base) dt.setFullYear(yr + 1);
    return { date: toDateKey(dt), found: true };
  }
  if (lower.includes('hari ini')) return { date: toDateKey(base), found: true };
  if (lower.includes('besok')) {
    base.setDate(base.getDate() + 1);
    return { date: toDateKey(base), found: true };
  }
  if (lower.includes('lusa')) {
    base.setDate(base.getDate() + 2);
    return { date: toDateKey(base), found: true };
  }
  if (lower.includes('kemarin')) {
    base.setDate(base.getDate() - 1);
    return { date: toDateKey(base), found: true };
  }
  if (lower.includes('minggu depan')) {
    base.setDate(base.getDate() + 7);
    return { date: toDateKey(base), found: true };
  }
  if (lower.includes('bulan depan')) {
    base.setMonth(base.getMonth() + 1);
    return { date: toDateKey(base), found: true };
  }
  const relDays = lower.match(/(\d+)\s+hari\s+lagi/);
  if (relDays) {
    base.setDate(base.getDate() + parseInt(relDays[1], 10));
    return { date: toDateKey(base), found: true };
  }
  const relAgo = lower.match(/(\d+)\s+hari\s+(?:yang\s+)?lalu/);
  if (relAgo) {
    base.setDate(base.getDate() - parseInt(relAgo[1], 10));
    return { date: toDateKey(base), found: true };
  }
  const tgl = lower.match(/\b(?:tanggal|tgl)\s+(0?[1-9]|[12]\d|3[01])\b/);
  if (tgl) {
    const day = parseInt(tgl[1], 10);
    const dt = new Date(base.getFullYear(), base.getMonth(), day);
    if (dt < base) dt.setMonth(dt.getMonth() + 1);
    return { date: toDateKey(dt), found: true };
  }
  for (const [dayName, targetDow] of Object.entries(DAY_NAMES)) {
    if (new RegExp(`\\b(?:hari\\s+)?${dayName}\\b`, 'i').test(lower)) {
      if (dayName === 'minggu' && lower.includes('minggu depan')) continue;
      let diff = (targetDow - base.getDay() + 7) % 7;
      if (diff === 0) diff = 7;
      base.setDate(base.getDate() + diff);
      return { date: toDateKey(base), found: true };
    }
  }
  return { date: toDateKey(base), found: false };
}

export function parseVoiceDateTime(text, now = new Date()) {
  const { date, found } = parseVoiceDate(text, now);
  let hour = 9;
  let minute = 0;

  const parsedTime = parseVoiceTime(text);
  if (parsedTime) {
    const [ph, pm] = parsedTime.split(':').map(Number);
    if (!Number.isNaN(ph) && !Number.isNaN(pm)) {
      hour = ph;
      minute = pm;
    }
  }

  const [y, m, d] = date.split('-').map(Number);
  const start = new Date(y, m - 1, d, hour, minute);
  const end = new Date(start.getTime() + 2 * 60 * 60 * 1000);
  return {
    date,
    found,
    startAt: toDateTimeLocal(start),
    endAt: toDateTimeLocal(end),
  };
}

function stripAmountPhrases(text) {
  return String(text || '')
    .replace(/\b(?:budget|anggaran|estimasi|biaya|harga|rp\.?)\s*[\d.,]+\s*(?:juta|jt|ribu|rb|k)?/gi, '')
    .replace(/\b(?:rp\.?\s*)?\d+(?:[.,]\d{3})*\s*(?:juta|jt|ribu|rb|k)\b/gi, '')
    .trim();
}

export function parseVoiceCalendar(kind, text, defaultAssignee = '') {
  const msg = String(text || '').trim();
  const lower = msg.toLowerCase();
  const dt = parseVoiceDateTime(msg);

  if (kind === 'agenda') {
    let location = '';
    const locMatch = msg.match(/\bdi\s+(.+?)(?=\s+(?:jam|pukul|besok|lusa|hari ini|minggu depan|bulan depan|tanggal|tgl|budget|anggaran|biaya)\b|$)/i);
    if (locMatch) location = locMatch[1].trim();

    const budgetAmt = parseAmount(msg);
    let title = msg
      .replace(/\b(?:di\s+.+?)(?=\s+(?:jam|pukul|besok|lusa|hari ini|minggu depan|bulan depan|tanggal|tgl|budget|anggaran|biaya)\b|$)/i, '')
      .replace(/(?:jam|pukul)\s*\d{1,2}(?:[:.]\d{2})?\s*(?:pagi|siang|sore|malam)?/gi, '')
      .replace(/\b(?:hari ini|besok|lusa|kemarin|minggu depan|bulan depan)\b/gi, '')
      .replace(/\b(?:tanggal|tgl)\s+\d{1,2}\b/gi, '')
      .replace(/\b(?:senin|selasa|rabu|kamis|jumat|sabtu|minggu)\b/gi, '');
    title = stripAmountPhrases(title).replace(/\s{2,}/g, ' ').replace(/^[\s,.-]+|[\s,.-]+$/g, '');

    return {
      title: title || msg,
      startAt: dt.startAt,
      endAt: dt.endAt,
      location,
      budgetAmount: budgetAmt >= 1000 ? budgetAmt : 0,
      description: msg,
    };
  }

  if (kind === 'todo') {
    let priority = 'sedang';
    if (lower.includes('penting') || lower.includes('mendesak') || lower.includes('urgent') || lower.includes('prioritas tinggi') || lower.includes('tinggi')) {
      priority = 'tinggi';
    } else if (lower.includes('santai') || lower.includes('prioritas rendah') || lower.includes('rendah')) {
      priority = 'rendah';
    }

    let assigneeName = defaultAssignee;
    const assignMatch = msg.match(/\b(?:untuk|oleh)\s+([a-zA-Z]+)/i);
    if (assignMatch) {
      assigneeName = assignMatch[1].charAt(0).toUpperCase() + assignMatch[1].slice(1);
    } else if (lower.includes('intan')) {
      assigneeName = 'Intan';
    } else if (lower.includes('fakih')) {
      assigneeName = 'Fakih';
    }

    const title = msg
      .replace(/\b(?:untuk|oleh)\s+[a-zA-Z]+/gi, '')
      .replace(/\b(?:prioritas\s+(?:tinggi|sedang|rendah)|penting|mendesak|urgent|santai)\b/gi, '')
      .replace(/\b(?:besok|lusa|hari ini|minggu depan|bulan depan|kemarin)\b/gi, '')
      .replace(/\b(?:tanggal|tgl)\s+\d{1,2}\b/gi, '')
      .replace(/\s{2,}/g, ' ')
      .replace(/^[\s,.-]+|[\s,.-]+$/g, '');

    return {
      title: title || msg,
      dueDate: dt.found ? dt.date : '',
      assigneeName,
      priority,
    };
  }

  if (kind === 'belanja') {
    let quantity = '1';
    const qtyMatch = msg.match(/\b(\d+(?:[.,]\d+)?)\s*(kg|kilo|kilogram|gram|g|liter|l|pcs|buah|pouch|dus|kotak|bungkus|botol|ikat|pack|kaleng|renceng)\b/i);
    if (qtyMatch) {
      const unit = qtyMatch[2].toLowerCase() === 'kilo' || qtyMatch[2].toLowerCase() === 'kilogram' ? 'kg' : qtyMatch[2].toLowerCase();
      quantity = `${qtyMatch[1]} ${unit}`;
    }

    let category = 'Dapur';
    if (lower.includes('sabun') || lower.includes('pel') || lower.includes('sapu') || lower.includes('tisu') || lower.includes('detergen') || lower.includes('rumah')) {
      category = 'Rumah';
    } else if (lower.includes('susu') || lower.includes('popok') || lower.includes('diapers') || lower.includes('anak') || lower.includes('bubur')) {
      category = 'Anak';
    } else if (lower.includes('obat') || lower.includes('vitamin') || lower.includes('masker')) {
      category = 'Kesehatan';
    }

    const est = parseAmount(msg);
    const name = stripAmountPhrases(msg)
      .replace(/^\s*(?:beli|tambah|catat)\s+/i, '')
      .replace(/\b\d+(?:[.,]\d+)?\s*(?:kg|kilo|kilogram|gram|g|liter|l|pcs|buah|pouch|dus|kotak|bungkus|botol|ikat|pack|kaleng|renceng)\b/gi, '')
      .replace(/\b(?:estimasi|harga|sekitar)\b/gi, '')
      .replace(/\s{2,}/g, ' ')
      .replace(/^[\s,.-]+|[\s,.-]+$/g, '');

    return {
      name: name || msg,
      quantity,
      estimatedPrice: est >= 500 ? est : 0,
      category,
    };
  }

  // link
  const urlMatch = msg.match(/https?:\/\/\S+/i);
  const url = urlMatch ? urlMatch[0] : '';
  const title = msg.replace(/https?:\/\/\S+/i, '').trim() || msg;
  return {
    title,
    url,
    category: lower.includes('bpjs') || lower.includes('kesehatan') ? 'Kesehatan' : lower.includes('sekolah') ? 'Pendidikan' : 'Dokumen',
    note: msg,
  };
}

function parseKmValue(text) {
  const lower = String(text || '').toLowerCase();
  const m1 = lower.match(/\b(?:km|kilometer|odometer)\s*(\d[\d.,]*)/i);
  if (m1) return parseInt(m1[1].replace(/[.,]/g, ''), 10) || 0;
  const m2 = lower.match(/(\d[\d.,]*)\s*(ribu|rb|k)?\s*(?:km|kilometer)\b/i);
  if (m2) {
    const num = parseInt(m2[1].replace(/[.,]/g, ''), 10) || 0;
    return m2[2] ? num * 1000 : num;
  }
  const spokenBeforeKm = lower.match(/(.+?)\s*(?:km|kilometer)\b/i);
  if (spokenBeforeKm) {
    const sp = parseSpokenAmount(spokenBeforeKm[1]);
    if (sp > 0) return sp;
  }
  return parseAmount(lower) || 0;
}

export function parseVoiceMaintenance(kind, text, vehicles = []) {
  const msg = String(text || '').trim();
  const lower = msg.toLowerCase();
  const dt = parseVoiceDate(msg);

  if (kind === 'km') {
    return { odometerKm: parseKmValue(msg) };
  }

  if (kind === 'kendaraan') {
    const vKind = lower.includes('motor') || lower.includes('vespa') || lower.includes('vario') || lower.includes('nmax') || lower.includes('beat') || lower.includes('pcx') || lower.includes('scoopy')
      ? 'motor'
      : 'mobil';
    const plateMatch = msg.match(/\b([A-Z]{1,2}\s?\d{1,4}\s?[A-Z]{1,3})\b/);
    const km = parseKmValue(msg);
    const name = msg
      .replace(/\b(?:tambah|catat|kendaraan|mobil|motor)\b/gi, '')
      .replace(/\b(?:plat|nomor)\s+[A-Z]{1,2}\s?\d{1,4}\s?[A-Z]{1,3}\b/gi, '')
      .replace(/\b(?:km|kilometer|odometer)\s*[\d.,]+\b/gi, '')
      .replace(/\b[\d.,]+\s*(?:ribu|rb|k)?\s*(?:km|kilometer)\b/gi, '')
      .replace(/\s{2,}/g, ' ')
      .replace(/^[\s,.-]+|[\s,.-]+$/g, '');

    return {
      name: name || msg,
      plateNumber: plateMatch ? plateMatch[1].toUpperCase() : '',
      kind: vKind,
      odometerKm: km,
      nextServiceKm: km > 0 ? km + 5000 : 0,
    };
  }

  if (kind === 'servis') {
    let matchedVehicle = vehicles[0] || null;
    for (const v of vehicles) {
      const tokens = v.name.toLowerCase().split(/[^a-z0-9]+/).filter((t) => t.length >= 3);
      if (tokens.some((tok) => lower.includes(tok))) {
        matchedVehicle = v;
        break;
      }
    }
    const km = parseKmValue(msg);
    // Strip odometer/km before extracting cost so km is never mistaken for rupiah cost
    const textWithoutKm = msg
      .replace(/\b(?:km|kilometer|odometer)\s*[\d.,]+\s*(?:ribu|rb|k)?\b/gi, '')
      .replace(/\b[\d.,]+\s*(?:ribu|rb|k)?\s*(?:km|kilometer)\b/gi, '');
    const costAmount = parseAmount(textWithoutKm);

    let workshop = '';
    const wsMatch = msg.match(/\b(?:di\s+bengkel|bengkel|di)\s+(.+?)(?=\s+(?:biaya|harga|rp\.?|km|kilometer|\d+(?:[.,]\d{3})*\s*(?:rb|ribu|jt|juta)|kemarin|hari ini|besok|tanggal|tgl)\b|$)/i);
    if (wsMatch) workshop = wsMatch[1].trim();

    return {
      vehicleId: matchedVehicle?.id || '',
      serviceDate: dt.date,
      odometerKm: km > 0 ? km : matchedVehicle?.odometerKm || 0,
      description: msg,
      costAmount: costAmount >= 1000 ? costAmount : 0,
      workshop,
    };
  }

  // rumah
  let category = 'rumah';
  if (lower.includes('ac') || lower.includes('kulkas') || lower.includes('tv') || lower.includes('mesin cuci') || lower.includes('pompa') || lower.includes('kipas') || lower.includes('filter air') || lower.includes('elektronik') || lower.includes('laptop')) {
    category = 'elektronik';
  } else if (lower.includes('sofa') || lower.includes('kasur') || lower.includes('meja') || lower.includes('lemari') || lower.includes('perabot')) {
    category = 'perabot';
  }
  const cost = parseAmount(msg);
  const name = stripAmountPhrases(msg)
    .replace(/\b(?:tambah|catat|aset|rumah|rawat|perawatan|jadwal)\b/gi, '')
    .replace(/\b(?:besok|lusa|hari ini|minggu depan|bulan depan|kemarin)\b/gi, '')
    .replace(/\b(?:tanggal|tgl)\s+\d{1,2}\b/gi, '')
    .replace(/\s{2,}/g, ' ')
    .replace(/^[\s,.-]+|[\s,.-]+$/g, '');

  return {
    name: name || msg,
    category,
    nextMaintenanceDate: dt.found ? dt.date : '',
    estimatedCost: cost >= 1000 ? cost : 0,
    note: msg,
  };
}

export function parseVoiceAutoLocal(text, wallets = [], vehicles = [], defaultAssignee = '') {
  const msg = String(text || '').trim();
  const lower = msg.toLowerCase();

  const metaBase = {
    transcript: msg,
    confidence: 'medium',
    extractionSource: 'local',
    extractionModel: 'local-rules',
    reasoning: 'Dianalisis otomatis dengan parser lokal (mode offline/cadangan).',
    requiresConfirmation: true,
  };

  if (
    lower.includes('servis') ||
    lower.includes('service') ||
    lower.includes('ganti oli') ||
    lower.includes('bengkel') ||
    lower.includes('tune up')
  ) {
    const sl = parseVoiceMaintenance('servis', msg, vehicles);
    const txDraft = sl.costAmount > 0 ? parseVoiceTransactionLocal(msg, wallets) : null;
    const matchedVeh = vehicles.find((v) => v.id === sl.vehicleId);
    return {
      ...metaBase,
      intent: 'maintenance_servis',
      group: 'maintenance',
      maintenanceService: {
        ...sl,
        vehicleName: matchedVeh?.name || '',
        walletId: txDraft?.walletId || wallets[0]?.id || '',
      },
      transaction: txDraft
        ? {
            ...txDraft,
            type: 'expense',
            category: 'Transportasi',
            amount: sl.costAmount,
            date: sl.serviceDate,
            note: matchedVeh ? `Servis ${matchedVeh.name}: ${sl.description}` : sl.description,
          }
        : undefined,
    };
  }

  if (
    lower.includes('cuci ac') ||
    lower.includes('servis ac') ||
    lower.includes('filter air') ||
    lower.includes('garansi') ||
    lower.includes('perawatan rumah') ||
    lower.includes('kulkas') ||
    lower.includes('mesin cuci')
  ) {
    return {
      ...metaBase,
      intent: 'maintenance_rumah',
      group: 'maintenance',
      maintenanceHome: parseVoiceMaintenance('rumah', msg, vehicles),
    };
  }

  if (
    lower.includes('daftar belanja') ||
    lower.includes('list belanja') ||
    lower.includes('tambah belanja') ||
    lower.includes('belanjaan')
  ) {
    return {
      ...metaBase,
      intent: 'calendar_belanja',
      group: 'calendar',
      calendarBelanja: parseVoiceCalendar('belanja', msg, defaultAssignee),
    };
  }

  if (
    lower.includes('jangan lupa') ||
    lower.includes('to-do') ||
    lower.includes('todo') ||
    lower.includes('tugas')
  ) {
    return {
      ...metaBase,
      intent: 'calendar_todo',
      group: 'calendar',
      calendarTodo: parseVoiceCalendar('todo', msg, defaultAssignee),
    };
  }

  const hasAmount = parseAmount(stripSpokenTimePhrases(msg)) >= 1000;
  if (
    lower.includes('ingatkan') ||
    lower.includes('jadwal') ||
    lower.includes('agenda') ||
    lower.includes('janji') ||
    lower.includes('imunisasi') ||
    lower.includes('kontrol dokter') ||
    (!hasAmount && /\b(?:jam|pukul)\s*(?:setengah\s+)?\d{1,2}\b/.test(lower))
  ) {
    return {
      ...metaBase,
      intent: 'calendar_agenda',
      group: 'calendar',
      calendarAgenda: parseVoiceCalendar('agenda', msg, defaultAssignee),
    };
  }

  return {
    ...metaBase,
    intent: 'transaction',
    group: 'transaction',
    transaction: parseVoiceTransactionLocal(msg, wallets),
  };
}
