'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const { buatApp } = require('../src/app');
const { hashPassword } = require('../src/auth');
const { buatBisnis, buatRepoMemori, buatKlienStub } = require('../src/bisnis');
const { loggerSenyap } = require('../test-support/fixture');

const JWT_SECRET = 'rahasia-uji-cache-simaaf-2026';

function buatAppDenganCache({ ttlMs = 15_000, masterTtlMs = 60_000, sekarangFn } = {}) {
  const repo = buatRepoMemori({
    pengaturan: {
      tanggal_acuan: '2026-10-31',
      stok_minimum_default: '10',
      batas_kedaluwarsa_warning_hari: '90',
      batas_retur_warning_hari: '30',
    },
    pengguna: [
      { id: 1, nama: 'Pemilik', email: 'admin@apotek.local', password_hash: hashPassword('admin123'), role: 'admin', is_active: true },
      { id: 2, nama: 'Karyawan', email: 'karyawan@apotek.local', password_hash: hashPassword('karyawan123'), role: 'karyawan', is_active: true },
    ],
    distributor: [
      { id: 'D01', kode: 'D01', nama: 'Distributor A', aturan_retur_bulan: 3, is_active: true },
    ],
    aturan_retur: [
      { id: 1, distributor_id: 'D01', bulan_sebelum_kedaluwarsa: 3, keterangan: null },
    ],
    obat: [
      { id: 1, kode_obat: 'OBT001', nama_obat: 'Paracetamol 500mg', kategori: 'Analgesik', satuan: 'box', harga_beli_ref: 70000, perlu_resep: false, stok_minimum: 10, distributor_id: 'D01', is_active: true },
    ],
    batch: [
      {
        id: 'B00001',
        obat_id: 1,
        distributor_id: 'D01',
        nomor_batch: 'PCM-01',
        tanggal_masuk: '2026-01-10',
        tanggal_kedaluwarsa: '2027-06-30',
        batas_retur: '2027-03-30',
        status_retur: 'bisa_diretur',
        jumlah_awal: 20,
        jumlah_saat_ini: 15,
        harga_beli_satuan: 70000,
        status_aktif: true,
        status_risiko: 'rendah',
        skor_risiko: 0.12,
      },
    ],
  });

  // Lacak berapa kali daftarDistributor dipanggil untuk membuktikan HIT tidak menyentuh repo
  let hitungQueryDistributor = 0;
  const origDaftarDistributor = repo.daftarDistributor.bind(repo);
  repo.daftarDistributor = async (...args) => {
    hitungQueryDistributor += 1;
    return origDaftarDistributor(...args);
  };

  const bisnis = buatBisnis({ repo, prediksi: buatKlienStub(), logger: loggerSenyap });
  const app = buatApp({
    bisnis,
    repo,
    jwtSecret: JWT_SECRET,
    cacheOpsi: { aktif: true, ttlMs, masterTtlMs, ...(sekarangFn ? { sekarangFn } : {}) },
    logger: loggerSenyap,
  });

  const login = async (email, password) => {
    const res = await request(app).post('/api/v1/auth/login').send({ email, password }).expect(200);
    return res.body.data.token;
  };

  return { app, repo, login, getHitungQueryDistributor: () => hitungQueryDistributor };
}

test('Cache GET backend: MISS -> HIT menghemat query repo, BYPASS saat Cache-Control: no-cache, dan 401 tak pernah terbypass', async () => {
  const { app, login, getHitungQueryDistributor } = buatAppDenganCache();
  const tokenAdmin = await login('admin@apotek.local', 'admin123');

  // Tanpa token -> harus tetap 401 walaupun nanti ada cache
  await request(app).get('/api/v1/distributor').expect(401);

  // GET pertama -> MISS (memanggil repo)
  const r1 = await request(app)
    .get('/api/v1/distributor')
    .set('Authorization', `Bearer ${tokenAdmin}`)
    .expect(200);
  assert.equal(r1.headers['x-cache'], 'MISS');
  assert.equal(getHitungQueryDistributor(), 1);

  // GET kedua -> HIT (tidak memanggil repo lagi)
  const r2 = await request(app)
    .get('/api/v1/distributor')
    .set('Authorization', `Bearer ${tokenAdmin}`)
    .expect(200);
  assert.equal(r2.headers['x-cache'], 'HIT');
  assert.equal(getHitungQueryDistributor(), 1);
  assert.deepEqual(r2.body, r1.body);

  // Tanpa token setelah cache terisi -> tetap 401
  await request(app).get('/api/v1/distributor').expect(401);

  // Cache-Control: no-cache -> BYPASS (memanggil repo ulang)
  const r3 = await request(app)
    .get('/api/v1/distributor')
    .set('Authorization', `Bearer ${tokenAdmin}`)
    .set('Cache-Control', 'no-cache')
    .expect(200);
  assert.equal(r3.headers['x-cache'], 'BYPASS');
  assert.equal(getHitungQueryDistributor(), 2);
});

