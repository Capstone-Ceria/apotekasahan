'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const request = require('supertest');
const { bacaJwtSecret, bacaAsalCors, bacaIzinHeaderPeran, JWT_FALLBACK_DEV } = require('../src/konfigurasiServer');
const { buatRouterAuth, buatPembatasLogin } = require('../src/routes/auth');
const { hashPassword } = require('../src/auth');
const { ambilPasswordSeed } = require('../db/migrateSupabase');

const loggerSenyap = { warn() {}, error() {}, info() {}, log() {} };
const DB = 'postgres://u:p@db.example.supabase.co:5432/postgres';

test('keamanan: JWT_SECRET wajib saat production atau DATABASE_URL terisi', () => {
  assert.throws(() => bacaJwtSecret({ NODE_ENV: 'production' }, loggerSenyap), /JWT_SECRET wajib/);
  assert.throws(() => bacaJwtSecret({ DATABASE_URL: DB }, loggerSenyap), /JWT_SECRET wajib/);
  assert.throws(() => bacaJwtSecret({ JWT_SECRET: JWT_FALLBACK_DEV }, loggerSenyap), /fallback/);
  assert.equal(bacaJwtSecret({ DATABASE_URL: DB, JWT_SECRET: '  rahasia-yang-cukup-panjang-sekali-123  ' }, loggerSenyap), 'rahasia-yang-cukup-panjang-sekali-123');
  // Uji lokal tanpa database tetap boleh memakai fallback
  assert.equal(bacaJwtSecret({}, loggerSenyap), JWT_FALLBACK_DEV);
});

test('keamanan: header X-Peran dilarang saat deploy', () => {
  assert.throws(() => bacaIzinHeaderPeran({ IZINKAN_HEADER_PERAN: 'true', DATABASE_URL: DB }), /dilarang/);
  assert.throws(() => bacaIzinHeaderPeran({ IZINKAN_HEADER_PERAN: 'TRUE', NODE_ENV: 'production' }), /dilarang/);
  assert.equal(bacaIzinHeaderPeran({ IZINKAN_HEADER_PERAN: 'true' }), true);
  assert.equal(bacaIzinHeaderPeran({ DATABASE_URL: DB }), false);
});

test('keamanan: CORS_ORIGIN menambah varian www/non-www dan menormalisasi origin', () => {
  assert.deepEqual(bacaAsalCors('https://demosimaaf.web.id', loggerSenyap), [
    'https://demosimaaf.web.id',
    'https://www.demosimaaf.web.id',
  ]);
  assert.deepEqual(bacaAsalCors('https://www.demosimaaf.web.id/ , http://localhost:5173', loggerSenyap), [
    'https://www.demosimaaf.web.id',
    'https://demosimaaf.web.id',
    'http://localhost:5173',
  ]);
  assert.deepEqual(bacaAsalCors('https://simaaf.vercel.app,https://www.simaaf.vercel.app', loggerSenyap), [
    'https://simaaf.vercel.app',
    'https://www.simaaf.vercel.app',
  ]);
  assert.deepEqual(bacaAsalCors('', loggerSenyap), []);
  assert.deepEqual(bacaAsalCors('bukan url', loggerSenyap), []);
});

test('keamanan: seed akun awal wajib password dari env yang tidak lemah', () => {
  const akun = { envPassword: 'SEED_ADMIN_PASSWORD', email: 'admin@apotek.local' };
  assert.throws(() => ambilPasswordSeed(akun, {}), /wajib diisi/);
  assert.throws(() => ambilPasswordSeed(akun, { SEED_ADMIN_PASSWORD: 'admin123' }), /terlalu lemah/);
  assert.throws(() => ambilPasswordSeed(akun, { SEED_ADMIN_PASSWORD: 'pendek' }), /terlalu lemah/);
  assert.equal(ambilPasswordSeed(akun, { SEED_ADMIN_PASSWORD: 'Apotek-Asahan-2026!' }), 'Apotek-Asahan-2026!');
});

function buatAppLogin(batasLogin) {
  const pengguna = {
    id: 1,
    nama: 'Admin',
    email: 'admin@apotek.local',
    role: 'admin',
    is_active: true,
    password_hash: hashPassword('Benar-Sekali-123'),
  };
  const repo = { ambilPenggunaByEmail: async (email) => (email === pengguna.email ? pengguna : null) };
  const app = express();
  app.use(express.json());
  app.use('/api/v1', buatRouterAuth({ repo, jwtSecret: 'rahasia-uji-yang-cukup-panjang-123456', batasLogin }));
  return app;
}

test('keamanan: login diblokir 429 setelah terlalu banyak percobaan gagal', async () => {
  const app = buatAppLogin({ maksGagalPerAkun: 3, maksGagalPerIp: 100 });
  const salah = { email: 'admin@apotek.local', password: 'salah' };
  for (let i = 0; i < 3; i += 1) {
    await request(app).post('/api/v1/auth/login').send(salah).expect(401);
  }
  const blok = await request(app).post('/api/v1/auth/login').send(salah).expect(429);
  assert.equal(blok.body.error_kode, 'AUTH_TOO_MANY_ATTEMPTS');
  assert.ok(Number(blok.headers['retry-after']) > 0);
  // Password benar pun ditolak selama masa blokir
  await request(app).post('/api/v1/auth/login').send({ ...salah, password: 'Benar-Sekali-123' }).expect(429);
});

test('keamanan: login sukses mereset hitungan gagal akun', async () => {
  const app = buatAppLogin({ maksGagalPerAkun: 3, maksGagalPerIp: 100 });
  const salah = { email: 'admin@apotek.local', password: 'salah' };
  await request(app).post('/api/v1/auth/login').send(salah).expect(401);
  await request(app).post('/api/v1/auth/login').send(salah).expect(401);
  await request(app).post('/api/v1/auth/login').send({ ...salah, password: 'Benar-Sekali-123' }).expect(200);
  await request(app).post('/api/v1/auth/login').send(salah).expect(401);
  await request(app).post('/api/v1/auth/login').send(salah).expect(401);
  await request(app).post('/api/v1/auth/login').send(salah).expect(401);
});

test('keamanan: pembatas per IP menahan tebakan ke banyak email dan kedaluwarsa setelah jendela', () => {
  let now = 0;
  const p = buatPembatasLogin({ maksGagalPerAkun: 100, maksGagalPerIp: 2, jendelaMs: 1000 }, () => now);
  p.gagal('1.1.1.1', 'a@x.id');
  p.gagal('1.1.1.1', 'b@x.id');
  assert.ok(p.cek('1.1.1.1', 'c@x.id') > 0);
  assert.equal(p.cek('2.2.2.2', 'c@x.id'), 0);
  now = 1000;
  assert.equal(p.cek('1.1.1.1', 'c@x.id'), 0);
});
