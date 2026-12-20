'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const express = require('express');
const { buatRouterBisnis } = require('../../src/bisnis/http/router');
const { siapkan } = require('../../test-support/fixture');

const karyawan = { id: 2, role: 'karyawan' };

function appDari(bisnis) {
  const a = express();
  a.use(express.json());
  a.use((req, _res, next) => { req.user = karyawan; next(); });
  a.use('/api/v1', buatRouterBisnis({ bisnis }));
  return a;
}

// ---- retur ----
test('retur sebagian: stok turun, log stok jenis retur, status belum berubah', async () => {
  const { bisnis, repo } = siapkan();
  const h = await bisnis.tindakanStok.catatRetur({ items: [{ batch_id: 'B00001', jumlah_retur: 5 }], catatan: 'Retur Nov' }, karyawan);
  assert.equal(h.jumlah_diproses, 1);
  assert.equal(h.retur[0].jumlah_diretur, 5);
  assert.equal(h.retur[0].nilai_retur, 7500.5);
  const b = await repo.ambilBatch('B00001');
  assert.equal(b.jumlah_saat_ini, 15);
  assert.notEqual(b.status_retur, 'sudah_diretur');
  const log = repo._db().penyesuaian_stok.at(-1);
  assert.equal(log.jenis, 'retur');
  assert.equal(log.selisih, -5);
  assert.equal(log.alasan, 'Retur PBF: Retur Nov');
  assert.equal(repo._db().retur_batch.at(-1).penyesuaian_id, log.id);
});

test('retur seluruh stok: sudah_diretur, risiko rendah skor 0, hilang dari pengingat', async () => {
  const { bisnis, repo } = siapkan();
  await bisnis.tindakanStok.catatRetur({ items: [{ batch_id: 'B00001' }] }, karyawan);
  const b = await repo.ambilBatch('B00001');
  assert.equal(b.jumlah_saat_ini, 0);
  assert.equal(b.status_retur, 'sudah_diretur');
  assert.equal(b.status_risiko, 'rendah');
  assert.equal(b.skor_risiko, 0);
  const p = await bisnis.laporan.daftarPengingat();
  assert.ok(!p.daftar_item.some((i) => i.batch_id === 'B00001'));
});

test('retur: campuran valid dan tidak valid dilaporkan per baris, semua gagal => 422', async () => {
  const { bisnis, repo } = siapkan();
  const h = await bisnis.tindakanStok.catatRetur({ items: [{ batch_id: 'B00001', jumlah_retur: 1 }, { batch_id: 'B00002' }, { batch_id: 'B00003' }, { batch_id: 'B00001', jumlah_retur: 999 }, { batch_id: 'B00005' }] }, karyawan);
  assert.equal(h.jumlah_diproses, 1);
  const kode = Object.fromEntries(h.gagal.map((g, i) => [i, g.error_kode]));
  assert.deepEqual(Object.values(kode), ['ERR_LEWAT_BATAS_RETUR', 'ERR_RETUR_TIDAK_DITERIMA', 'ERR_JUMLAH_MELEBIHI_STOK', 'ERR_BATCH_TIDAK_AKTIF']);
  assert.equal((await repo.ambilBatch('B00002')).jumlah_saat_ini, 12, 'batch gagal tidak berubah');
  await assert.rejects(bisnis.tindakanStok.catatRetur({ items: [{ batch_id: 'B00002' }] }, karyawan), { kode: 'ERR_TIDAK_ADA_BATCH_VALID' });
});

test('retur memakai tanggal acuan, bukan status tersimpan', async () => {
  const { bisnis } = siapkan();
  await bisnis.pengaturan.ubah({ tanggal_acuan: '2026-11-16' }); // batas batch B00001 = 2026-11-15
  await assert.rejects(bisnis.tindakanStok.catatRetur({ items: [{ batch_id: 'B00001' }] }, karyawan), { kode: 'ERR_TIDAK_ADA_BATCH_VALID' });
});

// ---- dibuang ----
test('dibuang: ditolak sebelum ED, diterima setelah ED; stok habis => dibuang', async () => {
  const { bisnis, repo } = siapkan();
  await assert.rejects(bisnis.tindakanStok.catatDibuang('B00003', {}, karyawan), { kode: 'ERR_BELUM_KEDALUWARSA' });
  await bisnis.pengaturan.ubah({ tanggal_acuan: '2026-11-25' }); // ED batch B00003 = 2026-11-20
  const sebagian = await bisnis.tindakanStok.catatDibuang('B00003', { jumlah_dibuang: 3, alasan: 'Kemasan rusak' }, karyawan);
  assert.equal(sebagian.sisa_stok, 5);
  assert.equal(sebagian.nilai_dibuang, 55500);
  const sisa = await bisnis.tindakanStok.catatDibuang('B00003', {}, karyawan);
  assert.equal(sisa.jumlah_dibuang, 5);
  assert.equal(sisa.status_retur, 'dibuang');
  assert.equal((await repo.ambilBatch('B00003')).status_risiko, 'rendah');
  assert.equal(repo._db().penyesuaian_stok.filter((l) => l.jenis === 'dibuang').length, 2);
  await assert.rejects(bisnis.tindakanStok.catatDibuang('B00003', {}, karyawan), { kode: 'ERR_BATCH_TIDAK_AKTIF' });
  assert.equal((await bisnis.tindakanStok.riwayatPembuangan()).length, 2);
});

