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

function buatRouterAuth({ repo, jwtSecret, jwtExpiresIn = '12h', auth } = {}) {
  const r = express.Router();
  const ttlDetik = parseTtlDetik(jwtExpiresIn);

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
      const pengguna = await repo.ambilPenggunaByEmail(emailNorm);
      if (!pengguna || !pengguna.is_active || !verifyPassword(value.password, pengguna.password_hash)) {
        return res.status(401).json({
          sukses: false,
          pesan: 'Email atau kata sandi tidak cocok',
          error_kode: 'AUTH_INVALID_CREDENTIALS',
        });
      }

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

module.exports = { buatRouterAuth };
