'use strict';

// Uji bentuk SQL repository PostgreSQL terhadap skema Supabase (`batch_stok`, `distributor`, `obat`, `transaksi_keluar`, `retur`).
const test = require('node:test');
const assert = require('node:assert/strict');
const { buatRepoPostgres } = require('../../src/bisnis/repositories/postgres');

function poolPalsu() {
  const log = [];
  const client = {
    query: async (t, p) => (log.push({ t: t.trim(), p, via: 'client' }), { rows: [] }),
    release: () => log.push({ t: 'RELEASE' }),
  };
  return {
    log,
    query: async (t, p) => (log.push({ t: t.trim(), p, via: 'pool' }), { rows: [] }),
    connect: async () => client,
  };
}

test('daftarBatch menyusun WHERE + parameter berurutan pada skema Supabase batch_stok', async () => {
  const pool = poolPalsu();
  await buatRepoPostgres(pool).daftarBatch({ distributor_id: 'D03', ids: ['B00001', 'B00002'], hanya_aktif: true });
  const { t, p } = pool.log[0];
  assert.match(t, /FROM batch_stok b/);
  assert.match(t, /transaksi_keluar/);
  assert.match(t, /jenis IN \('umum', 'resep'\)/);
  assert.match(t, /WHERE COALESCE\(b\.dist_id, o\.dist_id\) = \$1 AND b\.batch_id = ANY\(\$2::varchar\[\]\) AND b\.sisa_akhir > 0/);
  assert.deepEqual(p, ['D03', ['B00001', 'B00002']]);
});

test('perbaruiBatch hanya mengizinkan kolom yang dikenal dan menyinkronkan status_aktif', async () => {
  const pool = poolPalsu();
  await buatRepoPostgres(pool).perbaruiBatch('B00007', { jumlah_saat_ini: 5, 'id; DROP TABLE batch_stok': 1, nilai_total: 10 });
  const { t, p } = pool.log[0];
  assert.equal(t, 'UPDATE batch_stok SET sisa_akhir = $2, nilai_total = $3, status_aktif = $4, updated_at = NOW() WHERE batch_id = $1');
  assert.deepEqual(p, ['B00007', 5, 10, true]);

  pool.log.length = 0;
  await buatRepoPostgres(pool).perbaruiBatch('B00007', { jumlah_saat_ini: 0, status_retur: 'sudah_diretur' });
  assert.equal(pool.log[0].t, 'UPDATE batch_stok SET sisa_akhir = $2, status_retur = $3, status_aktif = $4, updated_at = NOW() WHERE batch_id = $1');
  assert.deepEqual(pool.log[0].p, ['B00007', 0, 'sudah_diretur', false]);
});

