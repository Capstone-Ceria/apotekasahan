'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const { buatApp } = require('../../src/app');
const { dataAwal, siapkan, loggerSenyap } = require('../../test-support/fixture');
const { belumCukupRiwayatPenjualan, KETERANGAN_TANPA_RIWAYAT } = require('../../src/bisnis/services/risiko');

/** Stub prediksi yang mencatat batch mana saja yang dikirim ke model. */
function stubPencatat() {
  const dikirim = [];
  return {
    dikirim,
    nama: 'stub-pencatat',
    async prediksi(fitur) {
      dikirim.push(fitur.batch_id);
      return { sukses: true, batch_id: fitur.batch_id, skor_risiko: 0.9 };
    },
  };
}

// Acuan 2026-10-31. OBT001 punya penjualan; OBT002 obat baru (masuk 2026-10-20, belum terjual);
// OBT003 obat lama (masuk 2025-12-01) yang memang tidak pernah terjual.
function dataUji() {
  const d = dataAwal();
  d.obat.push({ id: 'OBT003', kode_obat: 'OBT003', nama_obat: 'Salep Lama', kategori: 'Kulit', satuan: 'tube', stok_minimum: 2 });
  for (const b of d.batch) {
    if (b.obat_id === 'OBT002') b.tanggal_masuk = '2026-10-20';
  }
  d.batch.push({
    id: 'B00007', obat_id: 'OBT003', distributor_id: 'D01', nomor_batch: 'S-LAMA',
    tanggal_kedaluwarsa: '2027-12-01', tanggal_masuk: '2025-12-01',
    jumlah_awal: 10, jumlah_saat_ini: 10, harga_beli_satuan: '5000.00',
    batas_retur: '2027-06-01', status_retur: 'bisa_diretur', skor_risiko: null, status_risiko: null,
  });
  d.transaksi_keluar = [
    { id: 1, batch_id: 'B00006', tanggal: '2026-09-01', jumlah: 5, jenis: 'umum' },
    { id: 2, batch_id: 'B00006', tanggal: '2026-10-01', jumlah: 3, jenis: 'resep' },
  ];
  return d;
}

test('belumCukupRiwayatPenjualan: hanya obat baru tanpa penjualan yang ditunda', () => {
  const acuan = '2026-10-31';
  assert.equal(belumCukupRiwayatPenjualan({ rata_rata_penjualan_harian: 0, obat_masuk_pertama: '2026-10-20' }, acuan, 30), true);
  assert.equal(belumCukupRiwayatPenjualan({ rata_rata_penjualan_harian: '0.0000', obat_masuk_pertama: '2026-12-19' }, acuan, 30), true);
  // Obat lama yang tidak laku tetap dinilai model
  assert.equal(belumCukupRiwayatPenjualan({ rata_rata_penjualan_harian: 0, obat_masuk_pertama: '2025-12-01' }, acuan, 30), false);
  // Sudah ada penjualan
  assert.equal(belumCukupRiwayatPenjualan({ rata_rata_penjualan_harian: 0.2, obat_masuk_pertama: '2026-10-20' }, acuan, 30), false);
  // Data penjualan tidak diketahui -> jangan diasumsikan obat baru
  assert.equal(belumCukupRiwayatPenjualan({ obat_masuk_pertama: '2026-10-20' }, acuan, 30), false);
  assert.equal(belumCukupRiwayatPenjualan({ rata_rata_penjualan_harian: 0, obat_masuk_pertama: null }, acuan, 30), false);
  // Fitur dimatikan
  assert.equal(belumCukupRiwayatPenjualan({ rata_rata_penjualan_harian: 0, obat_masuk_pertama: '2026-10-20' }, acuan, 0), false);
});

test('hitung ulang risiko: obat baru tanpa penjualan tidak dikirim ke model dan berstatus belum_tersedia', async () => {
  const prediksi = stubPencatat();
  const { bisnis, repo } = siapkan({ prediksi, data: dataUji() });

  const ringkas = await bisnis.risiko.hitungUlang({});

  // B00003 & B00004 = OBT002 (obat baru) -> dilewati; B00007 obat lama tak laku tetap dinilai
  assert.equal(ringkas.dilewati_tanpa_riwayat, 2);
  assert.ok(!prediksi.dikirim.includes('B00003'));
  assert.ok(!prediksi.dikirim.includes('B00004'));
  assert.ok(prediksi.dikirim.includes('B00007'));
  assert.ok(prediksi.dikirim.includes('B00006'));

  const baru = await repo.ambilBatch('B00004');
  assert.equal(baru.skor_risiko, null);
  assert.equal(baru.status_risiko, 'belum_tersedia');
  assert.equal(baru.keterangan, KETERANGAN_TANPA_RIWAYAT);

  const lama = await repo.ambilBatch('B00007');
  assert.equal(lama.status_risiko, 'tinggi');
});

test('input batch obat yang belum pernah ada langsung berstatus belum cukup data, bukan tinggi', async () => {
  const prediksi = stubPencatat();
  const { bisnis, repo, jalankanLatar } = siapkan({ prediksi, data: dataUji() });
  const app = buatApp({ bisnis, repo, jwtSecret: 'rahasia-uji-obat-baru-0123456789', izinkanHeaderPeran: true, logger: loggerSenyap });

  const res = await request(app)
    .post('/api/v1/batches')
    .set('X-Peran', 'admin')
    .send({
      items: [{
        nama_obat: 'Vitamin Baru', satuan: 'box', kategori: 'Vitamin', distributor_id: 'D01',
        nomor_batch: 'V-1', tanggal_masuk: '2026-10-30', tanggal_kedaluwarsa: '2027-10-30',
        jumlah: 50, harga_beli_satuan: 2000,
      }],
    })
    .expect(201);
  await jalankanLatar();

  const id = res.body.data[0].id;
  const b = await repo.ambilBatch(id);
  assert.equal(b.status_risiko, 'belum_tersedia');
  assert.equal(b.keterangan, KETERANGAN_TANPA_RIWAYAT);
  assert.ok(!prediksi.dikirim.includes(id));
});
