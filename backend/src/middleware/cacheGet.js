'use strict';

// Middleware cache in-memory ber-TTL singkat untuk endpoint GET JSON di /api/v1.
// Tujuan: menghemat query berulang ke Supabase PostgreSQL tanpa menyajikan data basi.

const DEFAULT_TTL_MS = 15_000;
const MASTER_TTL_MS = 60_000;
const DEFAULT_MAX_ENTRIES = 200;

const MASTER_PREFIXES = [
  '/obat',
  '/distributor',
  '/pengaturan',
  '/kalender/hari-libur',
  '/transaksi-keluar',
];

const EXCLUDED_GET_PREFIXES = [
  '/health',
  '/auth',
  '/kalender/export.ics',
  '/kalender/ekspor-ics',
];

const EXCLUDED_MUTATION_PATHS = [
  '/auth/login',
  '/risiko/simulasi',
];

function normalisasiPath(req) {
  const pathTanpaQuery = (req.path || '/').replace(/\/+$/, '') || '/';
  const url = new URL(req.originalUrl || pathTanpaQuery, 'http://localhost');
  const params = Array.from(url.searchParams.entries()).sort(([a], [b]) => a.localeCompare(b));
  const qs = new URLSearchParams(params).toString();
  return {
    path: pathTanpaQuery,
    kunciUrl: qs ? `${pathTanpaQuery}?${qs}` : pathTanpaQuery,
  };
}

function ttlUntukPath(path, defaultTtlMs, masterTtlMs) {
  if (MASTER_PREFIXES.some((p) => path === p || path.startsWith(`${p}/`))) {
    return masterTtlMs;
  }
  return defaultTtlMs;
}

function dikecualikanGet(path) {
  return EXCLUDED_GET_PREFIXES.some((p) => path === p || path.startsWith(`${p}/`));
}

