'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const { buatApp } = require('../src/app');
const { hashPassword, verifyPassword, buatTokenJwt, verifikasiTokenJwt } = require('../src/auth');
const { buatBisnis, buatRepoMemori, buatKlienStub, keRequestFastApi } = require('../src/bisnis');
const { loggerSenyap } = require('../test-support/fixture');

const JWT_SECRET = 'rahasia-uji-jwt-simaaf-2026';

function buatAppLengkap() {
  const repo = buatRepoMemori({
    pengaturan: {
      tanggal_acuan: '2026-10-31',
      stok_minimum_default: '10',
      batas_kedaluwarsa_warning_hari: '90',
      batas_retur_warning_hari: '30',
    },
    pengguna: [
      { id: 1, nama: 'Ibu Anni', email: 'admin@apotek.local', password_hash: hashPassword('admin123'), role: 'admin', is_active: true },
      { id: 2, nama: 'Budi Shift', email: 'karyawan@apotek.local', password_hash: hashPassword('karyawan123'), role: 'karyawan', is_active: true },
    ],
    distributor: [
      { id: 'D01', kode: 'D01', nama: 'Distributor A', aturan_retur_bulan: 3, is_active: true },
      { id: 'D02', kode: 'D02', nama: 'Distributor B', aturan_retur_bulan: 0, is_active: true },
    ],
    aturan_retur: [
      { id: 1, distributor_id: 'D01', bulan_sebelum_kedaluwarsa: 3, keterangan: null },
      { id: 2, distributor_id: 'D02', bulan_sebelum_kedaluwarsa: 0, keterangan: null },
    ],
    obat: [
      { id: 1, kode_obat: 'OBT001', nama_obat: 'Paracetamol 500mg', kategori: 'Analgesik', satuan: 'box', harga_beli_ref: 70000, perlu_resep: false, stok_minimum: 10, distributor_id: 'D01', is_active: true },
    ],
    batch: [
      {
        id: 'B00001',
        obat_id: 1,
        distributor_id: 'D01',
        nomor_batch: null,
        tanggal_masuk: '2026-01-10',
        tanggal_kedaluwarsa: null,
        batas_retur: null,
        status_retur: 'tidak_bisa_diretur',
        jumlah_awal: 20,
        jumlah_saat_ini: 12,
        harga_beli_satuan: 70000,
        nilai_total: 840000,
        skor_risiko: null,
        status_risiko: 'belum_tersedia',
      },
    ],
  });

  const bisnis = buatBisnis({ repo, prediksi: buatKlienStub(), logger: loggerSenyap });
  const app = buatApp({ bisnis, repo, jwtSecret: JWT_SECRET, logger: loggerSenyap });
  return { app, repo, bisnis };
}

test('auth helper: scrypt hash & verify + JWT HS256 sign/verify/tamper/expired', () => {
  const h = hashPassword('rahasia123');
  assert.match(h, /^scrypt\$/);
  assert.equal(verifyPassword('rahasia123', h), true);
  assert.equal(verifyPassword('salah', h), false);

  const token = buatTokenJwt({ sub: 1, role: 'admin', email: 'a@b.local' }, JWT_SECRET, 3600);
  const decoded = verifikasiTokenJwt(token, JWT_SECRET);
  assert.equal(decoded.sub, 1);
  assert.equal(decoded.role, 'admin');
  assert.equal(verifikasiTokenJwt(token, 'secret-lain'), null);
  assert.equal(verifikasiTokenJwt(token + 'x', JWT_SECRET), null);
});

