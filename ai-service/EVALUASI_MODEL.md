# Evaluasi Model Klasifikasi Risiko Kedaluwarsa Batch

## 1. Ringkasan Metodologi & Alur Kerja (Main Quest Poin 1)
- **Pendekatan:** Klasifikasi biner *supervised machine learning* (dilatih mandiri menggunakan `scikit-learn`, tanpa AutoML maupun model *pre-trained*).
- **Sumber Data:** Dataset sintetis bersih `data-apotek-bersih.xlsx` (1.365 batch valid dengan tanggal kedaluwarsa valid).
- **Target Label (`berisiko`):** Batch diberi label `1` (berisiko) jika masih memiliki sisa stok saat memasuki tanggal batas retur (atau tanggal kedaluwarsa bagi distributor non-retur) maupun tercatat pernah diretur.
- **Fitur Input (9 Fitur, Bebas Data Leakage):** `qty_masuk`, `harga`, `umur_exp_hari_saat_masuk`, `rata_rata_penjualan_harian`, `aturan_retur_bulan`, `boleh_retur`, `perlu_resep`, `kategori`, `satuan`. Kolom hasil akhir (`qty_keluar_total`, `sisa_akhir`, `status_akhir`, `kelas_perputaran`) tidak digunakan sebagai fitur.
- **Pembagian Data Berbasis Waktu (*Time-Based Split*):**
  - **Data Latih (s.d. Juli 2026):** 177 batch (104 berisiko).
  - **Data Uji (Agustus–Oktober 2026):** 56 batch (17 berisiko).

## 2. Perbandingan Metrik Evaluasi pada Data Uji (Main Quest Poin 3)

| Model | F1-Score | Precision | Recall | Accuracy | ROC-AUC | Confusion Matrix (TN / FP / FN / TP) |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| Aturan Sederhana (Baseline) | 0.8 | 0.9231 | 0.7059 | 0.8929 | - | TN=38, FP=1, FN=5, TP=12 |
| Logistic Regression | 0.5517 | 0.6667 | 0.4706 | 0.7679 | 0.7783 | TN=35, FP=4, FN=9, TP=8 |
| Random Forest | 0.6286 | 0.6111 | 0.6471 | 0.7679 | 0.8673 | TN=32, FP=7, FN=6, TP=11 |
| XGBoost | 0.6667 | 0.6316 | 0.7059 | 0.7857 | 0.8537 | TN=32, FP=7, FN=5, TP=12 |

## 3. Alasan Pemilihan Model
- **Random Forest** dipilih sebagai model utama produksi (`model_risk.joblib`) karena meraih **ROC-AUC tertinggi (0,8673)** dibanding seluruh model ML lain—menunjukkan kualitas pemeringkatan skor probabilitas risiko yang paling baik (selisih F1 terhadap XGBoost hanya 1 sampel pada 56 data uji). Selain itu, Random Forest hanya bergantung pada `scikit-learn` sehingga lebih ringan saat di-deploy di FastAPI.
- Meskipun **Aturan Sederhana (Baseline)** memiliki F1-Score lebih tinggi (0,8000) pada data uji sintetis yang berukuran kecil, aturan statis hanya menghasilkan label biner kaku dan tidak mampu memberikan skor probabilitas maupun menangani obat baru tanpa riwayat penjualan.
- **Gemini API** tidak digunakan sebagai pengganti model klasifikasi risiko, melainkan khusus untuk ekstraksi terstruktur (OCR) foto faktur pembelian.

## 4. Keterbatasan (*Limitations*)
- Dataset bersifat sintetis yang disusun dari statistik agregat pembelian UMKM, sehingga pola penjualan aktual di lapangan bisa berbeda.
- Jumlah batch yang sudah mencapai tanggal batas retur dalam rentang simulasi 1 tahun relatif terbatas (233 batch; 56 batch pada periode uji Agustus–Oktober 2026), karena mayoritas obat memiliki umur simpan lebih dari 12 bulan.
- Fitur `rata_rata_penjualan_harian` dihitung dari agregat transaksi historis; ketika ada obat baru tanpa riwayat transaksi, prediksi sangat bergantung pada umur simpan, harga, dan kebijakan retur distributor.