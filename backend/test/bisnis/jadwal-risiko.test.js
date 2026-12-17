'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const request = require('supertest');
const {
  uraiJam,
  hitungJedaBerikutnyaMs,
  buatPenjadwalRisiko,
  buatKlienMati,
  buatKlienStub,
} = require('../../src/bisnis');
const { buatRouterBisnis } = require('../../src/bisnis/http/router');
const { jalankanJobRisikoMalam } = require('../../src/jobs/risikoMalam');
const { siapkan, loggerSenyap } = require('../../test-support/fixture');

function buatAppCron(opsi = {}, cronSecret) {
  const { bisnis, repo } = siapkan(opsi);
  const app = express();
  app.use(express.json());
  app.use('/api/v1', buatRouterBisnis({ bisnis, cronSecret }));
  return { app, bisnis, repo };
}

// ---------------- Perhitungan waktu & jadwal WIB ----------------

test('uraiJam memvalidasi format HH:MM dan menolak nilai di luar rentang', () => {
  assert.deepEqual(uraiJam('02:00'), { jam: 2, menit: 0 });
  assert.deepEqual(uraiJam('00:00'), { jam: 0, menit: 0 });
  assert.deepEqual(uraiJam('23:59'), { jam: 23, menit: 59 });
  for (const buruk of ['2:00', '24:00', '12:60', 'abc', '']) {
    assert.throws(() => uraiJam(buruk));
  }
});

test('hitungJedaBerikutnyaMs akurat pada zona WIB (UTC+7) di sebelum, tepat, dan sesudah jam target', () => {
  // 2026-12-08T18:30:00Z = 2026-12-09 01:30 WIB -> 30 menit lagi menuju 02:00 WIB
  const sebelum = new Date('2026-12-08T18:30:00.000Z');
  assert.equal(hitungJedaBerikutnyaMs(sebelum, { jam: '02:00', zonaOffsetMenit: 420 }), 30 * 60 * 1000);

  // Tepat 02:00 WIB (2026-12-08T19:00:00Z) -> geser ke 24 jam berikutnya
  const tepat = new Date('2026-12-08T19:00:00.000Z');
  assert.equal(hitungJedaBerikutnyaMs(tepat, { jam: '02:00', zonaOffsetMenit: 420 }), 24 * 60 * 60 * 1000);

  // 2026-12-08T20:15:00Z = 2026-12-09 03:15 WIB -> 22 jam 45 menit lagi ke 2026-12-10 02:00 WIB
  const sesudah = new Date('2026-12-08T20:15:00.000Z');
  assert.equal(hitungJedaBerikutnyaMs(sesudah, { jam: '02:00', zonaOffsetMenit: 420 }), (22 * 60 + 45) * 60 * 1000);

  // Lintas tahun: 2026-12-31T20:00:00Z = 2027-01-01 03:00 WIB -> 23 jam ke 2027-01-02 02:00 WIB
  const tahunBaru = new Date('2026-12-31T20:00:00.000Z');
  assert.equal(hitungJedaBerikutnyaMs(tahunBaru, { jam: '02:00', zonaOffsetMenit: 420 }), 23 * 60 * 60 * 1000);
});

// ---------------- Layanan risiko.jalankanPembaruanMalam ----------------

test('jalankanPembaruanMalam menghitung ulang semua batch aktif dan mencatat ringkasan terakhir', async () => {
  const { bisnis, repo } = siapkan({ prediksi: buatKlienStub() });
  const hasil = await bisnis.risiko.jalankanPembaruanMalam({ pemicu: 'uji' });

  assert.equal(hasil.dilewati, false);
  assert.equal(hasil.pemicu, 'uji');
  assert.equal(hasil.diproses, 5); // semua 5 batch aktif di fixture (B00005 sudah_diretur tidak diproses)
  assert.equal(hasil.sukses, 5);
  assert.equal(hasil.fallback, 0);
  assert.equal(typeof hasil.durasi_ms, 'number');

  // Batch yang sebelumnya belum punya skor (B00001) kini terisi; batch B00005 tetap tidak disentuh
  assert.notEqual((await repo.ambilBatch('B00001')).skor_risiko, null);
  assert.equal((await repo.ambilBatch('B00005')).skor_risiko, null);

  const st = bisnis.risiko.statusPembaruanMalam();
  assert.equal(st.sedang_berjalan, false);
  assert.equal(st.terakhir.diproses, 5);
});

