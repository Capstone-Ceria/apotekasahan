'use strict';

const { galat } = require('../lib/galat');
const tgl = require('../lib/tanggal');
const kalender = require('../domain/kalender');

const KATEGORI_VALID = new Set(['merah', 'pbf', 'opname']);

function normalisasiCatatan(row) {
  if (!row) return null;
  return {
    id: Number(row.id),
    tanggal: tgl.normalisasi(row.tanggal),
    teks: row.teks,
    kategori: row.kategori || 'merah',
    selesai: Boolean(row.selesai),
    user_id: row.user_id ?? null,
    petugas: row.petugas || 'Petugas Apotek',
    created_at: row.created_at instanceof Date ? row.created_at.toISOString() : row.created_at,
    updated_at: row.updated_at instanceof Date ? row.updated_at.toISOString() : row.updated_at,
  };
}

/**
 * Catatan boleh diubah isinya / dihapus hanya oleh pembuatnya atau admin.
 * Catatan lama tanpa user_id hanya bisa dikelola admin.
 * `user` kosong = pemanggilan internal (bukan dari HTTP), tidak dibatasi.
 */
function bolehKelola(catatan, user) {
  if (!user) return true;
  if (user.role === 'admin') return true;
  return catatan.user_id != null && user.id != null && String(catatan.user_id) === String(user.id);
}

/**
 * Pengelolaan catatan harian operasional pada halaman Kalender (lintas shift/perangkat).
 */
function buatLayananCatatanKalender(ctx) {
  const { repo } = ctx;

  async function daftar(query = {}) {
    const filter = {};
    if (query.tanggal) {
      if (!tgl.valid(query.tanggal)) {
        throw galat.validasi('Parameter tanggal tidak valid', [{ field: 'tanggal', pesan: 'Tanggal kalender tidak valid' }]);
      }
      filter.tanggal = tgl.normalisasi(query.tanggal);
    } else if (query.bulan !== undefined || query.tahun !== undefined) {
      const pengaturan = await ctx.pengaturan.ambil();
      const rentang = kalender.uraiParameterBulan(query, pengaturan.tanggal_acuan);
      filter.bulan_awal = rentang.bulan_awal;
      filter.bulan_akhir = rentang.bulan_akhir;
    }

    if (query.kategori) {
      if (!KATEGORI_VALID.has(query.kategori)) {
        throw galat.validasi('Kategori catatan tidak valid', [{ field: 'kategori', pesan: 'Pilihan kategori: merah, pbf, opname' }]);
      }
      filter.kategori = query.kategori;
    }

    const rows = await repo.daftarCatatanKalender(filter);
    return rows.map(normalisasiCatatan);
  }

  async function buat(payload, user) {
    const tanggal = tgl.normalisasi(payload.tanggal);
    if (!tanggal) {
      throw galat.validasi('Validasi input gagal', [{ field: 'tanggal', pesan: 'Tanggal kalender tidak valid' }]);
    }
    const teks = String(payload.teks ?? '').trim();
    if (!teks) {
      throw galat.validasi('Validasi input gagal', [{ field: 'teks', pesan: 'Teks catatan tidak boleh kosong' }]);
    }
    const kategori = payload.kategori || 'merah';
    if (!KATEGORI_VALID.has(kategori)) {
      throw galat.validasi('Validasi input gagal', [{ field: 'kategori', pesan: 'Pilihan kategori: merah, pbf, opname' }]);
    }
    const row = await repo.buatCatatanKalender({
      tanggal,
      teks,
      kategori,
      selesai: Boolean(payload.selesai),
      user_id: user ? user.id : null,
    });
    return normalisasiCatatan(row);
  }

  async function ubah(id, payload, user) {
    const idNum = Number(id);
    const lama = await repo.ambilCatatanKalender(idNum);
    if (!lama) throw galat.tidakDitemukan('Catatan kalender tidak ditemukan');

    // Centang selesai boleh oleh siapa saja (checklist lintas shift); ubah isi hanya pembuat/admin.
    const ubahIsi = ['tanggal', 'teks', 'kategori'].some((k) => payload[k] !== undefined);
    if (ubahIsi && !bolehKelola(lama, user)) {
      throw galat.dilarang('Hanya pembuat catatan atau admin yang boleh mengubah isi catatan ini');
    }

    const patch = {};
    if (payload.tanggal !== undefined) {
      const tanggal = tgl.normalisasi(payload.tanggal);
      if (!tanggal) {
        throw galat.validasi('Validasi input gagal', [{ field: 'tanggal', pesan: 'Tanggal kalender tidak valid' }]);
      }
      patch.tanggal = tanggal;
    }
    if (payload.teks !== undefined) {
      const teks = String(payload.teks).trim();
      if (!teks) {
        throw galat.validasi('Validasi input gagal', [{ field: 'teks', pesan: 'Teks catatan tidak boleh kosong' }]);
      }
      patch.teks = teks;
    }
    if (payload.kategori !== undefined) {
      if (!KATEGORI_VALID.has(payload.kategori)) {
        throw galat.validasi('Validasi input gagal', [{ field: 'kategori', pesan: 'Pilihan kategori: merah, pbf, opname' }]);
      }
      patch.kategori = payload.kategori;
    }
    if (payload.selesai !== undefined) {
      patch.selesai = Boolean(payload.selesai);
    }

    const row = await repo.perbaruiCatatanKalender(idNum, patch);
    if (!row) throw galat.tidakDitemukan('Catatan kalender tidak ditemukan');
    return normalisasiCatatan(row);
  }

  async function hapus(id, user) {
    const idNum = Number(id);
    const lama = await repo.ambilCatatanKalender(idNum);
    if (!lama) throw galat.tidakDitemukan('Catatan kalender tidak ditemukan');
    if (!bolehKelola(lama, user)) {
      throw galat.dilarang('Hanya pembuat catatan atau admin yang boleh menghapus catatan ini');
    }
    const dihapus = await repo.hapusCatatanKalender(idNum);
    if (!dihapus) throw galat.tidakDitemukan('Catatan kalender tidak ditemukan');
    return { id: Number(dihapus.id), terhapus: true };
  }

  return { daftar, buat, ubah, hapus };
}

module.exports = { buatLayananCatatanKalender };
