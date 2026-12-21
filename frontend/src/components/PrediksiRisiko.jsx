import React, { useState, useEffect, useMemo, useRef } from 'react';
import { RefreshCw, CheckCircle2, AlertTriangle, Search, ChevronDown, X } from 'lucide-react';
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
  const [obatSearch, setObatSearch] = useState('');
  const [obatDropdownOpen, setObatDropdownOpen] = useState(false);
  const obatPickerRef = useRef(null);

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

  const filteredObatList = useMemo(() => {
    const q = obatSearch.trim().toLowerCase();
    if (!q) return obatList;
    return obatList.filter((o) => {
      const nama = String(o.nama_obat || o.nama || '').toLowerCase();
      const kat = String(o.kategori || '').toLowerCase();
      return nama.includes(q) || kat.includes(q);
    });
  }, [obatList, obatSearch]);

  useEffect(() => {
    if (!obatDropdownOpen) return undefined;
    const onOutside = (ev) => {
      if (obatPickerRef.current && !obatPickerRef.current.contains(ev.target)) {
        setObatDropdownOpen(false);
      }
    };
    const onKey = (ev) => {
      if (ev.key === 'Escape') setObatDropdownOpen(false);
    };
    document.addEventListener('mousedown', onOutside);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onOutside);
      document.removeEventListener('keydown', onKey);
    };
  }, [obatDropdownOpen]);

  const handlePickObat = (id) => {
    setSelectedObatId(id);
    setObatDropdownOpen(false);
    if (!id) {
      setObatSearch('');
      return;
    }
    const found = obatList.find((o) => String(o.id) === String(id));
    if (!found) return;
    setObatSearch(`${found.nama_obat || found.nama} (${found.kategori || 'Umum'} • ${found.satuan || 'unit'})`);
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
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5 items-start">
      <div className="lg:col-span-7 bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 shadow-2xs space-y-3.5">
        <div className="space-y-0.5 border-b border-slate-100 pb-3">
          <h2 className="text-sm sm:text-base font-extrabold text-slate-900">
            Prediksi Risiko Kedaluwarsa Batch Obat
          </h2>
          <p className="text-[11.5px] text-slate-500">
            Simulasikan parameter batch baru atau stok berjalan untuk memperkirakan tingkat risiko kedaluwarsa lewat layanan AI.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3">
          {obatList.length > 0 && (
            <div ref={obatPickerRef} className="relative space-y-1">
              <label className="block text-[11.5px] font-bold text-slate-700">
                Isi Cepat dari Master Obat (Opsional)
              </label>
              <div className="relative flex items-center">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 pointer-events-none" />
                <input
                  type="text"
                  value={obatSearch}
                  onFocus={() => setObatDropdownOpen(true)}
                  onChange={(e) => {
                    setObatSearch(e.target.value);
                    setSelectedObatId('');
                    setObatDropdownOpen(true);
                  }}
                  placeholder="Cari nama obat atau pilih dari daftar..."
                  className="w-full pl-8 pr-14 py-1.5 rounded-xl border border-slate-200 bg-slate-50/70 focus:bg-white focus:border-emerald-500 focus:outline-none text-xs sm:text-sm font-semibold text-slate-800"
                />
                {(obatSearch || selectedObatId) && (
                  <button
                    type="button"
                    onClick={() => handlePickObat('')}
                    aria-label="Hapus pilihan obat"
                    className="absolute right-7 p-1 rounded-md text-slate-400 hover:text-slate-700 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setObatDropdownOpen((v) => !v)}
                  aria-label="Buka daftar obat"
                  className="absolute right-2 p-1 rounded-md text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <ChevronDown className={`w-4 h-4 transition-transform ${obatDropdownOpen ? 'rotate-180' : ''}`} />
                </button>
              </div>

              {obatDropdownOpen && (
                <div className="absolute z-30 left-0 right-0 mt-1 rounded-xl border border-slate-200 bg-white shadow-lg max-h-52 overflow-y-auto divide-y divide-slate-100">
                  <button
                    type="button"
                    onClick={() => handlePickObat('')}
                    className={`w-full px-3 py-2 text-left text-xs font-semibold hover:bg-slate-50 cursor-pointer ${
                      !selectedObatId ? 'bg-emerald-50/70 text-emerald-800' : 'text-slate-500'
                    }`}
                  >
                    -- Ketik / atur parameter manual --
                  </button>
                  {filteredObatList.length === 0 ? (
                    <p className="px-3 py-2.5 text-xs text-slate-400">
                      Obat "{obatSearch}" tidak ditemukan.
                    </p>
                  ) : (
                    filteredObatList.map((o) => {
                      const active = String(selectedObatId) === String(o.id);
                      return (
                        <button
                          key={o.id}
                          type="button"
                          onClick={() => handlePickObat(o.id)}
                          className={`w-full px-3 py-2 text-left text-xs flex items-center justify-between gap-2 hover:bg-emerald-50/70 transition cursor-pointer ${
                            active ? 'bg-emerald-50 text-emerald-900 font-bold' : 'text-slate-700'
                          }`}
                        >
                          <span className="truncate font-semibold">{o.nama_obat || o.nama}</span>
                          <span className="shrink-0 text-[10.5px] text-slate-400">
                            {o.kategori || 'Umum'} • {o.satuan || 'unit'}
                          </span>
                        </button>
                      );
                    })
                  )}
                </div>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5">
            <label className="block space-y-1">
              <span className="text-[11.5px] font-bold text-slate-700">Qty Masuk</span>
              <input
                type="number"
                min={1}
                name="qty_masuk"
                value={form.qty_masuk}
                onChange={handleChange}
                required
                className="w-full px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50/70 focus:bg-white focus:border-emerald-500 focus:outline-none text-sm text-slate-900"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-[11.5px] font-bold text-slate-700">Harga Beli / Satuan (Rp)</span>
              <input
                type="number"
                min={0}
                name="harga"
                value={form.harga}
                onChange={handleChange}
                required
                className="w-full px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50/70 focus:bg-white focus:border-emerald-500 focus:outline-none text-sm text-slate-900"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-[11.5px] font-bold text-slate-700">Sisa Umur ED (Hari)</span>
              <input
                type="number"
                min={1}
                name="umur_exp_hari_saat_masuk"
                value={form.umur_exp_hari_saat_masuk}
                onChange={handleChange}
                required
                className="w-full px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50/70 focus:bg-white focus:border-emerald-500 focus:outline-none text-sm text-slate-900"
              />
            </label>

            <label className="block space-y-1 sm:col-span-2 md:col-span-2">
              <span className="text-[11.5px] font-bold text-slate-700">
                Aturan Retur Distributor (Bulan sebelum ED)
              </span>
              <select
                name="aturan_retur_bulan"
                value={form.aturan_retur_bulan}
                onChange={handleChange}
                className="w-full px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50/70 focus:bg-white focus:border-emerald-500 focus:outline-none text-sm font-semibold text-slate-900"
              >
                <option value={0}>0 Bulan (Tidak Bisa Retur)</option>
                <option value={1}>1 Bulan Sebelum ED</option>
                <option value={3}>3 Bulan Sebelum ED</option>
                <option value={6}>6 Bulan Sebelum ED</option>
              </select>
            </label>

            <label className="block space-y-1">
              <span className="text-[11.5px] font-bold text-slate-700">Penjualan Harian</span>
              <input
                type="number"
                min={0}
                step="0.01"
                name="rata_rata_penjualan_harian"
                value={form.rata_rata_penjualan_harian}
                onChange={handleChange}
                required
                className="w-full px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50/70 focus:bg-white focus:border-emerald-500 focus:outline-none text-sm text-slate-900"
              />
            </label>

            <label className="block space-y-1 sm:col-span-1 md:col-span-2">
              <span className="text-[11.5px] font-bold text-slate-700">Kategori Obat</span>
              <select
                name="kategori"
                value={form.kategori}
                onChange={handleChange}
                className="w-full px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50/70 focus:bg-white focus:border-emerald-500 focus:outline-none text-sm font-semibold text-slate-900"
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

            <label className="block space-y-1">
              <span className="text-[11.5px] font-bold text-slate-700">Satuan</span>
              <select
                name="satuan"
                value={form.satuan}
                onChange={handleChange}
                className="w-full px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50/70 focus:bg-white focus:border-emerald-500 focus:outline-none text-sm font-semibold text-slate-900"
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

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1 border-t border-slate-100">
            <div className="flex flex-wrap items-center gap-4">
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
              className="w-full sm:w-auto px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs sm:text-sm font-bold shadow-xs transition active:scale-95 cursor-pointer"
            >
              {loading ? 'Menganalisis...' : 'Cek Risiko Kedaluwarsa'}
            </button>
          </div>
        </form>
      </div>

      <div className="lg:col-span-5 space-y-3">
        {error && (
          <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold">
            Error: {error}
          </div>
        )}

        {result ? (
          <div className="animate-page-enter p-4 rounded-2xl bg-white border border-slate-200/80 shadow-2xs space-y-3">
            <div className="flex items-center gap-2.5 flex-wrap">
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

            <p className="text-xs sm:text-sm text-slate-700 leading-relaxed">
              <strong className="text-slate-900">Rekomendasi:</strong> {result.rekomendasi}
            </p>

            <div className="pt-2 border-t border-slate-100 text-[11.5px] text-slate-500 flex flex-wrap gap-x-2 gap-y-1">
              <span>Estimasi Habis: <strong className="text-slate-700">{result.detail_kalkulasi.estimasi_hari_habis} hari</strong></span>
              <span>•</span>
              <span>Rasio Habis vs ED: <strong className="text-slate-700">{result.detail_kalkulasi.rasio_habis_vs_exp}x</strong></span>
              <span>•</span>
              <span>Nilai Stok: <strong className="text-slate-700">{formatRupiah(result.detail_kalkulasi.nilai_masuk)}</strong></span>
            </div>
          </div>
        ) : (
          <div className="p-4 rounded-2xl bg-white/80 border border-dashed border-slate-300 text-xs text-slate-500 space-y-1">
            <p className="font-bold text-slate-700">Hasil Analisis Risiko AI</p>
            <p>Isi parameter batch di sebelah kiri lalu klik <strong>Cek Risiko Kedaluwarsa</strong> untuk melihat tingkat risiko dan rekomendasinya.</p>
          </div>
        )}

      {isAdmin && (
        <div className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-2xs space-y-3">
          <div className="flex flex-col sm:flex-row lg:flex-col xl:flex-row sm:items-center lg:items-start xl:items-center justify-between gap-2.5">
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
    </div>
  );
}