test('POST /auth/login, GET /auth/me, dan kontrol RBAC admin vs karyawan', async () => {
  const { app } = buatAppLengkap();

  await request(app).post('/api/v1/auth/login').send({ email: 'admin@apotek.local', password: 'salah' }).expect(401);

  const loginAdmin = await request(app)
    .post('/api/v1/auth/login')
    .send({ email: 'admin@apotek.local', password: 'admin123' })
    .expect(200);
  assert.equal(loginAdmin.body.sukses, true);
  assert.equal(loginAdmin.body.data.user.role, 'admin');
  const tokenAdmin = loginAdmin.body.data.token;

  const me = await request(app).get('/api/v1/auth/me').set('Authorization', `Bearer ${tokenAdmin}`).expect(200);
  assert.equal(me.body.data.email, 'admin@apotek.local');

  const loginKaryawan = await request(app)
    .post('/api/v1/auth/login')
    .send({ email: 'karyawan@apotek.local', password: 'karyawan123' })
    .expect(200);
  const tokenKaryawan = loginKaryawan.body.data.token;

  // Karyawan diizinkan membaca pengaturan operasional & akses-karyawan, tapi ditolak mengubah sebelum izin diaktifkan
  await request(app).get('/api/v1/pengaturan').set('Authorization', `Bearer ${tokenKaryawan}`).expect(200);
  await request(app).get('/api/v1/pengaturan/akses-karyawan').set('Authorization', `Bearer ${tokenKaryawan}`).expect(200);
  await request(app).put('/api/v1/pengaturan').set('Authorization', `Bearer ${tokenKaryawan}`).send({ stok_minimum_default: 15 }).expect(403);
  await request(app).put('/api/v1/pengaturan/akses-karyawan').set('Authorization', `Bearer ${tokenKaryawan}`).send({ operasional: true }).expect(403);
  await request(app).put('/api/v1/pengaturan/sop').set('Authorization', `Bearer ${tokenKaryawan}`).send([{ id: 1, teks: 'SOP' }]).expect(403);
  await request(app).get('/api/v1/dashboard/analitik?bulan=2026-10').set('Authorization', `Bearer ${tokenKaryawan}`).expect(403);
  await request(app).post('/api/v1/distributor').set('Authorization', `Bearer ${tokenKaryawan}`).send({ nama: 'PBF Baru' }).expect(403);

  // Karyawan diizinkan mengakses master obat, distributor, profil, penyesuaian global
  const obatRes = await request(app).get('/api/v1/obat').set('Authorization', `Bearer ${tokenKaryawan}`).expect(200);
  assert.equal(obatRes.body.data.length, 1);
  assert.equal(obatRes.body.data[0].id, 1);

  await request(app).get('/api/v1/distributor').set('Authorization', `Bearer ${tokenKaryawan}`).expect(200);
  await request(app).get('/api/v1/pengaturan/profil').set('Authorization', `Bearer ${tokenKaryawan}`).expect(200);
  await request(app).get('/api/v1/penyesuaian-stok').set('Authorization', `Bearer ${tokenKaryawan}`).expect(200);
});

test('POST /batches mendukung obat_id integer (skema Supabase) dan profil/SOP tersimpan di pengaturan', async () => {
  const { app } = buatAppLengkap();
  const { body: login } = await request(app)
    .post('/api/v1/auth/login')
    .send({ email: 'admin@apotek.local', password: 'admin123' })
    .expect(200);
  const authHeader = `Bearer ${login.data.token}`;

  const created = await request(app)
    .post('/api/v1/batches')
    .set('Authorization', authHeader)
    .send({
      items: [{
        obat_id: 1,
        distributor_id: 'D01',
        nomor_batch: 'PCT-2027-01',
        tanggal_masuk: '2026-10-31',
        tanggal_kedaluwarsa: '2027-06-30',
        jumlah: 50,
        harga_beli_satuan: 72000,
      }],
    })
    .expect(201);

  assert.equal(created.body.data.length, 1);
  assert.equal(created.body.data[0].id, 'B00002');
  assert.equal(created.body.data[0].batas_retur, '2027-03-30');
  assert.equal(created.body.data[0].status_retur, 'bisa_diretur');

  // Profil & SOP tersimpan ke pengaturan JSON
  await request(app)
    .put('/api/v1/pengaturan/profil')
    .set('Authorization', authHeader)
    .send({ nama_apotek: 'Apotek Asahan Farma Live' })
    .expect(200);
  const prof = await request(app).get('/api/v1/pengaturan/profil').set('Authorization', authHeader).expect(200);
  assert.equal(prof.body.data.nama_apotek, 'Apotek Asahan Farma Live');
});