test('analitik bulanan memakai harga batch (fallback harga acuan), hanya penjualan umum/resep, dan membatasi risiko pada bulan ED', async () => {
  const pool = poolPalsu();
  await buatRepoPostgres(pool).ringkasanAnalitikBulanan({ bulan: '2026-11' });
  const { t, p } = pool.log[0];
  assert.deepEqual(p, ['2026-11-01']);
  assert.match(t, /b\.status_aktif IS TRUE/);
  assert.match(t, /b\.status_risiko = 'tinggi' OR b\.status_retur = 'lewat_batas'/);
  assert.match(t, /SUM\(b\.sisa_akhir \* COALESCE\(b\.harga, o\.harga_beli_ref\)\)/);
  assert.doesNotMatch(t, /\* o\.harga_beli_ref\)/);
  assert.match(t, /b\.exp >= \$1::date[\s\S]*b\.exp < \(\$1::date \+ INTERVAL '1 month'\)/);
  assert.match(t, /t\.jenis IN \('umum', 'resep'\)[\s\S]*t\.tanggal >= \$1::date[\s\S]*t\.tanggal < \(\$1::date \+ INTERVAL '1 month'\)/);
  assert.match(t, /SUM\(t\.jumlah \* COALESCE\(b\.harga, o\.harga_beli_ref\)\)/);
  assert.match(t, /BOOL_OR\(COALESCE\(b\.harga, o\.harga_beli_ref\) IS NULL\)/);
  // Stok kedaluwarsa: hanya yang sudah tidak bisa diretur (filter lama `batas_retur < exp` selalu benar)
  assert.doesNotMatch(t, /b\.batas_retur < b\.exp/);
  assert.match(t, /b\.batas_retur IS NULL OR b\.status_retur IN \('lewat_batas', 'tidak_bisa_diretur'\)/);

  const kategoriQuery = pool.log[1];
  assert.deepEqual(kategoriQuery.p, ['2026-11-01']);
  assert.match(kategoriQuery.t, /t\.jenis IN \('umum', 'resep'\)/);
  assert.match(kategoriQuery.t, /FROM transaksi_keluar t[\s\S]*GROUP BY COALESCE\(o\.kategori, 'Tanpa Kategori'\)/);
  assert.match(kategoriQuery.t, /SUM\(t\.jumlah \* COALESCE\(b\.harga, o\.harga_beli_ref\)\)/);
  assert.match(kategoriQuery.t, /ORDER BY total_penjualan DESC NULLS LAST, kategori ASC/);

  const riwayatQuery = pool.log[2];
  assert.deepEqual(riwayatQuery.p, ['2026-11-01']);
  assert.match(riwayatQuery.t, /generate_series\([\s\S]*INTERVAL '11 months'[\s\S]*INTERVAL '1 month'/);
  assert.match(riwayatQuery.t, /SUM\(t\.jumlah\)/);
  assert.match(riwayatQuery.t, /t\.jenis IN \('umum', 'resep'\)/);
  assert.match(riwayatQuery.t, /LEFT JOIN total_bulanan USING \(awal_bulan\)/);
  assert.match(riwayatQuery.t, /COALESCE\(total_bulanan\.total_penjualan, 0\)/);

  const statusQuery = pool.log[3];
  assert.match(statusQuery.t, /COALESCE\(NULLIF\(BTRIM\(b\.status_risiko\), ''\), 'belum_tersedia'\)/);
  assert.match(statusQuery.t, /WHERE b\.status_aktif IS TRUE[\s\S]*b\.sisa_akhir > 0/);
  assert.match(statusQuery.t, /COUNT\(\*\)[\s\S]*SUM\(jumlah_batch\) OVER \(\)/);
  assert.match(statusQuery.t, /ORDER BY jumlah_batch DESC, status_risiko ASC/);
});

test('transaksi: BEGIN/COMMIT di client yang sama, FOR UPDATE OF b pada ambilBatch, ROLLBACK saat gagal', async () => {
  const pool = poolPalsu();
  const repo = buatRepoPostgres(pool);
  await repo.transaksi(async (tx) => tx.ambilBatch('B00001', { kunci: true }));
  assert.deepEqual(pool.log.map((l) => l.t.split(/\s+/)[0]), ['BEGIN', 'SELECT', 'COMMIT', 'RELEASE']);
  assert.match(pool.log[1].t, /WHERE b\.batch_id = \$1 FOR UPDATE OF b$/);
  assert.equal(pool.log[1].via, 'client');

  pool.log.length = 0;
  await assert.rejects(repo.transaksi(async () => { throw new Error('x'); }));
  assert.deepEqual(pool.log.map((l) => l.t), ['BEGIN', 'ROLLBACK', 'RELEASE']);
});

test('catatan_kalender: filter parameter, insert, update whitelist, dan delete', async () => {
  const pool = poolPalsu();
  const repo = buatRepoPostgres(pool);

  await repo.daftarCatatanKalender({ bulan_awal: '2026-11', bulan_akhir: '2026-11', kategori: 'pbf' });
  assert.match(pool.log[0].t, /FROM catatan_kalender c/);
  assert.match(pool.log[0].t, /WHERE c\.tanggal >= \$1::date AND c\.tanggal < \(\$2::date \+ INTERVAL '1 month'\) AND c\.kategori = \$3/);
  assert.deepEqual(pool.log[0].p, ['2026-11-01', '2026-11-01', 'pbf']);

  pool.log.length = 0;
  await repo.perbaruiCatatanKalender(5, { selesai: true, teks: 'Baru', 'id; DROP TABLE catatan_kalender': 1 });
  assert.match(pool.log[0].t, /^UPDATE catatan_kalender\s+SET selesai = \$2, teks = \$3, updated_at = NOW\(\)\s+WHERE id = \$1/);
  assert.deepEqual(pool.log[0].p, [5, true, 'Baru']);

  pool.log.length = 0;
  await repo.hapusCatatanKalender(5);
  assert.match(pool.log[0].t, /^DELETE FROM catatan_kalender\s+WHERE id = \$1/);
  assert.deepEqual(pool.log[0].p, [5]);
});

