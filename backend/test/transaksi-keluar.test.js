'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const { buatApp } = require('../src/app');
const { hashPassword } = require('../src/auth');
const { buatBisnis, buatRepoMemori, buatKlienStub, keRequestFastApi } = require('../src/bisnis');
const { loggerSenyap } = require('../test-support/fixture');

const JWT_SECRET = 'rahasia-uji-keluar-simaaf-2026';

function buatAppTransaksiKeluar() {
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
      { id: 'D01', kode: 'D01', nama: 'PBF Utama', aturan_retur_bulan: 3, is_active: true },
    ],
    aturan_retur: [
      { id: 1, distributor_id: 'D01', bulan_sebelum_kedaluwarsa: 3, keterangan: null },
    ],
    obat: [
      { id: 1, kode_obat: 'OBT001', nama_obat: 'Paracetamol 500mg', kategori: 'Analgesik', satuan: 'strip', harga_beli_ref: 12000, perlu_resep: false, stok_minimum: 10, distributor_id: 'D01', is_active: true },
      { id: 2, kode_obat: 'OBT002', nama_obat: 'Amoxicillin 500mg', kategori: 'Antibiotik', satuan: 'box', harga_beli_ref: 45000, perlu_resep: true, stok_minimum: 5, distributor_id: 'D01', is_active: true },
    ],
    batch: [
      {
        id: 'B00001',
        obat_id: 1,
        distributor_id: 'D01',
        nomor_batch: 'PCM-A1',
        tanggal_masuk: '2025-11-01',
        tanggal_kedaluwarsa: '2027-06-30',
        batas_retur: '2027-03-30',
        status_retur: 'bisa_diretur',
        jumlah_awal: 100,
        jumlah_saat_ini: 65,
        harga_beli_satuan: 12000,
        status_aktif: true,
      },
      {
        id: 'B00002',
        obat_id: 2,
        distributor_id: 'D01',
        nomor_batch: 'AMX-B2',
        tanggal_masuk: '2026-01-10',
        tanggal_kedaluwarsa: '2027-08-31',
        batas_retur: '2027-05-31',
        status_retur: 'bisa_diretur',
        jumlah_awal: 50,
        jumlah_saat_ini: 40,
        harga_beli_satuan: 45000,
        status_aktif: true,
      },
    ],
    transaksi_keluar: [
      // Rentang penjualan umum/resep: 2026-10-01 s/d 2026-10-10 = 10 hari
      { transaksi_id: 1, tanggal: '2026-10-01', batch_id: 'B00001', jumlah: 15, jenis: 'umum' },
      { transaksi_id: 2, tanggal: '2026-10-05', batch_id: 'B00001', jumlah: 10, jenis: 'resep' },
      { transaksi_id: 3, tanggal: '2026-10-08', batch_id: 'B00001', jumlah: 7, jenis: 'retur' },
      { transaksi_id: 4, tanggal: '2026-10-09', batch_id: 'B00001', jumlah: 3, jenis: 'kedaluwarsa' },
      { transaksi_id: 5, tanggal: '2026-10-10', batch_id: 'B00002', jumlah: 10, jenis: 'resep' },
    ],
  });

  const bisnis = buatBisnis({ repo, prediksi: buatKlienStub(), logger: loggerSenyap });
  const app = buatApp({
    bisnis,
    repo,
    jwtSecret: JWT_SECRET,
    cacheOpsi: { aktif: false },
    logger: loggerSenyap,
  });

  const login = async (email, password) => {
    const res = await request(app).post('/api/v1/auth/login').send({ email, password }).expect(200);
    return res.body.data.token;
  };

  return { app, repo, login };
}

test('A-26 inMemory: rata_rata_penjualan_harian dihitung dari transaksi_keluar (umum & resep saja) dan diteruskan ke FastAPI', async () => {
  const { repo } = buatAppTransaksiKeluar();
  const b1 = await repo.ambilBatch('B00001');
  const b2 = await repo.ambilBatch('B00002');

  // B00001: (15 umum + 10 resep) / 10 hari = 2.5 (retur 7 & kedaluwarsa 3 tidak dihitung penjualan)
  assert.equal(b1.rata_rata_penjualan_harian, 2.5);
  // B00002: 10 resep / 10 hari = 1.0
  assert.equal(b2.rata_rata_penjualan_harian, 1);

  const reqFastApi = keRequestFastApi(
    { jumlah_awal: b1.jumlah_awal, harga_beli_satuan: b1.harga_beli_satuan, aturan_retur_bulan: 3, sisa_hari_ke_kedaluwarsa: 240 },
    b1
  );
  assert.equal(reqFastApi.rata_rata_penjualan_harian, 2.5);
  assert.equal(reqFastApi.perlu_resep, false);
});