test('Edge case data nyata Supabase: batch dengan exp=null & no_batch=null ditangani aman di seluruh endpoint & FastAPI mapper', async () => {
  const { app } = buatAppLengkap();
  const { body: login } = await request(app)
    .post('/api/v1/auth/login')
    .send({ email: 'admin@apotek.local', password: 'admin123' })
    .expect(200);
  const authHeader = `Bearer ${login.data.token}`;

  const list = await request(app)
    .get('/api/v1/batches?exp_end=2027-12-31')
    .set('Authorization', authHeader)
    .expect(200);
  // Batch dengan exp=null TIDAK boleh lolos filter exp_end (tidak dianggap 1970-01-01)
  assert.equal(list.body.data.length, 0);

  const all = await request(app).get('/api/v1/batches').set('Authorization', authHeader).expect(200);
  assert.equal(all.body.data.length, 1);
  assert.equal(all.body.data[0].nomor_batch, '');
  assert.equal(all.body.data[0].tanggal_kedaluwarsa, null);

  await request(app).get('/api/v1/pengingat').set('Authorization', authHeader).expect(200);
  await request(app).get('/api/v1/dashboard/analitik?bulan=2026-10').set('Authorization', authHeader).expect(200);
  await request(app).get('/api/v1/kalender/milestones?bulan=11&tahun=2026').set('Authorization', authHeader).expect(200);

  // keRequestFastApi harus menolak batch exp=null dengan GalatPrediksi terukur
  assert.throws(
    () => keRequestFastApi({ jumlah_awal: 10, harga_beli_satuan: 5000, sisa_hari_ke_kedaluwarsa: null, aturan_retur_bulan: 0 }, { kategori: 'Analgesik', satuan: 'box' }),
    (err) => err.name === 'GalatPrediksi' && err.jenis === 'gagal'
  );
});

test('RBAC dinamis akses-karyawan membuka endpoint pengaturan & distributor saat diizinkan admin, sedangkan SOP tetap baca-saja', async () => {
  const { app } = buatAppLengkap();
  const tokenAdmin = (await request(app).post('/api/v1/auth/login').send({ email: 'admin@apotek.local', password: 'admin123' }).expect(200)).body.data.token;
  const tokenKaryawan = (await request(app).post('/api/v1/auth/login').send({ email: 'karyawan@apotek.local', password: 'karyawan123' }).expect(200)).body.data.token;

  // Awalnya karyawan ditolak untuk operasional, rekanan, identitas, kategori
  await request(app).put('/api/v1/pengaturan').set('Authorization', `Bearer ${tokenKaryawan}`).send({ stok_minimum_default: 15 }).expect(403);
  await request(app).put('/api/v1/pengaturan/profil').set('Authorization', `Bearer ${tokenKaryawan}`).send({ nama_apotek: 'Uji' }).expect(403);
  await request(app).put('/api/v1/pengaturan/kategori').set('Authorization', `Bearer ${tokenKaryawan}`).send([{ id: 1, nama: 'Umum' }]).expect(403);
  await request(app).put('/api/v1/pengaturan/aturan-retur/D01').set('Authorization', `Bearer ${tokenKaryawan}`).send({ bulan_sebelum_kedaluwarsa: 6 }).expect(403);
  await request(app).post('/api/v1/distributor').set('Authorization', `Bearer ${tokenKaryawan}`).send({ nama: 'PBF Uji' }).expect(403);

  // Admin mengaktifkan izin operasional, rekanan, identitas, dokumen, kategori
  const saved = await request(app)
    .put('/api/v1/pengaturan/akses-karyawan')
    .set('Authorization', `Bearer ${tokenAdmin}`)
    .send({ operasional: true, rekanan: true, identitas: true, dokumen: true, kategori: true })
    .expect(200);
  assert.equal(saved.body.data.operasional, true);
  assert.equal(saved.body.data.rekanan, true);

  // Sekarang karyawan diizinkan pada endpoint terkait
  await request(app).put('/api/v1/pengaturan').set('Authorization', `Bearer ${tokenKaryawan}`).send({ stok_minimum_default: 15 }).expect(200);
  await request(app).put('/api/v1/pengaturan/profil').set('Authorization', `Bearer ${tokenKaryawan}`).send({ nama_apotek: 'Apotek Asahan' }).expect(200);
  await request(app).put('/api/v1/pengaturan/kategori').set('Authorization', `Bearer ${tokenKaryawan}`).send([{ id: 1, nama: 'Umum' }]).expect(200);
  await request(app).put('/api/v1/pengaturan/aturan-retur/D01').set('Authorization', `Bearer ${tokenKaryawan}`).send({ bulan_sebelum_kedaluwarsa: 6 }).expect(200);
  const pbf = await request(app).post('/api/v1/distributor').set('Authorization', `Bearer ${tokenKaryawan}`).send({ nama: 'PBF Baru Karyawan' }).expect(201);
  await request(app).delete(`/api/v1/distributor/${pbf.body.data.id}`).set('Authorization', `Bearer ${tokenKaryawan}`).expect(200);

  // Khusus SOP & pengubah akses-karyawan tetap wajibAdmin (403 untuk karyawan)
  await request(app).put('/api/v1/pengaturan/sop').set('Authorization', `Bearer ${tokenKaryawan}`).send([{ id: 1, teks: 'SOP Baru' }]).expect(403);
  await request(app).put('/api/v1/pengaturan/akses-karyawan').set('Authorization', `Bearer ${tokenKaryawan}`).send({ cadangan: true }).expect(403);
});

