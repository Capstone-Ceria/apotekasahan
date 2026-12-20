"""Menulis laporan evaluasi model (EVALUASI_MODEL.md) dari pipeline bersama.

Skrip ini memakai fungsi yang sama dengan `train_model.py` (`features.py` +
`train_model.jalankan_perbandingan`), sehingga tabel metrik, fitur, label, dan
pembagian data di laporan selalu identik dengan model yang tersimpan.
"""

from pathlib import Path

from features import ALL_FEATURES, CAT_FEATURES, NUM_FEATURES, SIM_END, TRAIN_END, TEST_START
from train_model import BASELINE_NAME, HAS_XGBOOST, jalankan_perbandingan

BASE_DIR = Path(__file__).resolve().parent


def buat_laporan(hasil: dict) -> str:
    tabel = hasil["hasil"]
    terbaik = hasil["terbaik"]
    baris_terbaik = tabel[tabel["Model"] == terbaik].iloc[0]
    rf = tabel[tabel["Model"] == "Random Forest"]
    rf_text = ""
    if not rf.empty:
        r = rf.iloc[0]
        rf_text = (
            f"- Random Forest mencapai ROC-AUC {r['ROC-AUC']}, F1 {r['F1-Score']}, "
            f"precision {r['Precision']}, recall {r['Recall']}."
        )

    kandidat = ", ".join(
        nama for nama in tabel["Model"].tolist() if nama != BASELINE_NAME
    )
    jumlah_kandidat = len(
        [nama for nama in tabel["Model"].tolist() if nama != BASELINE_NAME]
    )

    lines = [
        "# Evaluasi Model Klasifikasi Risiko Kedaluwarsa Batch",
        "",
        "## 1. Ringkasan Metodologi & Alur Kerja",
        "- **Pendekatan:** Klasifikasi biner supervised machine learning yang dilatih mandiri "
        "dengan `scikit-learn` (tanpa AutoML dan tanpa model pre-trained).",
        "- **Sumber data:** Dataset sintetis bersih `data-apotek-bersih.xlsx` milik tim Data Science "
        "(sheet `04_obat`, `05_distributor`, `06_batch`, `07_transaksi_keluar`, `08_retur`), "
        "periode simulasi sampai 2026-10-31.",
        "- **Target label (`is_risk`):** `1` bila pada `cutoff_date` masih ada sisa stok "
        "(`sisa_saat_cutoff > 0`) atau batch pernah tercatat diretur di sheet `08_retur`. "
        "`cutoff_date` = `batas_retur` untuk batch yang boleh diretur, selain itu tanggal kedaluwarsa (`exp`).",
        "- **Filter right-censoring:** Hanya batch dengan `cutoff_date <= 2026-10-31` yang "
        "dievaluasi, sehingga batch yang belum melewati batas retur tidak otomatis berlabel 0.",
        "- **Pembagian data berbasis waktu (Time-Based Split):**",
        f"  - **Data latih (cutoff <= {TRAIN_END.date()}):** {len(hasil['latih'])} batch "
        f"({int(hasil['latih']['is_risk'].sum())} berisiko).",
        f"  - **Data uji ({TEST_START.date()} s.d. {SIM_END.date()}):** {len(hasil['uji'])} batch "
        f"({int(hasil['uji']['is_risk'].sum())} berisiko).",
        "",
        "## 2. Perbaikan Data Leakage & Ketidaksinkronan Skrip",
        "- **Satu sumber pipeline:** preprocessing, fitur turunan, label, dan split berada di "
        "`features.py`; `train_model.py` dan `evaluasi_model.py` sama-sama memakainya. "
        "Pipeline produksi memakai 13 fitur yang sama persis dengan `main.py::_bangun_baris`.",
        "- **Temporal leakage pada `rata_rata_penjualan_harian`:** dihitung per batch hanya dari "
        "transaksi penjualan normal (`jenis` in `umum`, `resep`) dengan `tanggal < tgl_masuk` batch "
        "tersebut. Jendela observasi = tanggal penjualan normal pertama obat sampai H-1 tanggal masuk. "
        "Obat/batch tanpa riwayat penjualan sebelum masuk mendapat nilai `0.0` (setara obat baru). "
        "Penjualan setelah batch masuk tidak pernah ikut dihitung.",
        "- **Target leakage:** transaksi `retur` dan `kedaluwarsa` dikeluarkan dari perhitungan "
        "penjualan harian maupun `keluar_sebelum_cutoff`. Hanya penjualan normal yang dianggap keluar.",
        "- **Bias right-censoring & split acak:** split acak `train_test_split(..., stratify=y)` diganti "
        "split waktu yang sama untuk seluruh kandidat model.",
        f"- **Kandidat model yang dibandingkan ({jumlah_kandidat} model + baseline):** {kandidat}. "
        "Jika `xgboost` tidak terpasang, HistGradientBoosting scikit-learn tetap menjadi pembanding "
        "gradient boosting murni scikit-learn.",
        "- **Class imbalance:** Logistic Regression dan Random Forest memakai `class_weight='balanced'`; "
        "XGBoost memakai `scale_pos_weight = negatif / positif`; HistGradientBoosting memakai "
        "`class_weight='balanced'`. Distribusi label pada data latih dan uji dicantumkan di atas.",
        "",
        "## 3. Perbandingan Metrik Evaluasi pada Data Uji (Main Quest Poin 3)",
        "",
        "| Model | F1-Score | Precision | Recall | Accuracy | ROC-AUC | Confusion Matrix (TN / FP / FN / TP) |",
        "| :--- | :---: | :---: | :---: | :---: | :---: | :---: |",
    ]

    for _, r in tabel.iterrows():
        cm_str = f"TN={r['TN']}, FP={r['FP']}, FN={r['FN']}, TP={r['TP']}"
        lines.append(
            f"| {r['Model']} | {r['F1-Score']} | {r['Precision']} | {r['Recall']} | "
            f"{r['Accuracy']} | {r['ROC-AUC']} | {cm_str} |"
        )

    lines.extend(
        [
            "",
            "## 4. Alasan Pemilihan Model",
            f"- **Model terpilih untuk produksi (`model_risk.joblib`): {terbaik}** dengan "
            f"ROC-AUC {baris_terbaik['ROC-AUC']}, F1 {baris_terbaik['F1-Score']}, "
            f"precision {baris_terbaik['Precision']}, recall {baris_terbaik['Recall']} "
            f"(pemilihan memprioritaskan ROC-AUC, lalu F1, lalu recall pada data uji).",
            rf_text,
            "- Random Forest tetap ringan di VPS karena hanya membutuhkan `scikit-learn` + `joblib` "
            "dan tidak menambah dependensi gradient boosting saat inference.",
            "- **Aturan Sederhana (Baseline)** hanya menghasilkan label biner kaku tanpa skor "
            "probabilitas. Baseline juga sangat sensitif saat `rata_rata_penjualan_harian` = 0 "
            "(obat tanpa riwayat penjualan), sehingga bukan pengganti model probabilistik.",
            "- **Gemini API** tidak dipakai sebagai model klasifikasi risiko; Gemini hanya untuk "
            "ekstraksi terstruktur (OCR) foto/PDF faktur pembelian di endpoint `/ocr-faktur`.",
            "",
            "## 5. Kontrak Fitur (13 Fitur, Sinkron dengan FastAPI)",
            f"- **Numerik (11):** {', '.join(f'`{f}`' for f in NUM_FEATURES)}",
            f"- **Kategorikal (2):** {', '.join(f'`{f}`' for f in CAT_FEATURES)}",
            "- Fitur turunan (`nilai_masuk`, `estimasi_hari_habis`, `rasio_habis_vs_exp`, "
            "`umur_efektif_retur_hari`) dihitung otomatis di kedua sisi dengan rumus yang sama.",
            "- Kolom hasil akhir (`qty_keluar_total`, `sisa_akhir`, `status_akhir`, `kelas_perputaran`) "
            "tidak pernah dipakai sebagai fitur.",
            "",
            "## 6. Keterbatasan (Limitations)",
            "- Dataset bersifat sintetis dari statistik agregat pembelian UMKM; pola penjualan aktual "
            "di lapangan dapat berbeda.",
            "- Jumlah batch yang sudah mencapai cutoff dalam rentang simulasi relatif terbatas, dan "
            "banyak batch masuk sebelum periode transaksi (2025-11-01) sehingga "
            "`rata_rata_penjualan_harian` bernilai 0 sesuai aturan anti-leakage.",
            "- Untuk obat tanpa riwayat penjualan sebelum batch masuk, prediksi lebih bergantung pada "
            "umur simpan, harga, kebijakan retur distributor, dan kategori/satuan.",
            "- Endpoint prediksi memakai threshold tetap: `< 0.40` AMAN, `0.40-0.69` WASPADA, "
            "`>= 0.70` KRITIS. Threshold belum dikalibrasi ulang pada data lapangan nyata.",
            "",
        ]
    )
    return "\n".join(lines)


def main():
    hasil = jalankan_perbandingan()
    tabel = hasil["hasil"]
    print("\n=== HASIL EVALUASI DATA UJI (AGUSTUS - OKTOBER 2026) ===")
    print(tabel.to_string(index=False))
    out_md = BASE_DIR / "EVALUASI_MODEL.md"
    out_md.write_text(buat_laporan(hasil), encoding="utf-8")
    print(f"\nBerhasil membuat file laporan: {out_md}")


if __name__ == "__main__":
    main()
