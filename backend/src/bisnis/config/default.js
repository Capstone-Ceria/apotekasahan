'use strict';

/**
 * SEMUA angka/aturan yang masih ASUMSI dikumpulkan di sini.
 * Kalau Charlene, PIC (Bu Anni), atau tim model memutuskan lain,
 * cukup ubah nilai di file ini (atau timpa lewat buatKonfigurasi({...}))
 * tanpa menyentuh rumus di folder domain/.
 *
 * Kode [A-xx] merujuk ke docs/ASUMSI-LOGIKA-BISNIS.md.
 */
const KONFIGURASI_DEFAULT = Object.freeze({
  // Nilai awal tabel `pengaturan` (sesuai docs/02-Desain-Database.md §3.8).
  // Dipakai kalau barisnya belum ada di DB.
  pengaturanAwal: Object.freeze({
    tanggal_acuan: '2026-10-31', // [A-01]
    stok_minimum_default: 10,
    batas_kedaluwarsa_warning_hari: 90,
    batas_retur_warning_hari: 30,
  }),

  retur: Object.freeze({
    // [A-02] Batas retur = tanggal_kedaluwarsa dikurangi N bulan.
    // [A-03] Distributor tanpa baris aturan_retur dianggap memakai nilai ini.
    bulanDefault: 6,
    // [A-04] Pilihan yang boleh diisi admin. 0 = tidak menerima retur.
    pilihanBulan: Object.freeze([0, 1, 3, 6]),
    // [A-05] Kalau tanggal hasil pengurangan tidak ada (31 Mar - 1 bln),
    // dipakai tanggal terakhir bulan itu (28/29 Feb).
    // Pada hari H batas retur, batch MASIH bisa diretur (lewat_batas mulai H+1).
  }),

  risiko: Object.freeze({
    // [A-06] Ambang label risiko dari skor 0..1. Perlu kalibrasi Fachri/Umar.
    ambangTinggi: 0.7,
    ambangSedang: 0.4,
    // [A-07] 'model' = pakai kategori_risiko dari FastAPI bila ada & valid,
    // jatuh ke ambang di atas kalau tidak ada. 'ambang' = selalu pakai ambang backend.
    sumberLabel: 'model',
    // [A-08] Saat prediksi gagal setelah stok berubah: 'kosongkan' skor lama
    // (status 'belum_tersedia') atau 'pertahankan' skor lama.
    saatGagal: 'kosongkan',
    // [A-09] Fitur model dihitung relatif ke tanggal acuan, jadi skor dihitung
    // ulang saat tanggal acuan / aturan retur berubah.
    hitungUlangSaatTanggalAcuanBerubah: false,
    hitungUlangSaatAturanReturBerubah: true,
    paralelMaks: 5,
    // Obat yang belum pernah terjual dan stok pertamanya masuk kurang dari N hari sebelum
    // tanggal acuan tidak dikirim ke model (rata-rata penjualan 0 membuatnya selalu tinggi);
    // statusnya 'belum_tersedia' dengan keterangan belum cukup data penjualan.
    minHariRiwayatPenjualan: 30,
    jadwalMalam: Object.freeze({
      // [A-31] Default false agar tes/dev tidak menembak otomatis; aktifkan via JADWAL_RISIKO_AKTIF=true.
      aktif: false,
      jam: '02:00',
      zonaOffsetMenit: 420, // WIB (UTC+7)
      // Khusus job malam: pertahankan skor valid lama bila layanan AI sedang down/timeout.
      saatGagal: 'pertahankan',
      hanyaBelumTersedia: false,
    }),
  }),

  prediksi: Object.freeze({
    // [A-10] Kontrak docs/03-API-Contract.md §9.1
    path: '/predict-risk',
    batchPath: '/predict-risk/batch',
    timeoutMs: 15000,
    timeoutBatchMs: 30000,
    hangatkanTimeoutMs: 45000,
    ukuranChunkBatch: 100,
    // [A-16] 'fastapi' = format ai-service/main.py (Fachri); 'kontrak' = docs/03 §9.1.
    format: 'fastapi',
    // [A-26] ASUMSI: fallback bila data penjualan harian & resep tidak tersedia.
    bawaan: Object.freeze({ rata_rata_penjualan_harian: 0, perlu_resep: false }),
  }),

  pengingat: Object.freeze({
    // [A-11] 'per_batch' (seperti frontend & triage #11) atau 'per_obat'
    // (total semua batch aktif satu obat, seperti docs/02 §3.4).
    modeStokMenipis: 'per_batch',
    // [A-12] Ambang urgensi visual untuk daftar retur & ED.
    hariKritisRetur: 15,
    hariKritisKedaluwarsa: 30,
  }),

  kalender: Object.freeze({
    // [A-27] Warna penanda per jenis kejadian (nama warna Tailwind di frontend). Contoh kontrak: retur = 'rose'.
    warna: Object.freeze({ retur: 'rose', exp: 'amber' }),
    namaKalender: 'SIMAAF Apotek Asahan Farma',
    // [A-28] ASUMSI: libur nasional 2026 diketik manual dari ingatan, BELUM dicocokkan dengan SKB 3 Menteri.
    // Cek ulang sebelum demo. Tambah tahun lain dengan menambah kunci baru.
    hariLibur: Object.freeze({
      2026: Object.freeze([
        ['2026-01-01', 'Tahun Baru Masehi'],
        ['2026-01-16', "Isra Mi'raj Nabi Muhammad SAW"],
        ['2026-02-17', 'Tahun Baru Imlek'],
        ['2026-03-19', 'Hari Suci Nyepi'],
        ['2026-03-21', 'Idul Fitri 1447 H'],
        ['2026-03-22', 'Idul Fitri 1447 H'],
        ['2026-04-03', 'Wafat Yesus Kristus'],
        ['2026-05-01', 'Hari Buruh Internasional'],
        ['2026-05-14', 'Kenaikan Yesus Kristus'],
        ['2026-05-27', 'Idul Adha 1447 H'],
        ['2026-05-31', 'Hari Raya Waisak'],
        ['2026-06-01', 'Hari Lahir Pancasila'],
        ['2026-06-16', 'Tahun Baru Islam 1448 H'],
        ['2026-08-17', 'Hari Kemerdekaan RI'],
        ['2026-08-25', 'Maulid Nabi Muhammad SAW'],
        ['2026-12-25', 'Hari Raya Natal'],
      ]),
    }),
  }),

  penyesuaian: Object.freeze({
    // [A-14] Batch yang sudah diretur/dibuang tidak boleh diopname ulang.
    tolakBatchNonAktif: true,
  }),
});

function gabung(dasar, timpa) {
  if (!timpa) return dasar;
  const hasil = { ...dasar };
  for (const [k, v] of Object.entries(timpa)) {
    if (v && typeof v === 'object' && !Array.isArray(v) && dasar[k] && typeof dasar[k] === 'object') {
      hasil[k] = gabung(dasar[k], v);
    } else if (v !== undefined) {
      hasil[k] = v;
    }
  }
  return hasil;
}

/** Buat konfigurasi akhir: default + override (mis. dari env). */
function buatKonfigurasi(timpa = {}) {
  return gabung(KONFIGURASI_DEFAULT, timpa);
}

module.exports = { KONFIGURASI_DEFAULT, buatKonfigurasi };
