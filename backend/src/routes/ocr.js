'use strict';

const express = require('express');

const MIME_DIIZINKAN = new Set(['image/jpeg', 'image/png', 'image/webp', 'application/pdf']);
// faktur = Input Faktur; kartu_stok = scan kartu stok di Stok Opname (jumlah = sisa akhir)
const MODE_OCR = new Set(['faktur', 'kartu_stok']);
const MIME_DARI_EKSTENSI = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.pdf': 'application/pdf',
};

const gagal = (res, status, pesan, error_kode) =>
  res.status(status).json({ sukses: false, pesan, ...(error_kode ? { error_kode } : {}) });

/**
 * Proxy OCR faktur: browser -> backend Express -> FastAPI /ocr-faktur -> Gemini.
 * GEMINI_API_KEY hanya ada di server AI service; browser tidak pernah memegang token.
 *
 * Body JSON: { filename, content_type, data_base64, mode? ('faktur' | 'kartu_stok', default 'faktur') }
 * Response : { sukses: true, pesan, data: <HasilOCRFaktur>, meta: { filename } }
 */
function buatRouterOcr({
  auth,
  baseUrl,
  secret,
  timeoutMs = 60000,
  maxBytes = 12 * 1024 * 1024,
  fetchFn = globalThis.fetch,
} = {}) {
  const router = express.Router();
  const root = String(baseUrl || '').trim().replace(/\/$/, '');
  const rahasia = String(secret || '').trim();
  const wajibLogin =
    auth && typeof auth.wajibLogin === 'function'
      ? auth.wajibLogin
      : (req, res, next) =>
          req.user
            ? next()
            : gagal(res, 401, 'Sesi tidak valid, silakan login ulang', 'AUTH_REQUIRED');

  const ekstrakHandler = async (req, res) => {
    const body = req.body || {};
    const filename = typeof body.filename === 'string' && body.filename.trim() ? body.filename.trim() : 'faktur';
    const mode = typeof body.mode === 'string' && body.mode.trim() ? body.mode.trim().toLowerCase() : 'faktur';
    if (!MODE_OCR.has(mode)) {
      return gagal(res, 400, "Mode OCR tidak dikenal. Gunakan 'faktur' atau 'kartu_stok'.", 'ERR_VALIDASI');
    }
    let contentType = typeof body.content_type === 'string' ? body.content_type.toLowerCase().trim() : '';
    if (!contentType || contentType === 'application/octet-stream') {
      const ext = filename.toLowerCase().match(/\.[a-z0-9]+$/)?.[0] || '';
      contentType = MIME_DARI_EKSTENSI[ext] || '';
    }
    if (!MIME_DIIZINKAN.has(contentType)) {
      return gagal(
        res,
        400,
        'Format berkas tidak didukung. Gunakan JPG, PNG, WEBP, atau PDF.',
        'ERR_VALIDASI'
      );
    }

    const mentah = typeof body.data_base64 === 'string' ? body.data_base64.trim() : '';
    const base64 = mentah.includes(',') ? mentah.slice(mentah.indexOf(',') + 1) : mentah;
    if (!base64) {
      return gagal(res, 400, 'Berkas faktur kosong.', 'ERR_VALIDASI');
    }

    let bytes;
    try {
      bytes = Buffer.from(base64, 'base64');
    } catch {
      return gagal(res, 400, 'Isi berkas tidak valid (base64 rusak).', 'ERR_VALIDASI');
    }
    if (!bytes.length) {
      return gagal(res, 400, 'Berkas faktur kosong.', 'ERR_VALIDASI');
    }
    if (bytes.length > maxBytes) {
      return gagal(
        res,
        413,
        `Ukuran berkas terlalu besar (maksimal ${Math.floor(maxBytes / (1024 * 1024))} MB).`,
        'ERR_VALIDASI'
      );
    }

    if (!root) {
      return gagal(
        res,
        503,
        'Layanan AI belum dikonfigurasi di server backend (AI_SERVICE_URL/PREDIKSI_URL kosong).',
        'AI_TIDAK_AKTIF'
      );
    }
    if (typeof fetchFn !== 'function') {
      return gagal(res, 500, 'Runtime Node tidak mendukung fetch.', 'ERR_SERVER');
    }

    const form = new FormData();
    form.append('file', new Blob([bytes], { type: contentType }), filename);
    form.append('mode', mode);

    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    let upstream;
    try {
      upstream = await fetchFn(`${root}/ocr-faktur`, {
        method: 'POST',
        headers: rahasia ? { 'X-Internal-Secret': rahasia } : {},
        body: form,
        signal: ctrl.signal,
      });
    } catch (e) {
      const timeout = e && e.name === 'AbortError';
      return gagal(
        res,
        timeout ? 504 : 503,
        timeout
          ? 'Layanan ekstraksi faktur tidak merespons dalam batas waktu. Coba lagi beberapa saat.'
          : 'Layanan AI tidak bisa dihubungi dari backend. Periksa AI_SERVICE_URL dan status layanan AI.',
        timeout ? 'AI_TIMEOUT' : 'AI_TIDAK_TERHUBUNG'
      );
    } finally {
      clearTimeout(timer);
    }

    let json = null;
    try {
      json = await upstream.json();
    } catch {
      json = null;
    }

    if (!upstream.ok) {
      const detail = json && typeof json.detail === 'string' ? json.detail : '';
      if (upstream.status === 401 || upstream.status === 403) {
        return gagal(
          res,
          503,
          'Backend ditolak layanan AI. Pastikan PREDIKSI_SECRET (backend) sama dengan INTERNAL_SECRET (AI service).',
          'AI_AUTH'
        );
      }
      if (upstream.status === 429) {
        return gagal(
          res,
          429,
          detail || 'Kuota ekstraksi AI sedang habis. Coba lagi beberapa menit atau isi faktur manual.',
          'AI_KUOTA'
        );
      }
      if (upstream.status === 400 || upstream.status === 413) {
        return gagal(res, upstream.status, detail || 'Berkas ditolak layanan OCR.', 'ERR_VALIDASI');
      }
      if (upstream.status === 503) {
        return gagal(
          res,
          503,
          detail || 'Layanan OCR belum dikonfigurasi di server AI (GEMINI_API_KEY belum diisi).',
          'AI_TIDAK_AKTIF'
        );
      }
      if (upstream.status === 504) {
        return gagal(
          res,
          504,
          detail || 'Layanan OCR timeout saat memproses faktur. Coba lagi.',
          'AI_TIMEOUT'
        );
      }
      return gagal(
        res,
        502,
        detail || 'Layanan OCR sedang bermasalah. Coba lagi beberapa saat.',
        'AI_GAGAL'
      );
    }

    if (!json || json.status !== 'success' || !json.data) {
      return gagal(res, 502, 'Respons layanan OCR tidak valid.', 'AI_GAGAL');
    }

    return res.json({
      sukses: true,
      pesan: mode === 'kartu_stok' ? 'Kartu stok berhasil dibaca oleh AI.' : 'Faktur berhasil diekstrak oleh AI.',
      data: json.data,
      meta: { filename: json.filename || filename, mode },
    });
  };

  // /faktur/ekstrak = endpoint utama frontend; /faktur/ekstraksi = alias kontrak lama.
  router.post('/faktur/ekstrak', wajibLogin, ekstrakHandler);
  router.post('/faktur/ekstraksi', wajibLogin, ekstrakHandler);

  return router;
}

module.exports = { buatRouterOcr };