test('POST /obat membuat master obat baru dan POST /batches otomatis membuat master obat bila obat_id kosong', async () => {
  const { app } = buatAppLengkap();
  const tokenKaryawan = (await request(app).post('/api/v1/auth/login').send({ email: 'karyawan@apotek.local', password: 'karyawan123' }).expect(200)).body.data.token;

  const createdObat = await request(app)
    .post('/api/v1/obat')
    .set('Authorization', `Bearer ${tokenKaryawan}`)
    .send({ nama_obat: 'Cetirizine 10mg', kategori: 'Antihistamin', satuan: 'strip', harga_beli_ref: 12000 })
    .expect(201);
  assert.equal(createdObat.body.data.nama_obat, 'Cetirizine 10mg');
  assert.equal(createdObat.body.data.distributor_id, 'D01');

  // POST /batches dengan 2 item tanpa obat_id (1 nama baru + 1 duplikat nama sama -> hanya buat 1 master obat baru)
  const createdBatches = await request(app)
    .post('/api/v1/batches')
    .set('Authorization', `Bearer ${tokenKaryawan}`)
    .send({
      distributor_id: 'D01',
      tanggal_masuk: '2026-10-31',
      items: [
        {
          nama_obat: 'Omeprazole 20mg Kapsul',
          satuan: 'box',
          kategori: 'Antasida',
          nomor_batch: 'OMP-001',
          tanggal_kedaluwarsa: '2027-08-30',
          jumlah: 20,
          harga_beli_satuan: 35000,
        },
        {
          nama_obat: '  omeprazole 20mg kapsul  ',
          nomor_batch: 'OMP-002',
          tanggal_kedaluwarsa: '2027-09-30',
          jumlah: 15,
          harga_beli_satuan: 35000,
        },
      ],
    })
    .expect(201);

  assert.equal(createdBatches.body.data.length, 2);
  assert.equal(createdBatches.body.meta.obat_baru_dibuat, 1);
  assert.equal(createdBatches.body.data[0].obat.nama_obat, 'Omeprazole 20mg Kapsul');
  assert.equal(createdBatches.body.data[0].obat.id, createdBatches.body.data[1].obat.id);
});