test('Cache GET backend: isolasi peran admin vs karyawan tidak saling bocor', async () => {
  const { app, login } = buatAppDenganCache();
  const tokenAdmin = await login('admin@apotek.local', 'admin123');
  const tokenKaryawan = await login('karyawan@apotek.local', 'karyawan123');

  // Admin mengisi cache /dashboard/analitik
  const rAdmin = await request(app)
    .get('/api/v1/dashboard/analitik?bulan=2026-10')
    .set('Authorization', `Bearer ${tokenAdmin}`)
    .expect(200);
  assert.equal(rAdmin.headers['x-cache'], 'MISS');

  // Karyawan meminta endpoint yang sama -> wajib tetap 403, tidak boleh mendapat cache admin
  await request(app)
    .get('/api/v1/dashboard/analitik?bulan=2026-10')
    .set('Authorization', `Bearer ${tokenKaryawan}`)
    .expect(403);
});

test('Cache GET backend: invalidasi mutasi sinkron langsung membersihkan cache terkait & kedaluwarsa setelah TTL', async () => {
  let jamSekarang = 1_700_000_000_000;
  const { app, login } = buatAppDenganCache({
    ttlMs: 10_000,
    masterTtlMs: 30_000,
    sekarangFn: () => jamSekarang,
  });
  const tokenAdmin = await login('admin@apotek.local', 'admin123');

  // Isi cache /kalender/catatan dan /pengaturan
  const c1 = await request(app)
    .get('/api/v1/kalender/catatan')
    .set('Authorization', `Bearer ${tokenAdmin}`)
    .expect(200);
  assert.equal(c1.headers['x-cache'], 'MISS');
  assert.equal(c1.body.data.length, 0);

  const p1 = await request(app)
    .get('/api/v1/pengaturan')
    .set('Authorization', `Bearer ${tokenAdmin}`)
    .expect(200);
  assert.equal(p1.headers['x-cache'], 'MISS');

  // Mutasi POST /kalender/catatan -> hanya menginvalidasi /kalender/catatan, tidak menyentuh /pengaturan
  await request(app)
    .post('/api/v1/kalender/catatan')
    .set('Authorization', `Bearer ${tokenAdmin}`)
    .send({ tanggal: '2026-10-31', teks: 'Cek retur PBF', kategori: 'pbf' })
    .expect(201);

  const c2 = await request(app)
    .get('/api/v1/kalender/catatan')
    .set('Authorization', `Bearer ${tokenAdmin}`)
    .expect(200);
  assert.equal(c2.headers['x-cache'], 'MISS');
  assert.equal(c2.body.data.length, 1);

  // /pengaturan masih HIT karena tidak terdampak mutasi catatan kalender
  const p2 = await request(app)
    .get('/api/v1/pengaturan')
    .set('Authorization', `Bearer ${tokenAdmin}`)
    .expect(200);
  assert.equal(p2.headers['x-cache'], 'HIT');

  // Majukan waktu melewati masterTtlMs (30 detik) -> harus MISS lagi
  jamSekarang += 31_000;
  const p3 = await request(app)
    .get('/api/v1/pengaturan')
    .set('Authorization', `Bearer ${tokenAdmin}`)
    .expect(200);
  assert.equal(p3.headers['x-cache'], 'MISS');
});
