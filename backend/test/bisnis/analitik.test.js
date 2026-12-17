'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { buatRepoMemori } = require('../../src/bisnis/repositories/inMemory');

test('analitik stok dan tren penjualan memakai harga obat dan periode yang dipilih', async () => {
  const repo = buatRepoMemori({
    obat: [
      { id: 1, kategori: 'Antibiotik', harga_beli_ref: 10 },
      { id: 2, kategori: 'Analgesik', harga_beli_ref: 20 },
    ],
    batch: [
      {
        id: 1,
        obat_id: 1,
        jumlah_saat_ini: 6,
        harga_beli_satuan: 1,
        status_aktif: true,
        status_risiko: 'tinggi',
        tanggal_kedaluwarsa: '2026-11-15',
        batas_retur: '2026-10-15',
      },
      {
        id: 2,
        obat_id: 2,
        jumlah_saat_ini: 3,
        harga_beli_satuan: 1,
        status_aktif: true,
        status_risiko: 'tinggi',
        tanggal_kedaluwarsa: '2026-12-15',
        batas_retur: '2026-11-15',
      },
      {
        id: 3,
        obat_id: 1,
        jumlah_saat_ini: 0,
        status_aktif: false,
        status_risiko: null,
      },
    ],
    transaksi_keluar: [
      { id: 1, batch_id: 1, tanggal: '2026-11-02', jumlah: 3 },
      { id: 2, batch_id: 2, tanggal: '2026-11-15', jumlah: 3 },
      { id: 3, batch_id: 1, tanggal: '2026-11-28', jumlah: 2 },
      { id: 4, batch_id: 1, tanggal: '2026-12-01', jumlah: 30 },
    ],
  });

  const hasil = await repo.ringkasanAnalitikBulanan({ bulan: '2026-11' });
  assert.deepEqual(hasil, {
    nilai_persediaan_aktif: 120,
    jumlah_batch_berisiko: 1,
    nilai_stok_berisiko: 60,
    nilai_stok_kedaluwarsa: 60,
    omzet_penjualan: 110,
    penjualan_per_kategori: [
      { kategori: 'Analgesik', total_penjualan: 60 },
      { kategori: 'Antibiotik', total_penjualan: 50 },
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
      { status_risiko: 'tinggi', jumlah_batch: 2, persentase: 100 },
    ],
  });
});
