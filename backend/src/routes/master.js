'use strict';

const express = require('express');
const Joi = require('joi');
const { GalatBisnis } = require('../bisnis/lib/galat');
const { validId } = require('../bisnis/domain/id');
const { buatWajibIzin } = require('../bisnis/http/router');

const normTeks = (x) => String(x ?? '').trim().replace(/\s+/g, ' ').toLowerCase();

const skemaTambahDistributor = Joi.object({
  nama: Joi.string().trim().min(2).max(150).required().messages({
    'any.required': 'Nama distributor wajib diisi',
    'string.empty': 'Nama distributor wajib diisi',
  }),
  aturan_retur_bulan: Joi.number().integer().valid(0, 1, 3, 6).default(0),
  diskon_umum_persen: Joi.number().min(0).max(100).default(0),
  alamat: Joi.string().allow('', null).max(500),
  telepon: Joi.string().allow('', null).max(30),
  email: Joi.string().allow('', null).max(150),
  kontak_person: Joi.string().allow('', null).max(100),
  keterangan_retur: Joi.string().allow('', null).max(500),
});

const skemaTambahObat = Joi.object({
  nama_obat: Joi.string().trim().min(2).max(200).required().messages({
    'any.required': 'Nama obat wajib diisi',
    'string.empty': 'Nama obat wajib diisi',
  }),
  distributor_id: Joi.string().trim().pattern(/^D\d{2,}$/).messages({
    'string.pattern.base': 'Format ID distributor tidak valid (contoh: D01)',
  }),
  kategori: Joi.string().trim().max(100).default('Umum'),
  satuan: Joi.string().trim().max(50).default('strip'),
  harga_beli_ref: Joi.number().min(0).allow(null),
  perlu_resep: Joi.boolean().default(false),
  kelas_perputaran: Joi.string().trim().max(30).default('sedang'),
  stok_minimum: Joi.number().integer().min(0).max(100000).default(10),
});