// ---- prioritas jual ----
test('prioritas jual: hanya batch lewat batas belum ED; opsional catat unit terjual', async () => {
  const { bisnis, repo } = siapkan();
  await assert.rejects(bisnis.tindakanStok.tandaiPrioritasJual('B00001', {}, karyawan), { kode: 'ERR_MASIH_BISA_DIRETUR' });
  const a = await bisnis.tindakanStok.tandaiPrioritasJual('B00002', {}, karyawan);
  assert.deepEqual([a.prioritas_jual, a.jumlah_terjual, a.sisa_stok], [true, 0, 12]);
  assert.equal(repo._db().penyesuaian_stok.length, 0, 'tanpa unit terjual tidak ada log stok');
  const b = await bisnis.tindakanStok.tandaiPrioritasJual('B00002', { jumlah_terjual: 4, catatan: 'Diskon' }, karyawan);
  assert.equal(b.sisa_stok, 8);
  const log = repo._db().penyesuaian_stok.at(-1);
  assert.deepEqual([log.jenis, log.selisih, log.alasan], ['prioritas_jual', -4, 'Prioritas Jual: Diskon']);
  assert.equal((await repo.ambilBatch('B00002')).prioritas_jual, true);
  await assert.rejects(bisnis.tindakanStok.tandaiPrioritasJual('B00002', { jumlah_terjual: 99 }, karyawan), { kode: 'ERR_JUMLAH_MELEBIHI_STOK' });
  await bisnis.pengaturan.ubah({ tanggal_acuan: '2027-02-25' }); // batch B00002 ED 2027-02-20
  await assert.rejects(bisnis.tindakanStok.tandaiPrioritasJual('B00002', {}, karyawan), { kode: 'ERR_SUDAH_KEDALUWARSA' });
});

// ---- opname massal ----
test('opname massal: cocok lewat batch_id & nomor_batch, gagal per baris tanpa menggagalkan lainnya', async () => {
  const { bisnis, repo } = siapkan();
  const h = await bisnis.penyesuaian.sesuaikanMassal({
    alasan: 'Opname Des',
    items: [
      { batch_id: 'B00001', jumlah_sesudah: 18 },
      { nomor_batch: ' p-tipis ', nama_obat: 'paracetamol  sirup', jumlah_sesudah: 5 },
      { nomor_batch: 'TIDAK-ADA', jumlah_sesudah: 1 },
      { batch_id: 'B00001', jumlah_sesudah: 3 },
      { batch_id: 'B00005', jumlah_sesudah: 3 },
      { batch_id: 'B00006', jumlah_sesudah: -2 },
    ],
  }, karyawan);
  assert.equal(h.total_baris, 6);
  assert.equal(h.jumlah_berhasil, 2);
  assert.deepEqual(h.gagal.map((g) => [g.baris, g.error_kode]), [[3, 'ERR_BATCH_TIDAK_DITEMUKAN'], [4, 'ERR_BARIS_GANDA'], [5, 'ERR_BATCH_TIDAK_AKTIF'], [6, 'ERR_INVALID_STOCK_VALUE']]);
  assert.equal((await repo.ambilBatch('B00001')).jumlah_saat_ini, 18);
  assert.equal((await repo.ambilBatch('B00004')).jumlah_saat_ini, 5);
  assert.equal(repo._db().penyesuaian_stok.at(-1).alasan, 'Opname Des');
  assert.equal(repo._db().penyesuaian_stok.at(-1).jenis, 'opname');
});

test('opname massal: nomor batch ganda antar obat => ambigu kecuali nama_obat diisi', async () => {
  const data = (await import('../../test-support/fixture.js')).dataAwal();
  data.batch[3].nomor_batch = data.batch[0].nomor_batch; // dua batch nomor sama, obat beda
  const { bisnis } = siapkan({ data });
  const nomor = data.batch[0].nomor_batch;
  const h = await bisnis.penyesuaian.sesuaikanMassal({ items: [{ nomor_batch: nomor, jumlah_sesudah: 1 }, { nomor_batch: nomor, nama_obat: 'Paracetamol Sirup', jumlah_sesudah: 2 }] }, karyawan);
  assert.equal(h.gagal[0].error_kode, 'ERR_PENCOCOKAN_AMBIGU');
  assert.equal(h.jumlah_berhasil, 1);
});

