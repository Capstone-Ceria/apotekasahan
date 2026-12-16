import React, { useState, useEffect, useMemo } from 'react';
import { RefreshCw, CheckCircle2, AlertTriangle } from 'lucide-react';
import { predictBatchRisk } from '../services/aiRiskService';
import { api } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { formatRupiah } from '../utils/formatters';

const DEFAULT_CATEGORIES = [
  'Analgesik',
  'Antibiotik',
  'Antihipertensi',
  'Antidiabetes',
  'Antasida',
  'Vitamin',
  'Alkes',
  'Obat Bebas',
];

const DEFAULT_UNITS = ['strip', 'box', 'botol', 'tablet', 'tube', 'pcs', 'ampul'];

export default function PrediksiRisiko() {
  const { isAdmin } = useAuth();
  const [obatList, setObatList] = useState([]);
  const [extraCategories, setExtraCategories] = useState([]);
  const [selectedObatId, setSelectedObatId] = useState('');

  const [form, setForm] = useState({
    qty_masuk: 100,
    harga: 15000,
    umur_exp_hari_saat_masuk: 180,
    aturan_retur_bulan: 3,
    rata_rata_penjualan_harian: 0.3,
    boleh_retur: true,
    perlu_resep: false,
    kategori: 'Analgesik',
    satuan: 'strip',
  });

  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const [recalcOnlyMissing, setRecalcOnlyMissing] = useState(false);
  const [recalcBusy, setRecalcBusy] = useState(false);
  const [recalcNotice, setRecalcNotice] = useState(null);

  useEffect(() => {
    let active = true;
    Promise.all([
      api.getObatList().catch(() => []),
      api.getKategoriList().catch(() => []),
    ]).then(([oList, kList]) => {
      if (!active) return;
      const cleanObat = Array.isArray(oList) ? oList : [];
      const cleanKat = Array.isArray(kList) ? kList : [];
      setObatList(cleanObat);
      setExtraCategories(cleanKat.map((k) => k?.nama).filter(Boolean));
      const firstKat = cleanObat.find((o) => o?.kategori)?.kategori;
      if (firstKat) {
        setForm((prev) => ({ ...prev, kategori: firstKat }));
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const kategoriOptions = useMemo(() => {
    const set = new Set(DEFAULT_CATEGORIES);
    obatList.forEach((o) => {
      if (o?.kategori && String(o.kategori).trim()) {
        set.add(String(o.kategori).trim());
      }
    });
    extraCategories.forEach((k) => {
      if (k && String(k).trim()) set.add(String(k).trim());
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [obatList, extraCategories]);

  const satuanOptions = useMemo(() => {
    const set = new Set(DEFAULT_UNITS);
    obatList.forEach((o) => {
      if (o?.satuan && String(o.satuan).trim()) {
        set.add(String(o.satuan).trim());
      }
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [obatList]);

  const handlePickObat = (e) => {
    const id = e.target.value;
    setSelectedObatId(id);
    if (!id) return;
    const found = obatList.find((o) => String(o.id) === String(id));
    if (!found) return;
    setForm((prev) => ({
      ...prev,
      harga: Number(found.harga_beli_ref) > 0 ? Number(found.harga_beli_ref) : prev.harga,
      kategori: found.kategori || prev.kategori,
      satuan: found.satuan || prev.satuan,
      perlu_resep: Boolean(found.perlu_resep),
    }));
  };

  const handleChange = (e) => {
    const { name, value, type, checked } = e.target;
    if (name === 'aturan_retur_bulan') {
      const bulan = Number(value);
      setForm((prev) => ({
        ...prev,
        aturan_retur_bulan: bulan,
        boleh_retur: bulan > 0,
      }));
      return;
    }
    if (name === 'boleh_retur') {
      setForm((prev) => ({
        ...prev,
        boleh_retur: checked,
        aturan_retur_bulan: !checked ? 0 : prev.aturan_retur_bulan === 0 ? 3 : prev.aturan_retur_bulan,
      }));
      return;
    }
    setForm((prev) => ({
      ...prev,
      [name]: type === 'checkbox' ? checked : value,
    }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    setResult(null);

    try {
      const payload = {
        ...form,
        qty_masuk: Number(form.qty_masuk),
        harga: Number(form.harga),
        umur_exp_hari_saat_masuk: Number(form.umur_exp_hari_saat_masuk),
        aturan_retur_bulan: Number(form.aturan_retur_bulan),
        rata_rata_penjualan_harian: Number(form.rata_rata_penjualan_harian),
      };

      const data = await predictBatchRisk(payload);
      setResult(data);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleRecalculateInventoryRisk = async () => {
    if (recalcBusy || typeof api.hitungUlangRisiko !== 'function') return;
    setRecalcBusy(true);
    setRecalcNotice(null);
    try {
      const res = await api.hitungUlangRisiko({
        hanya_belum_tersedia: recalcOnlyMissing,
      });
      setRecalcNotice({
        type: 'success',
        text:
          res?.pesan ||
          `Selesai menghitung ulang skor risiko (${res?.data?.sukses ?? 0} batch diperbarui).`,
      });
    } catch (err) {
      setRecalcNotice({
        type: 'error',
        text: err?.message || 'Gagal menghitung ulang skor risiko batch.',
      });
    } finally {
      setRecalcBusy(false);
    }
  };

  const badgeClass = {
    KRITIS: 'bg-rose-600 text-white',
    WASPADA: 'bg-amber-500 text-white',
    AMAN: 'bg-emerald-600 text-white',
  };

  return (
    <div className="max-w-2xl mx-auto space-y-4">
      <div className="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-6 shadow-2xs space-y-5">
        <div className="space-y-1 border-b border-slate-100 pb-4">
          <h2 className="text-base sm:text-lg font-extrabold text-slate-900">
            Prediksi Risiko Kedaluwarsa Batch Obat
          </h2>
          <p className="text-xs text-slate-500">
            Simulasikan parameter batch baru atau stok berjalan untuk memperkirakan tingkat risiko
            kedaluwarsa lewat layanan AI.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {obatList.length > 0 && (
            <label className="block space-y-1">
              <span className="text-xs font-bold text-slate-700">
                Isi Cepat dari Master Obat (Opsional)
              </span>
              <select
                value={selectedObatId}
                onChange={handlePickObat}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50/70 focus:bg-white focus:border-emerald-500 focus:outline-none text-xs sm:text-sm font-semibold text-slate-800"
              >
                <option value="">-- Ketik / atur parameter manual --</option>
                {obatList.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.nama_obat || o.nama} ({o.kategori || 'Umum'} • {o.satuan || 'unit'})
                  </option>
                ))}
              </select>
            </label>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <label className="block space-y-1">
              <span className="text-xs font-bold text-slate-700">Qty Masuk</span>
              <input
                type="number"
                min={1}
                name="qty_masuk"
                value={form.qty_masuk}
                onChange={handleChange}
                required
                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50/70 focus:bg-white focus:border-emerald-500 focus:outline-none text-sm text-slate-900"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-bold text-slate-700">Harga Beli per Satuan (Rp)</span>
              <input
                type="number"
                min={0}
                name="harga"
                value={form.harga}
                onChange={handleChange}
                required
                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50/70 focus:bg-white focus:border-emerald-500 focus:outline-none text-sm text-slate-900"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-bold text-slate-700">Sisa Umur ED saat Masuk (Hari)</span>
              <input
                type="number"
                min={1}
                name="umur_exp_hari_saat_masuk"
                value={form.umur_exp_hari_saat_masuk}
                onChange={handleChange}
                required
                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50/70 focus:bg-white focus:border-emerald-500 focus:outline-none text-sm text-slate-900"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-bold text-slate-700">
                Aturan Retur Distributor (Bulan sebelum ED)
              </span>
              <select
                name="aturan_retur_bulan"
                value={form.aturan_retur_bulan}
                onChange={handleChange}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50/70 focus:bg-white focus:border-emerald-500 focus:outline-none text-sm font-semibold text-slate-900"
              >
                <option value={0}>0 Bulan (Tidak Bisa Retur)</option>
                <option value={1}>1 Bulan Sebelum ED</option>
                <option value={3}>3 Bulan Sebelum ED</option>
                <option value={6}>6 Bulan Sebelum ED</option>
              </select>
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-bold text-slate-700">Rata-rata Penjualan Harian</span>
              <input
                type="number"
                min={0}
                step="0.01"
                name="rata_rata_penjualan_harian"
                value={form.rata_rata_penjualan_harian}
                onChange={handleChange}
                required
                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50/70 focus:bg-white focus:border-emerald-500 focus:outline-none text-sm text-slate-900"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-bold text-slate-700">Kategori Obat</span>
              <select
                name="kategori"
                value={form.kategori}
                onChange={handleChange}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50/70 focus:bg-white focus:border-emerald-500 focus:outline-none text-sm font-semibold text-slate-900"
              >
                {!kategoriOptions.includes(form.kategori) && (
                  <option value={form.kategori}>{form.kategori}</option>
                )}
                {kategoriOptions.map((kat) => (
                  <option key={kat} value={kat}>
                    {kat}
                  </option>
                ))}
              </select>
            </label>

            <label className="block space-y-1 sm:col-span-2">
              <span className="text-xs font-bold text-slate-700">Satuan</span>
              <select
                name="satuan"
                value={form.satuan}
                onChange={handleChange}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50/70 focus:bg-white focus:border-emerald-500 focus:outline-none text-sm font-semibold text-slate-900"
              >
                {!satuanOptions.includes(form.satuan) && (
                  <option value={form.satuan}>{form.satuan}</option>
                )}
                {satuanOptions.map((sat) => (
                  <option key={sat} value={sat}>
                    {sat}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-4 pt-1">
            <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                name="boleh_retur"
                checked={form.boleh_retur}
                onChange={handleChange}
                className="w-4 h-4 accent-emerald-600 rounded"
              />
              <span>Boleh Retur ke Distributor</span>
            </label>

            <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                name="perlu_resep"
                checked={form.perlu_resep}
                onChange={handleChange}
                className="w-4 h-4 accent-emerald-600 rounded"
              />
              <span>Perlu Resep Dokter</span>
            </label>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs sm:text-sm font-bold shadow-xs transition cursor-pointer"
          >
            {loading ? 'Menganalisis...' : 'Cek Risiko Kedaluwarsa'}
          </button>
        </form>

        {error && (
          <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold">
            Error: {error}
          </div>
        )}

        {result && (
          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
            <div className="flex items-center gap-3 flex-wrap">
              <span
                className={`px-3 py-1 rounded-lg text-xs font-extrabold ${
                  badgeClass[result.risk_level] || 'bg-slate-800 text-white'
                }`}
              >
                {result.risk_level}
              </span>
              <strong className="text-sm text-slate-900">Risiko: {result.risk_percentage}%</strong>
              {result.mode_simulasi && (
                <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[11px] font-bold">
                  Mode Simulasi
                </span>
              )}
            </div>

            <p className="text-xs sm:text-sm text-slate-700">
              <strong className="text-slate-900">Rekomendasi:</strong> {result.rekomendasi}
            </p>

            <div className="pt-2 border-t border-slate-200 text-[11.5px] text-slate-500">
              Estimasi Habis: {result.detail_kalkulasi.estimasi_hari_habis} hari |{' '}
              Rasio Habis vs ED: {result.detail_kalkulasi.rasio_habis_vs_exp}x |{' '}
              Nilai Stok: {formatRupiah(result.detail_kalkulasi.nilai_masuk)}
            </div>
          </div>
        )}
      </div>

      {isAdmin && (
        <div className="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 shadow-2xs space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="min-w-0">
              <h3 className="text-xs sm:text-sm font-extrabold text-slate-900">
                Pembaruan Skor Risiko Batch Inventori
              </h3>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Hitung ulang skor risiko AI seluruh batch aktif di database saat ini.
              </p>
            </div>
            <button
              type="button"
              disabled={recalcBusy}
              onClick={handleRecalculateInventoryRisk}
              className="btn-outline h-9 px-3.5 text-xs font-bold shrink-0 disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 text-emerald-600 ${recalcBusy ? 'animate-spin' : ''}`} />
              <span>{recalcBusy ? 'Menghitung...' : 'Hitung Ulang Skor'}</span>
            </button>
          </div>

          <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-600 cursor-pointer">
            <input
              type="checkbox"
              checked={recalcOnlyMissing}
              onChange={(e) => setRecalcOnlyMissing(e.target.checked)}
              className="w-4 h-4 accent-emerald-600 rounded"
            />
            <span>Hanya proses batch yang status risikonya masih Belum Tersedia</span>
          </label>

          {recalcNotice && (
            <div
              className={`p-3 rounded-xl border text-xs font-semibold flex items-center gap-2 ${
                recalcNotice.type === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-rose-50 border-rose-200 text-rose-800'
              }`}
            >
              {recalcNotice.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              ) : (
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
              )}
              <span>{recalcNotice.text}</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
