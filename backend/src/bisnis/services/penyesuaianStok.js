'use strict';

const { rencanakanPenyesuaian } = require('../domain/penyesuaian');
const retur = require('../domain/retur');
const { STATUS_RISIKO } = require('../domain/risiko');
const tgl = require('../lib/tanggal');
const uang = require('../lib/uang');
const { galat } = require('../lib/galat');

/**
 * POST /penyesuaian-stok (docs/03 §6.1, TC-STK-001/002).
 * 1. Dalam SATU transaksi: kunci baris batch, catat riwayat, ubah jumlah & nilai_total.
 * 2. Setelah commit: hitung ulang skor (HTTP tidak boleh menahan kunci DB).
 *    Pengingat tidak perlu "diperbarui" karena selalu dihitung dari data terbaru.
 */
function buatLayananPenyesuaian(ctx) {
  const { repo, konfigurasi } = ctx;

  async function sesuaikan({ batch_id, jumlah_sesudah, alasan }, pengguna, { hitungSkor = true } = {}) {
    const { log, batch } = await repo.transaksi(async (r) => {
      const b = await r.ambilBatch(batch_id, { kunci: true });
      const rencana = rencanakanPenyesuaian(b, { jumlah_sesudah, alasan, user_id: pengguna && pengguna.id }, konfigurasi);
      const tersimpan = await r.catatPenyesuaian(rencana.log);
      await r.perbaruiBatch(b.id, rencana.perubahanBatch);
      return { log: tersimpan, batch: { ...b, ...rencana.perubahanBatch } };
    });

    let skor = { skor_risiko: batch.skor_risiko === undefined ? null : batch.skor_risiko, status_risiko: batch.status_risiko };
    // Stok 0 = batch tidak aktif lagi; tidak perlu memanggil model [A-23]
    if (hitungSkor && retur.batchAktif(batch)) {
      const pengaturan = await ctx.pengaturan.ambil();
      skor = await ctx.risiko.hitungDanSimpan(batch, pengaturan);
    }

    return {
      batch_id: log.batch_id,
      jumlah_sebelum: log.jumlah_sebelum,
      jumlah_sesudah: log.jumlah_sesudah,
      selisih: log.selisih,
      alasan: log.alasan,
      skor_risiko_baru: skor.skor_risiko === null || skor.skor_risiko === undefined ? null : Number(skor.skor_risiko),
      status_risiko: skor.status_risiko,
      waktu_penyesuaian: new Date(log.created_at).toISOString(),
    };
  }

  async function riwayat(batchId) {
    return repo.daftarPenyesuaian(batchId);
  }

  async function daftarSemua(opsi = {}) {
    if (typeof repo.daftarSemuaPenyesuaian !== 'function') return [];
    return repo.daftarSemuaPenyesuaian(opsi);
  }

  /**
   * Opname massal (docs/03 §10.1). Tiap baris = satu transaksi sendiri, jadi baris
   * yang salah tidak menggagalkan baris lain.
   * Pencocokan baris:
   *   1. batch_id bila ada;
   *   2. nomor_batch (+ nama_obat bila perlu, case-insensitive), harus tepat satu;
   *   3. bila tidak cocok batch eksisting DAN menyertakan nama_obat + tanggal_kedaluwarsa valid,
   *      otomatis membuat obat (bila belum ada) + batch awal baru beserta log penyesuaian 0 -> jumlah_sesudah.
   * Baris tak dikenal tanpa nama_obat/tanggal_kedaluwarsa tetap dilaporkan gagal (ERR_BATCH_TIDAK_DITEMUKAN).
   */
  async function sesuaikanMassal({ items, alasan }, pengguna) {
    const norm = (x) => String(x ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
    const pengaturan = await ctx.pengaturan.ambil();
    const semua = await repo.daftarBatch({});
    const daftarObat = typeof repo.daftarObat === 'function' ? await repo.daftarObat({}) : [];
    const daftarDist = typeof repo.daftarDistributor === 'function' ? await repo.daftarDistributor() : [];
    const idDistAktif = new Set(daftarDist.map((d) => String(d.id)));

    const sudah = new Set();
    const berhasil = [];
    const gagal = [];
    const idsBatchBaruAktif = [];
    let jumlahDiperbarui = 0;
    let jumlahDibuat = 0;

    for (let i = 0; i < items.length; i += 1) {
      const it = items[i];
      const baris = i + 1;
      try {
        let id = it.batch_id;
        if (id === undefined || id === null) {
          if (it.nomor_batch) {
            const cocok = semua.filter((b) => norm(b.nomor_batch) === norm(it.nomor_batch) && (!it.nama_obat || norm(b.nama_obat) === norm(it.nama_obat)));
            if (cocok.length > 1) throw galat.logika('ERR_PENCOCOKAN_AMBIGU', `Ada ${cocok.length} batch dengan nomor tersebut, isi nama_obat atau batch_id`);
            if (cocok.length === 1) id = cocok[0].id;
          } else if (it.nama_obat && it.tanggal_kedaluwarsa) {
            const edNorm = tgl.normalisasi(it.tanggal_kedaluwarsa);
            const cocok = semua.filter((b) => norm(b.nama_obat) === norm(it.nama_obat) && tgl.normalisasi(b.tanggal_kedaluwarsa) === edNorm);
            if (cocok.length > 1) throw galat.logika('ERR_PENCOCOKAN_AMBIGU', `Ada ${cocok.length} batch dengan obat & ED tersebut, isi nomor_batch atau batch_id`);
            if (cocok.length === 1) id = cocok[0].id;
          }
        }

        if (id !== undefined && id !== null) {
          const kunciId = String(id);
          if (sudah.has(kunciId)) throw galat.logika('ERR_BARIS_GANDA', 'Batch yang sama muncul lebih dari sekali di file');
          sudah.add(kunciId);
          const h = await sesuaikan({ batch_id: kunciId, jumlah_sesudah: it.jumlah_sesudah, alasan: it.alasan ?? alasan }, pengguna, { hitungSkor: false });
          berhasil.push({
            baris,
            aksi: 'diperbarui',
            batch_id: h.batch_id,
            jumlah_sebelum: h.jumlah_sebelum,
            jumlah_sesudah: h.jumlah_sesudah,
            selisih: h.selisih,
          });
          jumlahDiperbarui += 1;
          continue;
        }

        // Tidak cocok batch lama -> cek syarat auto-create (wajib nama_obat + tanggal_kedaluwarsa valid)
        const namaBersih = String(it.nama_obat || '').trim();
        if (!namaBersih || !tgl.valid(it.tanggal_kedaluwarsa)) {
          throw galat.logika('ERR_BATCH_TIDAK_DITEMUKAN', 'Batch tidak ditemukan untuk nomor batch tersebut');
        }

        const jumlahSesudah = Number(it.jumlah_sesudah);
        if (!Number.isInteger(jumlahSesudah) || jumlahSesudah < 0) {
          throw galat.logika('ERR_INVALID_STOCK_VALUE', 'Jumlah stok fisik sesudah penyesuaian tidak boleh kurang dari 0');
        }

        const dibuat = await repo.transaksi(async (tx) => {
          let obat = null;
          if (it.obat_id !== undefined && it.obat_id !== null) {
            obat = daftarObat.find((o) => String(o.id) === String(it.obat_id) || String(o.kode_obat || '').toUpperCase() === String(it.obat_id).toUpperCase()) || null;
          }
          if (!obat) {
            obat = daftarObat.find((o) => norm(o.nama_obat) === norm(namaBersih)) || null;
          }

          // Opname tidak punya faktur: pakai PBF di baris, atau PBF langganan obat. Tidak ditebak ke PBF pertama.
          const distributorId = it.distributor_id || (obat && obat.distributor_id) || null;
          if (!distributorId) {
            throw galat.validasi('Distributor (PBF) belum diisi untuk batch baru ini; isi kolom Distributor (PBF) di berkas');
          }
          if (!idDistAktif.has(String(distributorId))) {
            throw galat.validasi(`Distributor ${distributorId} tidak ditemukan atau sudah nonaktif`);
          }

          if (!obat) {
            if (typeof tx.buatObat !== 'function') {
              throw galat.logika('ERR_BATCH_TIDAK_DITEMUKAN', 'Pembuatan obat otomatis belum didukung repository');
            }
            const hargaRef = Number.isFinite(Number(it.harga_beli_satuan)) && Number(it.harga_beli_satuan) >= 0
              ? Number(it.harga_beli_satuan)
              : 0;
            obat = await tx.buatObat({
              nama_obat: namaBersih,
              kategori: it.kategori || 'Umum',
              satuan: it.satuan || 'strip',
              harga_beli_ref: hargaRef,
              distributor_id: distributorId,
            });
            daftarObat.push(obat);
          }

          const aturan = await tx.ambilAturanRetur(distributorId);
          const edNorm = tgl.normalisasi(it.tanggal_kedaluwarsa);
          const tglMasuk = tgl.valid(it.tanggal_masuk) ? tgl.normalisasi(it.tanggal_masuk) : pengaturan.tanggal_acuan;
          const kolom = retur.hitungKolomRetur({ tanggal_kedaluwarsa: edNorm }, aturan, pengaturan.tanggal_acuan, konfigurasi);
          const hargaBeli = Number.isFinite(Number(it.harga_beli_satuan)) && Number(it.harga_beli_satuan) >= 0
            ? Number(it.harga_beli_satuan)
            : Number((obat && obat.harga_beli_ref) || 0);
          const batchId = await tx.buatIdBerikutnya('batch');
          const nomorBatch = String(it.nomor_batch || '').trim() || `OPN-${batchId}`;
          const catatanBaris = it.alasan ?? alasan ?? 'Migrasi / opname stok awal';

          await tx.buatBanyakBatch([
            {
              id: batchId,
              obat_id: obat.id,
              distributor_id: distributorId,
              nomor_batch: nomorBatch,
              tanggal_masuk: tglMasuk,
              tanggal_kedaluwarsa: edNorm,
              jumlah_awal: jumlahSesudah,
              jumlah_saat_ini: jumlahSesudah,
              harga_beli_satuan: hargaBeli,
              nilai_total: uang.dariSen(uang.nilaiBatchSen(jumlahSesudah, hargaBeli)),
              batas_retur: kolom.batas_retur,
              status_retur: kolom.status_retur,
              skor_risiko: null,
              status_risiko: STATUS_RISIKO.BELUM,
              keterangan: catatanBaris,
            },
          ], pengguna && pengguna.id);

          if (jumlahSesudah === 0) {
            await tx.perbaruiBatch(batchId, { status_aktif: false });
          }

          await tx.catatPenyesuaian({
            batch_id: batchId,
            jumlah_sebelum: 0,
            jumlah_sesudah: jumlahSesudah,
            selisih: jumlahSesudah,
            alasan: catatanBaris,
            user_id: pengguna && pengguna.id,
            jenis: 'opname',
          });

          return {
            id: batchId,
            nomor_batch: nomorBatch,
            nama_obat: obat.nama_obat,
            tanggal_kedaluwarsa: edNorm,
          };
        });

        sudah.add(String(dibuat.id));
        semua.push(dibuat);
        if (jumlahSesudah > 0) idsBatchBaruAktif.push(dibuat.id);

        berhasil.push({
          baris,
          aksi: 'dibuat',
          batch_id: dibuat.id,
          jumlah_sebelum: 0,
          jumlah_sesudah: jumlahSesudah,
          selisih: jumlahSesudah,
        });
        jumlahDibuat += 1;
      } catch (e) {
        if (!e || e.name !== 'GalatBisnis') throw e;
        gagal.push({ baris, error_kode: e.kode, pesan: e.message });
      }
    }

    if (idsBatchBaruAktif.length > 0 && ctx.batchMasuk && typeof ctx.batchMasuk.setelahTersimpan === 'function') {
      await ctx.batchMasuk.setelahTersimpan(idsBatchBaruAktif);
    }

    return {
      total_baris: items.length,
      jumlah_berhasil: berhasil.length,
      jumlah_diperbarui: jumlahDiperbarui,
      jumlah_dibuat: jumlahDibuat,
      jumlah_gagal: gagal.length,
      berhasil,
      gagal,
    };
  }

  return { sesuaikan, sesuaikanMassal, riwayat, daftarSemua };
}

module.exports = { buatLayananPenyesuaian };
