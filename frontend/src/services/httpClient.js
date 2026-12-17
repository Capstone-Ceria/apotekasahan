// Klien HTTP tipis untuk komunikasi Frontend React -> Backend Express (/api/v1)

const RAW_BASE = import.meta.env.VITE_API_BASE_URL || 'http://localhost:5000/api/v1';
export const API_BASE_URL = RAW_BASE.replace(/\/$/, '');

const TOKEN_KEY = 'simaaf_token';
const USER_KEY = 'simaaf_user';

export function getAuthToken() {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setAuthSession(token, user) {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    if (user) localStorage.setItem(USER_KEY, JSON.stringify(user));
  } catch (e) {
    console.error('Gagal menyimpan sesi:', e);
  }
}

export function clearAuthSession() {
  try {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
  } catch {
    // abaikan
  }
}

export function getStoredUser() {
  try {
    const raw = localStorage.getItem(USER_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export async function apiRequest(path, { method = 'GET', body, query, skipAuth = false } = {}) {
  let url = `${API_BASE_URL}${path.startsWith('/') ? path : `/${path}`}`;
  if (query && typeof query === 'object') {
    const qs = new URLSearchParams();
    Object.entries(query).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '') {
        qs.set(k, String(v));
      }
    });
    const str = qs.toString();
    if (str) url += `?${str}`;
  }

  const headers = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (!skipAuth) {
    const token = getAuthToken();
    if (token) headers.Authorization = `Bearer ${token}`;
  }

  let res;
  try {
    res = await fetch(url, {
      method,
      headers,
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
  } catch {
    throw new Error('Tidak dapat terhubung ke server backend SIMAAF. Pastikan backend Express berjalan.');
  }

  let json = null;
  try {
    json = await res.json();
  } catch {
    json = null;
  }

  if (res.status === 401 && !skipAuth) {
    clearAuthSession();
    window.dispatchEvent(new CustomEvent('simaaf:unauthorized'));
  }

  if (!res.ok || (json && json.sukses === false)) {
    const detailMsg = Array.isArray(json?.detail) && json.detail.length > 0
      ? ` (${json.detail.map((d) => `${d.field}: ${d.pesan}`).join('; ')})`
      : '';
    const err = new Error((json?.pesan || `Permintaan gagal (HTTP ${res.status})`) + detailMsg);
    err.status = res.status;
    err.kode = json?.error_kode || 'ERR_HTTP';
    err.detail = json?.detail;
    throw err;
  }

  return json;
}