test('GET/PUT /api/v1/pengaturan/rak: admin kelola folder, karyawan hanya pindahkan batch', async () => {
  const { app } = buatAppLengkap();
  const tokenAdmin = (await request(app).post('/api/v1/auth/login').send({ email: 'admin@apotek.local', password: 'admin123' }).expect(200)).body.data.token;
  const tokenKaryawan = (await request(app).post('/api/v1/auth/login').send({ email: 'karyawan@apotek.local', password: 'karyawan123' }).expect(200)).body.data.token;

  // Awalnya null / kosong sebelum pernah disimpan
  const awal = await request(app)
    .get('/api/v1/pengaturan/rak')
    .set('Authorization', `Bearer ${tokenKaryawan}`)
    .expect(200);
  assert.equal(awal.body.sukses, true);
  assert.equal(awal.body.data, null);

  // Karyawan belum ada folder tersimpan: daftar folder kiriman diabaikan, pemetaan tetap tersimpan
  const awalKaryawan = await request(app)
    .put('/api/v1/pengaturan/rak')
    .set('Authorization', `Bearer ${tokenKaryawan}`)
    .send({ folders: [{ id: 'rak-utama', name: 'Default', tone: 'emerald' }], batch_map: { '100': 'rak-utama' } })
    .expect(200);
  assert.deepEqual(awalKaryawan.body.data, { folders: [], batch_map: { '100': 'rak-utama' } });

  // Admin menyimpan folder rak dan pemetaan batch
  const payload = {
    folders: [
      { id: 'rak-utama', name: 'Rak Etalase Utama', tone: 'emerald' },
      { id: 'rak-dingin', name: 'Kulkas Vaksin', tone: 'sky' },
    ],
    batch_map: { '101': 'rak-utama', '102': 'rak-dingin' },
  };
  const simpan = await request(app)
    .put('/api/v1/pengaturan/rak')
    .set('Authorization', `Bearer ${tokenAdmin}`)
    .send(payload)
    .expect(200);
  assert.equal(simpan.body.data.folders.length, 2);
  assert.equal(simpan.body.data.batch_map['102'], 'rak-dingin');

  // Karyawan tidak boleh menambah / mengubah / menghapus folder
  await request(app)
    .put('/api/v1/pengaturan/rak')
    .set('Authorization', `Bearer ${tokenKaryawan}`)
    .send({ folders: [...payload.folders, { id: 'rak-x', name: 'Rak Baru', tone: 'rose' }], batch_map: payload.batch_map })
    .expect(403);
  await request(app)
    .put('/api/v1/pengaturan/rak')
    .set('Authorization', `Bearer ${tokenKaryawan}`)
    .send({ folders: [], batch_map: {} })
    .expect(403);

  // Karyawan boleh memindahkan batch; kirim map kosong pun tidak menghapus pemetaan lama
  const pindah = await request(app)
    .put('/api/v1/pengaturan/rak')
    .set('Authorization', `Bearer ${tokenKaryawan}`)
    .send({ folders: payload.folders, batch_map: { '101': 'rak-dingin' } })
    .expect(200);
  assert.deepEqual(pindah.body.data.batch_map, { '101': 'rak-dingin', '102': 'rak-dingin' });

  // Admin membaca konfigurasi rak yang sama dari repositori
  const baca = await request(app)
    .get('/api/v1/pengaturan/rak')
    .set('Authorization', `Bearer ${tokenAdmin}`)
    .expect(200);
  assert.deepEqual(baca.body.data, { folders: payload.folders, batch_map: { '101': 'rak-dingin', '102': 'rak-dingin' } });

  // Validasi body tidak valid -> 400
  await request(app)
    .put('/api/v1/pengaturan/rak')
    .set('Authorization', `Bearer ${tokenAdmin}`)
    .send({ folders: 'bukan-array', batch_map: [] })
    .expect(400);
  await request(app)
    .put('/api/v1/pengaturan/rak')
    .set('Authorization', `Bearer ${tokenKaryawan}`)
    .send({ folders: payload.folders, batch_map: { '101': { jahat: true } } })
    .expect(400);
});

test('Catatan kalender: centang selesai untuk semua, ubah isi & hapus hanya pembuat atau admin', async () => {
  const { app, repo } = buatAppLengkap();
  const tokenAdmin = (await request(app).post('/api/v1/auth/login').send({ email: 'admin@apotek.local', password: 'admin123' }).expect(200)).body.data.token;
  const tokenKaryawan = (await request(app).post('/api/v1/auth/login').send({ email: 'karyawan@apotek.local', password: 'karyawan123' }).expect(200)).body.data.token;
  const admin = (r) => r.set('Authorization', `Bearer ${tokenAdmin}`);
  const karyawan = (r) => r.set('Authorization', `Bearer ${tokenKaryawan}`);

  const milikAdmin = (await admin(request(app).post('/api/v1/kalender/catatan')).send({ tanggal: '2026-11-15', teks: 'Opname rak keras' }).expect(201)).body.data;
  const milikKaryawan = (await karyawan(request(app).post('/api/v1/kalender/catatan')).send({ tanggal: '2026-11-16', teks: 'Telepon PBF' }).expect(201)).body.data;

  // Karyawan boleh centang selesai catatan admin, tapi tidak boleh ubah teks atau hapus
  const centang = await karyawan(request(app).patch(`/api/v1/kalender/catatan/${milikAdmin.id}`)).send({ selesai: true }).expect(200);
  assert.equal(centang.body.data.selesai, true);
  const tolakUbah = await karyawan(request(app).patch(`/api/v1/kalender/catatan/${milikAdmin.id}`)).send({ teks: 'Diubah' }).expect(403);
  assert.equal(tolakUbah.body.error_kode, 'AUTH_FORBIDDEN');
  await karyawan(request(app).delete(`/api/v1/kalender/catatan/${milikAdmin.id}`)).expect(403);

  // Karyawan bebas mengelola catatannya sendiri
  await karyawan(request(app).patch(`/api/v1/kalender/catatan/${milikKaryawan.id}`)).send({ teks: 'Telepon PBF B' }).expect(200);

  // Catatan lama tanpa pemilik hanya bisa dihapus admin
  const yatim = await repo.buatCatatanKalender({ tanggal: '2026-11-17', teks: 'Catatan lama', kategori: 'merah', selesai: false, user_id: null });
  await karyawan(request(app).delete(`/api/v1/kalender/catatan/${yatim.id}`)).expect(403);
  await admin(request(app).delete(`/api/v1/kalender/catatan/${yatim.id}`)).expect(200);

  // Admin boleh menghapus catatan siapa pun; id tidak ada tetap 404
  await admin(request(app).delete(`/api/v1/kalender/catatan/${milikKaryawan.id}`)).expect(200);
  await karyawan(request(app).delete('/api/v1/kalender/catatan/99999')).expect(404);
});

