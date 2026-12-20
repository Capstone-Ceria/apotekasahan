'use strict';

const crypto = require('node:crypto');

const SCRYPT_KEYLEN = 64;
const JWT_DEFAULT_TTL_DETIK = 12 * 60 * 60; // 12 jam

function hashPassword(plain) {
  if (typeof plain !== 'string' || plain.length === 0) {
    throw new Error('Kata sandi tidak boleh kosong');
  }
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(plain, salt, SCRYPT_KEYLEN).toString('hex');
  return `scrypt$${salt}$${hash}`;
}

function verifyPassword(plain, stored) {
  if (typeof plain !== 'string' || typeof stored !== 'string') return false;
  const bagian = stored.split('$');
  if (bagian.length !== 3 || bagian[0] !== 'scrypt') return false;
  const [, salt, hashHex] = bagian;
  if (!salt || !hashHex) return false;
  try {
    const derived = crypto.scryptSync(plain, salt, SCRYPT_KEYLEN);
    const expected = Buffer.from(hashHex, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

function base64UrlEncode(input) {
  const buf = Buffer.isBuffer(input) ? input : Buffer.from(String(input), 'utf8');
  return buf.toString('base64').replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}

function base64UrlDecode(str) {
  let s = String(str).replace(/-/g, '+').replace(/_/g, '/');
  while (s.length % 4 !== 0) s += '=';
  return Buffer.from(s, 'base64');
}

function parseTtlDetik(spec) {
  if (spec === undefined || spec === null || spec === '') return JWT_DEFAULT_TTL_DETIK;
  if (typeof spec === 'number' && Number.isFinite(spec) && spec > 0) return Math.trunc(spec);
  const s = String(spec).trim().toLowerCase();
  if (/^\d+$/.test(s)) return Math.max(60, Number(s));
  const m = /^(\d+)\s*([smhd])$/.exec(s);
  if (!m) return JWT_DEFAULT_TTL_DETIK;
  const val = Number(m[1]);
  const mult = { s: 1, m: 60, h: 3600, d: 86400 }[m[2]];
  return Math.max(60, val * mult);
}

function buatTokenJwt(payload, secret, ttlDetik = JWT_DEFAULT_TTL_DETIK) {
  if (!secret) throw new Error('JWT_SECRET wajib diisi');
  const now = Math.floor(Date.now() / 1000);
  const header = { alg: 'HS256', typ: 'JWT' };
  const body = { ...payload, iat: now, exp: now + parseTtlDetik(ttlDetik) };
  const bagianHeader = base64UrlEncode(JSON.stringify(header));
  const bagianBody = base64UrlEncode(JSON.stringify(body));
  const data = `${bagianHeader}.${bagianBody}`;
  const sig = crypto.createHmac('sha256', secret).update(data).digest();
  return `${data}.${base64UrlEncode(sig)}`;
}

function verifikasiTokenJwt(token, secret) {
  if (!token || typeof token !== 'string' || !secret) return null;
  const bagian = token.split('.');
  if (bagian.length !== 3) return null;
  const [h, b, s] = bagian;
  const data = `${h}.${b}`;
  try {
    const expected = crypto.createHmac('sha256', secret).update(data).digest();
    const received = base64UrlDecode(s);
    if (expected.length !== received.length || !crypto.timingSafeEqual(expected, received)) {
      return null;
    }
    const header = JSON.parse(base64UrlDecode(h).toString('utf8'));
    if (header.alg !== 'HS256') return null;
    const payload = JSON.parse(base64UrlDecode(b).toString('utf8'));
    const now = Math.floor(Date.now() / 1000);
    if (typeof payload.exp === 'number' && payload.exp <= now) return null;
    return payload;
  } catch {
    return null;
  }
}

function ekstrakBearerToken(req) {
  const authHeader = req.get && req.get('Authorization');
  if (!authHeader || typeof authHeader !== 'string') return null;
  const m = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
  return m ? m[1].trim() : null;
}

const CEK_PENGGUNA_TTL_MS = 30 * 1000;

/**
 * Cek akun di database dengan cache singkat. Token JWT berlaku 12 jam, jadi tanpa cek ini
 * akun yang dinonaktifkan atau diturunkan perannya tetap bisa mengakses API sampai token habis.
 * Cache 30 detik menjaga query ke database tetap ringan.
 */
function buatCekPengguna(repo, { ttlMs = CEK_PENGGUNA_TTL_MS, sekarangFn = () => Date.now() } = {}) {
  if (!repo || typeof repo.ambilPenggunaById !== 'function') return null;
  const cache = new Map();
  return async function cekPengguna(id) {
    const kunci = String(id);
    const now = sekarangFn();
    const tersimpan = cache.get(kunci);
    if (tersimpan && now < tersimpan.kedaluwarsa) return tersimpan.nilai;
    const p = await repo.ambilPenggunaById(id);
    const nilai = p && p.is_active !== false ? { nama: p.nama, email: p.email, role: p.role } : null;
    if (cache.size > 1000) cache.clear();
    cache.set(kunci, { nilai, kedaluwarsa: now + ttlMs });
    return nilai;
  };
}

function buatMiddlewareAuth({ jwtSecret, repo, cekPenggunaTtlMs } = {}) {
  const cekPengguna = buatCekPengguna(repo, cekPenggunaTtlMs ? { ttlMs: cekPenggunaTtlMs } : {});

  async function pasangUserDariToken(req) {
    if (req.user) return req.user;
    if (req._authSudahDicek) return null;
    req._authSudahDicek = true;
    if (!jwtSecret) return null;
    const token = ekstrakBearerToken(req);
    if (!token) return null;
    const payload = verifikasiTokenJwt(token, jwtSecret);
    if (!payload || !payload.sub || !payload.role) return null;
    let user = {
      id: payload.sub,
      nama: payload.nama || 'Petugas Apotek',
      email: payload.email || null,
      role: payload.role,
    };
    if (cekPengguna) {
      const terkini = await cekPengguna(payload.sub);
      if (!terkini) return null; // akun dihapus / dinonaktifkan
      // Peran dan nama mengikuti database, bukan isi token lama
      user = { ...user, nama: terkini.nama || user.nama, email: terkini.email ?? user.email, role: terkini.role };
    }
    req.user = user;
    return req.user;
  }

  const tolak401 = (res) => res.status(401).json({
    sukses: false,
    pesan: 'Sesi tidak valid, silakan login ulang',
    error_kode: 'AUTH_REQUIRED',
  });

  return {
    pasangUserOpsional(req, _res, next) {
      pasangUserDariToken(req).then(() => next(), next);
    },

    wajibLogin(req, res, next) {
      pasangUserDariToken(req).then((user) => (user ? next() : tolak401(res)), next);
    },
    wajibAdmin(req, res, next) {
      pasangUserDariToken(req).then((user) => {
        if (!user) return tolak401(res);
        if (user.role !== 'admin') {
          return res.status(403).json({
            sukses: false,
            pesan: 'Hanya admin yang boleh mengakses fitur ini',
            error_kode: 'AUTH_FORBIDDEN',
          });
        }
        return next();
      }, next);
    },
  };
}

module.exports = {
  hashPassword,
  verifyPassword,
  parseTtlDetik,
  buatTokenJwt,
  verifikasiTokenJwt,
  ekstrakBearerToken,
  buatMiddlewareAuth,
};
