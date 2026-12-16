'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { siapkan } = require('../../test-support/fixture');
const {
  buatKlienHttp,
  buatKlienDariEnv,
  keRequestFastApi,
  dariResponsFastApi,
} = require('../../src/bisnis/adapters/prediksi');
const { KONFIGURASI_DEFAULT } = require('../../src/bisnis/config/default');

const fitur = {
  batch_id: 'B00001',
  jumlah_awal: 100,
  harga_beli_satuan: 5000,
  sisa_hari_ke_kedaluwarsa: 200,
  aturan_retur_bulan: 3,
};
const batch = {
  tanggal_masuk: '2026-10-01',
  tanggal_kedaluwarsa: '2027-04-01',
  kategori: '  Antibiotik ',
  satuan: ' Strip ',
};

test('request dipetakan ke format FastAPI dengan default rata_rata_penjualan_harian=0 & perlu_resep=false', () => {
  const r = keRequestFastApi(fitur, batch, { rata_rata_penjualan_harian: 0, perlu_resep: false });
  assert.deepEqual(r, {
    qty_masuk: 100,
    harga: 5000,
    umur_exp_hari_saat_masuk: 182,
    aturan_retur_bulan: 3,
    rata_rata_penjualan_harian: 0,
    boleh_retur: true,
    perlu_resep: false,
    kategori: 'Antibiotik',
    satuan: 'Strip',
  });
});

test('umur fallback ke sisa_hari_ke_kedaluwarsa jika tanggal_masuk kosong/tak valid', () => {
  const r1 = keRequestFastApi(fitur, { kategori: 'Obat Bebas', satuan: 'Box' });
  assert.equal(r1.umur_exp_hari_saat_masuk, 200);

  const r2 = keRequestFastApi(fitur, {
    tanggal_masuk: '2027-05-01',
    tanggal_kedaluwarsa: '2027-04-01',
    kategori: 'Obat Bebas',
    satuan: 'Box',
  });
  assert.equal(r2.umur_exp_hari_saat_masuk, 200);
});

test('prioritas rata_rata_penjualan_harian & perlu_resep: batch > bawaan > default', () => {
  const dariBawaan = keRequestFastApi(fitur, batch, { rata_rata_penjualan_harian: 0.4, perlu_resep: true });
  assert.equal(dariBawaan.rata_rata_penjualan_harian, 0.4);
  assert.equal(dariBawaan.perlu_resep, true);

  const dariBatch = keRequestFastApi(
    fitur,
    { ...batch, rata_rata_penjualan_harian: 1.5, perlu_resep: false },
    { rata_rata_penjualan_harian: 0.4, perlu_resep: true }
  );
  assert.equal(dariBatch.rata_rata_penjualan_harian, 1.5);
  assert.equal(dariBatch.perlu_resep, false);
});

test('aturan 0 -> boleh_retur false; data tak layak -> GalatPrediksi(gagal)', () => {
  assert.equal(keRequestFastApi({ ...fitur, aturan_retur_bulan: 0 }, batch).boleh_retur, false);

  for (const kasus of [
    [{ ...fitur, jumlah_awal: 0 }, batch],
    [{ ...fitur, harga_beli_satuan: 0 }, batch],
    [{ ...fitur, sisa_hari_ke_kedaluwarsa: 0 }, { kategori: 'Obat Bebas', satuan: 'Box' }],
    [fitur, { ...batch, rata_rata_penjualan_harian: -0.1 }],
    [fitur, { ...batch, rata_rata_penjualan_harian: '' }],
    [fitur, { ...batch, kategori: '' }],
    [fitur, { ...batch, satuan: '   ' }],
  ]) {
    assert.throws(() => keRequestFastApi(kasus[0], kasus[1]), { name: 'GalatPrediksi', jenis: 'gagal' });
  }
});

test('dariResponsFastApi memetakan KRITIS/WASPADA/AMAN (case-insensitive) & mempertahankan field mentah', () => {
  const r1 = dariResponsFastApi({
    model_used: 'XGBoost',
    risk_probability: 0.8123,
    risk_level: 'KRITIS',
    rekomendasi: 'Prioritaskan FEFO',
  });
  assert.equal(r1.skor_risiko, 0.8123);
  assert.equal(r1.kategori_risiko, 'tinggi');
  assert.equal(r1.model_used, 'XGBoost');
  assert.equal(r1.rekomendasi, 'Prioritaskan FEFO');

  assert.equal(dariResponsFastApi({ risk_probability: 0.52, risk_level: 'waspada' }).kategori_risiko, 'sedang');
  assert.equal(dariResponsFastApi({ risk_probability: 0.15, risk_level: 'AMAN' }).kategori_risiko, 'rendah');
  assert.equal(dariResponsFastApi({ risk_probability: 0.45, risk_level: 'TIDAK_DIKENAL' }).kategori_risiko, undefined);
});

