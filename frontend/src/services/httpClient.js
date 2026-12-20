// Klien HTTP untuk komunikasi Frontend React -> Backend Express (/api/v1)
// Dilengkapi cache L1 Memori + L2 IndexedDB (Stale-While-Revalidate),
// deduplikasi request paralel, invalidasi mutasi otomatis, & fallback baca-saja saat offline.

import {
  getCacheEntry,
  setCacheEntry,
  invalidateCachePrefixes,
  clearAllCache,
  getCacheStats,
  DEFAULT_MAX_AGE_MS,
} from './cacheStore';

const RAW_BASE = import.meta.env.VITE_API_BASE_URL || 'http://localhost:5000/api/v1';
export const API_BASE_URL = RAW_BASE.replace(/\/$/, '');

const TOKEN_KEY = 'simaaf_token';
const USER_KEY = 'simaaf_user';

const MASTER_CACHE_PREFIXES = ['/obat', '/distributor', '/pengaturan', '/kalender/hari-libur', '/transaksi-keluar'];
const NO_CACHE_GET_PREFIXES = ['/auth', '/health', '/kalender/export.ics', '/kalender/ekspor-ics'];
// Ekstraksi OCR hanya membaca berkas (tidak mengubah data), jadi tidak perlu membersihkan cache.
const NO_INVALIDATE_MUTATION_PATHS = ['/auth/login', '/risiko/simulasi', '/faktur/ekstrak'];

const DEFAULT_DYNAMIC_FRESH_MS = 30_000;
const DEFAULT_MASTER_FRESH_MS = 120_000;

const inFlightMap = new Map();
const revalidatingSet = new Set();

function dispatchBrowserEvent(name, detail = {}) {
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    window.dispatchEvent(new CustomEvent(name, { detail }));
  }
}

export function getAuthToken() {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function isStoredTokenTimeValid() {
  const token = getAuthToken();
  if (!token) return false;
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return false;
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), '=');
    const payload = JSON.parse(atob(padded));
    if (typeof payload.exp === 'number') {
      return payload.exp * 1000 > Date.now();
    }
    return true;
  } catch {
    return false;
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
  // Bersihkan seluruh cache browser agar data akun/peran sebelumnya tidak tertinggal
  clearAllCache().catch(() => {});
  inFlightMap.clear();
  revalidatingSet.clear();
}

