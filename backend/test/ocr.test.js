'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const { buatApp } = require('../src/app');
const { siapkan, loggerSenyap } = require('../test-support/fixture');

function app(opsi = {}) {
  const { bisnis } = siapkan();
  return buatApp({ bisnis, logger: loggerSenyap, ...opsi });
}

function bodyFaktur(extra = {}) {
  return {
    filename: 'faktur.png',
    content_type: 'image/png',
    data_base64: Buffer.from('isi-gambar-palsu').toString('base64'),
    ...extra,
  };
}

function responsUpstream(status, json) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => json,
  };
}

const AUTH = { 'X-Peran': 'admin' };

test('POST /faktur/ekstrak wajib login', async () => {
  const r = await request(app({ izinkanHeaderPeran: true, ocrBaseUrl: 'http://ai.test' }))
    .post('/api/v1/faktur/ekstrak')
    .send(bodyFaktur())
    .expect(401);
  assert.equal(r.body.sukses, false);
  assert.equal(r.body.error_kode, 'AUTH_REQUIRED');
});

test('POST /faktur/ekstrak mem-parse body base64 di atas limit global 2mb', async () => {
  const besar = Buffer.alloc(2.2 * 1024 * 1024, 1).toString('base64');
  let terpanggil = false;
  const r = await request(
    app({
      izinkanHeaderPeran: true,
      ocrBaseUrl: 'http://ai.test',
      ocrSecret: 'rahasia-internal',
      ocrFetchFn: async () => {
        terpanggil = true;
        return responsUpstream(200, { status: 'success', data: { items: [] } });
      },
    })
  )
    .post('/api/v1/faktur/ekstrak')
    .set(AUTH)
    .send(bodyFaktur({ data_base64: besar }))
    .expect(200);
  assert.equal(terpanggil, true);
  assert.equal(r.body.sukses, true);
});

test('proxy meneruskan file ke FastAPI dengan X-Internal-Secret dan memetakan respons', async () => {
  let tertangkap = null;
  const payloadAI = {
    status: 'success',
    filename: 'faktur.png',
    data: {
      nama_supplier: 'PBF Anugrah Argon Medica',
      no_faktur: 'FAK-001',
      tanggal_faktur: '2026-10-18',
      items: [
        {
          nama_obat: 'Amoxicillin 500mg',
          no_batch: 'AMX-1',
          tanggal_expired: '2027-10-18',
          qty_masuk: 30,
          satuan: 'box',
          harga_satuan: 42000,
          diskon_persen: 0,
          subtotal: 1260000,
        },
      ],
    },
  };
  const a = app({
    izinkanHeaderPeran: true,
    ocrBaseUrl: 'http://ai.test/',
    ocrSecret: 'rahasia-internal',
    ocrFetchFn: async (url, init) => {
      tertangkap = { url, init };
      return responsUpstream(200, payloadAI);
    },
  });
  const r = await request(a).post('/api/v1/faktur/ekstrak').set(AUTH).send(bodyFaktur()).expect(200);
  assert.equal(tertangkap.url, 'http://ai.test/ocr-faktur');
  assert.equal(tertangkap.init.method, 'POST');
  assert.equal(tertangkap.init.headers['X-Internal-Secret'], 'rahasia-internal');
  assert.equal(tertangkap.init.headers['Content-Type'], undefined);
  assert.ok(tertangkap.init.body instanceof FormData);
  const file = tertangkap.init.body.get('file');
  assert.equal(file.name, 'faktur.png');
  assert.equal(file.type, 'image/png');
  assert.equal(r.body.sukses, true);
  assert.equal(r.body.data.items[0].no_batch, 'AMX-1');
  assert.equal(r.body.meta.filename, 'faktur.png');
  assert.equal(tertangkap.init.body.get('mode'), 'faktur');
  assert.equal(r.body.meta.mode, 'faktur');
});

test('mode kartu_stok diteruskan ke FastAPI, mode asing ditolak tanpa memanggil AI', async () => {
  let mode = null;
  let jumlahPanggilan = 0;
  const a = app({
    izinkanHeaderPeran: true,
    ocrBaseUrl: 'http://ai.test',
    ocrFetchFn: async (_url, init) => {
      jumlahPanggilan += 1;
      mode = init.body.get('mode');
      return responsUpstream(200, { status: 'success', data: { items: [] } });
    },
  });
  const r = await request(a)
    .post('/api/v1/faktur/ekstrak')
    .set(AUTH)
    .send(bodyFaktur({ mode: 'kartu_stok' }))
    .expect(200);
  assert.equal(mode, 'kartu_stok');
  assert.equal(r.body.meta.mode, 'kartu_stok');

  const salah = await request(a)
    .post('/api/v1/faktur/ekstrak')
    .set(AUTH)
    .send(bodyFaktur({ mode: 'resep' }))
    .expect(400);
  assert.equal(salah.body.error_kode, 'ERR_VALIDASI');
  assert.equal(jumlahPanggilan, 1);
});

