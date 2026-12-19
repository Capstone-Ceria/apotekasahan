# Evaluasi Model Klasifikasi Risiko Kedaluwarsa Batch

## 1. Ringkasan Metodologi & Alur Kerja
- **Pendekatan:** Klasifikasi biner supervised machine learning yang dilatih mandiri dengan `scikit-learn` (tanpa AutoML dan tanpa model pre-trained).
- **Sumber data:** Dataset sintetis bersih `data-apotek-bersih.xlsx` milik tim Data Science (sheet `04_obat`, `05_distributor`, `06_batch`, `07_transaksi_keluar`, `08_retur`), periode simulasi sampai 2026-10-31.
- **Target label (`is_risk`):** `1` bila pada `cutoff_date` masih ada sisa stok (`sisa_saat_cutoff > 0`) atau batch pernah tercatat diretur di sheet `08_retur`. `cutoff_date` = `batas_retur` untuk batch yang boleh diretur, selain itu tanggal kedaluwarsa (`exp`).
- **Filter right-censoring:** Hanya batch dengan `cutoff_date <= 2026-10-31` yang dievaluasi, sehingga batch yang belum melewati batas retur tidak otomatis berlabel 0.
- **Pembagian data berbasis waktu (Time-Based Split):**
  - **Data latih (cutoff <= 2026-07-31):** 177 batch (104 berisiko).
  - **Data uji (2026-08-01 s.d. 2026-10-31):** 56 batch (17 berisiko).

## 2. Perbaikan Data Leakage & Ketidaksinkronan Skrip
- **Satu sumber pipeline:** preprocessing, fitur turunan, label, dan split berada di `features.py`; `train_model.py` dan `evaluasi_model.py` sama-sama memakainya. Pipeline produksi memakai 13 fitur yang sama persis dengan `main.py::_bangun_baris`.
- **Temporal leakage pada `rata_rata_penjualan_harian`:** dihitung per batch hanya dari transaksi penjualan normal (`jenis` in `umum`, `resep`) dengan `tanggal < tgl_masuk` batch tersebut. Jendela observasi = tanggal penjualan normal pertama obat sampai H-1 tanggal masuk. Obat/batch tanpa riwayat penjualan sebelum masuk mendapat nilai `0.0` (setara obat baru). Penjualan setelah batch masuk tidak pernah ikut dihitung.
- **Target leakage:** transaksi `retur` dan `kedaluwarsa` dikeluarkan dari perhitungan penjualan harian maupun `keluar_sebelum_cutoff`. Hanya penjualan normal yang dianggap keluar.
- **Bias right-censoring & split acak:** split acak `train_test_split(..., stratify=y)` diganti split waktu yang sama untuk seluruh kandidat model.
- **Kandidat model yang dibandingkan (4 model + baseline):** Random Forest, Logistic Regression, XGBoost, HistGradientBoosting (scikit-learn). Jika `xgboost` tidak terpasang, HistGradientBoosting scikit-learn tetap menjadi pembanding gradient boosting murni scikit-learn.
- **Class imbalance:** Logistic Regression dan Random Forest memakai `class_weight='balanced'`; XGBoost memakai `scale_pos_weight = negatif / positif`; HistGradientBoosting memakai `class_weight='balanced'`. Distribusi label pada data latih dan uji dicantumkan di atas.

## 3. Perbandingan Metrik Evaluasi pada Data Uji (Main Quest Poin 3)

| Model | F1-Score | Precision | Recall | Accuracy | ROC-AUC | Confusion Matrix (TN / FP / FN / TP) |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| Aturan Sederhana (Baseline) | 0.4375 | 0.2979 | 0.8235 | 0.3571 | - | TN=6, FP=33, FN=3, TP=14 |
| Random Forest | 0.5714 | 0.5556 | 0.5882 | 0.7321 | 0.8205 | TN=31, FP=8, FN=7, TP=10 |
| Logistic Regression | 0.5517 | 0.6667 | 0.4706 | 0.7679 | 0.7496 | TN=35, FP=4, FN=9, TP=8 |
| XGBoost | 0.5789 | 0.5238 | 0.6471 | 0.7143 | 0.7315 | TN=29, FP=10, FN=6, TP=11 |
| HistGradientBoosting (scikit-learn) | 0.5143 | 0.5 | 0.5294 | 0.6964 | 0.7255 | TN=30, FP=9, FN=8, TP=9 |

## 4. Alasan Pemilihan Model
- **Model terpilih untuk produksi (`model_risk.joblib`): Random Forest** dengan ROC-AUC 0.8205, F1 0.5714, precision 0.5556, recall 0.5882 (pemilihan memprioritaskan ROC-AUC, lalu F1, lalu recall pada data uji).
- Random Forest mencapai ROC-AUC 0.8205, F1 0.5714, precision 0.5556, recall 0.5882.
- Random Forest tetap ringan di VPS karena hanya membutuhkan `scikit-learn` + `joblib` dan tidak menambah dependensi gradient boosting saat inference.
- **Aturan Sederhana (Baseline)** hanya menghasilkan label biner kaku tanpa skor probabilitas. Baseline juga sangat sensitif saat `rata_rata_penjualan_harian` = 0 (obat tanpa riwayat penjualan), sehingga bukan pengganti model probabilistik.
- **Gemini API** tidak dipakai sebagai model klasifikasi risiko; Gemini hanya untuk ekstraksi terstruktur (OCR) foto/PDF faktur pembelian di endpoint `/ocr-faktur`.

## 5. Kontrak Fitur (13 Fitur, Sinkron dengan FastAPI)
- **Numerik (11):** `qty_masuk`, `harga`, `nilai_masuk`, `umur_exp_hari_saat_masuk`, `aturan_retur_bulan`, `umur_efektif_retur_hari`, `rata_rata_penjualan_harian`, `estimasi_hari_habis`, `rasio_habis_vs_exp`, `boleh_retur`, `perlu_resep`
- **Kategorikal (2):** `kategori`, `satuan`
- Fitur turunan (`nilai_masuk`, `estimasi_hari_habis`, `rasio_habis_vs_exp`, `umur_efektif_retur_hari`) dihitung otomatis di kedua sisi dengan rumus yang sama.
- Kolom hasil akhir (`qty_keluar_total`, `sisa_akhir`, `status_akhir`, `kelas_perputaran`) tidak pernah dipakai sebagai fitur.

## 6. Keterbatasan (Limitations)
- Dataset bersifat sintetis dari statistik agregat pembelian UMKM; pola penjualan aktual di lapangan dapat berbeda.
- Jumlah batch yang sudah mencapai cutoff dalam rentang simulasi relatif terbatas, dan banyak batch masuk sebelum periode transaksi (2025-11-01) sehingga `rata_rata_penjualan_harian` bernilai 0 sesuai aturan anti-leakage.
- Untuk obat tanpa riwayat penjualan sebelum batch masuk, prediksi lebih bergantung pada umur simpan, harga, kebijakan retur distributor, dan kategori/satuan.
- Endpoint prediksi memakai threshold tetap: `< 0.40` AMAN, `0.40-0.69` WASPADA, `>= 0.70` KRITIS. Threshold belum dikalibrasi ulang pada data lapangan nyata.
