'use strict';

/**
 * Pembacaan env yang menyangkut keamanan deploy. Dipisah dari server.js
 * supaya bisa diuji tanpa menyalakan server.
 */

const JWT_FALLBACK_DEV = 'simaaf-dev-fallback-secret-jangan-dipakai-di-production';

/** Deploy "sungguhan" = NODE_ENV production ATAU sudah tersambung ke database asli. */
function modeDeploy(env) {
  return env.NODE_ENV === 'production' || Boolean(String(env.DATABASE_URL || '').trim());
}

/**
 * JWT_SECRET wajib di production dan setiap kali DATABASE_URL terisi.
 * Fallback hanya untuk uji lokal dengan data memori, supaya token tidak
 * bisa dipalsukan memakai secret yang tertulis di repo.
 */
function bacaJwtSecret(env, logger = console) {
  const secret = String(env.JWT_SECRET || '').trim();
  if (secret) {
    if (secret === JWT_FALLBACK_DEV) {
      throw new Error('JWT_SECRET tidak boleh sama dengan secret fallback bawaan');
    }
    if (secret.length < 32 && modeDeploy(env)) {
      logger.warn('[simaaf] JWT_SECRET kurang dari 32 karakter; sebaiknya pakai string acak yang lebih panjang');
    }
    return secret;
  }
  if (modeDeploy(env)) {
    throw new Error('JWT_SECRET wajib diisi saat NODE_ENV=production atau DATABASE_URL terisi');
  }
  logger.warn('[simaaf] JWT_SECRET kosong: memakai secret fallback KHUSUS uji lokal');
  return JWT_FALLBACK_DEV;
}

function variasiWww(asal) {
  let url;
  try {
    url = new URL(asal);
  } catch {
    return [];
  }
  const host = url.hostname;
  const bisaWww = host.includes('.') && !/^\d+(\.\d+){3}$/.test(host) && host !== 'localhost';
  if (!bisaWww) return [];
  const hostLain = host.startsWith('www.') ? host.slice(4) : `www.${host}`;
  return [`${url.protocol}//${hostLain}${url.port ? `:${url.port}` : ''}`];
}

/**
 * Daftar origin CORS dari env (dipisah koma). Origin dinormalisasi (tanpa
 * garis miring/path) dan varian www/non-www ikut diizinkan, karena domain
 * frontend dialihkan dari demosimaaf.web.id ke www.demosimaaf.web.id.
 */
function bacaAsalCors(nilaiEnv, logger = console) {
  const dasar = String(nilaiEnv || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => {
      try {
        return new URL(s).origin;
      } catch {
        logger.warn(`[simaaf] CORS_ORIGIN "${s}" bukan URL valid, diabaikan`);
        return null;
      }
    })
    .filter(Boolean);
  if (!dasar.length) {
    logger.warn('[simaaf] CORS_ORIGIN kosong: request dari browser (frontend) akan ditolak');
    return [];
  }
  return [...new Set(dasar.flatMap((asal) => [asal, ...variasiWww(asal)]))];
}

/**
 * Header X-Peran melewati login sepenuhnya (siapa pun bisa jadi admin),
 * jadi hanya boleh aktif untuk uji lokal dengan data memori.
 */
function bacaIzinHeaderPeran(env) {
  const diminta = String(env.IZINKAN_HEADER_PERAN || '').toLowerCase() === 'true';
  if (diminta && modeDeploy(env)) {
    throw new Error('IZINKAN_HEADER_PERAN=true dilarang saat NODE_ENV=production atau DATABASE_URL terisi');
  }
  return diminta;
}

module.exports = { bacaJwtSecret, bacaAsalCors, bacaIzinHeaderPeran, modeDeploy, JWT_FALLBACK_DEV };