test('menerima content_type kosong dengan menebak dari ekstensi nama berkas', async () => {
  let contentType = null;
  await request(
    app({
      izinkanHeaderPeran: true,
      ocrBaseUrl: 'http://ai.test',
      ocrFetchFn: async (_url, init) => {
        contentType = init.body.get('file').type;
        return responsUpstream(200, { status: 'success', data: { items: [] } });
      },
    })
  )
    .post('/api/v1/faktur/ekstrak')
    .set(AUTH)
    .send(bodyFaktur({ filename: 'scan.jpg', content_type: '' }))
    .expect(200);
  assert.equal(contentType, 'image/jpeg');
});

test('menolak format berkas dan ukuran berlebih', async () => {
  const a = app({ izinkanHeaderPeran: true, ocrBaseUrl: 'http://ai.test' });
  const format = await request(a)
    .post('/api/v1/faktur/ekstrak')
    .set(AUTH)
    .send(bodyFaktur({ filename: 'virus.exe', content_type: 'application/x-msdownload' }))
    .expect(400);
  assert.equal(format.body.error_kode, 'ERR_VALIDASI');

  const terbatas = app({ izinkanHeaderPeran: true, ocrBaseUrl: 'http://ai.test', ocrMaxBytes: 4 });
  const size = await request(terbatas)
    .post('/api/v1/faktur/ekstrak')
    .set(AUTH)
    .send(bodyFaktur())
    .expect(413);
  assert.equal(size.body.error_kode, 'ERR_VALIDASI');
});

test('AI belum dikonfigurasi mengembalikan 503 yang jelas, bukan data simulasi', async () => {
  const r = await request(app({ izinkanHeaderPeran: true, ocrBaseUrl: '' }))
    .post('/api/v1/faktur/ekstrak')
    .set(AUTH)
    .send(bodyFaktur())
    .expect(503);
  assert.equal(r.body.sukses, false);
  assert.equal(r.body.error_kode, 'AI_TIDAK_AKTIF');
});

test('error upstream dipetakan ke pesan ramah pengguna', async () => {
  const buat = (status, json) =>
    app({
      izinkanHeaderPeran: true,
      ocrBaseUrl: 'http://ai.test',
      ocrFetchFn: async () => responsUpstream(status, json),
    });

  const kuota = await request(buat(429, { detail: 'Kuota Gemini habis' }))
    .post('/api/v1/faktur/ekstrak')
    .set(AUTH)
    .send(bodyFaktur())
    .expect(429);
  assert.equal(kuota.body.error_kode, 'AI_KUOTA');
  assert.match(kuota.body.pesan, /Kuota Gemini habis/);

  const auth = await request(buat(401, { detail: 'X-Internal-Secret tidak valid' }))
    .post('/api/v1/faktur/ekstrak')
    .set(AUTH)
    .send(bodyFaktur())
    .expect(503);
  assert.equal(auth.body.error_kode, 'AI_AUTH');

  const mati = await request(buat(502, { detail: 'Gagal OCR' }))
    .post('/api/v1/faktur/ekstrak')
    .set(AUTH)
    .send(bodyFaktur())
    .expect(502);
  assert.equal(mati.body.error_kode, 'AI_GAGAL');

  const aneh = await request(buat(200, { status: 'error' }))
    .post('/api/v1/faktur/ekstrak')
    .set(AUTH)
    .send(bodyFaktur())
    .expect(502);
  assert.equal(aneh.body.error_kode, 'AI_GAGAL');
});

test('timeout upstream menjadi 504', async () => {
  const a = app({
    izinkanHeaderPeran: true,
    ocrBaseUrl: 'http://ai.test',
    ocrTimeoutMs: 20,
    ocrFetchFn: async (_url, init) =>
      new Promise((_resolve, reject) => {
        init.signal.addEventListener('abort', () => {
          const err = new Error('aborted');
          err.name = 'AbortError';
          reject(err);
        });
      }),
  });
  const r = await request(a)
    .post('/api/v1/faktur/ekstrak')
    .set(AUTH)
    .send(bodyFaktur())
    .expect(504);
  assert.equal(r.body.error_kode, 'AI_TIMEOUT');
});
