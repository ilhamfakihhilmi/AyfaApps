export const DAILY_REFLECTION_PROMPTS = [
  'Hal kecil apa dari pasangan yang paling kamu syukuri hari ini?',
  'Momen sederhana apa minggu ini yang membuatmu tersenyum?',
  'Satu ucapan terima kasih apa yang ingin kamu sampaikan ke pasangan malam ini?',
  'Apa hal paling menenangkan dari rumah kita saat ini?',
  'Kapan terakhir kali kamu merasa sangat didukung oleh pasangan?',
  'Kebiasaan baik apa yang berhasil kita jaga minggu ini?',
  'Apa yang paling kamu nantikan dari rencana kita bulan depan?',
  'Adakah rasa lelah atau pikiran yang perlu dibagi tanpa dihakimi?',
  'Satu hal apa yang ingin kamu lakukan lebih sering bersama pasangan?',
  'Pengeluaran mana minggu ini yang terasa paling bermanfaat bagi keluarga?',
  'Doa terbaik apa yang ingin kamu bisikkan untuk pasangan hari ini?',
  'Bagaimana cara kita bisa membuat akhir pekan ini terasa lebih santai?',
  'Apa pelajaran berharga dari obrolan kita terakhir kali?',
  'Pujian tulus apa yang paling pantas diterima pasangan hari ini?',
];

export function getDailyReflectionPrompt(date = new Date()) {
  const start = new Date(date.getFullYear(), 0, 0);
  const diff = date - start;
  const dayOfYear = Math.floor(diff / (1000 * 60 * 60 * 24));
  return DAILY_REFLECTION_PROMPTS[Math.abs(dayOfYear) % DAILY_REFLECTION_PROMPTS.length];
}

export function pickNextRandomCardIndex(length, currentIdx, rng = Math.random) {
  const n = Math.trunc(Number(length) || 0);
  if (n <= 1) return 0;
  const cur = ((Math.trunc(Number(currentIdx) || 0) % n) + n) % n;
  const offset = 1 + Math.floor(rng() * (n - 1));
  return (cur + offset) % n;
}

export function computeSplitPreview(totalAmount, husbandPct) {
  const total = Math.max(0, Math.trunc(Number(totalAmount) || 0));
  const rawPct = Number(husbandPct);
  const pct = Number.isFinite(rawPct) ? Math.max(0, Math.min(100, Math.trunc(rawPct))) : 50;
  const husbandShare = Math.trunc((total * pct) / 100);
  const wifeShare = total - husbandShare;
  return { husbandPct: pct, wifePct: 100 - pct, husbandShare, wifeShare };
}

export function privateSessionStorageKey(uid) {
  return `ayfa_private_session_${uid || 'anon'}`;
}

function discussedStorageKey(familyId) {
  return `ayfa_cards_discussed_v1_${familyId || 'default'}`;
}

function resolveStorage(storage) {
  if (storage) return storage;
  if (typeof localStorage !== 'undefined') return localStorage;
  return null;
}

export function loadDiscussedCardIds(familyId, storage) {
  const s = resolveStorage(storage);
  if (!s) return [];
  try {
    const raw = s.getItem(discussedStorageKey(familyId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function toggleDiscussedCard(familyId, cardId, storage) {
  const s = resolveStorage(storage);
  const cur = new Set(loadDiscussedCardIds(familyId, s));
  if (cur.has(cardId)) cur.delete(cardId);
  else cur.add(cardId);
  const next = Array.from(cur);
  if (s) {
    try {
      s.setItem(discussedStorageKey(familyId), JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
  }
  return next;
}
