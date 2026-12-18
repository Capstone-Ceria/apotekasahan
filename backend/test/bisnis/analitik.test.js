'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { buatRepoMemori } = require('../../src/bisnis/repositories/inMemory');

test('analitik: harga batch, hanya penjualan umum/resep, stok kedaluwarsa = tidak bisa diretur lagi', async () => {
  const repo = buatRepoMemori({
    obat: [
      { id: 1, kategori: 'Antibiotik', harga_beli_ref: 10 },
      { id: 2, kategori: 'Analgesik', harga_beli_ref: 20 },
    ],
    batch: [
      // ED November, sudah lewat batas retur
      {
        id: 1, obat_id: 1, jumlah_saat_ini: 6, harga_beli_satuan: 12, status_aktif: true,
        status_risiko: 'tinggi', status_retur: 'lewat_batas',
        tanggal_kedaluwarsa: '2026-11-15', batas_retur: '2026-10-15',
      },
      // ED Desember, harga batch kosong -> fallback harga acuan obat (20)
      {
        id: 2, obat_id: 2, jumlah_saat_ini: 3, harga_beli_satuan: null, status_aktif: true,
        status_risiko: 'tinggi', status_retur: 'bisa_diretur',
        tanggal_kedaluwarsa: '2026-12-15', batas_retur: '2026-11-15',
      },
      { id: 3, obat_id: 1, jumlah_saat_ini: 0, status_aktif: false, status_risiko: null },
      // ED November tapi masih bisa diretur -> bukan stok kedaluwarsa
      {
        id: 4, obat_id: 2, jumlah_saat_ini: 2, harga_beli_satuan: 15, status_aktif: true,
        status_risiko: 'sedang', status_retur: 'bisa_diretur',
        tanggal_kedaluwarsa: '2026-11-20', batas_retur: '2026-10-20',
      },
      // ED November, distributor tidak menerima retur -> stok kedaluwarsa
      {
        id: 5, obat_id: 1, jumlah_saat_ini: 4, harga_beli_satuan: 5, status_aktif: true,
        status_risiko: 'rendah', status_retur: 'tidak_bisa_diretur',
        tanggal_kedaluwarsa: '2026-11-25', batas_retur: null,
      },
    ],
    transaksi_keluar: [
      { id: 1, batch_id: 1, tanggal: '2026-11-02', jumlah: 3, jenis: 'umum' },
      { id: 2, batch_id: 2, tanggal: '2026-11-15', jumlah: 3, jenis: 'resep' },
      { id: 3, batch_id: 1, tanggal: '2026-11-28', jumlah: 2 },
      { id: 4, batch_id: 1, tanggal: '2026-12-01', jumlah: 30, jenis: 'umum' },
      { id: 5, batch_id: 1, tanggal: '2026-11-10', jumlah: 5, jenis: 'retur' },
      { id: 6, batch_id: 2, tanggal: '2026-11-12', jumlah: 1, jenis: 'kedaluwarsa' },
    ],
  });

  const hasil = await repo.ringkasanAnalitikBulanan({ bulan: '2026-11' });
  assert.deepEqual(hasil, {
    nilai_persediaan_aktif: 6 * 12 + 3 * 20 + 2 * 15 + 4 * 5,
    jumlah_batch_berisiko: 1,
    nilai_stok_berisiko: 6 * 12,
    nilai_stok_kedaluwarsa: 6 * 12 + 4 * 5,
    omzet_penjualan: 3 * 12 + 3 * 20 + 2 * 12,
    penjualan_per_kategori: [
      { kategori: 'Analgesik', total_penjualan: 60 },
      { kategori: 'Antibiotik', total_penjualan: 60 },
    ],
    penjualan_12_bulan: [
      { bulan: '2025-12', total_penjualan: 0 },
      { bulan: '2026-01', total_penjualan: 0 },
      { bulan: '2026-02', total_penjualan: 0 },
      { bulan: '2026-03', total_penjualan: 0 },
      { bulan: '2026-04', total_penjualan: 0 },
      { bulan: '2026-05', total_penjualan: 0 },
      { bulan: '2026-06', total_penjualan: 0 },
      { bulan: '2026-07', total_penjualan: 0 },
      { bulan: '2026-08', total_penjualan: 0 },
      { bulan: '2026-09', total_penjualan: 0 },
      { bulan: '2026-10', total_penjualan: 0 },
      { bulan: '2026-11', total_penjualan: 8 },
    ],
    distribusi_status_risiko: [
      { status_risiko: 'tinggi', jumlah_batch: 2, persentase: 50 },
      { status_risiko: 'rendah', jumlah_batch: 1, persentase: 25 },
      { status_risiko: 'sedang', jumlah_batch: 1, persentase: 25 },
    ],
  });
});

test('analitik: nilai rupiah null bila harga batch dan harga acuan obat sama-sama kosong', async () => {
  const repo = buatRepoMemori({
    obat: [{ id: 1, kategori: 'Vitamin', harga_beli_ref: null }],
    batch: [{ id: 1, obat_id: 1, jumlah_saat_ini: 5, harga_beli_satuan: null, status_aktif: true, tanggal_kedaluwarsa: '2027-01-01' }],
    transaksi_keluar: [{ id: 1, batch_id: 1, tanggal: '2026-11-03', jumlah: 1, jenis: 'umum' }],
  });
  const hasil = await repo.ringkasanAnalitikBulanan({ bulan: '2026-11' });
  assert.equal(hasil.nilai_persediaan_aktif, null);
  assert.equal(hasil.omzet_penjualan, null);
});
