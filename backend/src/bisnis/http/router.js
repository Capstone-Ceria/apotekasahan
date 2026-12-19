'use strict';

const crypto = require('node:crypto');
const express = require('express');
const { GalatBisnis } = require('../lib/galat');
const tgl = require('../lib/tanggal');
const { buatSkema } = require('./skema');

function cocokRahasia(diterima, diharapkan) {
  if (typeof diterima !== 'string' || typeof diharapkan !== 'string' || !diharapkan) return false;
  const a = Buffer.from(diterima, 'utf8');
  const b = Buffer.from(diharapkan, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

/**
 * Router Express untuk endpoint milik logika bisnis. Router ini TIDAK membuat
 * app, tidak mengurus login/JWT, dan tidak membuka koneksi DB: Charlene cukup
 * me-mount-nya di app utama.
 *
 *   app.use('/api/v1', buatRouterBisnis({ bisnis, auth: { wajibLogin, wajibAdmin } }));
 *
 * `auth.wajibLogin` / `auth.wajibAdmin` = middleware milik Charlene [A-24].
 * Default di bawah hanya mengecek `req.user` (diasumsikan diisi middleware JWT Charlene).
 */
const authDefault = {
  wajibLogin(req, res, next) {
    if (!req.user) return res.status(401).json({ sukses: false, pesan: 'Sesi tidak valid, silakan login ulang', error_kode: 'AUTH_REQUIRED' });
    return next();
  },
  wajibAdmin(req, res, next) {
    if (!req.user) return res.status(401).json({ sukses: false, pesan: 'Sesi tidak valid, silakan login ulang', error_kode: 'AUTH_REQUIRED' });
    if (req.user.role !== 'admin') return res.status(403).json({ sukses: false, pesan: 'Hanya admin yang boleh mengakses fitur ini', error_kode: 'AUTH_FORBIDDEN' });
    return next();
  },
};

const ok = (res, pesan, data, extra = {}, status = 200) => res.status(status).json({ sukses: true, pesan, data, ...extra });

function validasi(skema, nilai) {
  const { error, value } = skema.validate(nilai, { abortEarly: false, convert: true, stripUnknown: false });
  if (error) {
    throw new GalatBisnis(
      400,
      'ERR_VALIDASI',
      'Validasi input gagal',
      error.details.map((d) => ({ field: d.path.join('.'), pesan: d.message.replace(/"/g, '') }))
    );
  }
  return value;
}

function buatWajibIzin(bisnis, wajibLogin) {
  return (...kunciList) => (req, res, next) => {
    wajibLogin(req, res, () => {
      if (req.user && req.user.role === 'admin') return next();
      Promise.resolve(bisnis.pengaturan.karyawanBoleh(kunciList))
        .then((diizinkan) => {
          if (diizinkan) return next();
          return res.status(403).json({
            sukses: false,
            pesan: 'Akses fitur pengaturan ini belum diizinkan untuk akun karyawan',
            error_kode: 'AUTH_FORBIDDEN',
          });
        })
        .catch(next);
    });
  };
}

function buatRouterBisnis({ bisnis, auth = {}, cronSecret } = {}) {
  if (!bisnis) throw new Error('bisnis wajib diisi');
  const { wajibLogin, wajibAdmin } = { ...authDefault, ...auth };
  const wajibIzin = buatWajibIzin(bisnis, wajibLogin);
  const rahasiaCron = typeof cronSecret === 'string' ? cronSecret.trim() : '';
  function wajibCron(req, res, next) {
    if (!rahasiaCron) {
      return res.status(503).json({
        sukses: false,
        pesan: 'Endpoint cron belum dikonfigurasi (CRON_SECRET kosong)',
        error_kode: 'CRON_TIDAK_AKTIF',
      });
    }
    if (!cocokRahasia(req.get('X-Cron-Secret'), rahasiaCron)) {
      return res.status(401).json({
        sukses: false,
        pesan: 'Token cron tidak valid',
        error_kode: 'AUTH_REQUIRED',
      });
    }
    return next();
  }
  const skema = buatSkema(bisnis.konfigurasi);
  const r = express.Router();
  const h = (fn) => (req, res, next) => Promise.resolve(fn(req, res)).catch(next);

  // ---- Pengaturan (baca semua user login; tulis cek RBAC dinamis akses_karyawan) ----
  r.get('/pengaturan', wajibLogin, h(async (req, res) => ok(res, 'Pengaturan sistem berhasil dimuat', await bisnis.pengaturan.ambil())));

  r.put('/pengaturan', wajibIzin('operasional'), h(async (req, res) => {
    const body = validasi(skema.ubahPengaturan, req.body || {});
    if (body.tanggal_acuan && !tgl.valid(body.tanggal_acuan)) {
      throw new GalatBisnis(400, 'ERR_VALIDASI', 'Validasi input gagal', [{ field: 'tanggal_acuan', pesan: 'Tanggal tidak valid' }]);
    }
    const hasil = await bisnis.pengaturan.ubah(body);
    return ok(res, 'Pengaturan sistem berhasil diperbarui', hasil.pengaturan, {
      meta: { batch_status_retur_berubah: hasil.batch_status_retur_berubah, hitung_ulang_skor: hasil.hitung_ulang_skor },
    });
  }));

  r.get('/pengaturan/aturan-retur', wajibLogin, h(async (req, res) =>
    ok(res, 'Aturan retur per distributor berhasil dimuat', await bisnis.pengaturan.daftarAturanRetur())));

  r.put('/pengaturan/aturan-retur/:distributor_id', wajibIzin('rekanan'), h(async (req, res) => {
    const { distributor_id } = validasi(skema.paramDistributor, req.params);
    const body = validasi(skema.ubahAturanRetur, req.body || {});
    const hasil = await bisnis.pengaturan.ubahAturanRetur(distributor_id, body);
    return ok(res, `Aturan retur berhasil diperbarui. ${hasil.total_batch_terdampak} batch terkait telah dihitung ulang batas returnya.`, hasil);
  }));

  // ---- Pengaturan sekunder (Profil Apotek, Kategori, SOP, Akses Karyawan -> JSON di tabel pengaturan) ----
  r.get('/pengaturan/akses-karyawan', wajibLogin, h(async (_req, res) =>
    ok(res, 'Hak akses menu karyawan berhasil dimuat', await bisnis.pengaturan.ambilAksesKaryawan())));
  r.put('/pengaturan/akses-karyawan', wajibAdmin, h(async (req, res) => {
    const body = validasi(skema.aksesKaryawan, req.body || {});
    return ok(res, 'Hak akses menu karyawan berhasil diperbarui', await bisnis.pengaturan.simpanAksesKaryawan(body));
  }));

  r.get('/pengaturan/profil', wajibLogin, h(async (_req, res) =>
    ok(res, 'Profil apotek berhasil dimuat', await bisnis.pengaturan.ambilJson('profil_apotek', null))));
  r.put('/pengaturan/profil', wajibIzin('identitas', 'legalitas', 'dokumen'), h(async (req, res) => {
    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
      throw new GalatBisnis(400, 'ERR_VALIDASI', 'Data profil harus berupa objek');
    }
    return ok(res, 'Profil apotek berhasil diperbarui', await bisnis.pengaturan.simpanJson('profil_apotek', req.body));
  }));

  r.get('/pengaturan/kategori', wajibLogin, h(async (_req, res) =>
    ok(res, 'Daftar kategori obat berhasil dimuat', await bisnis.pengaturan.ambilJson('kategori_list', null))));
  r.put('/pengaturan/kategori', wajibIzin('kategori'), h(async (req, res) => {
    const list = Array.isArray(req.body) ? req.body : req.body && req.body.items;
    if (!Array.isArray(list)) {
      throw new GalatBisnis(400, 'ERR_VALIDASI', 'Daftar kategori harus berupa array');
    }
    return ok(res, 'Daftar kategori obat berhasil disimpan', await bisnis.pengaturan.simpanJson('kategori_list', list));
  }));

  r.get('/pengaturan/sop', wajibLogin, h(async (_req, res) =>
    ok(res, 'Langkah SOP berhasil dimuat', await bisnis.pengaturan.ambilJson('sop_steps', null))));
  r.put('/pengaturan/sop', wajibAdmin, h(async (req, res) => {
    const steps = Array.isArray(req.body) ? req.body : req.body && req.body.items;
    if (!Array.isArray(steps)) {
      throw new GalatBisnis(400, 'ERR_VALIDASI', 'Daftar SOP harus berupa array');
    }
    return ok(res, 'Langkah SOP berhasil disimpan', await bisnis.pengaturan.simpanJson('sop_steps', steps));
  }));

  r.get('/pengaturan/rak', wajibLogin, h(async (_req, res) =>
    ok(res, 'Konfigurasi folder lokasi rak berhasil dimuat', await bisnis.pengaturan.ambilJson('lokasi_rak', null))));
  r.put('/pengaturan/rak', wajibLogin, h(async (req, res) => {
    const body = req.body;
    if (
      !body ||
      typeof body !== 'object' ||
      Array.isArray(body) ||
      !Array.isArray(body.folders) ||
      !body.batch_map ||
      typeof body.batch_map !== 'object' ||
      Array.isArray(body.batch_map)
    ) {
      throw new GalatBisnis(400, 'ERR_VALIDASI', 'Data rak harus berisi folders (array) dan batch_map (objek)');
    }
    const isiMapValid = Object.entries(body.batch_map).every(([k, v]) => k.length <= 64 && typeof v === 'string' && v.length <= 64);
    if (!isiMapValid) {
      throw new GalatBisnis(400, 'ERR_VALIDASI', 'Isi batch_map harus berupa pasangan id batch -> id folder (teks)');
    }

    if (req.user && req.user.role === 'admin') {
      const tersimpan = { folders: body.folders, batch_map: body.batch_map };
      return ok(res, 'Konfigurasi folder lokasi rak berhasil disimpan', await bisnis.pengaturan.simpanJson('lokasi_rak', tersimpan));
    }

    // Karyawan: hanya boleh memindahkan batch antar folder. Daftar folder (buat/ubah/hapus rak) khusus admin,
    // dan pemetaan lama tidak bisa dihapus massal (digabung, bukan ditimpa).
    const lama = (await bisnis.pengaturan.ambilJson('lokasi_rak', null)) || {};
    const foldersLama = Array.isArray(lama.folders) ? lama.folders : [];
    const mapLama = lama.batch_map && typeof lama.batch_map === 'object' && !Array.isArray(lama.batch_map) ? lama.batch_map : {};
    if (foldersLama.length > 0 && JSON.stringify(body.folders) !== JSON.stringify(foldersLama)) {
      throw new GalatBisnis(403, 'AUTH_FORBIDDEN', 'Hanya admin yang boleh membuat, mengubah, atau menghapus folder rak');
    }
    const tersimpan = { folders: foldersLama, batch_map: { ...mapLama, ...body.batch_map } };
    return ok(res, 'Pemetaan lokasi rak berhasil disimpan', await bisnis.pengaturan.simpanJson('lokasi_rak', tersimpan));
  }));

  // ---- Pengingat ----
  r.get('/pengingat', wajibLogin, h(async (req, res) => {
    const q = validasi(skema.queryPengingat, req.query);
    return ok(res, 'Daftar pengingat aktif berhasil diambil', await bisnis.laporan.daftarPengingat(q));
  }));

  r.get('/pengingat/notifikasi', wajibLogin, h(async (req, res) =>
    ok(res, 'Notifikasi berhasil diambil', await bisnis.laporan.notifikasi())));

  // ---- Penyesuaian stok ----
  r.get('/penyesuaian-stok', wajibLogin, h(async (req, res) => {
    const limit = Math.min(500, Math.max(1, Number(req.query.limit) || 200));
    return ok(res, 'Riwayat penyesuaian stok berhasil dimuat', await bisnis.penyesuaian.daftarSemua({ limit }));
  }));

  r.post('/penyesuaian-stok', wajibLogin, h(async (req, res) => {
    const body = validasi(skema.penyesuaian, req.body || {});
    return ok(res, 'Stok berhasil disesuaikan', await bisnis.penyesuaian.sesuaikan(body, req.user));
  }));

  r.post('/penyesuaian-stok/massal', wajibLogin, h(async (req, res) => {
    const body = validasi(skema.penyesuaianMassal, req.body || {});
    const hasil = await bisnis.penyesuaian.sesuaikanMassal(body, req.user);
    return ok(res, `${hasil.jumlah_berhasil} dari ${hasil.total_baris} baris berhasil disesuaikan`, hasil);
  }));

  // ---- Retur, pembuangan, prioritas jual (triage #7-#9) ----
  r.post('/retur', wajibLogin, h(async (req, res) => {
    const body = validasi(skema.retur, req.body || {});
    const hasil = await bisnis.tindakanStok.catatRetur(body, req.user);
    return ok(res, `${hasil.jumlah_diproses} batch berhasil dicatat returnya`, hasil, {}, 201);
  }));
  r.get('/retur', wajibLogin, h(async (req, res) => ok(res, 'Riwayat retur berhasil dimuat', await bisnis.tindakanStok.riwayatRetur())));

  r.post(['/batches/:id/buang', '/batch/:id/buang'], wajibLogin, h(async (req, res) => {
    const { id } = validasi(skema.paramId, req.params);
    const body = validasi(skema.buang, req.body || {});
    return ok(res, 'Pembuangan batch berhasil dicatat', await bisnis.tindakanStok.catatDibuang(id, body, req.user), {}, 201);
  }));
  r.get('/pembuangan', wajibLogin, h(async (req, res) => ok(res, 'Riwayat pembuangan berhasil dimuat', await bisnis.tindakanStok.riwayatPembuangan())));

  r.patch(['/batches/:id/prioritas-jual', '/batch/:id/prioritas-jual'], wajibLogin, h(async (req, res) => {
    const { id } = validasi(skema.paramId, req.params);
    const body = validasi(skema.prioritasJual, req.body || {});
    return ok(res, 'Batch ditandai prioritas jual', await bisnis.tindakanStok.tandaiPrioritasJual(id, body, req.user));
  }));

  r.get('/batches/:id/penyesuaian', wajibLogin, h(async (req, res) => {
    const { id } = validasi(skema.paramId, req.params);
    return ok(res, 'Riwayat penyesuaian berhasil dimuat', await bisnis.penyesuaian.riwayat(id));
  }));

  // ---- Inventori / batch ----
  r.get('/batches', wajibLogin, h(async (req, res) => {
    const q = validasi(skema.queryBatch, req.query);
    const { data, meta, agregasi, tanggal_acuan } = await bisnis.laporan.tabelInventori(q);
    return ok(res, 'Daftar batch berhasil diambil', data, { meta: { ...meta, tanggal_acuan, agregasi } });
  }));

  r.get('/batches/:id', wajibLogin, h(async (req, res) => {
    const { id } = validasi(skema.paramId, req.params);
    return ok(res, 'Detail batch berhasil dimuat', await bisnis.laporan.detailBatch(id));
  }));

  // ---- Riwayat barang keluar (transaksi_keluar, baca-saja, data simulasi historis) ----
  r.get('/transaksi-keluar', wajibLogin, h(async (req, res) => {
    const q = validasi(skema.queryTransaksiKeluar, req.query || {});
    const hasil = await bisnis.laporan.daftarTransaksiKeluar(q);
    return ok(res, 'Riwayat barang keluar berhasil dimuat', hasil.items, {
      sumber_data: hasil.sumber_data,
      ringkasan: hasil.ringkasan,
      meta: {
        total: hasil.total,
        page: hasil.page,
        limit: hasil.limit,
        total_pages: hasil.total_pages,
      },
    });
  }));

  r.get('/batches/:id/transaksi-keluar', wajibLogin, h(async (req, res) => {
    const { id } = validasi(skema.paramId, req.params);
    const q = validasi(skema.queryTransaksiKeluar, req.query || {});
    const hasil = await bisnis.laporan.riwayatKeluarBatch(id, q);
    return ok(res, 'Riwayat barang keluar batch berhasil dimuat', hasil.items, {
      sumber_data: hasil.sumber_data,
      batch: hasil.batch,
      rekonsiliasi: hasil.rekonsiliasi,
      ringkasan: hasil.ringkasan,
      meta: {
        total: hasil.total,
        page: hasil.page,
        limit: hasil.limit,
        total_pages: hasil.total_pages,
      },
    });
  }));

  // ---- Kalender (openapi: /kalender/milestones, /kalender/export.ics; docs/03 §10.2: /kalender/ekspor-ics) ----
  r.get('/kalender/milestones', wajibLogin, h(async (req, res) => {
    const { rentang, items } = await bisnis.laporan.milestoneBulanan(req.query);
    return res.json({ sukses: true, pesan: 'Daftar tenggat kalender berhasil dimuat', bulan: rentang.bulan, tahun: rentang.tahun, total_kejadian: items.length, data: items });
  }));

  r.get(['/kalender/export.ics', '/kalender/ekspor-ics'], wajibLogin, h(async (req, res) => {
    const { rentang, teks } = await bisnis.laporan.kalenderIcs(req.query);
    res.set('Content-Type', 'text/calendar; charset=utf-8');
    res.set('Content-Disposition', `attachment; filename="simaaf-kalender-${rentang.bulan_awal}${rentang.bulan_awal === rentang.bulan_akhir ? '' : `_${rentang.bulan_akhir}`}.ics"`);
    return res.send(teks);
  }));

  r.get('/kalender/hari-libur', wajibLogin, h(async (req, res) => {
    const { daftar, tahun, lengkap } = bisnis.laporan.hariLibur(req.query.tahun);
    return ok(res, 'Hari libur nasional berhasil dimuat', daftar, { meta: { tahun, data_tersedia: lengkap } });
  }));

  // ---- Catatan harian kalender (lintas shift/perangkat) ----
  r.get('/kalender/catatan', wajibLogin, h(async (req, res) => {
    const q = validasi(skema.queryCatatanKalender, req.query || {});
    const data = await bisnis.catatanKalender.daftar(q);
    return ok(res, 'Daftar catatan kalender berhasil dimuat', data, { meta: { total: data.length } });
  }));

  r.post('/kalender/catatan', wajibLogin, h(async (req, res) => {
    const body = validasi(skema.buatCatatanKalender, req.body || {});
    const data = await bisnis.catatanKalender.buat(body, req.user);
    return ok(res, 'Catatan kalender berhasil ditambahkan', data, {}, 201);
  }));

  r.patch('/kalender/catatan/:id', wajibLogin, h(async (req, res) => {
    const { id } = validasi(skema.paramIdNumerik, req.params);
    const body = validasi(skema.ubahCatatanKalender, req.body || {});
    const data = await bisnis.catatanKalender.ubah(id, body, req.user);
    return ok(res, 'Catatan kalender berhasil diperbarui', data);
  }));

  r.delete('/kalender/catatan/:id', wajibLogin, h(async (req, res) => {
    const { id } = validasi(skema.paramIdNumerik, req.params);
    const data = await bisnis.catatanKalender.hapus(id, req.user);
    return ok(res, 'Catatan kalender berhasil dihapus', data);
  }));

  // ---- Dashboard ----
  r.get('/dashboard/analitik', wajibAdmin, h(async (req, res) => {
    const bulan = String(req.query.bulan || '');
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(bulan)) {
      throw new GalatBisnis(400, 'ERR_VALIDASI', 'Format bulan harus YYYY-MM', [{ field: 'bulan', pesan: 'Pilih bulan yang valid' }]);
    }
    return ok(res, 'Analitik bulanan berhasil dimuat', await bisnis.laporan.ringkasanAnalitikBulanan({ bulan }));
  }));

  // ---- Simulasi cek risiko AI (proxy backend -> FastAPI / stub) ----
  r.post('/risiko/simulasi', wajibLogin, h(async (req, res) => {
    const body = validasi(skema.simulasiRisiko, req.body || {});
    const hasil = await bisnis.risiko.simulasi(body);
    return ok(res, 'Simulasi risiko kedaluwarsa berhasil dihitung', hasil);
  }));

  // ---- Usulan tambahan: hitung ulang skor yang "belum tersedia" ----
  r.post('/risiko/hitung-ulang', wajibAdmin, h(async (req, res) => {
    const body = validasi(skema.hitungUlangSkor, req.body || {});
    const hasil = await bisnis.risiko.hitungUlang({ ids: body.batch_ids, hanyaBelumTersedia: body.hanya_belum_tersedia });
    return ok(res, `${hasil.sukses} skor berhasil dihitung, ${hasil.fallback} masih belum tersedia`, hasil);
  }));

  // ---- Pemicu cron eksternal (GitHub Actions / Render Cron) untuk pembaruan malam ----
  r.post('/risiko/hitung-ulang-malam', wajibCron, h(async (_req, res) => {
    const hasil = await bisnis.risiko.jalankanPembaruanMalam({ pemicu: 'cron_http' });
    if (hasil.dilewati) {
      return ok(res, 'Pembaruan risiko malam sedang berjalan, permintaan dilewati', hasil);
    }
    return ok(res, `Pembaruan risiko malam selesai: ${hasil.sukses} skor berhasil diperbarui, ${hasil.fallback} dipertahankan/fallback`, hasil);
  }));

  // Error handler khusus router ini, format docs/03 §1.2 C
  // eslint-disable-next-line no-unused-vars
  r.use((err, req, res, next) => {
    if (err instanceof GalatBisnis) {
      return res.status(err.status).json({ sukses: false, pesan: err.message, error_kode: err.kode, ...(err.detail ? { detail: err.detail } : {}) });
    }
    if (err && err.type === 'entity.parse.failed') {
      return res.status(400).json({ sukses: false, pesan: 'Body JSON tidak valid', error_kode: 'ERR_VALIDASI' });
    }
    (req.app.get('logger') || console).error(err);
    return res.status(500).json({ sukses: false, pesan: 'Terjadi gangguan pada server', error_kode: 'ERR_SERVER' });
  });

  return r;
}

module.exports = { buatRouterBisnis, authDefault, buatWajibIzin };