test('jalankanPembaruanMalam mempertahankan skor lama saat AI gagal, sementara batch tanpa skor tetap belum_tersedia', async () => {
  const { bisnis, repo } = siapkan({ prediksi: buatKlienMati('timeout') });
  const hasil = await bisnis.risiko.jalankanPembaruanMalam({ pemicu: 'jadwal_malam' });

  assert.equal(hasil.dilewati, false);
  assert.equal(hasil.diproses, 5);
  assert.equal(hasil.sukses, 0);
  assert.equal(hasil.fallback, 5);

  // B00002 (skor 0.9) & B00004 (skor 0.2) HARUS tetap dipertahankan meski global saatGagal='kosongkan'
  assert.equal((await repo.ambilBatch('B00002')).skor_risiko, 0.9);
  assert.equal((await repo.ambilBatch('B00002')).status_risiko, 'tinggi');
  assert.equal((await repo.ambilBatch('B00004')).skor_risiko, 0.2);
  assert.equal((await repo.ambilBatch('B00004')).status_risiko, 'rendah');

  // B00001 yang belum punya skor tetap jadi belum_tersedia
  assert.equal((await repo.ambilBatch('B00001')).skor_risiko, null);
  assert.equal((await repo.ambilBatch('B00001')).status_risiko, 'belum_tersedia');
});

test('jalankanPembaruanMalam mencegah eksekusi ganda bersamaan (single-flight)', async () => {
  let lanjutkan;
  const penghambat = new Promise((r) => { lanjutkan = r; });
  let panggilan = 0;
  const prediksiLambat = {
    nama: 'lambat',
    async prediksi() {
      panggilan += 1;
      await penghambat;
      return { skor_risiko: 0.5, kategori_risiko: 'sedang' };
    },
  };

  const { bisnis } = siapkan({ prediksi: prediksiLambat });
  const p1 = bisnis.risiko.jalankanPembaruanMalam({ pemicu: 'pertama' });
  const p2 = await bisnis.risiko.jalankanPembaruanMalam({ pemicu: 'kedua' });

  assert.equal(p2.dilewati, true);
  assert.equal(p2.alasan, 'sedang_berjalan');
  assert.equal(bisnis.risiko.statusPembaruanMalam().sedang_berjalan, true);

  lanjutkan();
  const h1 = await p1;
  assert.equal(h1.dilewati, false);
  assert.equal(h1.sukses, 5);
  assert.equal(panggilan, 5); // hanya 1 putaran yang benar-benar memanggil AI
  assert.equal(bisnis.risiko.statusPembaruanMalam().sedang_berjalan, false);
});

// ---------------- Penjadwal in-process ----------------

test('buatPenjadwalRisiko menjadwalkan sesuai jeda WIB, menjadwalkan ulang setelah selesai, dan hentikan() membersihkan timer', async () => {
  let jamSekarangMs = Date.parse('2026-12-08T18:30:00.000Z'); // 2026-12-09 01:30 WIB
  const timerTerdaftar = [];
  let timerDihapus = 0;
  let jumlahJalan = 0;

  const setTimer = (fn, ms) => {
    const token = { fn, ms, unrefDipanggil: false, unref() { this.unrefDipanggil = true; } };
    timerTerdaftar.push(token);
    return token;
  };
  const clearTimer = () => { timerDihapus += 1; };

  const penjadwal = buatPenjadwalRisiko({
    risiko: {
      async jalankanPembaruanMalam({ pemicu }) {
        jumlahJalan += 1;
        assert.equal(pemicu, 'jadwal_malam');
        if (jumlahJalan === 1) throw new Error('gangguan sementara'); // error tidak boleh mematikan penjadwal
        return { dilewati: false, diproses: 5, sukses: 5, fallback: 0 };
      },
      statusPembaruanMalam: () => ({ sedang_berjalan: false, terakhir: null }),
    },
    konfigurasi: { risiko: { jadwalMalam: { jam: '02:00', zonaOffsetMenit: 420 } } },
    logger: loggerSenyap,
    sekarangFn: () => new Date(jamSekarangMs),
    setTimer,
    clearTimer,
  });

  const stAwal = penjadwal.mulai();
  assert.equal(stAwal.aktif, true);
  assert.equal(stAwal.berikutnya_pada, '2026-12-08T19:00:00.000Z');
  assert.equal(timerTerdaftar.length, 1);
  assert.equal(timerTerdaftar[0].ms, 30 * 60 * 1000);
  assert.equal(timerTerdaftar[0].unrefDipanggil, true);

  // Simulasikan waktu tiba pukul 02:00 WIB -> error ditangani dan otomatis jadwalkan besok (+24 jam)
  jamSekarangMs = Date.parse('2026-12-08T19:00:00.000Z');
  await timerTerdaftar[0].fn();
  assert.equal(jumlahJalan, 1);
  assert.equal(timerTerdaftar.length, 2);
  assert.equal(timerTerdaftar[1].ms, 24 * 60 * 60 * 1000);

  // Simulasikan malam berikutnya sukses
  jamSekarangMs = Date.parse('2026-12-09T19:00:00.000Z');
  await timerTerdaftar[1].fn();
  assert.equal(jumlahJalan, 2);
  assert.equal(timerTerdaftar.length, 3);

  penjadwal.hentikan();
  assert.equal(timerDihapus, 1);
  assert.equal(penjadwal.status().aktif, false);
  assert.equal(penjadwal.status().berikutnya_pada, null);
});