export function getStoredUser() {
  try {
    const raw = localStorage.getItem(USER_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function getCurrentCacheScope() {
  const user = getStoredUser();
  if (!user) return 'anon';
  return `${user.id ?? '0'}:${user.role || 'user'}`;
}

export async function getLocalCacheStats() {
  return getCacheStats(getCurrentCacheScope());
}

export async function clearLocalApiCache() {
  inFlightMap.clear();
  revalidatingSet.clear();
  await clearAllCache();
}

function normalizePath(path) {
  const p = path.startsWith('/') ? path : `/${path}`;
  return p.replace(/\/+$/, '') || '/';
}

function buildCanonicalUrl(path, query) {
  const normPath = normalizePath(path);
  let url = `${API_BASE_URL}${normPath}`;
  let canonicalKey = normPath;

  if (query && typeof query === 'object') {
    const entries = Object.entries(query)
      .filter(([, v]) => v !== undefined && v !== null && v !== '')
      .sort(([a], [b]) => a.localeCompare(b));
    if (entries.length > 0) {
      const qs = new URLSearchParams();
      entries.forEach(([k, v]) => qs.set(k, String(v)));
      const str = qs.toString();
      if (str) {
        url += `?${str}`;
        canonicalKey += `?${str}`;
      }
    }
  }
  return { url, normPath, canonicalKey };
}

function shouldCacheGet(normPath, cacheOpt) {
  if (cacheOpt === false) return false;
  if (NO_CACHE_GET_PREFIXES.some((p) => normPath === p || normPath.startsWith(`${p}/`))) {
    return false;
  }
  return true;
}

function resolveCachePolicy(normPath, cacheOpt) {
  const isMaster = MASTER_CACHE_PREFIXES.some((p) => normPath === p || normPath.startsWith(`${p}/`));
  const defaultFresh = isMaster ? DEFAULT_MASTER_FRESH_MS : DEFAULT_DYNAMIC_FRESH_MS;
  if (cacheOpt && typeof cacheOpt === 'object') {
    return {
      freshMs: Number(cacheOpt.freshMs) >= 0 ? Number(cacheOpt.freshMs) : defaultFresh,
      maxAgeMs: Number(cacheOpt.maxAgeMs) > 0 ? Number(cacheOpt.maxAgeMs) : DEFAULT_MAX_AGE_MS,
    };
  }
  return { freshMs: defaultFresh, maxAgeMs: DEFAULT_MAX_AGE_MS };
}

function invalidationPrefixesForMutation(normPath) {
  if (normPath === '/kalender/catatan' || normPath.startsWith('/kalender/catatan/')) {
    return ['/kalender/catatan'];
  }
  if (normPath === '/pengaturan/rak') return ['/pengaturan/rak'];
  if (normPath === '/pengaturan/profil') return ['/pengaturan/profil'];
  if (normPath === '/pengaturan/kategori') return ['/pengaturan/kategori'];
  if (normPath === '/pengaturan/sop') return ['/pengaturan/sop'];
  if (normPath === '/pengaturan/akses-karyawan') return ['/pengaturan/akses-karyawan'];
  if (normPath === '/pengaturan' || normPath.startsWith('/pengaturan/')) {
    return ['/pengaturan', '/distributor', '/batches', '/pengingat', '/kalender/milestones', '/dashboard/analitik'];
  }
  if (normPath === '/distributor' || normPath.startsWith('/distributor/')) {
    return ['/distributor', '/pengaturan/aturan-retur', '/batches', '/pengingat', '/kalender/milestones', '/dashboard/analitik'];
  }
  if (normPath === '/obat' || normPath.startsWith('/obat/')) {
    return ['/obat', '/batches', '/dashboard/analitik'];
  }
  if (
    normPath === '/batches' || normPath.startsWith('/batches/') ||
    normPath === '/batch' || normPath.startsWith('/batch/') ||
    normPath === '/retur' || normPath.startsWith('/retur/') ||
    normPath === '/penyesuaian-stok' || normPath.startsWith('/penyesuaian-stok/') ||
    normPath === '/risiko/hitung-ulang' || normPath === '/risiko/hitung-ulang-malam'
  ) {
    return [
      '/batches',
      '/obat',
      '/pengingat',
      '/dashboard/analitik',
      '/kalender/milestones',
      '/retur',
      '/pembuangan',
      '/penyesuaian-stok',
    ];
  }
  return []; // kosong = bersihkan semua prefix pada scope aktif
}

async function performNetworkFetch(url, { method, body, skipAuth, bypassServerCache, timeoutMs }) {
  const headers = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (bypassServerCache) {
    headers['Cache-Control'] = 'no-cache';
    headers['X-Bypass-Cache'] = '1';
  }
  if (!skipAuth) {
    const token = getAuthToken();
    if (token) headers.Authorization = `Bearer ${token}`;
  }

  // timeoutMs opsional: permintaan panjang (mis. OCR) dibatalkan agar UI tidak menunggu selamanya
  const ctrl = timeoutMs > 0 && typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
  let res;
  try {
    res = await fetch(url, {
      method,
      headers,
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      ...(ctrl ? { signal: ctrl.signal } : {}),
    });
  } catch (e) {
    if (timer) clearTimeout(timer);
    if (ctrl && e && e.name === 'AbortError') {
      const err = new Error('Server terlalu lama merespons. Coba lagi beberapa saat atau isi data secara manual.');
      err.status = 504;
      err.kode = 'ERR_TIMEOUT';
      throw err;
    }
    const err = new Error('Tidak dapat terhubung ke server backend SIMAAF. Pastikan backend Express berjalan.');
    err.isNetworkError = true;
    throw err;
  }
  if (timer) clearTimeout(timer);

  let json = null;
  try {
    json = await res.json();
  } catch {
    json = null;
  }

  if (res.status === 401 && !skipAuth) {
    clearAuthSession();
    dispatchBrowserEvent('simaaf:unauthorized');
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

export async function apiRequest(
  path,
  { method = 'GET', body, query, skipAuth = false, cache = true, forceRefresh = false, timeoutMs } = {}
) {
  const upperMethod = String(method || 'GET').toUpperCase();
  const { url, normPath, canonicalKey } = buildCanonicalUrl(path, query);
  const scope = getCurrentCacheScope();
  const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;

  // Mode baca-saja saat offline: blokir mutasi agar stok tidak konflik antar shift
  if (upperMethod !== 'GET' && isOffline) {
    const err = new Error(
      'Perangkat sedang offline (Mode Baca-Saja). Simpan, retur, dan opname memerlukan koneksi internet agar data stok tidak bentrok.'
    );
    err.isNetworkError = true;
    err.isOfflineBlocked = true;
    throw err;
  }

  // ---- Alur GET dengan L1/L2 Cache (Stale-While-Revalidate + Dedupe + Offline Fallback) ----
  if (upperMethod === 'GET' && shouldCacheGet(normPath, cache)) {
    const policy = resolveCachePolicy(normPath, cache);
    const cached = !forceRefresh ? await getCacheEntry(scope, canonicalKey) : null;
    const now = Date.now();

    if (cached) {
      // 1) Cache masih segar -> kembalikan instan
      if (now < cached.freshUntil) {
        return cached.data;
      }

      // 2) Sedang offline -> langsung pakai cache (mode baca-saja)
      if (isOffline) {
        dispatchBrowserEvent('simaaf:cache-fallback', {
          path: normPath,
          lastSyncedAt: cached.savedAt,
          offline: true,
        });
        return cached.data;
      }

      // 3) Cache basi tapi online -> kembalikan instan (SWR), revalidasi di latar belakang
      const revalKey = `${scope}::${canonicalKey}`;
      if (!revalidatingSet.has(revalKey)) {
        revalidatingSet.add(revalKey);
        performNetworkFetch(url, { method: 'GET', skipAuth, bypassServerCache: false })
          .then(async (freshJson) => {
            const prevStr = JSON.stringify(cached.data);
            const nextStr = JSON.stringify(freshJson);
            const saved = await setCacheEntry(scope, canonicalKey, {
              path: normPath,
              data: freshJson,
              freshMs: policy.freshMs,
              maxAgeMs: policy.maxAgeMs,
            });
            dispatchBrowserEvent('simaaf:cache-online', { path: normPath, lastSyncedAt: saved.savedAt });
            if (prevStr !== nextStr) {
              dispatchBrowserEvent('simaaf:cache-updated', { path: normPath, savedAt: saved.savedAt });
            }
          })
          .catch((err) => {
            if (err?.isNetworkError) {
              dispatchBrowserEvent('simaaf:cache-fallback', {
                path: normPath,
                lastSyncedAt: cached.savedAt,
                offline: true,
              });
            }
          })
          .finally(() => {
            revalidatingSet.delete(revalKey);
          });
      }
      return cached.data;
    }

    // Cache MISS atau forceRefresh -> deduplikasi request paralel
    const flightKey = `${scope}::${canonicalKey}::${forceRefresh ? '1' : '0'}`;
    if (inFlightMap.has(flightKey)) {
      return inFlightMap.get(flightKey);
    }

    const reqPromise = (async () => {
      try {
        const json = await performNetworkFetch(url, {
          method: 'GET',
          skipAuth,
          bypassServerCache: forceRefresh,
        });
        const saved = await setCacheEntry(scope, canonicalKey, {
          path: normPath,
          data: json,
          freshMs: policy.freshMs,
          maxAgeMs: policy.maxAgeMs,
        });
        dispatchBrowserEvent('simaaf:cache-online', { path: normPath, lastSyncedAt: saved.savedAt });
        return json;
      } catch (err) {
        // Jika forceRefresh gagal karena jaringan, coba jatuh kembali ke entri cache terakhir
        if (err?.isNetworkError) {
          const fallback = await getCacheEntry(scope, canonicalKey);
          if (fallback) {
            dispatchBrowserEvent('simaaf:cache-fallback', {
              path: normPath,
              lastSyncedAt: fallback.savedAt,
              offline: true,
            });
            return fallback.data;
          }
        }
        throw err;
      } finally {
        inFlightMap.delete(flightKey);
      }
    })();

    inFlightMap.set(flightKey, reqPromise);
    return reqPromise;
  }

  // ---- Alur non-cache GET (/auth/me, /health) & Mutasi (POST/PUT/PATCH/DELETE) ----
  const json = await performNetworkFetch(url, {
    method: upperMethod,
    body,
    skipAuth,
    bypassServerCache: forceRefresh,
    timeoutMs,
  });

  if (upperMethod !== 'GET' && !NO_INVALIDATE_MUTATION_PATHS.includes(normPath)) {
    const prefixes = invalidationPrefixesForMutation(normPath);
    await invalidateCachePrefixes(scope, prefixes);
  }

  return json;
}
