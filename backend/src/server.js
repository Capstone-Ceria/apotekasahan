'use strict';

const { buatApp } = require('./app');
const { buatBisnis, buatRepoMemori, buatRepoPostgres, buatKlienDariEnv, buatPenjadwalRisiko } = require('./bisnis');
const { buatPool } = require('./db');

const env = process.env;

function buatRepo() {
  if (env.DATABASE_URL) {
    const pool = buatPool(env.DATABASE_URL);
    return { repo: buatRepoPostgres(pool), pool, sumber: 'supabase/postgres' };
  }
  if (env.NODE_ENV === 'production') throw new Error('DATABASE_URL wajib diisi di production');
  const { dataAwal } = require('../test-support/fixture');
  return { repo: buatRepoMemori(dataAwal()), pool: null, sumber: 'memori (DATABASE_URL kosong)' };
}

function bacaOpsiJadwal(sumberEnv) {
  const aktif = String(sumberEnv.JADWAL_RISIKO_AKTIF || '').toLowerCase() === 'true';
  const jam = sumberEnv.JADWAL_RISIKO_JAM || undefined;
  const offsetMentah = sumberEnv.JADWAL_RISIKO_ZONA_OFFSET_MENIT;
  const zonaOffsetMenit = offsetMentah !== undefined && String(offsetMentah).trim() !== '' ? Number(offsetMentah) : undefined;
  return { aktif, ...(jam ? { jam } : {}), ...(Number.isFinite(zonaOffsetMenit) ? { zonaOffsetMenit } : {}) };
}

function bacaJwtSecret(sumberEnv) {
  const secret = String(sumberEnv.JWT_SECRET || '').trim();
  if (secret) return secret;
  if (sumberEnv.NODE_ENV === 'production') {
    throw new Error('JWT_SECRET wajib diisi di production');
  }
  return 'simaaf-dev-fallback-secret-jangan-dipakai-di-production';
}

const { repo, pool, sumber } = buatRepo();
const jadwalMalam = bacaOpsiJadwal(env);
const bisnis = buatBisnis({
  repo,
  prediksi: buatKlienDariEnv(env),
  konfigurasi: { risiko: { jadwalMalam } },
});

const cacheAktif = String(env.CACHE_ENABLED ?? 'true').toLowerCase() !== 'false';
const cacheTtlMs = Number(env.CACHE_TTL_MS) > 0 ? Number(env.CACHE_TTL_MS) : undefined;

const app = buatApp({
  bisnis,
  repo,
  jwtSecret: bacaJwtSecret(env),
  jwtExpiresIn: env.JWT_EXPIRES_IN || '12h',
  cronSecret: env.CRON_SECRET,
  asalCors: (env.CORS_ORIGIN || '').split(',').map((s) => s.trim()).filter(Boolean),
  izinkanHeaderPeran: env.IZINKAN_HEADER_PERAN === 'true',
  cacheOpsi: { aktif: cacheAktif, ...(cacheTtlMs ? { ttlMs: cacheTtlMs } : {}) },
  ocrBaseUrl: env.AI_SERVICE_URL || env.PREDIKSI_URL || '',
  ocrSecret: env.PREDIKSI_SECRET || '',
  ocrTimeoutMs: Number(env.OCR_TIMEOUT_MS) || 60000,
});

const penjadwal = buatPenjadwalRisiko({
  risiko: bisnis.risiko,
  konfigurasi: bisnis.konfigurasi,
  onSelesai: () => app.locals.cacheApi?.bersihkanSemua(),
});
if (bisnis.konfigurasi.risiko.jadwalMalam.aktif) {
  penjadwal.mulai();
}

const port = Number(env.PORT) || 5000;
const server = app.listen(port, () => {
  console.log(`[simaaf] server jalan di http://localhost:${port}/api/v1, data: ${sumber}`);
});

for (const sinyal of ['SIGTERM', 'SIGINT']) {
  process.on(sinyal, () => {
    penjadwal.hentikan();
    server.close(async () => {
      if (pool) await pool.end().catch(() => {});
      process.exit(0);
    });
  });
}
