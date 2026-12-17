'use strict';

const express = require('express');
const Joi = require('joi');
const { verifyPassword, buatTokenJwt, parseTtlDetik } = require('../auth');

const skemaLogin = Joi.object({
  email: Joi.string().trim().email({ tlds: { allow: false } }).required().messages({
    'any.required': 'Email wajib diisi',
    'string.empty': 'Email wajib diisi',
    'string.email': 'Format email tidak valid',
  }),
  password: Joi.string().min(1).required().messages({
    'any.required': 'Kata sandi wajib diisi',
    'string.empty': 'Kata sandi wajib diisi',
  }),
});

const BATAS_LOGIN_DEFAULT = Object.freeze({
  maksGagalPerAkun: 10, // per kombinasi IP + email
  maksGagalPerIp: 30, // per IP, untuk menahan tebakan ke banyak email
  jendelaMs: 15 * 60 * 1000,
  maksEntri: 5000,
});

/**
 * Pembatas percobaan login gagal (in-memory, cukup untuk satu instance server).
 * Hanya kegagalan yang dihitung; login sukses menghapus hitungan akun tersebut.
 */
function buatPembatasLogin(opsi = {}, sekarangFn = () => Date.now()) {
  const cfg = { ...BATAS_LOGIN_DEFAULT, ...opsi };
  const catatan = new Map();

  function ambil(kunci, now) {
    const e = catatan.get(kunci);
    if (!e || now >= e.reset) return null;
    return e;
  }

  function tambah(kunci, now) {
    const e = ambil(kunci, now);
    if (e) {
      e.jumlah += 1;
      return;
    }
    if (catatan.size >= cfg.maksEntri) {
      for (const [k, v] of catatan) {
        if (now >= v.reset) catatan.delete(k);
      }
      if (catatan.size >= cfg.maksEntri) catatan.delete(catatan.keys().next().value);
    }
    catatan.set(kunci, { jumlah: 1, reset: now + cfg.jendelaMs });
  }

  return {
    /** Mengembalikan detik tunggu bila diblokir, atau 0 bila boleh mencoba. */
    cek(ip, email) {
      const now = sekarangFn();
      for (const [kunci, maks] of [[`ip:${ip}`, cfg.maksGagalPerIp], [`akun:${ip}|${email}`, cfg.maksGagalPerAkun]]) {
        const e = ambil(kunci, now);
        if (e && e.jumlah >= maks) return Math.max(1, Math.ceil((e.reset - now) / 1000));
      }
      return 0;
    },
    gagal(ip, email) {
      const now = sekarangFn();
      tambah(`ip:${ip}`, now);
      tambah(`akun:${ip}|${email}`, now);
    },
    sukses(ip, email) {
      catatan.delete(`akun:${ip}|${email}`);
    },
  };
}

function buatRouterAuth({ repo, jwtSecret, jwtExpiresIn = '12h', auth, batasLogin } = {}) {
  const r = express.Router();
  const ttlDetik = parseTtlDetik(jwtExpiresIn);
  const pembatas = buatPembatasLogin(batasLogin);

  r.post('/auth/login', async (req, res, next) => {
    try {
      const { error, value } = skemaLogin.validate(req.body || {}, { abortEarly: false, stripUnknown: true });
      if (error) {
        return res.status(400).json({
          sukses: false,
          pesan: 'Validasi login gagal',
          error_kode: 'ERR_VALIDASI',
          detail: error.details.map((d) => ({ field: d.path.join('.'), pesan: d.message })),
        });
      }
      if (!repo || typeof repo.ambilPenggunaByEmail !== 'function') {
        return res.status(503).json({
          sukses: false,
          pesan: 'Layanan autentikasi belum tersedia',
          error_kode: 'AUTH_UNAVAILABLE',
        });
      }
      if (!jwtSecret) {
        return res.status(503).json({
          sukses: false,
          pesan: 'Konfigurasi JWT_SECRET belum diatur di server',
          error_kode: 'AUTH_UNAVAILABLE',
        });
      }

      const emailNorm = value.email.toLowerCase();
      const ip = req.ip || 'tanpa-ip';
      const tungguDetik = pembatas.cek(ip, emailNorm);
      if (tungguDetik > 0) {
        res.set('Retry-After', String(tungguDetik));
        return res.status(429).json({
          sukses: false,
          pesan: `Terlalu banyak percobaan login gagal. Coba lagi dalam ${Math.ceil(tungguDetik / 60)} menit`,
          error_kode: 'AUTH_TOO_MANY_ATTEMPTS',
        });
      }

      const pengguna = await repo.ambilPenggunaByEmail(emailNorm);
      if (!pengguna || !pengguna.is_active || !verifyPassword(value.password, pengguna.password_hash)) {
        pembatas.gagal(ip, emailNorm);
        return res.status(401).json({
          sukses: false,
          pesan: 'Email atau kata sandi tidak cocok',
          error_kode: 'AUTH_INVALID_CREDENTIALS',
        });
      }

      pembatas.sukses(ip, emailNorm);
      const user = {
        id: pengguna.id,
        nama: pengguna.nama,
        email: pengguna.email,
        role: pengguna.role,
      };
      const token = buatTokenJwt(
        { sub: user.id, nama: user.nama, email: user.email, role: user.role },
        jwtSecret,
        ttlDetik
      );

      return res.json({
        sukses: true,
        pesan: 'Login berhasil',
        data: { token, expires_in: ttlDetik, user },
      });
    } catch (err) {
      return next(err);
    }
  });

  if (auth && auth.wajibLogin) {
    r.get('/auth/me', auth.wajibLogin, (req, res) => {
      return res.json({
        sukses: true,
        pesan: 'Sesi aktif valid',
        data: req.user,
      });
    });
  }

  return r;
}

module.exports = { buatRouterAuth, buatPembatasLogin };
