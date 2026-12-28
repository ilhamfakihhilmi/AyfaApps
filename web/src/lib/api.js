const BASE = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '') + '/api/v1';

let tokenGetter = () => localStorage.getItem('ayfa_auth_token') || '';
let privateSessionGetter = () => sessionStorage.getItem('ayfa_private_session') || '';

// Lightweight global API activity bus for interactive loading indicators
let activeReads = 0;
let activeMutations = [];
let lastCompletion = null;
let nextReqId = 1;
const activityListeners = new Set();

function isSilentMutation(path) {
  return (
    path.includes('/notifications/read-all') ||
    path.includes('/notifications/evaluate') ||
    path.includes('/me/devices') ||
    path.includes('/reimburse')
  );
}

function classifyApiAction(path, method) {
  const m = String(method || 'GET').toUpperCase();
  const p = String(path || '').toLowerCase();

  if (p.includes('/ai/voice-parse')) {
    return {
      kind: 'ai',
      labels: [
        'Gemini AI memahami suara...',
        'Memilah Transaksi, Kalender & Maintenance...',
        'Menyiapkan draf rapi...',
      ],
      doneLabel: 'Suara berhasil dipahami!',
    };
  }
  if (p.includes('/tools/scan-receipt')) {
    return {
      kind: 'scan',
      labels: [
        'Gemini Vision membaca struk...',
        'Mengekstrak total & rincian item...',
        'Mencocokkan kategori keluarga...',
      ],
      doneLabel: 'Struk terbaca!',
    };
  }
  if (p.includes('/ai/wa-recap')) {
    return {
      kind: 'ai',
      labels: [
        'Gemini AI membedah rekap WA...',
        'Mencocokkan subtotal & cek duplikat...',
        'Menyiapkan tabel review...',
      ],
      doneLabel: 'Rekap WA siap direview!',
    };
  }
  if (p.includes('/ai/chat')) {
    return {
      kind: 'ai',
      labels: ['Asisten AyFa sedang berpikir...', 'Menyiapkan jawaban & draf...'],
      doneLabel: 'Respons AI siap!',
    };
  }
  if (m === 'DELETE') {
    return {
      kind: 'delete',
      labels: ['Menghapus data...', 'Memperbarui daftar...'],
      doneLabel: 'Data dihapus!',
    };
  }
  if (p.includes('/transactions') || p.includes('/confirm-tx')) {
    return {
      kind: 'transaction',
      labels: [
        'Mencatat transaksi...',
        'Menghitung ulang saldo wallet...',
        'Menyinkronkan ke pasangan...',
      ],
      doneLabel: 'Transaksi tersimpan!',
    };
  }
  if (p.includes('/events') || p.includes('/tasks') || p.includes('/shopping') || p.includes('/links')) {
    return {
      kind: 'calendar',
      labels: ['Menyimpan ke Kalender...', 'Menyinkronkan rencana keluarga...'],
      doneLabel: 'Rencana tersimpan!',
    };
  }
  if (p.includes('/vehicles') || p.includes('/service-logs') || p.includes('/home-assets')) {
    return {
      kind: 'maintenance',
      labels: ['Mencatat data Maintenance...', 'Memperbarui jadwal perawatan...'],
      doneLabel: 'Data maintenance tersimpan!',
    };
  }
  if (
    p.includes('/wallets') ||
    p.includes('/bills') ||
    p.includes('/debts') ||
    p.includes('/goals') ||
    p.includes('/budgets') ||
    p.includes('/assets')
  ) {
    return {
      kind: 'finance',
      labels: ['Memperbarui keuangan keluarga...', 'Menghitung ulang ringkasan...'],
      doneLabel: 'Keuangan diperbarui!',
    };
  }
  if (p.includes('/children')) {
    return {
      kind: 'baby',
      labels: ['Menyimpan catatan Si Kecil...', 'Menyinkronkan dengan pasangan...'],
      doneLabel: 'Catatan Si Kecil tersimpan!',
    };
  }
  if (p.includes('/backup/run')) {
    return {
      kind: 'family',
      labels: ['Membuat snapshot terenkripsi...', 'Mengunggah ke Google Drive...'],
      doneLabel: 'Backup tersimpan di Drive!',
    };
  }
  if (p.includes('/backup/restore')) {
    return {
      kind: 'family',
      labels: ['Memverifikasi enkripsi backup...', 'Memulihkan database...'],
      doneLabel: 'Database dipulihkan!',
    };
  }
  if (p.includes('/backup/config')) {
    return {
      kind: 'family',
      labels: ['Menyimpan pengaturan backup...'],
      doneLabel: 'Pengaturan backup disimpan!',
    };
  }
  if (p.includes('/invites') || p.includes('/me/profile') || p.includes('/settings') || p.endsWith('/families')) {
    return {
      kind: 'family',
      labels: ['Menyinkronkan ruang keluarga...', 'Memperbarui data akun...'],
      doneLabel: 'Berhasil diperbarui!',
    };
  }
  if (p.includes('/journals') || p.includes('/timeline') || p.includes('/splits') || p.includes('/approvals')) {
    return {
      kind: 'love',
      labels: ['Menyimpan momen berdua...', 'Menyinkronkan ke ruang Berdua...'],
      doneLabel: 'Tersimpan!',
    };
  }
  return {
    kind: 'default',
    labels: ['Memproses permintaan...', 'Menyinkronkan dengan server...'],
    doneLabel: 'Selesai!',
  };
}

