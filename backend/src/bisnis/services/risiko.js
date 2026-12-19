'use strict';

const risiko = require('../domain/risiko');
const retur = require('../domain/retur');
const { GalatBisnis } = require('../lib/galat');

const tgl = require('../lib/tanggal');

const KETERANGAN_TANPA_EXP = 'Tanpa tanggal kedaluwarsa';
const KETERANGAN_TANPA_RIWAYAT = 'Belum cukup data penjualan';

function tanpaTanggalKedaluwarsa(batch) {
  return !batch || batch.tanggal_kedaluwarsa === null || batch.tanggal_kedaluwarsa === undefined || String(batch.tanggal_kedaluwarsa).trim() === '';
}

/**
 * Obat baru: belum pernah terjual (rata-rata penjualan tepat 0) dan stok pertamanya masuk
 * kurang dari `minHari` sebelum tanggal acuan. Model tidak bisa menilai obat seperti ini
 * (rata-rata 0 selalu terbaca "tidak akan habis" -> tinggi), jadi skornya ditunda.
 * Obat lama yang memang tidak laku tetap dinilai model.
 */
function belumCukupRiwayatPenjualan(batch, tanggalAcuan, minHari) {
  if (!(minHari > 0) || !batch) return false;
  const rata = batch.rata_rata_penjualan_harian;
  if (rata === null || rata === undefined || rata === '') return false;
  if (Number(rata) !== 0) return false;
  const umurObat = tgl.selisihHari(tanggalAcuan, batch.obat_masuk_pertama);
  if (umurObat === null) return false;
  return umurObat < minHari;
}

/**
 * Pemanggilan layanan prediksi + fallback.
 * ATURAN UTAMA: fungsi di sini TIDAK PERNAH melempar error karena prediksi gagal.
 * Simpan batch / penyesuaian stok tidak boleh ikut gagal (TC-RSK-002).
 */
