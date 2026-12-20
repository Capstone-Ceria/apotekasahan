"""Tes logika evaluasi OCR (tanpa memanggil Gemini)."""

import unittest

from evaluasi_ocr import (
    cocokkan_item,
    evaluasi_satu,
    normalisasi_angka,
    normalisasi_tanggal,
    normalisasi_teks,
    ringkas_hasil,
)

GT = {
    "nama_supplier": "PT KIMIA FARMA TRADING (PBF)",
    "no_faktur": "INV-2026-00981",
    "tanggal_faktur": "2026-12-06",
    "total_faktur": 310000,
    "items": [
        {
            "nama_obat": "Paracetamol 500mg",
            "no_batch": "B2409A",
            "tanggal_expired": "2027-12-01",
            "qty_masuk": 10,
            "harga_satuan": 25000,
        },
        {
            "nama_obat": "Amoxicillin 500mg",
            "no_batch": "AMX881",
            "tanggal_expired": "2027-08-01",
            "qty_masuk": 5,
            "harga_satuan": 12000,
        },
    ],
}


class Normalisasi(unittest.TestCase):
    def test_normalisasi_teks_angka_tanggal(self):
        self.assertEqual(normalisasi_teks("  PT. Kimia-Farma  "), "pt kimia farma")
        self.assertEqual(normalisasi_angka("Rp 310.000,50"), 310000.5)
        self.assertEqual(normalisasi_angka("310000"), 310000.0)
        self.assertIsNone(normalisasi_angka("abc"))
        self.assertEqual(normalisasi_tanggal("6/12/2026"), "2026-12-06")
        self.assertEqual(normalisasi_tanggal("2026-12-6"), "2026-12-06")
        self.assertEqual(normalisasi_tanggal(""), "")


class PencocokanItem(unittest.TestCase):
    def test_semua_item_cocok(self):
        pred = {"items": [dict(it) for it in GT["items"]]}
        pasangan, gt_kurang, pred_lebih = cocokkan_item(pred["items"], GT["items"])
        self.assertEqual(len(pasangan), 2)
        self.assertEqual(gt_kurang, [])
        self.assertEqual(pred_lebih, [])

    def test_item_terlewat_dan_berlebih(self):
        pred_items = [dict(GT["items"][0]), {"nama_obat": "Obat Lain", "no_batch": "X1"}]
        pasangan, gt_kurang, pred_lebih = cocokkan_item(pred_items, GT["items"])
        self.assertEqual(len(pasangan), 1)
        self.assertEqual(gt_kurang, [1])
        self.assertEqual(pred_lebih, [1])


class Evaluasi(unittest.TestCase):
    def test_prediksi_sempurna_skor_100(self):
        hasil = evaluasi_satu(dict(GT), GT)
        self.assertTrue(all(hasil["header_detail"].values()))
        self.assertEqual(hasil["item_tp"], 2)
        self.assertEqual(hasil["item_fp"], 0)
        self.assertEqual(hasil["item_fn"], 0)
        self.assertAlmostEqual(hasil["item_f1"], 1.0)
        for field in hasil["field_detail"].values():
            self.assertEqual(field["benar"], field["total"])

    def test_field_salah_dan_item_hilang_terhitung(self):
        pred = {
            "nama_supplier": "PT KIMIA FARMA TRADING (PBF)",
            "no_faktur": "INV-2026-00981",
            "tanggal_faktur": "2026-12-06",
            "total_faktur": 300000,
            "items": [dict(GT["items"][0], qty_masuk=99)],
        }
        hasil = evaluasi_satu(pred, GT)
        self.assertFalse(hasil["header_detail"]["total_faktur"])
        self.assertEqual(hasil["item_tp"], 1)
        self.assertEqual(hasil["item_fn"], 1)
        self.assertEqual(hasil["field_detail"]["qty_masuk"]["benar"], 0)
        self.assertEqual(hasil["field_detail"]["qty_masuk"]["total"], 1)
        self.assertEqual(hasil["field_detail"]["harga_satuan"]["benar"], 1)

    def test_ringkasan_menggabungkan_beberapa_gambar(self):
        per_gambar = {
            "a.png": evaluasi_satu(dict(GT), GT),
            "b.png": evaluasi_satu({"items": []}, GT),
        }
        ringkasan = ringkas_hasil(per_gambar)
        self.assertEqual(ringkasan["jumlah_gambar"], 2)
        self.assertEqual(ringkasan["header_total"], 8)
        self.assertEqual(ringkasan["header_benar"], 4)
        self.assertEqual(ringkasan["item_tp"], 2)
        self.assertEqual(ringkasan["item_fn"], 2)


if __name__ == "__main__":
    unittest.main(verbosity=2)