export function getApiActivitySnapshot() {
  return {
    activeReads,
    activeMutation: activeMutations.length > 0 ? activeMutations[activeMutations.length - 1] : null,
    activeMutationCount: activeMutations.length,
    lastCompletion,
  };
}

function emitApiActivity() {
  const snap = getApiActivitySnapshot();
  for (const fn of activityListeners) {
    try {
      fn(snap);
    } catch {
      // ignore listener errors
    }
  }
}

export function subscribeApiActivity(listener) {
  activityListeners.add(listener);
  listener(getApiActivitySnapshot());
  return () => {
    activityListeners.delete(listener);
  };
}

export function setAuthTokenGetter(fn) {
  tokenGetter = fn;
}

export function setPrivateSessionGetter(fn) {
  privateSessionGetter = fn;
}

export function getApiBase() {
  return BASE;
}

async function request(path, { method = 'GET', body, headers = {}, isFormData = false, raw = false, token: explicitToken } = {}) {
  const token = explicitToken !== undefined ? explicitToken : await tokenGetter();
  const priv = privateSessionGetter();

  const reqHeaders = { ...headers };
  if (token) reqHeaders.Authorization = `Bearer ${token}`;
  if (priv && (path.startsWith('/private') || path.includes('/documents'))) {
    reqHeaders['X-Private-Session'] = priv;
  }
  if (!isFormData && body !== undefined) {
    reqHeaders['Content-Type'] = 'application/json';
  }

  const upperMethod = String(method || 'GET').toUpperCase();
  const isMutation = !raw && upperMethod !== 'GET' && !isSilentMutation(path);
  const reqId = nextReqId++;
  let mutEntry = null;

  if (upperMethod === 'GET') {
    activeReads += 1;
    emitApiActivity();
  } else if (isMutation) {
    const meta = classifyApiAction(path, upperMethod);
    mutEntry = {
      id: reqId,
      method: upperMethod,
      path,
      kind: meta.kind,
      labels: meta.labels,
      doneLabel: meta.doneLabel,
      startedAt: Date.now(),
    };
    activeMutations = [...activeMutations, mutEntry];
    emitApiActivity();
  }

  let succeeded = false;
  try {
    const res = await fetch(`${BASE}${path}`, {
      method,
      headers: reqHeaders,
      body: body === undefined ? undefined : isFormData ? body : JSON.stringify(body),
    });

    if (raw) {
      if (!res.ok) {
        throw new Error('Gagal mengunduh berkas dari server.');
      }
      succeeded = true;
      return res;
    }

    const json = await res.json().catch(() => ({ data: null, error: { code: 'NETWORK', message: 'Respon server tidak dapat dibaca.' } }));
    if (!res.ok || json.error) {
      const err = new Error(json?.error?.message || `Permintaan gagal (${res.status})`);
      err.code = json?.error?.code || 'API_ERROR';
      err.status = res.status;
      throw err;
    }
    succeeded = true;
    return json.data;
  } finally {
    if (upperMethod === 'GET') {
      activeReads = Math.max(0, activeReads - 1);
      emitApiActivity();
    } else if (mutEntry) {
      activeMutations = activeMutations.filter((item) => item.id !== reqId);
      if (succeeded) {
        lastCompletion = {
          id: reqId,
          kind: mutEntry.kind,
          label: mutEntry.doneLabel,
          ok: true,
          at: Date.now(),
        };
      }
      emitApiActivity();
    }
  }
}

export const api = {
  get: (path, opts) => request(path, opts),
  post: (path, body) => request(path, { method: 'POST', body }),
  put: (path, body, opts) => request(path, { ...opts, method: 'PUT', body }),
  patch: (path, body) => request(path, { method: 'PATCH', body }),
  del: (path) => request(path, { method: 'DELETE' }),
  upload: (path, formData) => request(path, { method: 'POST', body: formData, isFormData: true }),
  download: (path, filename) =>
    request(path, { raw: true }).then(async (res) => {
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    }),
};
