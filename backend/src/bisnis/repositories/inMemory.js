'use strict';

/**
 * Repository di memori. Dipakai untuk tes dan untuk menjalankan modul bisnis
 * tanpa database. Bentuk datanya meniru tabel di docs/02-Desain-Database.md
 * dan melengkapi method penuh agar 100% sinkron dengan `postgres.js`.
 */
const { spesifikasiId, idBerikutnyaDariDaftar } = require('../domain/id');

function salin(x) {
  return JSON.parse(JSON.stringify(x));
}

function buatRepoMemori(awal = {}) {
  let db = {
    pengaturan: {},
    pengguna: [],
    distributor: [],
    aturan_retur: [],
    obat: [],
    batch: [],
    transaksi_keluar: [],
    penyesuaian_stok: [],
    riwayat_inferensi: [],
    retur_batch: [],
    pembuangan_batch: [],
    catatan_kalender: [],
    ...salin(awal),
  };
  const seq = {
    penyesuaian_stok: db.penyesuaian_stok.length,
    riwayat_inferensi: db.riwayat_inferensi.length,
    retur_batch: db.retur_batch.length,
    pembuangan_batch: db.pembuangan_batch.length,
    catatan_kalender: db.catatan_kalender.reduce((m, r) => Math.max(m, Number(r.id) || 0), 0),
  };
  const sekarang = () => new Date().toISOString();

  function gabungBatch(b) {
    const o = db.obat.find((x) => String(x.id) === String(b.obat_id)) || {};
    const d = db.distributor.find((x) => String(x.id) === String(b.distributor_id)) || {};
    const a = db.aturan_retur.find((x) => String(x.distributor_id) === String(b.distributor_id));
    return {
      ...salin(b),
      kode_obat: o.kode_obat,
      nama_obat: o.nama_obat,
      kategori: o.kategori,
      satuan: o.satuan,
      stok_minimum: o.stok_minimum,
      perlu_resep: o.perlu_resep ?? false,
      kode_distributor: d.kode,
      nama_distributor: d.nama,
      telepon_distributor: d.telepon,
      aturan_retur_bulan: a ? a.bulan_sebelum_kedaluwarsa : (d.aturan_retur_bulan ?? null),
    };
  }

  function riwayatTindakan(r) {
    const b = db.batch.find((x) => String(x.id) === String(r.batch_id));
    const g = b ? gabungBatch(b) : {};
    return {
      ...salin(r),
      tanggal: r.created_at,
      nama_obat: g.nama_obat,
      nomor_batch: g.nomor_batch,
      nama_distributor: g.nama_distributor,
      petugas: (db.pengguna.find((u) => u.id === r.user_id) || {}).nama || null,
    };
  }
  const urutTerbaru = (a, b) => (a.created_at < b.created_at ? 1 : a.created_at > b.created_at ? -1 : b.id - a.id);

  const repo = {
    _db: () => db,
    async ambilPenggunaByEmail(email) {
      const u = db.pengguna.find((x) => String(x.email || '').toLowerCase() === String(email || '').toLowerCase());
      return u ? salin(u) : null;
    },
    async ambilPenggunaById(id) {
      const u = db.pengguna.find((x) => x.id === id);
      return u ? salin(u) : null;
    },
    async ambilPengaturan() {
      return { ...db.pengaturan };
    },
    async simpanPengaturan(obj) {
      for (const [k, v] of Object.entries(obj)) db.pengaturan[k] = String(v);
    },
    async daftarObat({ search, kategori, distributor_id } = {}) {
      let list = db.obat.filter((o) => o.is_active !== false);
      if (search) {
        const q = String(search).toLowerCase();
        list = list.filter((o) => String(o.nama_obat || '').toLowerCase().includes(q) || String(o.kode_obat || '').toLowerCase().includes(q));
      }
      if (kategori) list = list.filter((o) => o.kategori === kategori);
      if (distributor_id) list = list.filter((o) => String(o.distributor_id) === String(distributor_id));
      return salin(list);
    },
    async buatObat(rec) {
      const maksId = db.obat.reduce((m, o) => {
        const n = typeof o.id === 'number' ? o.id : Number(String(o.id || '').replace(/\D/g, '')) || 0;
        return Math.max(m, n);
      }, 0);
      const nextId = maksId + 1;
      const dist = db.distributor.find((d) => String(d.id) === String(rec.distributor_id));
      const baru = {
        id: nextId,
        kode_obat: rec.kode_obat || `OBT${String(nextId).padStart(3, '0')}`,
        nama_obat: String(rec.nama_obat).trim(),
        kategori: rec.kategori || 'Umum',
        satuan: rec.satuan || 'strip',
        harga_beli_ref: rec.harga_beli_ref !== undefined && rec.harga_beli_ref !== null ? Number(rec.harga_beli_ref) : null,
        perlu_resep: Boolean(rec.perlu_resep),
        kelas_perputaran: rec.kelas_perputaran || 'sedang',
        stok_minimum: Number(rec.stok_minimum ?? 10),
        distributor_id: rec.distributor_id,
        nama_distributor: dist ? dist.nama : null,
        is_active: true,
      };
      db.obat.push(baru);
      return salin(baru);
    },
    async daftarDistributor() {
      return db.distributor
        .filter((d) => d.is_active !== false)
        .map((d) => {
          const a = db.aturan_retur.find((x) => String(x.distributor_id) === String(d.id));
          return {
            ...salin(d),
            aturan_retur_bulan: a ? a.bulan_sebelum_kedaluwarsa : (d.aturan_retur_bulan ?? null),
          };
        });
    },
    async ambilDistributor(id) {
      const d = db.distributor.find((x) => String(x.id) === String(id));
      return d ? salin(d) : null;
    },
    async buatDistributor(rec) {
      const baru = {
        id: rec.id,
        kode: rec.kode || rec.id,
        nama: rec.nama,
        aturan_retur_bulan: Number(rec.aturan_retur_bulan ?? 0),
        diskon_umum_persen: Number(rec.diskon_umum_persen ?? 0),
        alamat: rec.alamat || null,
        telepon: rec.telepon || null,
        email: rec.email || null,
        kontak_person: rec.kontak_person || null,
        keterangan: rec.keterangan_retur || null,
        is_active: true,
      };
      db.distributor.push(baru);
      db.aturan_retur.push({
        id: db.aturan_retur.length + 1,
        distributor_id: baru.id,
        bulan_sebelum_kedaluwarsa: baru.aturan_retur_bulan,
        keterangan: baru.keterangan,
        created_at: sekarang(),
      });
      return salin(baru);
    },
    async hapusDistributor(id) {
      const d = db.distributor.find((x) => String(x.id) === String(id) && x.is_active !== false);
      if (!d) return null;
      d.is_active = false;
      return salin({ id: d.id, nama: d.nama });
    },
    async daftarAturanRetur() {
      return db.distributor
        .filter((d) => d.is_active !== false)
        .map((d) => {
          const a = db.aturan_retur.find((x) => String(x.distributor_id) === String(d.id));
          return {
            distributor_id: d.id,
            kode_distributor: d.kode,
            nama_distributor: d.nama,
            bulan_sebelum_kedaluwarsa: a ? a.bulan_sebelum_kedaluwarsa : null,
            keterangan: a ? a.keterangan ?? null : null,
          };
        });
    },
    async ambilAturanRetur(distributorId) {
      const a = db.aturan_retur.find((x) => String(x.distributor_id) === String(distributorId));
      return a ? salin(a) : null;
    },
    async simpanAturanRetur(distributorId, { bulan_sebelum_kedaluwarsa, keterangan }) {
      const id = String(distributorId);
      let a = db.aturan_retur.find((x) => String(x.distributor_id) === id);
      if (!a) {
        a = { id: db.aturan_retur.length + 1, distributor_id: id, created_at: sekarang() };
        db.aturan_retur.push(a);
      }
      a.bulan_sebelum_kedaluwarsa = bulan_sebelum_kedaluwarsa;
      a.keterangan = keterangan ?? null;
      a.updated_at = sekarang();
      return salin(a);
    },
    async ambilBatch(id) {
      const b = db.batch.find((x) => String(x.id) === String(id));
      return b ? gabungBatch(b) : null;
    },
    async daftarBatch({ distributor_id, ids, hanya_aktif } = {}) {
      let list = db.batch;
      if (distributor_id !== undefined) list = list.filter((b) => String(b.distributor_id) === String(distributor_id));
      if (ids) {
        const setIds = new Set(ids.map(String));
        list = list.filter((b) => setIds.has(String(b.id)));
      }
      if (hanya_aktif) list = list.filter((b) => b.jumlah_saat_ini > 0 && !['sudah_diretur', 'dibuang'].includes(b.status_retur));
      return list.map(gabungBatch);
    },
    async ringkasanAnalitikBulanan({ bulan }) {
      const awalBulan = `${bulan}-01`;
      const [tahun, nomorBulan] = bulan.split('-').map(Number);
      const akhirBulan = `${tahun + (nomorBulan === 12 ? 1 : 0)}-${String(nomorBulan === 12 ? 1 : nomorBulan + 1).padStart(2, '0')}-01`;
      const aktif = db.batch.filter((b) =>
        b.status_aktif === true ||
        (b.status_aktif === undefined && Number(b.jumlah_saat_ini) > 0 && !['sudah_diretur', 'dibuang'].includes(b.status_retur))
      );
      const nilaiStok = (list) => {
        const values = list.map((b) => {
          const obat = db.obat.find((o) => String(o.id) === String(b.obat_id));
          const harga = obat?.harga_beli_ref;
          if (Number(b.jumlah_saat_ini || 0) > 0 && (harga === null || harga === undefined || !Number.isFinite(Number(harga)))) {
            return null;
          }
          return Number(b.jumlah_saat_ini || 0) * Number(harga || 0);
        });
        return values.includes(null) ? null : values.reduce((total, value) => total + value, 0);
      };
      const bulanTerpilih = (tanggal) => {
        const tanggalIso = String(tanggal || '').slice(0, 10);
        return tanggalIso >= awalBulan && tanggalIso < akhirBulan;
      };
      const berisiko = aktif.filter((b) =>
        Number(b.jumlah_saat_ini) > 0 &&
        bulanTerpilih(b.tanggal_kedaluwarsa || b.exp) &&
        (b.status_risiko === 'tinggi' || b.status_retur === 'lewat_batas')
      );
      const kedaluwarsa = aktif.filter((b) =>
        Number(b.jumlah_saat_ini) > 0 &&
        bulanTerpilih(b.tanggal_kedaluwarsa || b.exp) &&
        b.batas_retur &&
        b.batas_retur < (b.tanggal_kedaluwarsa || b.exp)
      );
      const transaksiBulanan = (db.transaksi_keluar || []).filter((t) => bulanTerpilih(t.tanggal));
      const penjualanKategori = new Map();
      for (const transaksi of transaksiBulanan) {
        const batch = db.batch.find((b) => String(b.id) === String(transaksi.batch_id));
        const obat = batch && db.obat.find((o) => String(o.id) === String(batch.obat_id));
        const kategori = obat?.kategori || 'Tanpa Kategori';
        const penjualan = penjualanKategori.get(kategori) || { total_penjualan: 0 };
        const harga = obat?.harga_beli_ref;
        if (harga === null || harga === undefined || !Number.isFinite(Number(harga))) {
          penjualan.total_penjualan = null;
        } else if (penjualan.total_penjualan !== null) {
          penjualan.total_penjualan += Number(transaksi.jumlah) * Number(harga);
        }
        penjualanKategori.set(kategori, penjualan);
      }
      const penjualan_per_kategori = [...penjualanKategori.entries()]
        .map(([kategori, nilai]) => ({ kategori, ...nilai }))
        .sort((a, b) => {
          if (a.total_penjualan === null) return b.total_penjualan === null ? a.kategori.localeCompare(b.kategori) : 1;
          if (b.total_penjualan === null) return -1;
          return b.total_penjualan - a.total_penjualan || a.kategori.localeCompare(b.kategori);
        });
      const omzetPenjualan = penjualan_per_kategori.some((item) => item.total_penjualan === null)
        ? null
        : penjualan_per_kategori.reduce((total, item) => total + item.total_penjualan, 0);
      const aktifBerstok = aktif.filter((b) =>
        Number(b.jumlah_saat_ini) > 0 &&
        !['sudah_diretur', 'dibuang'].includes(b.status_retur)
      );
      const hitunganStatusRisiko = new Map();
      for (const batch of aktifBerstok) {
        const status = String(batch.status_risiko || '').trim() || 'belum_tersedia';
        hitunganStatusRisiko.set(status, (hitunganStatusRisiko.get(status) || 0) + 1);
      }
      const totalBatch = aktifBerstok.length;
      const distribusi_status_risiko = [...hitunganStatusRisiko.entries()]
        .map(([status_risiko, jumlah_batch]) => ({
          status_risiko,
          jumlah_batch,
          persentase: totalBatch ? Number(((jumlah_batch / totalBatch) * 100).toFixed(2)) : 0,
        }))
        .sort((a, b) => b.jumlah_batch - a.jumlah_batch || a.status_risiko.localeCompare(b.status_risiko));
      const penjualan_12_bulan = [];
      for (let offset = 11; offset >= 0; offset -= 1) {
        const tanggalBulan = new Date(Date.UTC(tahun, nomorBulan - 1 - offset, 1));
        const tahunBulan = tanggalBulan.getUTCFullYear();
        const angkaBulan = String(tanggalBulan.getUTCMonth() + 1).padStart(2, '0');
        const awalBulanRiwayat = `${tahunBulan}-${angkaBulan}-01`;
        const tanggalBulanBerikutnya = new Date(Date.UTC(tahunBulan, Number(angkaBulan), 1));
        const akhirBulanRiwayat = `${tanggalBulanBerikutnya.getUTCFullYear()}-${String(tanggalBulanBerikutnya.getUTCMonth() + 1).padStart(2, '0')}-01`;
        const total_penjualan = (db.transaksi_keluar || [])
          .filter((transaksi) => {
            const tanggal = String(transaksi.tanggal || '').slice(0, 10);
            return tanggal >= awalBulanRiwayat && tanggal < akhirBulanRiwayat;
          })
          .reduce((total, transaksi) => total + Number(transaksi.jumlah || 0), 0);
        penjualan_12_bulan.push({
          bulan: `${tahunBulan}-${angkaBulan}`,
          total_penjualan,
        });
      }
      return {
        nilai_persediaan_aktif: nilaiStok(aktif),
        jumlah_batch_berisiko: berisiko.length,
        nilai_stok_berisiko: nilaiStok(berisiko),
        nilai_stok_kedaluwarsa: nilaiStok(kedaluwarsa),
        omzet_penjualan: omzetPenjualan,
        penjualan_per_kategori,
        penjualan_12_bulan,
        distribusi_status_risiko,
      };
    },
    async buatBanyakBatch(barisList, userId = null) {
      const hasil = [];
      for (const b of barisList) {
        const rec = { ...salin(b), created_by: userId, created_at: sekarang(), updated_at: sekarang() };
        db.batch.push(rec);
        hasil.push({ id: rec.id });
      }
      return hasil;
    },
    async perbaruiBatch(id, field) {
      const b = db.batch.find((x) => String(x.id) === String(id));
      if (!b) throw new Error(`Batch ${id} tidak ada`);
      Object.assign(b, salin(field), { updated_at: sekarang() });
    },
    async catatPenyesuaian(log) {
      const baris = { id: ++seq.penyesuaian_stok, ...salin(log), created_at: sekarang() };
      db.penyesuaian_stok.push(baris);
      return salin(baris);
    },
    async daftarPenyesuaian(batchId) {
      return db.penyesuaian_stok
        .filter((p) => String(p.batch_id) === String(batchId))
        .sort((a, b) => (a.created_at < b.created_at ? 1 : -1) || b.id - a.id)
        .map((p) => ({
          id: p.id,
          batch_id: p.batch_id,
          tanggal: p.created_at,
          jumlah_sebelum: p.jumlah_sebelum,
          jumlah_sesudah: p.jumlah_sesudah,
          selisih: p.selisih,
          alasan: p.alasan,
          jenis: p.jenis || 'opname',
          petugas: (db.pengguna.find((u) => u.id === p.user_id) || {}).nama || null,
        }));
    },
    async daftarSemuaPenyesuaian({ limit = 200 } = {}) {
      return db.penyesuaian_stok
        .slice()
        .sort(urutTerbaru)
        .slice(0, Number(limit) || 200)
        .map((p) => {
          const b = db.batch.find((x) => String(x.id) === String(p.batch_id));
          const g = b ? gabungBatch(b) : {};
          return {
            id: p.id,
            batch_id: p.batch_id,
            tanggal: p.created_at,
            jumlah_sebelum: p.jumlah_sebelum,
            jumlah_sesudah: p.jumlah_sesudah,
            selisih: p.selisih,
            alasan: p.alasan,
            jenis: p.jenis || 'opname',
            nama_obat: g.nama_obat || null,
            nomor_batch: g.nomor_batch || null,
            petugas: (db.pengguna.find((u) => u.id === p.user_id) || {}).nama || 'Petugas Apotek',
          };
        });
    },
    async catatRetur(rec) {
      const baris = { id: ++seq.retur_batch, ...salin(rec), created_at: sekarang() };
      db.retur_batch.push(baris);
      return salin(baris);
    },
    async daftarRetur() {
      return db.retur_batch.map((r) => riwayatTindakan(r)).sort(urutTerbaru);
    },
    async catatPembuangan(rec) {
      const baris = { id: ++seq.pembuangan_batch, ...salin(rec), created_at: sekarang() };
      db.pembuangan_batch.push(baris);
      return salin(baris);
    },
    async daftarPembuangan() {
      return db.pembuangan_batch.map((r) => riwayatTindakan(r)).sort(urutTerbaru);
    },
    async catatInferensi(rec) {
      db.riwayat_inferensi.push({ id: ++seq.riwayat_inferensi, ...salin(rec), created_at: sekarang() });
    },
    async daftarCatatanKalender({ tanggal, bulan_awal, bulan_akhir, kategori } = {}) {
      let list = db.catatan_kalender.slice();
      if (tanggal) list = list.filter((c) => c.tanggal === tanggal);
      if (bulan_awal) list = list.filter((c) => String(c.tanggal || '').slice(0, 7) >= bulan_awal);
      if (bulan_akhir) list = list.filter((c) => String(c.tanggal || '').slice(0, 7) <= bulan_akhir);
      if (kategori) list = list.filter((c) => c.kategori === kategori);
      return list
        .sort((a, b) => a.tanggal.localeCompare(b.tanggal) || (a.created_at < b.created_at ? 1 : a.created_at > b.created_at ? -1 : b.id - a.id))
        .map((c) => ({
          ...salin(c),
          petugas: (db.pengguna.find((u) => u.id === c.user_id) || {}).nama || 'Petugas Apotek',
        }));
    },
    async ambilCatatanKalender(id) {
      const c = db.catatan_kalender.find((x) => x.id === Number(id));
      if (!c) return null;
      return {
        ...salin(c),
        petugas: (db.pengguna.find((u) => u.id === c.user_id) || {}).nama || 'Petugas Apotek',
      };
    },
    async buatCatatanKalender(rec) {
      const waktu = sekarang();
      const baris = {
        id: ++seq.catatan_kalender,
        tanggal: rec.tanggal,
        teks: rec.teks,
        kategori: rec.kategori || 'merah',
        selesai: Boolean(rec.selesai),
        user_id: rec.user_id ?? null,
        created_at: waktu,
        updated_at: waktu,
      };
      db.catatan_kalender.push(baris);
      return {
        ...salin(baris),
        petugas: (db.pengguna.find((u) => u.id === baris.user_id) || {}).nama || 'Petugas Apotek',
      };
    },
    async perbaruiCatatanKalender(id, patch) {
      const c = db.catatan_kalender.find((x) => x.id === Number(id));
      if (!c) return null;
      for (const k of ['tanggal', 'teks', 'kategori', 'selesai']) {
        if (patch[k] !== undefined) c[k] = patch[k];
      }
      c.updated_at = sekarang();
      return {
        ...salin(c),
        petugas: (db.pengguna.find((u) => u.id === c.user_id) || {}).nama || 'Petugas Apotek',
      };
    },
    async hapusCatatanKalender(id) {
      const idx = db.catatan_kalender.findIndex((x) => x.id === Number(id));
      if (idx === -1) return null;
      const [dihapus] = db.catatan_kalender.splice(idx, 1);
      return salin({
        id: dihapus.id,
        tanggal: dihapus.tanggal,
        teks: dihapus.teks,
        kategori: dihapus.kategori,
        selesai: dihapus.selesai,
      });
    },
    async buatDaftarIdBerikutnya(entitas, jumlah = 1) {
      const spek = spesifikasiId(entitas);
      return idBerikutnyaDariDaftar(entitas, db[spek.tabel].map((row) => row.id), jumlah);
    },
    async buatIdBerikutnya(entitas) {
      const [id] = await repo.buatDaftarIdBerikutnya(entitas, 1);
      return id;
    },
    async transaksi(fn) {
      const cadangan = salin(db);
      const cadSeq = { ...seq };
      try {
        return await fn(repo);
      } catch (e) {
        db = cadangan;
        Object.assign(seq, cadSeq);
        throw e;
      }
    },
  };
  return repo;
}

module.exports = { buatRepoMemori };
