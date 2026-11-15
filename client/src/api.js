// Client API : JWT + contexte établissement (super administrateur)
const TOKEN = 'scolaris_token';
const SCHOOL = 'scolaris_school';

const store = {
  get: (k) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch { /* ignore */ } },
};
export const getToken = () => store.get(TOKEN);
export const setToken = (t) => store.set(TOKEN, t);
export const getSchoolCtx = () => store.get(SCHOOL);
export const setSchoolCtx = (id) => store.set(SCHOOL, id == null ? null : String(id));

export class ApiError extends Error {
  constructor(status, data) { super((data && data.error) || `Erreur ${status}`); this.status = status; this.data = data; }
}

function headers(extra = {}) {
  const h = { ...extra };
  const t = getToken(); if (t) h.Authorization = `Bearer ${t}`;
  const s = getSchoolCtx(); if (s) h['X-School-Id'] = s;
  return h;
}

export async function api(path, { method = 'GET', body, form, raw } = {}) {
  const opts = { method, headers: headers(body !== undefined && !form ? { 'Content-Type': 'application/json' } : {}) };
  if (form) opts.body = form;
  else if (raw !== undefined) { opts.body = raw; opts.headers['Content-Type'] = 'text/csv'; }
  else if (body !== undefined) opts.body = JSON.stringify(body);
  const res = await fetch(`/api${path}`, opts);
  const ct = res.headers.get('content-type') || '';
  const data = ct.includes('json') ? await res.json() : await res.text();
  if (res.status === 401 && getToken() && !path.startsWith('/auth/login')) {
    setToken(null); window.location.href = '/connexion';
  }
  if (!res.ok) throw new ApiError(res.status, typeof data === 'object' ? data : { error: data });
  return data;
}

// Ouvre un fichier protégé (PDF, pièce jointe) dans un nouvel onglet
export async function openFile(path, filename) {
  const win = window.open('', '_blank');
  try {
    const res = await fetch(`/api${path}`, { headers: headers() });
    if (!res.ok) { const d = await res.json().catch(() => ({})); throw new Error(d.error || 'Fichier indisponible'); }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    if (win) win.location.href = url;
    else { const a = document.createElement('a'); a.href = url; a.download = filename || 'document'; a.click(); }
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  } catch (e) {
    if (win) win.close();
    throw e;
  }
}

export async function downloadFile(path, filename) {
  const res = await fetch(`/api${path}`, { headers: headers() });
  if (!res.ok) throw new Error('Téléchargement impossible');
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement('a'); a.href = url; a.download = filename; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
