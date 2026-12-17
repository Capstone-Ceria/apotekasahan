'use strict';

const { galat } = require('../lib/galat');

const POLA_YM = /^(\d{4})-(\d{2})$/;
const pad2 = (n) => String(n).padStart(2, '0');

/**
 * Terima parameter query kalender, dua bentuk:
 *   ?bulan=11&tahun=2026   (openapi /kalender/milestones)
 *   ?bulan=2026-11         (docs/03 §10.2)
 * Tanpa parameter sama sekali: satu tahun penuh dari tanggal acuan (berguna untuk ekspor .ics).
 */
function uraiParameterBulan(q = {}, tanggalAcuan) {
  const { bulan, tahun } = q;
  const tahunAcuan = Number(String(tanggalAcuan || '').slice(0, 4)) || new Date().getUTCFullYear();
  let y; let m;
  if (bulan === undefined && tahun === undefined) {
    return { tahun: tahunAcuan, bulan: null, bulan_awal: `${tahunAcuan}-01`, bulan_akhir: `${tahunAcuan}-12` };
  }
  const ym = POLA_YM.exec(String(bulan ?? ''));
  if (ym && tahun === undefined) {
    y = Number(ym[1]); m = Number(ym[2]);
  } else if (bulan === undefined && tahun !== undefined) {
    y = Number(tahun);
    if (!/^\d{4}$/.test(String(tahun))) throw galat.validasi('Parameter kalender tidak valid', [{ field: 'tahun', pesan: 'Tahun harus 4 digit' }]);
    return { tahun: y, bulan: null, bulan_awal: `${y}-01`, bulan_akhir: `${y}-12` };
  } else {
    m = Number(bulan); y = Number(tahun);
  }
  const detail = [];
  if (!Number.isInteger(m) || m < 1 || m > 12) detail.push({ field: 'bulan', pesan: 'Bulan harus 1-12 (atau format YYYY-MM)' });
  if (!Number.isInteger(y) || y < 1900 || y > 2200) detail.push({ field: 'tahun', pesan: 'Tahun tidak valid' });
  if (detail.length) throw galat.validasi('Parameter kalender tidak valid', detail);
  const teks = `${y}-${pad2(m)}`;
  return { tahun: y, bulan: m, bulan_awal: teks, bulan_akhir: teks };
}

/** Ratakan hasil domain/tenggat menjadi daftar kejadian sesuai skema MilestoneItem (openapi). */
function susunMilestone(hasilTenggat, konfigurasi) {
  const warna = konfigurasi.kalender.warna;
  const hasil = [];
  for (const g of hasilTenggat.per_tanggal) {
    for (const it of g.batas_retur) {
      hasil.push({ type: 'retur', date: g.tanggal, title: `Tenggat Retur: ${it.nama_obat}`, ...bagianBatch(it), color: warna.retur });
    }
    for (const it of g.kedaluwarsa) {
      hasil.push({ type: 'exp', date: g.tanggal, title: `Kedaluwarsa: ${it.nama_obat}`, ...bagianBatch(it), color: warna.exp });
    }
  }
  return hasil;
}

function bagianBatch(it) {
  return {
    batch_id: it.batch_id,
    nama_obat: it.nama_obat,
    nomor_batch: it.nomor_batch,
    nama_distributor: it.distributor,
    stok: it.sisa_stok,
    status_retur: it.status_retur,
  };
}

function daftarHariLibur(tahun, konfigurasi) {
  const t = tahun === undefined ? null : Number(tahun);
  if (t === null || !Number.isInteger(t)) throw galat.validasi('Parameter kalender tidak valid', [{ field: 'tahun', pesan: 'Tahun wajib diisi (4 digit)' }]);
  const sumber = konfigurasi.kalender.hariLibur[t];
  const daftar = (sumber || []).map(([tanggal, nama]) => ({ tanggal, nama }));
  return { tahun: t, lengkap: Boolean(sumber), daftar };
}

// ---- iCalendar RFC 5545 ----
const escIcs = (s) => String(s ?? '').replace(/\\/g, '\\\\').replace(/;/g, '\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');

/** Lipat baris > 75 oktet (RFC 5545 §3.1), menghormati karakter multi-byte. */
function lipat(baris) {
  if (Buffer.byteLength(baris) <= 75) return baris;
  const hasil = [];
  let saatIni = '';
  let batas = 75;
  for (const ch of baris) {
    if (Buffer.byteLength(saatIni + ch) > batas) {
      hasil.push(saatIni);
      saatIni = ' ' + ch;
      batas = 75;
    } else {
      saatIni += ch;
    }
  }
  hasil.push(saatIni);
  return hasil.join('\r\n');
}

function hariBerikut(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10).replace(/-/g, '');
}

function buatIcs(items, { namaKalender = 'SIMAAF', stempel } = {}) {
  const dtstamp = (stempel || new Date().toISOString()).replace(/[-:]/g, '').replace(/\.\d+/, '').slice(0, 15) + 'Z';
  const baris = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Apotek Asahan Farma//SIMAAF Kalender 1.0//ID',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escIcs(namaKalender)}`,
  ];
  for (const it of items) {
    const adalahCatatan = it.type === 'catatan';
    const uid = adalahCatatan
      ? `catatan-${it.catatan_id}-${it.date}@simaaf`
      : `${it.type}-${it.batch_id}-${it.date}@simaaf`;
    const deskripsi = adalahCatatan
      ? `Kategori: ${String(it.kategori || 'merah').toUpperCase()} | Status: ${it.selesai ? 'Selesai' : 'Aktif'}`
      : `Batch ${it.nomor_batch} | Distributor: ${it.nama_distributor || '-'} | Stok: ${it.stok}`;
    baris.push(
      'BEGIN:VEVENT',
      `UID:${uid}`,
      `DTSTAMP:${dtstamp}`,
      `DTSTART;VALUE=DATE:${it.date.replace(/-/g, '')}`,
      `DTEND;VALUE=DATE:${hariBerikut(it.date)}`,
      `SUMMARY:${escIcs(it.title)}`,
      `DESCRIPTION:${escIcs(deskripsi)}`,
      'TRANSP:TRANSPARENT',
      'END:VEVENT'
    );
  }
  baris.push('END:VCALENDAR');
  return baris.map(lipat).join('\r\n') + '\r\n';
}

module.exports = { uraiParameterBulan, susunMilestone, daftarHariLibur, buatIcs };
