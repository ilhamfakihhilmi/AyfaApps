const BASE = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '') + '/api/v1';

let tokenGetter = () => localStorage.getItem('ayfa_auth_token') || '';
let privateSessionGetter = () => sessionStorage.getItem('ayfa_private_session') || '';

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

  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: reqHeaders,
    body: body === undefined ? undefined : isFormData ? body : JSON.stringify(body),
  });

  if (raw) {
    if (!res.ok) {
      throw new Error('Gagal mengunduh berkas dari server.');
    }
    return res;
  }

  const json = await res.json().catch(() => ({ data: null, error: { code: 'NETWORK', message: 'Respon server tidak dapat dibaca.' } }));
  if (!res.ok || json.error) {
    const err = new Error(json?.error?.message || `Permintaan gagal (${res.status})`);
    err.code = json?.error?.code || 'API_ERROR';
    err.status = res.status;
    throw err;
  }
  return json.data;
}

export const api = {
  get: (path, opts) => request(path, opts),
  post: (path, body) => request(path, { method: 'POST', body }),
  put: (path, body, opts) => request(path, { ...opts, method: 'PUT', body }),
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
