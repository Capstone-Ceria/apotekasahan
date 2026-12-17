'use strict';

/**
 * Penjadwal harian zero-dependency untuk pembaruan prediksi risiko setiap malam.
 * Menghitung waktu target berdasarkan offset zona waktu (default WIB = UTC+7 = 420 menit)
 * sehingga tidak bergantung pada timezone OS server (mis. Render yang berjalan di UTC).
 */

const SATU_HARI_MS = 24 * 60 * 60 * 1000;

function uraiJam(teks = '02:00') {
  const m = /^(\d{2}):(\d{2})$/.exec(String(teks || '').trim());
  if (!m) {
    throw new Error(`Format jam jadwal tidak valid: ${teks} (harus HH:MM, contoh 02:00)`);
  }
  const jam = Number(m[1]);
  const menit = Number(m[2]);
  if (jam < 0 || jam > 23 || menit < 0 || menit > 59) {
    throw new Error(`Nilai jam jadwal di luar rentang 00:00..23:59: ${teks}`);
  }
  return { jam, menit };
}

function hitungJedaBerikutnyaMs(sekarang = new Date(), { jam = '02:00', zonaOffsetMenit = 420 } = {}) {
  const { jam: h, menit: m } = uraiJam(jam);
  const offset = Number(zonaOffsetMenit);
  if (!Number.isFinite(offset) || offset < -720 || offset > 840) {
    throw new Error(`zonaOffsetMenit tidak valid: ${zonaOffsetMenit}`);
  }
  const sekarangMs = sekarang instanceof Date ? sekarang.getTime() : Number(sekarang);
  if (!Number.isFinite(sekarangMs)) throw new Error('Waktu sekarang tidak valid');

  const offsetMs = offset * 60 * 1000;
  const lokalMs = sekarangMs + offsetMs;
  const lokal = new Date(lokalMs);
  let targetLokalMs = Date.UTC(
    lokal.getUTCFullYear(),
    lokal.getUTCMonth(),
    lokal.getUTCDate(),
    h,
    m,
    0,
    0
  );
  if (targetLokalMs <= lokalMs) {
    targetLokalMs += SATU_HARI_MS;
  }
  return targetLokalMs - lokalMs;
}

function buatPenjadwalRisiko({
  risiko,
  konfigurasi,
  logger = console,
  onSelesai = null,
  sekarangFn = () => new Date(),
  setTimer = setTimeout,
  clearTimer = clearTimeout,
} = {}) {
  if (!risiko || typeof risiko.jalankanPembaruanMalam !== 'function') {
    throw new Error('risiko.jalankanPembaruanMalam wajib tersedia');
  }
  const cfg = (konfigurasi && konfigurasi.risiko && konfigurasi.risiko.jadwalMalam) || {};
  const jam = cfg.jam || '02:00';
  const zonaOffsetMenit = cfg.zonaOffsetMenit !== undefined ? Number(cfg.zonaOffsetMenit) : 420;
  // Validasi konfigurasi jam lebih awal saat inisialisasi (fail-fast).
  uraiJam(jam);

  let timer = null;
  let aktif = false;
  let berikutnyaPada = null;

  function jadwalkanBerikutnya() {
    if (!aktif) return;
    const sekarang = sekarangFn();
    const jedaMs = hitungJedaBerikutnyaMs(sekarang, { jam, zonaOffsetMenit });
    const sekarangMs = sekarang instanceof Date ? sekarang.getTime() : Number(sekarang);
    berikutnyaPada = new Date(sekarangMs + jedaMs).toISOString();
    timer = setTimer(async () => {
      timer = null;
      berikutnyaPada = null;
      try {
        const hasil = await risiko.jalankanPembaruanMalam({ pemicu: 'jadwal_malam' });
        if (typeof onSelesai === 'function') onSelesai(hasil);
      } catch (e) {
        logger.error(`[risiko:jadwal] gagal menjalankan pembaruan malam: ${e && e.message}`);
      } finally {
        if (aktif) jadwalkanBerikutnya();
      }
    }, jedaMs);
    if (timer && typeof timer.unref === 'function') timer.unref();
  }

  function mulai() {
    if (aktif) return status();
    aktif = true;
    jadwalkanBerikutnya();
    logger.info(`[risiko:jadwal] aktif pada ${jam} (UTC${zonaOffsetMenit >= 0 ? '+' : ''}${zonaOffsetMenit / 60}), eksekusi berikutnya: ${berikutnyaPada}`);
    return status();
  }

  function hentikan() {
    aktif = false;
    berikutnyaPada = null;
    if (timer !== null) {
      clearTimer(timer);
      timer = null;
    }
  }

  function status() {
    return {
      aktif,
      jadwal_jam: jam,
      zona_offset_menit: zonaOffsetMenit,
      berikutnya_pada: berikutnyaPada,
      ...(typeof risiko.statusPembaruanMalam === 'function' ? risiko.statusPembaruanMalam() : {}),
    };
  }

  return { mulai, hentikan, status };
}

module.exports = {
  uraiJam,
  hitungJedaBerikutnyaMs,
  buatPenjadwalRisiko,
};