test('klien HTTP format fastapi: tanpa header secret bila kosong, kirim header bila diisi', async () => {
  let dikirim;
  const fetchFn = async (url, opt) => {
    dikirim = { url, opt };
    return {
      ok: true,
      status: 200,
      json: async () => ({ risk_probability: 0.8, risk_level: 'KRITIS' }),
    };
  };

  const klienTanpaSecret = buatKlienHttp({ baseUrl: 'http://x/', fetchFn });
  const h = await klienTanpaSecret.prediksi(fitur, batch);
  assert.equal(h.skor_risiko, 0.8);
  assert.equal(h.kategori_risiko, 'tinggi');
  assert.equal(dikirim.url, 'http://x/predict-risk');
  assert.equal(JSON.parse(dikirim.opt.body).qty_masuk, 100);
  assert.equal(dikirim.opt.headers['X-Internal-Secret'], undefined);

  const klienDenganSecret = buatKlienHttp({ baseUrl: 'http://x', rahasia: 'rahasia-123', fetchFn });
  await klienDenganSecret.prediksi(fitur, batch);
  assert.equal(dikirim.opt.headers['X-Internal-Secret'], 'rahasia-123');
});

test('buatKlienDariEnv membaca PREDIKSI_FORMAT, PREDIKSI_RATA_PENJUALAN_HARIAN, PREDIKSI_PERLU_RESEP', async () => {
  let bodyTerkirim;
  const fetchFn = async (_url, opt) => {
    bodyTerkirim = JSON.parse(opt.body);
    return { ok: true, status: 200, json: async () => ({ risk_probability: 0.42, risk_level: 'WASPADA' }) };
  };

  const klien = buatKlienDariEnv(
    {
      PREDIKSI_MODE: 'http',
      PREDIKSI_URL: 'http://ai.local',
      PREDIKSI_FORMAT: 'fastapi',
      PREDIKSI_RATA_PENJUALAN_HARIAN: '0.75',
      PREDIKSI_PERLU_RESEP: 'true',
    },
    KONFIGURASI_DEFAULT,
    { fetchFn }
  );
  const hasil = await klien.prediksi(fitur, batch);
  assert.equal(hasil.skor_risiko, 0.42);
  assert.equal(hasil.kategori_risiko, 'sedang');
  assert.equal(bodyTerkirim.rata_rata_penjualan_harian, 0.75);
  assert.equal(bodyTerkirim.perlu_resep, true);

  // Nilai env tidak valid tidak menimpa bawaan default
  const klienDefault = buatKlienDariEnv(
    {
      PREDIKSI_MODE: 'http',
      PREDIKSI_URL: 'http://ai.local',
      PREDIKSI_RATA_PENJUALAN_HARIAN: '-5',
      PREDIKSI_PERLU_RESEP: 'bukan-bool',
    },
    KONFIGURASI_DEFAULT,
    { fetchFn }
  );
  await klienDefault.prediksi(fitur, batch);
  assert.equal(bodyTerkirim.rata_rata_penjualan_harian, 0);
  assert.equal(bodyTerkirim.perlu_resep, false);
});

test('integrasi layanan risiko dengan klien HTTP format fastapi: simpan skor, audit fitur internal, & fallback saat tak layak', async () => {
  let payloadTerkirim;
  const prediksi = buatKlienHttp({
    baseUrl: 'http://ai.fachri',
    fetchFn: async (_url, opt) => {
      payloadTerkirim = JSON.parse(opt.body);
      return {
        ok: true,
        status: 200,
        json: async () => ({
          model_used: 'RandomForest',
          risk_probability: 0.45,
          risk_level: 'WASPADA',
          rekomendasi: 'Pantau stok',
        }),
      };
    },
  });

  const { bisnis, repo } = siapkan({ prediksi });
  await bisnis.batchMasuk.setelahTersimpan(['B00006']);

  assert.equal(payloadTerkirim.qty_masuk, 50);
  assert.equal(payloadTerkirim.rata_rata_penjualan_harian, 0);
  assert.equal(payloadTerkirim.kategori, 'Antibiotik');
  assert.equal(payloadTerkirim.satuan, 'strip');

  const b = await repo.ambilBatch('B00006');
  assert.equal(b.skor_risiko, 0.45);
  assert.equal(b.status_risiko, 'sedang');

  const log = repo._db().riwayat_inferensi.at(-1);
  assert.equal(log.status, 'sukses');
  assert.equal(log.input_features.batch_id, 'B00006');
  assert.equal(log.response_raw.risk_level, 'WASPADA');

  // Uji fallback saat kategori obat kosong (fail-fast tanpa memanggil fetch)
  let dipanggil = false;
  const prediksiTidakDipanggil = buatKlienHttp({
    baseUrl: 'http://ai.fachri',
    fetchFn: async () => {
      dipanggil = true;
      return { ok: true, status: 200, json: async () => ({}) };
    },
  });
  const env2 = siapkan({ prediksi: prediksiTidakDipanggil });
  env2.repo._db().obat.find((o) => o.id === 'OBT001').kategori = '';
  const hasilFallback = await env2.bisnis.risiko.hitungDanSimpan(
    await env2.repo.ambilBatch('B00006'),
    await env2.bisnis.pengaturan.ambil()
  );
  assert.equal(dipanggil, false);
  assert.equal(hasilFallback.sumber, 'fallback');
  assert.equal(hasilFallback.status_risiko, 'belum_tersedia');
});

