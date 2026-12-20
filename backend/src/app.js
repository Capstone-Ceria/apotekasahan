'use strict';

const express = require('express');
const cors = require('cors');
const { buatRouterBisnis, authDefault } = require('./bisnis/http/router');
const { buatMiddlewareAuth } = require('./auth');
const { buatRouterAuth } = require('./routes/auth');
const { buatRouterMaster } = require('./routes/master');
const { buatRouterOcr } = require('./routes/ocr');
const { buatCacheGet } = require('./middleware/cacheGet');

const gagal = (res, status, pesan, error_kode) => res.status(status).json({ sukses: false, pesan, error_kode });

function headerPeran(req, _res, next) {
  const peran = req.get('X-Peran');
  if (peran === 'admin' || peran === 'karyawan') req.user = { id: peran === 'admin' ? 1 : 2, role: peran };
  next();
}

function buatApp({
  bisnis,
  repo,
  auth,
  jwtSecret,
  jwtExpiresIn = '12h',
  cronSecret,
  asalCors = [],
  izinkanHeaderPeran = false,
  cacheOpsi = {},
  ocrBaseUrl,
  ocrSecret,
  ocrTimeoutMs,
  ocrMaxBytes,
  ocrFetchFn,
  logger = console,
} = {}) {
  if (!bisnis) throw new Error('bisnis wajib diisi');

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.set('logger', logger);

  app.use(cors({
    origin: asalCors.length ? asalCors : false,
    exposedHeaders: ['X-Cache', 'X-Cache-Age'],
  }));
  // Unggah foto/PDF faktur dikirim sebagai base64 JSON; beri limit lebih besar
  // khusus untuk endpoint OCR, endpoint lain tetap 2mb.
  app.use(['/api/v1/faktur/ekstrak', '/api/v1/faktur/ekstraksi'], express.json({ limit: '20mb' }));
  app.use(express.json({ limit: '2mb' }));

  // Header X-Peran hanya untuk uji lokal bila diizinkan secara eksplisit
  if (izinkanHeaderPeran) app.use(headerPeran);

  const repoEfektif = repo || bisnis._repo || null;
  const authEfektif = auth || (jwtSecret ? buatMiddlewareAuth({ jwtSecret, repo: repoEfektif }) : authDefault);
  const cacheApi = buatCacheGet(cacheOpsi);
  app.locals.cacheApi = cacheApi;

  const api = express.Router();
  api.get('/health', (_req, res) => res.json({
    sukses: true,
    pesan: 'Server berjalan normal',
    data: { status: 'ok', waktu: new Date().toISOString() },
  }));

  if (typeof authEfektif.pasangUserOpsional === 'function') {
    api.use(authEfektif.pasangUserOpsional);
  }
  api.use(cacheApi.middleware);

  api.use(buatRouterAuth({ repo: repoEfektif, jwtSecret, jwtExpiresIn, auth: authEfektif }));
  if (repoEfektif) {
    api.use(buatRouterMaster({ repo: repoEfektif, bisnis, auth: authEfektif }));
  }
  api.use(
    buatRouterOcr({
      auth: authEfektif,
      baseUrl: ocrBaseUrl ?? (process.env.AI_SERVICE_URL || process.env.PREDIKSI_URL || ''),
      secret: ocrSecret ?? process.env.PREDIKSI_SECRET,
      timeoutMs: ocrTimeoutMs ?? (Number(process.env.OCR_TIMEOUT_MS) || 60000),
      maxBytes: ocrMaxBytes,
      ...(ocrFetchFn ? { fetchFn: ocrFetchFn } : {}),
    })
  );
  api.use(buatRouterBisnis({ bisnis, auth: authEfektif, cronSecret }));

  app.use('/api/v1', api);

  app.use((req, res) => gagal(res, 404, `Endpoint ${req.method} ${req.path} tidak ditemukan`, 'ERR_TIDAK_DITEMUKAN'));

  app.use((err, req, res, _next) => {
    if (err.type === 'entity.parse.failed') return gagal(res, 400, 'Body JSON tidak valid', 'ERR_VALIDASI');
    if (err.type === 'entity.too.large') return gagal(res, 413, 'Ukuran body terlalu besar', 'ERR_VALIDASI');
    logger.error(err);
    return gagal(res, 500, 'Terjadi gangguan pada server', 'ERR_SERVER');
  });

  return app;
}

module.exports = { buatApp };