function buatLayananRisiko(ctx) {
  const { repo, prediksi, konfigurasi, logger } = ctx;
  let pembaruanMalamAktif = false;
  let mulaiAktifPada = null;
  let pembaruanMalamTerakhir = null;

  async function catatInferensi(rec) {
    try {
      await repo.catatInferensi(rec);
    } catch (e) {
      logger.warn(`[risiko] gagal mencatat riwayat_inferensi batch ${rec.batch_id}: ${e.message}`);
    }
  }

  async function simpanHasilBatch(batchId, hasil) {
    try {
      await repo.perbaruiBatch(batchId, {
        skor_risiko: hasil.skor_risiko,
        status_risiko: hasil.status_risiko,
        keterangan: hasil.keterangan,
      });
    } catch (e) {
      logger.error(`[risiko] gagal menyimpan skor batch ${batchId}: ${e.message}`);
    }
  }

  async function tanganiDilewati(batch, keterangan, sumber) {
    const hasil = {
      skor_risiko: null,
      status_risiko: risiko.STATUS_RISIKO.BELUM,
      keterangan,
      sumber,
    };
    const sudahSesuai =
      (batch.skor_risiko === null || batch.skor_risiko === undefined) &&
      batch.status_risiko === risiko.STATUS_RISIKO.BELUM &&
      batch.keterangan === keterangan;
    if (!sudahSesuai) {
      await simpanHasilBatch(batch.id, hasil);
    }
    return hasil;
  }

  const tanganiTanpaExp = (batch) => tanganiDilewati(batch, KETERANGAN_TANPA_EXP, 'dilewati_tanpa_exp');
  const tanganiTanpaRiwayat = (batch) => tanganiDilewati(batch, KETERANGAN_TANPA_RIWAYAT, 'dilewati_tanpa_riwayat');
  const minHariRiwayat = () => Number(konfigurasi.risiko.minHariRiwayatPenjualan) || 0;

  async function prosesRespons(batch, fitur, hasilPrediksi, kebijakanGagal) {
    let hasil;
    if (hasilPrediksi.ok) {
      try {
        const { skor_risiko, status_risiko } = risiko.bacaResponsPrediksi(hasilPrediksi.respons, konfigurasi);
        hasil = { skor_risiko, status_risiko, keterangan: null, sumber: prediksi.nama || 'prediksi' };
        await catatInferensi({
          batch_id: batch.id,
          skor_risiko,
          status: 'sukses',
          input_features: fitur,
          response_raw: hasilPrediksi.respons,
        });
      } catch (e) {
        hasilPrediksi = { ok: false, error: e };
      }
    }

    if (!hasilPrediksi.ok) {
      const e = hasilPrediksi.error;
      const status = e && e.jenis === 'timeout' ? 'timeout' : 'gagal';
      logger.warn(`[risiko] prediksi batch ${batch.id} ${status}: ${e && e.message}`);
      await catatInferensi({
        batch_id: batch.id,
        skor_risiko: null,
        status,
        input_features: fitur,
        response_raw: (e && e.respons) || { error: e && e.message },
      });
      if (kebijakanGagal === 'pertahankan' && batch.skor_risiko !== null && batch.skor_risiko !== undefined) {
        return {
          skor_risiko: Number(batch.skor_risiko),
          status_risiko: batch.status_risiko,
          keterangan: batch.keterangan ?? null,
          sumber: 'skor_lama',
        };
      }
      hasil = {
        skor_risiko: null,
        status_risiko: risiko.STATUS_RISIKO.BELUM,
        keterangan: risiko.KETERANGAN_BELUM,
        sumber: 'fallback',
      };
    }

    await simpanHasilBatch(batch.id, hasil);
    return hasil;
  }

  /**
   * Hitung skor satu batch (baris gabungan dari repo) dan simpan hasilnya.
   * Mengembalikan { skor_risiko, status_risiko, keterangan, sumber }.
   */
  async function hitungDanSimpan(batch, pengaturan, { saatGagal } = {}) {
    if (tanpaTanggalKedaluwarsa(batch)) {
      return tanganiTanpaExp(batch);
    }
    if (belumCukupRiwayatPenjualan(batch, pengaturan.tanggal_acuan, minHariRiwayat())) {
      return tanganiTanpaRiwayat(batch);
    }

    const fitur = risiko.bangunFiturModel(batch, {
      tanggalAcuan: pengaturan.tanggal_acuan,
      aturanReturBulan: retur.bulanAturan(batch.aturan_retur_bulan, konfigurasi),
    });
    const kebijakanGagal = saatGagal || konfigurasi.risiko.saatGagal;

    try {
      const respons = await prediksi.prediksi(fitur, batch);
      return await prosesRespons(batch, fitur, { ok: true, respons }, kebijakanGagal);
    } catch (e) {
      return await prosesRespons(batch, fitur, { ok: false, error: e }, kebijakanGagal);
    }
  }

  /** Hitung ulang skor beberapa batch aktif (memakai batch endpoint bila tersedia). */
  async function hitungUlang({ ids, hanyaBelumTersedia = false, saatGagal, hangatkan = false } = {}) {
    const pengaturan = await ctx.pengaturan.ambil();
    let batches = await repo.daftarBatch({ ids, hanya_aktif: true });
    if (hanyaBelumTersedia) {
      batches = batches.filter((b) => b.skor_risiko === null || b.skor_risiko === undefined || b.status_risiko === risiko.STATUS_RISIKO.BELUM);
    }

    const ringkas = { diproses: 0, sukses: 0, fallback: 0, dilewati_tanpa_exp: 0, dilewati_tanpa_riwayat: 0 };
    if (!batches.length) return ringkas;

    const tanpaExp = [];
    const tanpaRiwayat = [];
    const layak = [];
    for (const b of batches) {
      if (tanpaTanggalKedaluwarsa(b)) tanpaExp.push(b);
      else if (belumCukupRiwayatPenjualan(b, pengaturan.tanggal_acuan, minHariRiwayat())) tanpaRiwayat.push(b);
      else layak.push(b);
    }

    for (const b of tanpaExp) {
      await tanganiTanpaExp(b);
      ringkas.diproses += 1;
      ringkas.dilewati_tanpa_exp += 1;
    }
    for (const b of tanpaRiwayat) {
      await tanganiTanpaRiwayat(b);
      ringkas.diproses += 1;
      ringkas.dilewati_tanpa_riwayat += 1;
    }

    if (!layak.length) return ringkas;

    if (hangatkan && typeof prediksi.hangatkan === 'function') {
      const siap = await prediksi.hangatkan();
      if (!siap) {
        logger.warn('[risiko] warm-up layanan prediksi tidak merespons, tetap mencoba inferensi');
      }
    }

    const kebijakanGagal = saatGagal || konfigurasi.risiko.saatGagal;

    if (typeof prediksi.prediksiMassal === 'function' && layak.length > 1) {
      const pasangan = layak.map((batch) => ({
        batch,
        fitur: risiko.bangunFiturModel(batch, {
          tanggalAcuan: pengaturan.tanggal_acuan,
          aturanReturBulan: retur.bulanAturan(batch.aturan_retur_bulan, konfigurasi),
        }),
      }));
      const hasilMassal = await prediksi.prediksiMassal(pasangan);
      const antre = pasangan.map((item, idx) => ({ ...item, hasilPrediksi: hasilMassal[idx] || { ok: false, error: new Error('Respons prediksi kosong') } }));
      const pekerja = Array.from({ length: Math.min(konfigurasi.risiko.paralelMaks, antre.length) }, async () => {
        while (antre.length) {
          const { batch, fitur, hasilPrediksi } = antre.shift();
          const h = await prosesRespons(batch, fitur, hasilPrediksi, kebijakanGagal);
          ringkas.diproses += 1;
          if (h.sumber === 'fallback' || h.sumber === 'skor_lama') ringkas.fallback += 1;
          else ringkas.sukses += 1;
        }
      });
      await Promise.all(pekerja);
      return ringkas;
    }

    const antre = [...layak];
    const pekerja = Array.from({ length: Math.min(konfigurasi.risiko.paralelMaks, antre.length) }, async () => {
      while (antre.length) {
        const b = antre.shift();
        const h = await hitungDanSimpan(b, pengaturan, { saatGagal });
        ringkas.diproses += 1;
        if (h.sumber === 'fallback' || h.sumber === 'skor_lama') ringkas.fallback += 1;
        else if (h.sumber === 'dilewati_tanpa_exp') ringkas.dilewati_tanpa_exp += 1;
        else if (h.sumber === 'dilewati_tanpa_riwayat') ringkas.dilewati_tanpa_riwayat += 1;
        else ringkas.sukses += 1;
      }
    });
    await Promise.all(pekerja);
    return ringkas;
  }

  /**
   * Job pembaruan prediksi risiko malam (terjadwal / cron HTTP / CLI).
   * Single-flight: jika eksekusi lain masih berlangsung, permintaan baru dilewati.
   * Default memakai kebijakan `pertahankan` agar gangguan AI malam hari tidak menghapus skor valid lama.
   */
  async function jalankanPembaruanMalam({ pemicu = 'jadwal_malam', hanyaBelumTersedia, saatGagal } = {}) {
    if (pembaruanMalamAktif) {
      logger.warn(`[risiko:malam] pemicu ${pemicu} dilewati karena pembaruan sebelumnya masih berjalan sejak ${mulaiAktifPada}`);
      return { dilewati: true, alasan: 'sedang_berjalan', pemicu, mulai_pada: mulaiAktifPada };
    }
    const cfg = konfigurasi.risiko.jadwalMalam || {};
    const mulaiMs = Date.now();
    mulaiAktifPada = new Date(mulaiMs).toISOString();
    pembaruanMalamAktif = true;
    try {
      const ringkas = await hitungUlang({
        hanyaBelumTersedia: hanyaBelumTersedia !== undefined ? hanyaBelumTersedia : Boolean(cfg.hanyaBelumTersedia),
        saatGagal: saatGagal || cfg.saatGagal || 'pertahankan',
        hangatkan: true,
      });
      const selesaiMs = Date.now();
      const laporan = {
        dilewati: false,
        pemicu,
        mulai_pada: mulaiAktifPada,
        selesai_pada: new Date(selesaiMs).toISOString(),
        durasi_ms: selesaiMs - mulaiMs,
        ...ringkas,
      };
      pembaruanMalamTerakhir = laporan;
      logger.info(
        `[risiko:malam] selesai (${pemicu}): ${laporan.sukses}/${laporan.diproses} sukses, ${laporan.fallback} fallback, ${laporan.dilewati_tanpa_exp} tanpa ED (${laporan.durasi_ms} ms)`
      );
      return laporan;
    } finally {
      pembaruanMalamAktif = false;
      mulaiAktifPada = null;
    }
  }

  function statusPembaruanMalam() {
    return {
      sedang_berjalan: pembaruanMalamAktif,
      mulai_pada: mulaiAktifPada,
      terakhir: pembaruanMalamTerakhir,
    };
  }

  async function simulasi(payload) {
    if (!prediksi || typeof prediksi.simulasi !== 'function') {
      throw new GalatBisnis(503, 'ERR_AI_TIDAK_TERSEDIA', 'Layanan simulasi prediksi risiko AI belum tersedia');
    }
    try {
      return await prediksi.simulasi(payload);
    } catch (e) {
      throw new GalatBisnis(503, 'ERR_AI_TIDAK_TERSEDIA', (e && e.message) || 'Gagal terhubung ke layanan AI');
    }
  }

  return { hitungDanSimpan, hitungUlang, jalankanPembaruanMalam, statusPembaruanMalam, simulasi };
}

module.exports = { buatLayananRisiko, KETERANGAN_TANPA_EXP, KETERANGAN_TANPA_RIWAYAT, belumCukupRiwayatPenjualan };