function buatRouterMaster({ repo, bisnis, auth }) {
  const r = express.Router();
  const { wajibLogin } = auth;
  const wajibIzin = buatWajibIzin(bisnis, wajibLogin);
  const h = (fn) => (req, res, next) => Promise.resolve(fn(req, res)).catch(next);

  // ---- Master Obat ----
  r.get('/obat', wajibLogin, h(async (req, res) => {
    if (!repo || typeof repo.daftarObat !== 'function') {
      return res.status(503).json({ sukses: false, pesan: 'Repository obat belum tersedia', error_kode: 'ERR_SERVER' });
    }
    const { search, kategori, distributor_id } = req.query;
    const data = await repo.daftarObat({
      search: search ? String(search) : undefined,
      kategori: kategori ? String(kategori) : undefined,
      distributor_id: distributor_id ? String(distributor_id) : undefined,
    });
    return res.json({ sukses: true, pesan: 'Daftar master obat berhasil dimuat', data });
  }));

  r.post('/obat', wajibLogin, h(async (req, res) => {
    if (!repo || typeof repo.buatObat !== 'function') {
      return res.status(503).json({ sukses: false, pesan: 'Repository obat belum tersedia', error_kode: 'ERR_SERVER' });
    }
    const { error, value } = skemaTambahObat.validate(req.body || {}, { abortEarly: false, stripUnknown: true });
    if (error) {
      throw new GalatBisnis(
        400,
        'ERR_VALIDASI',
        'Validasi obat gagal',
        error.details.map((d) => ({ field: d.path.join('.'), pesan: d.message }))
      );
    }

    let distId = value.distributor_id;
    if (distId) {
      const dist = await repo.ambilDistributor(distId);
      if (!dist) throw new GalatBisnis(404, 'ERR_TIDAK_DITEMUKAN', 'Distributor tidak ditemukan');
    } else {
      const semuaDist = await repo.daftarDistributor();
      if (!semuaDist.length) {
        throw new GalatBisnis(400, 'ERR_VALIDASI', 'Belum ada distributor aktif; isi distributor_id atau buat distributor terlebih dahulu');
      }
      distId = semuaDist[0].id;
    }

    const created = await repo.transaksi(async (tx) => tx.buatObat({ ...value, distributor_id: distId }));
    return res.status(201).json({ sukses: true, pesan: 'Master obat baru berhasil ditambahkan', data: created });
  }));

  // ---- Master Distributor ----
  r.get('/distributor', wajibLogin, h(async (_req, res) => {
    if (!repo || typeof repo.daftarDistributor !== 'function') {
      return res.status(503).json({ sukses: false, pesan: 'Repository distributor belum tersedia', error_kode: 'ERR_SERVER' });
    }
    const data = await repo.daftarDistributor();
    return res.json({ sukses: true, pesan: 'Daftar distributor berhasil dimuat', data });
  }));

  r.post('/distributor', wajibIzin('rekanan'), h(async (req, res) => {
    const { error, value } = skemaTambahDistributor.validate(req.body || {}, { abortEarly: false, stripUnknown: true });
    if (error) {
      throw new GalatBisnis(
        400,
        'ERR_VALIDASI',
        'Validasi distributor gagal',
        error.details.map((d) => ({ field: d.path.join('.'), pesan: d.message }))
      );
    }
    const created = await repo.transaksi(async (tx) => {
      const distId = await tx.buatIdBerikutnya('distributor');
      return tx.buatDistributor({ id: distId, ...value });
    });
    return res.status(201).json({ sukses: true, pesan: 'Distributor baru berhasil ditambahkan', data: created });
  }));

  r.delete('/distributor/:id', wajibIzin('rekanan'), h(async (req, res) => {
    const { id } = req.params;
    if (!validId('distributor', id)) {
      throw new GalatBisnis(400, 'ERR_VALIDASI', 'Format ID distributor tidak valid (contoh: D01)');
    }
    const deleted = await repo.hapusDistributor(id);
    if (!deleted) {
      throw new GalatBisnis(404, 'ERR_TIDAK_DITEMUKAN', 'Distributor tidak ditemukan');
    }
    return res.json({ sukses: true, pesan: 'Distributor berhasil dinonaktifkan', data: deleted });
  }));

  // ---- Input Batch / Faktur Baru (mendukung auto-create obat bila obat_id belum ada) ----
  r.post('/batches', wajibLogin, h(async (req, res) => {
    const body = req.body || {};
    const rawItems = Array.isArray(body) ? body : body.items;
    if (!Array.isArray(rawItems) || rawItems.length === 0) {
      throw new GalatBisnis(400, 'ERR_VALIDASI', 'Daftar item batch wajib diisi', [{ field: 'items', pesan: 'Minimal satu item' }]);
    }

    const pengaturan = await bisnis.pengaturan.ambil();
    const obatList = typeof repo.daftarObat === 'function' ? await repo.daftarObat({}) : [];
    const petaObatById = new Map(obatList.map((o) => [String(o.id), o]));
    const petaObatByKode = new Map(obatList.filter((o) => o.kode_obat).map((o) => [String(o.kode_obat).toUpperCase(), o]));
    const petaObatByNama = new Map(obatList.filter((o) => o.nama_obat).map((o) => [normTeks(o.nama_obat), o]));

    // Validasi awal & pengelompokan item per (distributor_id, tanggal_masuk)
    const itemNormal = [];
    for (let i = 0; i < rawItems.length; i += 1) {
      const it = rawItems[i] || {};
      const keyObatId = it.obat_id !== undefined && it.obat_id !== null && String(it.obat_id).trim() !== ''
        ? String(it.obat_id).trim()
        : null;
      let obatCocok = keyObatId
        ? (petaObatById.get(keyObatId) || petaObatByKode.get(keyObatId.toUpperCase()) || null)
        : null;
      const namaBersih = String(it.nama_obat || '').trim();
      if (!obatCocok && namaBersih) {
        obatCocok = petaObatByNama.get(normTeks(namaBersih)) || null;
      }

      if (!obatCocok && !keyObatId && !namaBersih) {
        throw new GalatBisnis(400, 'ERR_VALIDASI', 'Validasi input gagal', [
          { field: `items[${i}].obat_id`, pesan: 'Isi obat_id atau nama_obat untuk setiap item batch' },
        ]);
      }

      // Distributor wajib dari faktur (per item atau level faktur). Tidak ditebak dari obat/PBF pertama,
      // karena aturan retur tiap PBF berbeda dan batas retur akan salah tanpa terlihat.
      const distId = String(it.distributor_id || body.distributor_id || '').trim();
      if (!distId) {
        throw new GalatBisnis(400, 'ERR_VALIDASI', 'Validasi input gagal', [
          { field: `items[${i}].distributor_id`, pesan: 'Distributor (PBF) wajib diisi' },
        ]);
      }
      const tglMasuk = it.tanggal_masuk || body.tanggal_masuk || pengaturan.tanggal_acuan;
      itemNormal.push({
        asli: it,
        obatCocok,
        perluBuatObat: !obatCocok && Boolean(namaBersih),
        namaBersih,
        distributor_id: distId,
        tanggal_masuk: tglMasuk,
      });
    }

    // Validasi aturan bisnis & hitung batas_retur/nilai_total terlebih dahulu sebelum menulis ke DB
    const grupMap = new Map();
    for (let i = 0; i < itemNormal.length; i += 1) {
      const entry = itemNormal[i];
      const kunci = `${entry.distributor_id || ''}__${entry.tanggal_masuk || ''}`;
      if (!grupMap.has(kunci)) grupMap.set(kunci, { distributor_id: entry.distributor_id, tanggal_masuk: entry.tanggal_masuk, entri: [] });
      grupMap.get(kunci).entri.push(entry);
    }

    const barisDenganMeta = [];
    for (const grup of grupMap.values()) {
      const siap = await bisnis.batchMasuk.siapkan({
        distributor_id: grup.distributor_id,
        tanggal_masuk: grup.tanggal_masuk,
        items: grup.entri.map((e) => ({
          obat_id: e.obatCocok ? e.obatCocok.id : (e.perluBuatObat ? undefined : e.asli.obat_id),
          nomor_batch: e.asli.nomor_batch,
          tanggal_kedaluwarsa: e.asli.tanggal_kedaluwarsa,
          jumlah: e.asli.jumlah,
          harga_beli_satuan: e.asli.harga_beli_satuan,
          keterangan: e.asli.keterangan,
        })),
      });
      siap.baris.forEach((baris, idx) => {
        barisDenganMeta.push({ baris, meta: grup.entri[idx] });
      });
    }

    const { idsBaru, obatBaruDibuat } = await repo.transaksi(async (tx) => {
      const petaBaru = new Map(petaObatByNama);
      let jumlahObatBaru = 0;
      const barisFinal = [];

      for (const { baris, meta } of barisDenganMeta) {
        let obatIdFinal = baris.obat_id;
        if (meta.perluBuatObat) {
          const kunciNama = normTeks(meta.namaBersih);
          let obat = petaBaru.get(kunciNama);
          if (!obat && typeof tx.buatObat === 'function') {
            obat = await tx.buatObat({
              nama_obat: meta.namaBersih,
              kategori: meta.asli.kategori || 'Umum',
              satuan: meta.asli.satuan || 'strip',
              harga_beli_ref: Number.isFinite(Number(meta.asli.harga_beli_satuan)) ? Number(meta.asli.harga_beli_satuan) : null,
              perlu_resep: Boolean(meta.asli.perlu_resep),
              distributor_id: meta.distributor_id,
            });
            petaBaru.set(kunciNama, obat);
            jumlahObatBaru += 1;
          }
          obatIdFinal = obat ? obat.id : obatIdFinal;
        }
        barisFinal.push({ ...baris, obat_id: obatIdFinal });
      }

      const ids = await tx.buatDaftarIdBerikutnya('batch', barisFinal.length);
      const denganId = barisFinal.map((baris, idx) => ({ ...baris, id: ids[idx] }));
      await tx.buatBanyakBatch(denganId, req.user && req.user.id);
      return { idsBaru: ids, obatBaruDibuat: jumlahObatBaru };
    });

    // Hitung prediksi risiko setelah commit; kegagalan prediksi tidak membatalkan simpan batch
    await bisnis.batchMasuk.setelahTersimpan(idsBaru);

    const hasilDetail = [];
    for (const id of idsBaru) {
      hasilDetail.push(await bisnis.laporan.detailBatch(id));
    }

    return res.status(201).json({
      sukses: true,
      pesan: `${hasilDetail.length} batch baru berhasil disimpan`,
      data: hasilDetail,
      meta: { obat_baru_dibuat: obatBaruDibuat },
    });
  }));

  r.use((err, req, res, next) => {
    if (err instanceof GalatBisnis) {
      return res.status(err.status).json({
        sukses: false,
        pesan: err.message,
        error_kode: err.kode,
        ...(err.detail ? { detail: err.detail } : {}),
      });
    }
    return next(err);
  });

  return r;
}

module.exports = { buatRouterMaster };