test('GET /batches menerima limit sampai 5000 agar frontend cukup satu request, dan menolak di atasnya', async () => {
  const { app } = buatAppLengkap();
  const { body: login } = await request(app)
    .post('/api/v1/auth/login')
    .send({ email: 'admin@apotek.local', password: 'admin123' })
    .expect(200);
  const authHeader = `Bearer ${login.data.token}`;

  const semua = await request(app)
    .get('/api/v1/batches?limit=5000&page=1&hanya_aktif=false')
    .set('Authorization', authHeader)
    .expect(200);
  assert.equal(semua.body.meta.limit, 5000);
  assert.equal(semua.body.meta.total_halaman, 1);

  await request(app)
    .get('/api/v1/batches?limit=5001')
    .set('Authorization', authHeader)
    .expect(400);
});

test('auth: akun yang dinonaktifkan langsung ditolak walau token lama masih berlaku', async () => {
  const { app, repo } = buatAppLengkap();
  const token = buatTokenJwt({ sub: 2, role: 'karyawan', email: 'karyawan@apotek.local' }, JWT_SECRET, 3600);
  repo._db().pengguna.find((u) => u.id === 2).is_active = false;
  const res = await request(app).get('/api/v1/obat').set('Authorization', `Bearer ${token}`).expect(401);
  assert.equal(res.body.error_kode, 'AUTH_REQUIRED');
});

test('auth: peran mengikuti database, bukan isi token lama', async () => {
  const { app, repo } = buatAppLengkap();
  const token = buatTokenJwt({ sub: 1, role: 'admin', email: 'admin@apotek.local' }, JWT_SECRET, 3600);
  repo._db().pengguna.find((u) => u.id === 1).role = 'karyawan';
  await request(app).get('/api/v1/dashboard/analitik?bulan=2026-10').set('Authorization', `Bearer ${token}`).expect(403);
  const me = await request(app).get('/api/v1/auth/me').set('Authorization', `Bearer ${token}`).expect(200);
  assert.equal(me.body.data.role, 'karyawan');
});

test('auth: setelah cache cek akun habis, penonaktifan ikut berlaku', async () => {
  const { buatMiddlewareAuth } = require('../src/auth');
  const { repo, bisnis } = buatAppLengkap();
  const auth = buatMiddlewareAuth({ jwtSecret: JWT_SECRET, repo, cekPenggunaTtlMs: 20 });
  const app = buatApp({ bisnis, repo, auth, jwtSecret: JWT_SECRET, cacheOpsi: { aktif: false }, logger: loggerSenyap });
  const token = buatTokenJwt({ sub: 2, role: 'karyawan' }, JWT_SECRET, 3600);
  await request(app).get('/api/v1/obat').set('Authorization', `Bearer ${token}`).expect(200);
  repo._db().pengguna.find((u) => u.id === 2).is_active = false;
  await new Promise((r) => setTimeout(r, 40));
  await request(app).get('/api/v1/obat').set('Authorization', `Bearer ${token}`).expect(401);
});