// ---- HTTP ----
test('HTTP: POST /retur 201, /retur kosong 400, buang 422 sebelum ED, prioritas-jual 200, massal 200', async () => {
  const { bisnis } = siapkan();
  const a = appDari(bisnis);
  const r = await request(a).post('/api/v1/retur').send({ items: [{ batch_id: 'B00001', jumlah_retur: 2 }] }).expect(201);
  assert.equal(r.body.data.jumlah_diproses, 1);
  await request(a).post('/api/v1/retur').send({ items: [] }).expect(400);
  await request(a).post('/api/v1/retur').send({ items: [{ batch_id: 'B00002' }] }).expect(422);
  const b = await request(a).post('/api/v1/batches/B00003/buang').send({}).expect(422);
  assert.equal(b.body.error_kode, 'ERR_BELUM_KEDALUWARSA');
  await request(a).patch('/api/v1/batch/B00002/prioritas-jual').send({ jumlah_terjual: 1 }).expect(200);
  await request(a).get('/api/v1/retur').expect(200);
  const m = await request(a).post('/api/v1/penyesuaian-stok/massal').send({ items: [{ batch_id: 'B00004', jumlah_sesudah: 2 }, { nomor_batch: 'x', jumlah_sesudah: 1 }] }).expect(200);
  assert.equal(m.body.data.jumlah_gagal, 1);
  await request(a).post('/api/v1/penyesuaian-stok/massal').send({ items: [{ jumlah_sesudah: 1 }] }).expect(400);
});

test('opname massal: otomatis membuat obat & batch baru jika nama_obat dan tanggal_kedaluwarsa valid tersedia', async () => {
  const { bisnis, repo } = siapkan();
  const h = await bisnis.penyesuaian.sesuaikanMassal({
    alasan: 'Migrasi stok apotek lama',
    items: [
      { batch_id: 'B00001', jumlah_sesudah: 19 },
      {
        nomor_batch: 'MIG-2027-01',
        nama_obat: 'Loratadine 10mg',
        kategori: 'Antihistamin',
        satuan: 'strip',
        tanggal_kedaluwarsa: '2027-09-15',
        harga_beli_satuan: 14000,
        jumlah_sesudah: 25,
        distributor_id: 'D01',
      },
      { nomor_batch: 'TIDAK-LENGKAP', nama_obat: 'Tanpa ED', jumlah_sesudah: 10 },
    ],
  }, karyawan);

  assert.equal(h.total_baris, 3);
  assert.equal(h.jumlah_berhasil, 2);
  assert.equal(h.jumlah_diperbarui, 1);
  assert.equal(h.jumlah_dibuat, 1);
  assert.equal(h.jumlah_gagal, 1);
  assert.equal(h.gagal[0].error_kode, 'ERR_BATCH_TIDAK_DITEMUKAN');

  const dibuat = h.berhasil.find((b) => b.aksi === 'dibuat');
  assert.ok(dibuat);
  const batchBaru = await repo.ambilBatch(dibuat.batch_id);
  assert.equal(batchBaru.nama_obat, 'Loratadine 10mg');
  assert.equal(batchBaru.nomor_batch, 'MIG-2027-01');
  assert.equal(batchBaru.jumlah_saat_ini, 25);
  assert.equal(batchBaru.harga_beli_satuan, 14000);
  const logAwal = repo._db().penyesuaian_stok.find((l) => l.batch_id === dibuat.batch_id);
  assert.equal(logAwal.jumlah_sebelum, 0);
  assert.equal(logAwal.jumlah_sesudah, 25);
});

test('opname massal: batch baru tanpa distributor gagal per baris, tidak ditebak ke PBF pertama', async () => {
  const { bisnis, repo } = siapkan();
  const obatSebelum = repo._db().obat.length;
  const h = await bisnis.penyesuaian.sesuaikanMassal({
    alasan: 'Opname',
    items: [
      { nomor_batch: 'BARU-1', nama_obat: 'Cetirizine 10mg', tanggal_kedaluwarsa: '2027-09-15', harga_beli_satuan: 5000, jumlah_sesudah: 10 },
      { nomor_batch: 'BARU-2', nama_obat: 'Cetirizine 10mg', tanggal_kedaluwarsa: '2027-09-15', harga_beli_satuan: 5000, jumlah_sesudah: 10, distributor_id: 'D99' },
      { batch_id: 'B00001', jumlah_sesudah: 19 },
    ],
  }, karyawan);

  assert.equal(h.jumlah_gagal, 2);
  assert.equal(h.jumlah_diperbarui, 1);
  assert.equal(h.jumlah_dibuat, 0);
  assert.ok(h.gagal.every((g) => g.error_kode === 'ERR_VALIDASI'), JSON.stringify(h.gagal));
  assert.equal(repo._db().obat.length, obatSebelum);
});