// ---------------- Endpoint HTTP POST /risiko/hitung-ulang-malam ----------------

test('HTTP POST /risiko/hitung-ulang-malam: 503 bila CRON_SECRET kosong, 401 bila salah, 200 bila cocok', async () => {
  const tanpaSecret = buatAppCron({}, '');
  const r503 = await request(tanpaSecret.app).post('/api/v1/risiko/hitung-ulang-malam').expect(503);
  assert.equal(r503.body.error_kode, 'CRON_TIDAK_AKTIF');

  const { app } = buatAppCron({}, 'kunci-cron-rahasia');
  await request(app).post('/api/v1/risiko/hitung-ulang-malam').expect(401);
  await request(app).post('/api/v1/risiko/hitung-ulang-malam').set('X-Cron-Secret', 'salah').expect(401);

  const ok = await request(app)
    .post('/api/v1/risiko/hitung-ulang-malam')
    .set('X-Cron-Secret', 'kunci-cron-rahasia')
    .expect(200);
  assert.equal(ok.body.sukses, true);
  assert.equal(ok.body.data.dilewati, false);
  assert.equal(ok.body.data.pemicu, 'cron_http');
  assert.equal(ok.body.data.diproses, 5);
  assert.equal(ok.body.data.sukses, 5);
});

// ---------------- Script CLI mandiri ----------------

test('jalankanJobRisikoMalam berjalan mandiri dengan mode memori/stub tanpa error', async () => {
  const hasil = await jalankanJobRisikoMalam({ PREDIKSI_MODE: 'stub' }, { logger: loggerSenyap });
  assert.equal(hasil.dilewati, false);
  assert.equal(hasil.pemicu, 'cli');
  assert.equal(hasil.diproses, 5);
  assert.equal(hasil.sukses, 5);
  assert.equal(hasil.dilewati_tanpa_exp, 0);
});

test('jalankanPembaruanMalam melewati batch tanpa tanggal kedaluwarsa (exp=null) tanpa mencatat galat inferensi dan memakai jalur massal', async () => {
  let hitungWarmup = 0;
  let hitungMassal = 0;
  const prediksiMassal = {
    nama: 'http',
    async hangatkan() {
      hitungWarmup += 1;
      return true;
    },
    async prediksi() {
      throw new Error('seharusnya memakai jalur massal');
    },
    async prediksiMassal(daftar) {
      hitungMassal += 1;
      return daftar.map(({ batch }) => ({
        ok: true,
        respons: { skor_risiko: batch.id === 'B00001' ? 0.82 : 0.21, kategori_risiko: batch.id === 'B00001' ? 'tinggi' : 'rendah' },
      }));
    },
  };

  const { bisnis, repo } = siapkan({ prediksi: prediksiMassal });
  // Tambah 1 batch Alat Kesehatan aktif tanpa tanggal kedaluwarsa
  repo._db().batch.push({
    id: 'B00099',
    obat_id: 'OBT001',
    distributor_id: 'D03',
    nomor_batch: 'ALKES-01',
    tanggal_masuk: '2026-01-10',
    tanggal_kedaluwarsa: null,
    batas_retur: null,
    jumlah_awal: 10,
    jumlah_saat_ini: 5,
    harga_beli_satuan: '15000.00',
    status_retur: 'tidak_bisa_diretur',
    skor_risiko: null,
    status_risiko: null,
  });

  const hasil = await bisnis.risiko.jalankanPembaruanMalam({ pemicu: 'jadwal_malam' });
  assert.equal(hitungWarmup, 1);
  assert.equal(hitungMassal, 1);
  assert.equal(hasil.diproses, 6);
  assert.equal(hasil.sukses, 5);
  assert.equal(hasil.fallback, 0);
  assert.equal(hasil.dilewati_tanpa_exp, 1);

  const bAlkes = await repo.ambilBatch('B00099');
  assert.equal(bAlkes.skor_risiko, null);
  assert.equal(bAlkes.status_risiko, 'belum_tersedia');
  assert.equal(bAlkes.keterangan, 'Tanpa tanggal kedaluwarsa');

  // Tidak boleh ada log gagal di riwayat_inferensi untuk batch tanpa ED
  const logAlkes = repo._db().riwayat_inferensi.filter((l) => l.batch_id === 'B00099');
  assert.equal(logAlkes.length, 0);
});
