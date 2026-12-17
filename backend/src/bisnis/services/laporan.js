'use strict';

const { galat } = require('../lib/galat');
const inventori = require('../domain/inventori');
const pengingat = require('../domain/pengingat');
const tenggat = require('../domain/tenggat');
const kalender = require('../domain/kalender');

/**
 * Pengingat, tabel inventori, detail batch, dan dashboard.
 * Semuanya membaca batch lewat `muatBatch()` + `perkayaBatch()` yang sama,
 * jadi tanggal acuan dipakai seragam dan angka antar-menu konsisten.
 *
 * Catatan performa: data ±1.400 batch dimuat penuh lalu dihitung di Node.
 * Untuk skala prototipe ini aman (< 50 ms). Kalau nanti lambat, ganti muatBatch
 * dengan query terfilter tanpa mengubah rumus.
 */
function buatLayananLaporan(ctx) {
  const { repo, konfigurasi } = ctx;

  async function muatBatch() {
    const pengaturan = await ctx.pengaturan.ambil();
    const rows = await repo.daftarBatch({});
    return { pengaturan, batches: rows.map((r) => inventori.perkayaBatch(r, pengaturan, konfigurasi)) };
  }

  async function daftarPengingat({ tipe = 'semua', limit } = {}) {
    const { pengaturan, batches } = await muatBatch();
    const hasil = pengingat.susunPengingat(batches, pengaturan, konfigurasi);
    return pengingat.saringTipe(hasil, tipe, limit);
  }

  async function notifikasi() {
    const { pengaturan, batches } = await muatBatch();
    return pengingat.notifikasiHeader(pengingat.susunPengingat(batches, pengaturan, konfigurasi));
  }

  async function tabelInventori(filter = {}) {
    const { pengaturan, batches } = await muatBatch();
    return { tanggal_acuan: pengaturan.tanggal_acuan, ...inventori.tabelInventori(batches, filter) };
  }

  async function detailBatch(id) {
    const row = await repo.ambilBatch(id);
    if (!row) throw galat.tidakDitemukan('Batch tidak ditemukan');
    const pengaturan = await ctx.pengaturan.ambil();
    const b = inventori.bersihkan(inventori.perkayaBatch(row, pengaturan, konfigurasi));
    return { ...b, riwayat_penyesuaian: await repo.daftarPenyesuaian(id) };
  }

  async function ringkasanAnalitikBulanan({ bulan }) {
    const hasil = await repo.ringkasanAnalitikBulanan({ bulan });
    const angkaAtauNull = (nilai) => nilai === null || nilai === undefined ? null : Number(nilai);
    return {
      bulan,
      nilai_persediaan_aktif: angkaAtauNull(hasil.nilai_persediaan_aktif),
      jumlah_batch_berisiko: Number(hasil.jumlah_batch_berisiko ?? 0),
      nilai_stok_berisiko: angkaAtauNull(hasil.nilai_stok_berisiko),
      nilai_stok_kedaluwarsa: angkaAtauNull(hasil.nilai_stok_kedaluwarsa),
      omzet_penjualan: angkaAtauNull(hasil.omzet_penjualan),
      penjualan_per_kategori: (hasil.penjualan_per_kategori || []).map((item) => ({
        kategori: item.kategori,
        total_penjualan: angkaAtauNull(item.total_penjualan),
      })),
      penjualan_12_bulan: (hasil.penjualan_12_bulan || []).map((item) => ({
        bulan: item.bulan,
        total_penjualan: Number(item.total_penjualan ?? 0),
      })),
      distribusi_status_risiko: (hasil.distribusi_status_risiko || []).map((item) => ({
        status_risiko: item.status_risiko,
        jumlah_batch: Number(item.jumlah_batch ?? 0),
        persentase: Number(item.persentase ?? 0),
      })),
    };
  }

  async function daftarTenggat(opsi = {}) {
    const { pengaturan, batches } = await muatBatch();
    return tenggat.daftarTenggatPerTanggal(batches, opsi, pengaturan, konfigurasi);
  }

  async function milestoneBulanan(parameter = {}) {
    const rentang = kalender.uraiParameterBulan(parameter, (await ctx.pengaturan.ambil()).tanggal_acuan);
    const hasil = await daftarTenggat({ bulan_awal: rentang.bulan_awal, bulan_akhir: rentang.bulan_akhir });
    return { rentang, tanggal_acuan: hasil.tanggal_acuan, items: kalender.susunMilestone(hasil, konfigurasi) };
  }

  async function kalenderIcs(parameter = {}) {
    const { items, rentang } = await milestoneBulanan(parameter);
    let semua = items;
    if (typeof repo.daftarCatatanKalender === 'function') {
      const catatan = await repo.daftarCatatanKalender({
        bulan_awal: rentang.bulan_awal,
        bulan_akhir: rentang.bulan_akhir,
      });
      if (catatan.length) {
        semua = [
          ...items,
          ...catatan.map((c) => ({
            type: 'catatan',
            catatan_id: c.id,
            date: String(c.tanggal).slice(0, 10),
            title: `Catatan Apotek: ${c.teks}`,
            kategori: c.kategori || 'merah',
            selesai: Boolean(c.selesai),
          })),
        ].sort((a, b) => a.date.localeCompare(b.date));
      }
    }
    return { rentang, teks: kalender.buatIcs(semua, { namaKalender: konfigurasi.kalender.namaKalender }) };
  }

  function hariLibur(tahun) {
    return kalender.daftarHariLibur(tahun, konfigurasi);
  }

  return { daftarPengingat, notifikasi, tabelInventori, detailBatch, ringkasanAnalitikBulanan, daftarTenggat, milestoneBulanan, kalenderIcs, hariLibur };
}

module.exports = { buatLayananLaporan };