test('prediksiMassal mengirim chunk ke /predict-risk/batch, fallback otomatis ke /predict-risk saat 404, dan hangatkan melakukan retry', async () => {
  const panggilan = [];
  const fetchMassal = async (url, opt) => {
    panggilan.push({ url, method: opt.method });
    if (url.endsWith('/')) {
      return panggilan.length === 1
        ? { ok: false, status: 503, json: async () => ({}) }
        : { ok: true, status: 200, json: async () => ({ status: 'ok' }) };
    }
    const body = JSON.parse(opt.body);
    return {
      ok: true,
      status: 200,
      json: async () => ({
        model_used: 'XGBoost',
        total: body.items.length,
        results: body.items.map((it, idx) => ({
          batch_id: it.batch_id,
          risk_probability: idx === 0 ? 0.85 : 0.12,
          risk_level: idx === 0 ? 'KRITIS' : 'AMAN',
        })),
      }),
    };
  };

  const klien = buatKlienHttp({
    baseUrl: 'http://ai.batch',
    ukuranChunkBatch: 2,
    fetchFn: fetchMassal,
  });

  const hangat = await klien.hangatkan({ percobaan: 3, jedaMs: 1 });
  assert.equal(hangat, true);

  const hasil = await klien.prediksiMassal([
    { fitur, batch: { ...batch, id: 'B00001' } },
    { fitur, batch: { ...batch, id: 'B00002' } },
    { fitur, batch: { ...batch, id: 'B00003' } },
  ]);
  assert.equal(hasil.length, 3);
  assert.equal(hasil[0].ok, true);
  assert.equal(hasil[0].respons.skor_risiko, 0.85);
  assert.equal(hasil[0].respons.kategori_risiko, 'tinggi');
  assert.equal(hasil[1].respons.kategori_risiko, 'rendah');
  assert.equal(hasil[2].respons.skor_risiko, 0.85);
  assert.equal(panggilan.filter((p) => p.url.endsWith('/predict-risk/batch')).length, 2);

  // Uji fallback otomatis ke /predict-risk satuan saat /batch membalas 404
  const panggilanFallback = [];
  const klienLama = buatKlienHttp({
    baseUrl: 'http://ai.lama',
    fetchFn: async (url) => {
      panggilanFallback.push(url);
      if (url.endsWith('/predict-risk/batch')) {
        return { ok: false, status: 404, json: async () => ({ detail: 'Not Found' }) };
      }
      return { ok: true, status: 200, json: async () => ({ risk_probability: 0.55, risk_level: 'WASPADA' }) };
    },
  });
  const hasilFb = await klienLama.prediksiMassal([
    { fitur, batch: { ...batch, id: 'B00001' } },
    { fitur, batch: { ...batch, id: 'B00002' } },
  ]);
  assert.equal(hasilFb.every((x) => x.ok && x.respons.kategori_risiko === 'sedang'), true);
  assert.equal(panggilanFallback.filter((u) => u.endsWith('/predict-risk/batch')).length, 1);
  assert.equal(panggilanFallback.filter((u) => u.endsWith('/predict-risk')).length, 2);

  // Uji klien HTTP simulasi meneruskan payload langsung + X-Internal-Secret
  let simulasiHeader;
  const klienSim = buatKlienHttp({
    baseUrl: 'http://ai.sim',
    rahasia: 'rahasia-sim',
    fetchFn: async (_url, opt) => {
      simulasiHeader = opt.headers['X-Internal-Secret'];
      return { ok: true, status: 200, json: async () => ({ model_used: 'Random Forest', risk_probability: 0.77, risk_percentage: 77, risk_level: 'KRITIS' }) };
    },
  });
  const sim = await klienSim.simulasi({ qty_masuk: 50, harga: 10000, umur_exp_hari_saat_masuk: 120, aturan_retur_bulan: 3, rata_rata_penjualan_harian: 0.2, boleh_retur: true, perlu_resep: false, kategori: 'Umum', satuan: 'strip' });
  assert.equal(simulasiHeader, 'rahasia-sim');
  assert.equal(sim.risk_level, 'KRITIS');
});
