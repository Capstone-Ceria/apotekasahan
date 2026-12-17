import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getCacheEntry,
  setCacheEntry,
  invalidateCachePrefixes,
  clearAllCache,
  getCacheStats,
} from '../cacheStore.js';

test('cacheStore: isolasi scope per akun, fresh/expired TTL, invalidasi prefix, dan clearAllCache', async () => {
  await clearAllCache();
  const t0 = 1_700_000_000_000;

  // Simpan entri untuk admin dan karyawan pada path sama
  await setCacheEntry('1:admin', '/batches?limit=1000', {
    path: '/batches',
    data: { sukses: true, data: [{ id: 'B00001' }] },
    freshMs: 30_000,
    maxAgeMs: 120_000,
    now: t0,
  });
  await setCacheEntry('1:admin', '/pengaturan', {
    path: '/pengaturan',
    data: { sukses: true, data: { tanggal_acuan: '2026-10-31' } },
    freshMs: 60_000,
    maxAgeMs: 120_000,
    now: t0,
  });
  await setCacheEntry('2:karyawan', '/batches?limit=1000', {
    path: '/batches',
    data: { sukses: true, data: [{ id: 'B00002' }] },
    freshMs: 30_000,
    maxAgeMs: 120_000,
    now: t0,
  });

  // Scope terisolasi
  const hitAdmin = await getCacheEntry('1:admin', '/batches?limit=1000', t0 + 5_000);
  const hitKaryawan = await getCacheEntry('2:karyawan', '/batches?limit=1000', t0 + 5_000);
  assert.equal(hitAdmin.data.data[0].id, 'B00001');
  assert.equal(hitKaryawan.data.data[0].id, 'B00002');
  assert.ok(t0 + 5_000 < hitAdmin.freshUntil);

  // Statistik scope admin = 2 entri
  const statsAdmin = await getCacheStats('1:admin', t0 + 5_000);
  assert.equal(statsAdmin.count, 2);
  assert.ok(statsAdmin.totalBytes > 0);
  assert.equal(statsAdmin.lastSyncedAt, t0);

  // Invalidasi prefix /batches pada scope admin tidak menghapus /pengaturan maupun scope karyawan
  await invalidateCachePrefixes('1:admin', ['/batches']);
  assert.equal(await getCacheEntry('1:admin', '/batches?limit=1000', t0 + 5_000), null);
  assert.notEqual(await getCacheEntry('1:admin', '/pengaturan', t0 + 5_000), null);
  assert.notEqual(await getCacheEntry('2:karyawan', '/batches?limit=1000', t0 + 5_000), null);

  // Lewat maxAgeMs -> dianggap kedaluwarsa (null)
  assert.equal(await getCacheEntry('1:admin', '/pengaturan', t0 + 125_000), null);

  // clearAllCache membersihkan seluruh scope (logout)
  await clearAllCache();
  assert.equal((await getCacheStats(null, t0 + 5_000)).count, 0);
});
