'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const { buatApp } = require('../src/app');
const { buatBisnis, buatRepoMemori, buatKlienStub } = require('../src/bisnis');
const { dataAwal, loggerSenyap } = require('../test-support/fixture');

function buatAppUji() {
  const repo = buatRepoMemori(dataAwal());
  const bisnis = buatBisnis({ repo, prediksi: buatKlienStub(), logger: loggerSenyap });
  const app = buatApp({ bisnis, repo, izinkanHeaderPeran: true, logger: loggerSenyap });
  return { app, repo };
}

async function obatPertama(app) {
  const res = await request(app).get('/api/v1/obat').set('X-Peran', 'admin').expect(200);
  return res.body.data[0];
}

const item = (obat, tambahan = {}) => ({
  obat_id: obat.id,
  nomor_batch: 'UJI-01',
  tanggal_kedaluwarsa: '2027-12-01',
  jumlah: 5,
  harga_beli_satuan: 1000,
  ...tambahan,
});

test('validasi batch: harga beli null/kosong ditolak, bukan disimpan Rp0', async () => {
  const { app } = buatAppUji();
  const obat = await obatPertama(app);
  for (const harga of [null, '', '   ']) {
    const res = await request(app)
      .post('/api/v1/batches')
      .set('X-Peran', 'karyawan')
      .send({ distributor_id: 'D01', items: [item(obat, { harga_beli_satuan: harga })] })
      .expect(400);
    assert.ok(res.body.detail.some((d) => d.field === 'items[0].harga_beli_satuan'), JSON.stringify(res.body));
  }
  // Harga 0 eksplisit (barang bonus) tetap boleh
  const ok = await request(app).post('/api/v1/batches').set('X-Peran', 'karyawan').send({ distributor_id: 'D01', items: [item(obat, { harga_beli_satuan: 0 })] }).expect(201);
  assert.equal(ok.body.data[0].harga_beli_satuan, 0);
});

test('validasi batch: obat yang tidak ada ditolak 400', async () => {
  const { app, repo } = buatAppUji();
  const sebelum = (await repo.daftarBatch({})).length;
  const res = await request(app)
    .post('/api/v1/batches')
    .set('X-Peran', 'karyawan')
    .send({ distributor_id: 'D01', items: [{ obat_id: 'OBT999', nomor_batch: 'X', tanggal_kedaluwarsa: '2027-12-01', jumlah: 5, harga_beli_satuan: 1000 }] })
    .expect(400);
  assert.ok(res.body.detail.some((d) => d.field === 'items[0].obat_id'));
  assert.equal((await repo.daftarBatch({})).length, sebelum);
});

test('validasi batch: distributor yang tidak ada atau nonaktif ditolak 400', async () => {
  const { app, repo } = buatAppUji();
  const obat = await obatPertama(app);
  const r1 = await request(app)
    .post('/api/v1/batches')
    .set('X-Peran', 'karyawan')
    .send({ distributor_id: 'D99', items: [item(obat)] })
    .expect(400);
  assert.ok(r1.body.detail.some((d) => d.field === 'distributor_id'));

  const dist = (await repo.daftarDistributor())[0];
  await repo.hapusDistributor(dist.id);
  const r2 = await request(app)
    .post('/api/v1/batches')
    .set('X-Peran', 'karyawan')
    .send({ distributor_id: dist.id, items: [item(obat)] })
    .expect(400);
  assert.ok(r2.body.detail.some((d) => d.field === 'distributor_id'));
});

test('validasi batch: input valid tetap tersimpan 201', async () => {
  const { app } = buatAppUji();
  const obat = await obatPertama(app);
  const res = await request(app).post('/api/v1/batches').set('X-Peran', 'karyawan').send({ distributor_id: 'D01', items: [item(obat)] }).expect(201);
  assert.equal(res.body.data.length, 1);
  assert.equal(res.body.data[0].harga_beli_satuan, 1000);
});

test('validasi batch: tanpa distributor ditolak 400, tidak ditebak ke PBF pertama', async () => {
  const { app, repo } = buatAppUji();
  const obat = await obatPertama(app);
  const sebelum = (await repo.daftarBatch({})).length;
  const res = await request(app)
    .post('/api/v1/batches')
    .set('X-Peran', 'karyawan')
    .send({ items: [item(obat), item(obat, { nomor_batch: 'UJI-02' })] })
    .expect(400);
  assert.ok(res.body.detail.some((d) => d.field === 'items[0].distributor_id'), JSON.stringify(res.body));
  assert.equal((await repo.daftarBatch({})).length, sebelum);
});

test('validasi batch: distributor per item dipakai apa adanya', async () => {
  const { app } = buatAppUji();
  const obat = await obatPertama(app);
  const res = await request(app)
    .post('/api/v1/batches')
    .set('X-Peran', 'karyawan')
    .send({ items: [item(obat, { distributor_id: 'D02' })] })
    .expect(201);
  const d = res.body.data[0];
  assert.equal(d.distributor_id ?? (d.distributor && d.distributor.id), 'D02', JSON.stringify(d));
});