test('buatObat mengunci advisory lock, membuat kode_obat OBT###, dan menyisipkan baris master obat', async () => {
  const pool = poolPalsu();
  pool.query = async (t, p) => {
    pool.log.push({ t: t.trim(), p, via: 'pool' });
    if (t.includes('MAX(obat_id)')) return { rows: [{ maks: 212 }] };
    return { rows: [{ id: 213, kode_obat: 'OBT213', nama_obat: 'Cetirizine 10mg' }] };
  };
  const repo = buatRepoPostgres(pool);
  const res = await repo.buatObat({ nama_obat: 'Cetirizine 10mg', distributor_id: 'D01', kategori: 'Antihistamin', satuan: 'strip', harga_beli_ref: 12000 });
  assert.equal(res.id, 213);
  assert.match(pool.log[0].t, /pg_advisory_xact_lock/);
  assert.match(pool.log[2].t, /^INSERT INTO obat/);
  assert.equal(pool.log[2].p[0], 213);
  assert.equal(pool.log[2].p[1], 'OBT213');
  assert.equal(pool.log[2].p[9], 'D01');
});

test('daftarTransaksiKeluar menyusun JOIN batch_stok/obat, filter parameter, agregat per_jenis, dan LIMIT/OFFSET', async () => {
  const pool = poolPalsu();
  pool.query = async (t, p) => {
    pool.log.push({ t: t.trim(), p, via: 'pool' });
    if (t.includes('COUNT(*)::int AS total')) {
      return {
        rows: [{
          total: 2,
          total_unit: 25,
          unit_umum: 15,
          unit_resep: 10,
          unit_retur: 0,
          unit_kedaluwarsa: 0,
          tgl_min: '2026-10-01',
          tgl_max: '2026-10-15',
        }],
      };
    }
    if (t.includes('SELECT DISTINCT COALESCE(kategori')) {
      return { rows: [{ kategori: 'Analgesik' }, { kategori: 'Antibiotik' }] };
    }
    return { rows: [{ id: 1, tanggal: '2026-10-15', batch_id: 'B00001', kategori: 'Analgesik', jumlah: 10, jenis: 'resep' }] };
  };
  const repo = buatRepoPostgres(pool);
  const res = await repo.daftarTransaksiKeluar({ batch_id: 'B00001', kategori: 'Analgesik,Antibiotik', jenis: 'umum,resep', search: 'Paracetamol', sort_by: 'kategori', sort_dir: 'asc', page: 2, limit: 25 });
  assert.equal(res.total, 2);
  assert.equal(res.ringkasan.total_unit, 25);
  assert.equal(res.ringkasan.per_jenis.resep, 10);
  assert.deepEqual(res.ringkasan.daftar_kategori, ['Analgesik', 'Antibiotik']);
  assert.match(pool.log[0].t, /FROM transaksi_keluar t\s+JOIN batch_stok b ON b\.batch_id = t\.batch_id/);
  assert.match(pool.log[0].t, /WHERE t\.batch_id = \$1 AND COALESCE\(o\.kategori, 'Umum'\) = ANY\(\$2::text\[\]\) AND t\.jenis = ANY\(\$3::text\[\]\)/);
  assert.deepEqual(pool.log[0].p, ['B00001', ['Analgesik', 'Antibiotik'], ['umum', 'resep'], '%Paracetamol%']);
  assert.match(pool.log[1].t, /ORDER BY COALESCE\(o\.kategori, 'Umum'\) ASC, t\.transaksi_id ASC/);
  assert.match(pool.log[1].t, /LIMIT \$5 OFFSET \$6/);
  assert.deepEqual(pool.log[1].p, ['B00001', ['Analgesik', 'Antibiotik'], ['umum', 'resep'], '%Paracetamol%', 25, 25]);
});
