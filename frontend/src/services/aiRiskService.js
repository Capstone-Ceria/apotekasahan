import { USE_MOCK } from './api';
import { apiRequest } from './httpClient';

function simulasiLokal(payload) {
  const qty = Number(payload.qty_masuk) || 1;
  const harga = Number(payload.harga) || 0;
  const umurExp = Number(payload.umur_exp_hari_saat_masuk) || 1;
  const aturanRetur = Number(payload.aturan_retur_bulan) || 0;
  const rataHarian = Number(payload.rata_rata_penjualan_harian) || 0;
  const bolehRetur = Boolean(payload.boleh_retur);

  const nilaiMasuk = qty * harga;
  const estimasiHariHabis = qty / (rataHarian + 0.01);
  const rasioHabisVsExp = estimasiHariHabis / (umurExp + 1.0);
  const umurEfektifReturHari = umurExp - (aturanRetur * 30);

  let prob = 0.18;
  if (rasioHabisVsExp >= 1.2) prob = 0.84;
  else if (rasioHabisVsExp >= 0.85) prob = 0.62;
  else if (rasioHabisVsExp >= 0.55) prob = 0.44;
  if (!bolehRetur) prob = Math.min(0.95, prob + 0.1);
  if (umurEfektifReturHari <= 30) prob = Math.min(0.95, prob + 0.12);
  prob = Number(Math.max(0.05, Math.min(0.95, prob)).toFixed(4));

  let level = 'AMAN';
  let rekomendasi = 'Stok diprediksi habis terjual jauh sebelum tanggal kedaluwarsa.';
  if (prob >= 0.7) {
    level = 'KRITIS';
    rekomendasi =
      'Risiko kedaluwarsa sangat tinggi. Prioritaskan penjualan (FEFO), pertimbangkan diskon/promo, atau siapkan retur ke distributor sebelum melewati batas.';
  } else if (prob >= 0.4) {
    level = 'WASPADA';
    rekomendasi = 'Pantau pergerakan stok secara berkala dan pastikan rak menggunakan urutan FEFO.';
  }

  return {
    model_used: 'Mode Simulasi Lokal',
    mode_simulasi: true,
    risk_probability: prob,
    risk_percentage: Number((prob * 100).toFixed(2)),
    risk_level: level,
    rekomendasi,
    detail_kalkulasi: {
      nilai_masuk: nilaiMasuk,
      estimasi_hari_habis: Number(estimasiHariHabis.toFixed(1)),
      rasio_habis_vs_exp: Number(rasioHabisVsExp.toFixed(2)),
      umur_efektif_retur_hari: umurEfektifReturHari,
    },
  };
}

export async function predictBatchRisk(payload) {
  if (USE_MOCK) {
    await new Promise((r) => setTimeout(r, 200));
    return simulasiLokal(payload);
  }
  const res = await apiRequest('/risiko/simulasi', {
    method: 'POST',
    body: payload,
  });
  return res.data;
}