function prefixInvalidasiUntukMutasi(path) {
  if (path === '/kalender/catatan' || path.startsWith('/kalender/catatan/')) {
    return ['/kalender/catatan'];
  }
  if (path === '/pengaturan/rak') return ['/pengaturan/rak'];
  if (path === '/pengaturan/profil') return ['/pengaturan/profil'];
  if (path === '/pengaturan/kategori') return ['/pengaturan/kategori'];
  if (path === '/pengaturan/sop') return ['/pengaturan/sop'];
  if (path === '/pengaturan/akses-karyawan') return ['/pengaturan/akses-karyawan'];
  if (path === '/pengaturan' || path.startsWith('/pengaturan/')) {
    return ['/pengaturan', '/batches', '/pengingat', '/kalender/milestones', '/dashboard/analitik'];
  }
  if (path === '/distributor' || path.startsWith('/distributor/')) {
    return ['/distributor', '/pengaturan/aturan-retur', '/batches', '/pengingat', '/kalender/milestones', '/dashboard/analitik'];
  }
  if (path === '/obat' || path.startsWith('/obat/')) {
    return ['/obat', '/batches', '/dashboard/analitik'];
  }
  if (
    path === '/batches' || path.startsWith('/batches/') ||
    path === '/batch' || path.startsWith('/batch/') ||
    path === '/retur' || path.startsWith('/retur/') ||
    path === '/penyesuaian-stok' || path.startsWith('/penyesuaian-stok/') ||
    path === '/risiko/hitung-ulang' || path === '/risiko/hitung-ulang-malam'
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
  return null; // fallback: bersihkan semua
}

function buatCacheGet({
  aktif = true,
  ttlMs = DEFAULT_TTL_MS,
  masterTtlMs = MASTER_TTL_MS,
  maxEntries = DEFAULT_MAX_ENTRIES,
  sekarangFn = () => Date.now(),
} = {}) {
  const store = new Map();
  let hits = 0;
  let misses = 0;

  function bersihkanSemua() {
    store.clear();
  }

  function hapusPrefix(prefixes) {
    if (!Array.isArray(prefixes) || prefixes.length === 0) {
      store.clear();
      return;
    }
    for (const [kunci, entri] of store.entries()) {
      const p = entri.path;
      if (prefixes.some((pref) => p === pref || p.startsWith(`${pref}/`))) {
        store.delete(kunci);
      }
    }
  }

  function simpan(kunci, path, bodyJson, ttlEfektif) {
    if (store.has(kunci)) {
      store.delete(kunci);
    } else if (store.size >= maxEntries) {
      const oldestKey = store.keys().next().value;
      if (oldestKey !== undefined) store.delete(oldestKey);
    }
    const now = sekarangFn();
    store.set(kunci, {
      path,
      payload: typeof bodyJson === 'string' ? bodyJson : JSON.stringify(bodyJson),
      savedAt: now,
      expiresAt: now + ttlEfektif,
    });
  }

  function statistik() {
    return {
      aktif,
      entries: store.size,
      hits,
      misses,
      ttlMs,
      masterTtlMs,
    };
  }

  function middleware(req, res, next) {
    if (!aktif) return next();

    const { path, kunciUrl } = normalisasiPath(req);
    const method = String(req.method || 'GET').toUpperCase();

    // Mutasi: invalidasi cache secara sinkron saat respons 2xx dikirim
    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) {
      if (EXCLUDED_MUTATION_PATHS.includes(path)) return next();

      let sudahInvalidasi = false;
      const jalankanInvalidasi = () => {
        if (sudahInvalidasi) return;
        if (res.statusCode >= 200 && res.statusCode < 300) {
          sudahInvalidasi = true;
          const prefixes = prefixInvalidasiUntukMutasi(path);
          if (prefixes === null) bersihkanSemua();
          else hapusPrefix(prefixes);
        }
      };

      const origJson = res.json.bind(res);
      res.json = (body) => {
        jalankanInvalidasi();
        return origJson(body);
      };
      const origSend = res.send.bind(res);
      res.send = (body) => {
        jalankanInvalidasi();
        return origSend(body);
      };
      return next();
    }

    if (method !== 'GET' || dikecualikanGet(path)) {
      return next();
    }

    // Hanya cache request yang sudah memiliki identitas user (agar 401 tidak pernah terbypass)
    if (!req.user || !req.user.role) {
      res.setHeader('X-Cache', 'BYPASS');
      return next();
    }

    const cacheControl = String(req.get('Cache-Control') || '').toLowerCase();
    const bypassDiminta = cacheControl.includes('no-cache') || req.get('X-Bypass-Cache') === '1';
    const kunci = `${req.user.role}:${kunciUrl}`;
    const now = sekarangFn();

    if (!bypassDiminta && store.has(kunci)) {
      const entri = store.get(kunci);
      if (now < entri.expiresAt) {
        hits += 1;
        // Refresh urutan LRU
        store.delete(kunci);
        store.set(kunci, entri);
        res.setHeader('X-Cache', 'HIT');
        res.setHeader('X-Cache-Age', String(Math.max(0, Math.floor((now - entri.savedAt) / 1000))));
        return res.status(200).type('application/json').send(entri.payload);
      }
      store.delete(kunci);
    }

    misses += 1;
    res.setHeader('X-Cache', bypassDiminta ? 'BYPASS' : 'MISS');
    const ttlEfektif = ttlUntukPath(path, ttlMs, masterTtlMs);
    const origJson = res.json.bind(res);
    res.json = (body) => {
      if (res.statusCode === 200 && body && body.sukses !== false) {
        try {
          simpan(kunci, path, body, ttlEfektif);
        } catch {
          // Jangan ganggu respons utama bila serialisasi gagal
        }
      }
      return origJson(body);
    };

    return next();
  }

  return {
    middleware,
    bersihkanSemua,
    hapusPrefix,
    statistik,
  };
}

module.exports = {
  buatCacheGet,
  prefixInvalidasiUntukMutasi,
  DEFAULT_TTL_MS,
  MASTER_TTL_MS,
};
