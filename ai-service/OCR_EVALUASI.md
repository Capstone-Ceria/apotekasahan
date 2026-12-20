# Evaluasi Akurasi OCR Faktur

Dihasilkan oleh `evaluasi_ocr.py` dari `ocr_eval/ground_truth.json`.

## Ringkasan
- Jumlah gambar uji: **1**
- Akurasi field header: **100.0%** (4/4)
- Item: TP=2, FP=0, FN=0
- Item recall: **100.0%**, precision: **100.0%**, F1: **1.000**

| Gambar | Header benar | Item P / R / F1 | Catatan |
| :--- | :---: | :---: | :--- |
| test_faktur.png | 100.0% (4/4) | 1.00 / 1.00 / 1.00 | - |

## Akurasi per Field Item

| Field | Benar | Total | Akurasi |
| :--- | :---: | :---: | :---: |
| `nama_obat` | 2 | 2 | 100.0% |
| `no_batch` | 2 | 2 | 100.0% |
| `tanggal_expired` | 2 | 2 | 100.0% |
| `qty_masuk` | 2 | 2 | 100.0% |
| `harga_satuan` | 2 | 2 | 100.0% |