test('GET /api/v1/transaksi-keluar: wajib login, filter jenis/search/tanggal, paginasi, dan ringkasan agregat', async () => {
  const { app, login } = buatAppTransaksiKeluar();
  const token = await login('karyawan@apotek.local', 'karyawan123');

  await request(app).get('/api/v1/transaksi-keluar').expect(401);

  // Semua transaksi dengan limit=2 (paginasi)
  const r1 = await request(app)
    .get('/api/v1/transaksi-keluar?page=1&limit=2')
    .set('Authorization', `Bearer ${token}`)
    .expect(200);
  assert.equal(r1.body.sukses, true);
  assert.equal(r1.body.sumber_data, 'simulasi_historis');
  assert.equal(r1.body.data.length, 2);
  assert.equal(r1.body.meta.total, 5);
  assert.equal(r1.body.meta.total_pages, 3);
  assert.equal(r1.body.ringkasan.total_unit, 45);
  assert.deepEqual(r1.body.ringkasan.per_jenis, { umum: 15, resep: 20, retur: 7, kedaluwarsa: 3 });

  // Filter jenis=retur & search=Paracetamol
  const r2 = await request(app)
    .get('/api/v1/transaksi-keluar?jenis=retur&search=Paracetamol')
    .set('Authorization', `Bearer ${token}`)
    .expect(200);
  assert.equal(r2.body.data.length, 1);
  assert.equal(r2.body.data[0].jenis, 'retur');
  assert.equal(r2.body.data[0].jumlah, 7);

  // Sorting server-side: jumlah ASC & transaksi_id ASC
  const rSortAsc = await request(app)
    .get('/api/v1/transaksi-keluar?sort_by=jumlah&sort_dir=asc')
    .set('Authorization', `Bearer ${token}`)
    .expect(200);
  assert.deepEqual(rSortAsc.body.data.map((x) => x.jumlah), [3, 7, 10, 10, 15]);
  assert.equal(rSortAsc.body.data[0].transaksi_id, 4);
  assert.deepEqual(rSortAsc.body.ringkasan.daftar_kategori, ['Analgesik', 'Antibiotik']);

  // Filter kategori (Jenis Obat) + sort_by=kategori
  const rKat = await request(app)
    .get('/api/v1/transaksi-keluar?kategori=Antibiotik&sort_by=kategori&sort_dir=asc')
    .set('Authorization', `Bearer ${token}`)
    .expect(200);
  assert.equal(rKat.body.data.length, 1);
  assert.equal(rKat.body.data[0].kategori, 'Antibiotik');
  assert.equal(rKat.body.data[0].nama_obat, 'Amoxicillin 500mg');

  // Multi-select filter: kategori=Analgesik,Antibiotik & jenis=umum,resep
  const rMulti = await request(app)
    .get('/api/v1/transaksi-keluar?kategori=Analgesik,Antibiotik&jenis=umum,resep')
    .set('Authorization', `Bearer ${token}`)
    .expect(200);
  assert.equal(rMulti.body.data.length, 3);
  assert.equal(rMulti.body.ringkasan.total_unit, 35);

  // Token jenis tak valid di dalam daftar koma -> 400
  await request(app)
    .get('/api/v1/transaksi-keluar?jenis=umum,tidak_valid')
    .set('Authorization', `Bearer ${token}`)
    .expect(400);

  // Kolom sort_by tak valid -> 400
  await request(app)
    .get('/api/v1/transaksi-keluar?sort_by=kolom_palsu')
    .set('Authorization', `Bearer ${token}`)
    .expect(400);
});

test('GET /api/v1/batches/:id/transaksi-keluar: rekonsiliasi stok awal -> keluar -> sisa dan 404 untuk batch tak ada', async () => {
  const { app, login } = buatAppTransaksiKeluar();
  const token = await login('admin@apotek.local', 'admin123');

  const r1 = await request(app)
    .get('/api/v1/batches/B00001/transaksi-keluar')
    .set('Authorization', `Bearer ${token}`)
    .expect(200);

  assert.equal(r1.body.sumber_data, 'simulasi_historis');
  assert.equal(r1.body.data.length, 4);
  assert.equal(r1.body.rekonsiliasi.jumlah_awal, 100);
  assert.equal(r1.body.rekonsiliasi.total_keluar, 35);
  assert.equal(r1.body.rekonsiliasi.jumlah_saat_ini, 65);
  assert.equal(r1.body.rekonsiliasi.selisih_lain, 0);
  assert.deepEqual(r1.body.rekonsiliasi.per_jenis, { umum: 15, resep: 10, retur: 7, kedaluwarsa: 3 });

  // Batch tidak ditemukan -> 404
  await request(app)
    .get('/api/v1/batches/B99999/transaksi-keluar')
    .set('Authorization', `Bearer ${token}`)
    .expect(404);

  // Format ID tidak valid -> 400
  await request(app)
    .get('/api/v1/batches/bukan-id/transaksi-keluar')
    .set('Authorization', `Bearer ${token}`)
    .expect(400);
});
