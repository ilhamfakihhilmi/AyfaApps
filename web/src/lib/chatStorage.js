export const DEFAULT_AI_GREETING = {
  role: 'assistant',
  text: 'Halo! Tanyakan ringkasan seperti "berapa uang bebas bulan ini?" atau tulis transaksi seperti "beli kopi 45rb gopay". Semua draf wajib kamu konfirmasi dulu sebelum disimpan.',
};

export const MAX_SAVED_MESSAGES = 40;

function chatKey(familyId, uid) {
  return `ayfa_chat_history_v1_${familyId || 'none'}_${uid || 'anon'}`;
}

export function loadChatMessages(familyId, uid) {
  try {
    if (typeof localStorage === 'undefined') return [DEFAULT_AI_GREETING];
    const raw = localStorage.getItem(chatKey(familyId, uid));
    if (!raw) return [DEFAULT_AI_GREETING];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length === 0) return [DEFAULT_AI_GREETING];
    return parsed
      .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.text === 'string' && m.text.trim())
      .slice(-MAX_SAVED_MESSAGES);
  } catch {
    return [DEFAULT_AI_GREETING];
  }
}

export function saveChatMessages(familyId, uid, messages) {
  if (!Array.isArray(messages)) return [];
  const trimmed = messages.slice(-MAX_SAVED_MESSAGES);
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(chatKey(familyId, uid), JSON.stringify(trimmed));
    }
  } catch {
    // ignore storage quota errors
  }
  return trimmed;
}

export function clearChatMessages(familyId, uid) {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(chatKey(familyId, uid));
    }
  } catch {
    // ignore
  }
  return [DEFAULT_AI_GREETING];
}

export function getFollowUpSuggestions(messages = []) {
  const list = Array.isArray(messages) ? messages : [];
  const lastAssistant = [...list].reverse().find((m) => m?.role === 'assistant');
  const txt = String(lastAssistant?.text || '').toLowerCase();

  if (list.length <= 1) {
    return [
      'Berapa uang bebas bulan ini?',
      'Pos mana yang paling boros bulan ini?',
      'Beli kopi 45rb gopay',
    ];
  }
  if (txt.includes('draf') || txt.includes('konfirmasi & simpan')) {
    return [
      'Berapa uang bebas bulan ini?',
      'Ringkasan pengeluaran bulan ini',
      'Pos mana yang paling realistis dikurangi?',
    ];
  }
  return [
    'Buatkan batas anggaran bulan depan',
    'Simulasi kalau hemat 15% bulan depan',
    'Kategori mana yang paling sering transaksi kecil?',
  ];
}
