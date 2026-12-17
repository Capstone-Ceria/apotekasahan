import { useState } from "react";
import { predictBatchRisk } from "../services/aiRiskService";

export default function PrediksiRisiko() {
  const [form, setForm] = useState({
    qty_masuk: 100,
    harga: 15000,
    umur_exp_hari_saat_masuk: 180,
    aturan_retur_bulan: 3,
    rata_rata_penjualan_harian: 0.3,
    boleh_retur: true,
    perlu_resep: false,
    kategori: "Obat Keras",
    satuan: "strip",
  });

  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const handleChange = (e) => {
    const { name, value, type, checked } = e.target;
    setForm((prev) => ({
      ...prev,
      [name]: type === "checkbox" ? checked : value,
    }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError("");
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

  const badgeClass = {
    KRITIS: "bg-rose-600 text-white",
    WASPADA: "bg-amber-500 text-white",
    AMAN: "bg-emerald-600 text-white",
  };

  return (
    <div className="max-w-2xl mx-auto space-y-4">
      <div className="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-6 shadow-2xs space-y-5">
        <div className="space-y-1 border-b border-slate-100 pb-4">
          <h2 className="text-base sm:text-lg font-extrabold text-slate-900">
            Prediksi Risiko Kedaluwarsa Batch Obat
          </h2>
          <p className="text-xs text-slate-500">
            Simulasikan parameter batch baru atau stok berjalan untuk memperkirakan tingkat risiko kedaluwarsa lewat layanan AI.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <label className="block space-y-1">
              <span className="text-xs font-bold text-slate-700">Qty Masuk</span>
              <input
                type="number"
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
                name="umur_exp_hari_saat_masuk"
                value={form.umur_exp_hari_saat_masuk}
                onChange={handleChange}
                required
                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50/70 focus:bg-white focus:border-emerald-500 focus:outline-none text-sm text-slate-900"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-bold text-slate-700">Aturan Retur Distributor (Bulan sebelum ED)</span>
              <input
                type="number"
                name="aturan_retur_bulan"
                value={form.aturan_retur_bulan}
                onChange={handleChange}
                required
                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50/70 focus:bg-white focus:border-emerald-500 focus:outline-none text-sm text-slate-900"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-bold text-slate-700">Rata-rata Penjualan Harian</span>
              <input
                type="number"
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
              <input
                type="text"
                name="kategori"
                value={form.kategori}
                onChange={handleChange}
                required
                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50/70 focus:bg-white focus:border-emerald-500 focus:outline-none text-sm text-slate-900"
              />
            </label>

            <label className="block space-y-1 sm:col-span-2">
              <span className="text-xs font-bold text-slate-700">Satuan</span>
              <input
                type="text"
                name="satuan"
                value={form.satuan}
                onChange={handleChange}
                required
                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50/70 focus:bg-white focus:border-emerald-500 focus:outline-none text-sm text-slate-900"
              />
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
            {loading ? "Menganalisis..." : "Cek Risiko Kedaluwarsa"}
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
                  badgeClass[result.risk_level] || "bg-slate-800 text-white"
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
              Estimasi Habis: {result.detail_kalkulasi.estimasi_hari_habis} hari |{" "}
              Rasio Habis vs ED: {result.detail_kalkulasi.rasio_habis_vs_exp}x |{" "}
              Nilai Stok: Rp{result.detail_kalkulasi.nilai_masuk.toLocaleString("id-ID")}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}