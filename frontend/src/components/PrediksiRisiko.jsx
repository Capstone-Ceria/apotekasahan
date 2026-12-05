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

  const badgeColor = {
    KRITIS: "#dc2626",
    WASPADA: "#d97706",
    AMAN: "#16a34a",
  };

  return (
    <div style={{ maxWidth: 640, margin: "24px auto", fontFamily: "sans-serif" }}>
      <h2>Prediksi Risiko Kedaluwarsa Batch Obat</h2>

      <form onSubmit={handleSubmit} style={{ display: "grid", gap: 12 }}>
        <label>
          Qty Masuk:
          <input type="number" name="qty_masuk" value={form.qty_masuk} onChange={handleChange} required />
        </label>

        <label>
          Harga Beli per Satuan (Rp):
          <input type="number" name="harga" value={form.harga} onChange={handleChange} required />
        </label>

        <label>
          Sisa Umur ED saat Masuk (Hari):
          <input type="number" name="umur_exp_hari_saat_masuk" value={form.umur_exp_hari_saat_masuk} onChange={handleChange} required />
        </label>

        <label>
          Aturan Retur Distributor (Bulan sebelum ED):
          <input type="number" name="aturan_retur_bulan" value={form.aturan_retur_bulan} onChange={handleChange} required />
        </label>

        <label>
          Rata-rata Penjualan Harian:
          <input type="number" step="0.01" name="rata_rata_penjualan_harian" value={form.rata_rata_penjualan_harian} onChange={handleChange} required />
        </label>

        <label>
          Kategori Obat:
          <input type="text" name="kategori" value={form.kategori} onChange={handleChange} required />
        </label>

        <label>
          Satuan:
          <input type="text" name="satuan" value={form.satuan} onChange={handleChange} required />
        </label>

        <label>
          <input type="checkbox" name="boleh_retur" checked={form.boleh_retur} onChange={handleChange} />
          Boleh Retur ke Distributor
        </label>

        <label>
          <input type="checkbox" name="perlu_resep" checked={form.perlu_resep} onChange={handleChange} />
          Perlu Resep Dokter
        </label>

        <button type="submit" disabled={loading} style={{ padding: "10px 16px", cursor: "pointer" }}>
          {loading ? "Menganalisis..." : "Cek Risiko Kedaluwarsa"}
        </button>
      </form>

      {error && (
        <div style={{ marginTop: 16, padding: 12, background: "#fee2e2", color: "#991b1b" }}>
          Error: {error}
        </div>
      )}

      {result && (
        <div style={{ marginTop: 20, padding: 16, border: "1px solid #ddd", borderRadius: 8 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <span
              style={{
                background: badgeColor[result.risk_level] || "#333",
                color: "#fff",
                padding: "4px 10px",
                borderRadius: 6,
                fontWeight: "bold",
              }}
            >
              {result.risk_level}
            </span>
            <strong>Risiko: {result.risk_percentage}%</strong>
          </div>

          <p style={{ marginTop: 12 }}>
            <strong>Rekomendasi:</strong> {result.rekomendasi}
          </p>

          <hr />
          <small>
            Estimasi Habis: {result.detail_kalkulasi.estimasi_hari_habis} hari |{" "}
            Rasio Habis vs ED: {result.detail_kalkulasi.rasio_habis_vs_exp}x |{" "}
            Nilai Stok: Rp{result.detail_kalkulasi.nilai_masuk.toLocaleString("id-ID")}
          </small>
        </div>
      )}
    </div>
  );
}