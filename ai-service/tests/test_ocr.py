"""Tes otomatis OCR tanpa memanggil Gemini sungguhan (tanpa biaya kuota).

Jalankan dari folder ai-service:
    .venv/Scripts/python.exe -m unittest discover -s tests -v
"""

import json
import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient

import main
import ocr_service
from ocr_service import (
    KonfigurasiOCRException,
    KuotaOCRException,
    LayananOCRException,
    TimeoutOCRException,
)

CONTOH_HASIL = {
    "nama_supplier": "PT KIMIA FARMA TRADING (PBF)",
    "no_faktur": "INV-2026-00981",
    "tanggal_faktur": "2026-12-06",
    "tanggal_jatuh_tempo": None,
    "total_faktur": 310000.0,
    "items": [
        {
            "nama_obat": "Paracetamol 500mg",
            "no_batch": "B2409A",
            "tanggal_expired": "2027-12-01",
            "qty_masuk": 10,
            "satuan": "Box",
            "harga_satuan": 25000.0,
            "diskon_persen": 0.0,
            "subtotal": 250000.0,
        }
    ],
}


class FakeResponse:
    def __init__(self, text):
        self.text = text


class FakeModels:
    def __init__(self, response=None, exc=None):
        self.response = response
        self.exc = exc
        self.panggilan = []

    def generate_content(self, **kwargs):
        self.panggilan.append(kwargs)
        if self.exc:
            raise self.exc
        return self.response


class FakeClient:
    def __init__(self, models):
        self.models = models


class UnitOcrService(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(main.app)

    def test_gemini_configured_false_saat_key_kosong(self):
        with patch.dict("os.environ", {"GEMINI_API_KEY": ""}):
            self.assertFalse(ocr_service.gemini_configured())

    def test_extract_sukses_dan_mengirim_mime_sesuai(self):
        fake_models = FakeModels(response=FakeResponse(json.dumps(CONTOH_HASIL)))
        with patch.object(ocr_service, "_buat_client", return_value=FakeClient(fake_models)):
            hasil = ocr_service.extract_faktur_from_image(b"gambar", mime_type="image/png")
        self.assertEqual(hasil["no_faktur"], "INV-2026-00981")
        self.assertEqual(hasil["items"][0]["no_batch"], "B2409A")
        kwargs = fake_models.panggilan[0]
        self.assertEqual(kwargs["contents"][0].inline_data.mime_type, "image/png")

    def test_extract_tanpa_key_dan_input_tidak_valid(self):
        with patch.dict("os.environ", {"GEMINI_API_KEY": ""}, clear=False):
            with self.assertRaises(KonfigurasiOCRException):
                ocr_service.extract_faktur_from_image(b"gambar")
        with self.assertRaises(LayananOCRException):
            ocr_service.extract_faktur_from_image(b"")
        with self.assertRaises(LayananOCRException):
            ocr_service.extract_faktur_from_image(b"gambar", mime_type="text/plain")

    def test_prompt_dipilih_sesuai_mode(self):
        for mode, harus_ada, tidak_ada in [
            ("faktur", "faktur pembelian", "SISA STOK TERAKHIR"),
            ("kartu_stok", "SISA STOK TERAKHIR", "foto kartu stok atau catatan persediaan"),
        ]:
            with self.subTest(mode=mode):
                fake_models = FakeModels(response=FakeResponse(json.dumps(CONTOH_HASIL)))
                with patch.object(ocr_service, "_buat_client", return_value=FakeClient(fake_models)):
                    ocr_service.extract_faktur_from_image(b"gambar", mime_type="image/png", mode=mode)
                prompt = fake_models.panggilan[0]["contents"][1]
                self.assertIn(harus_ada, prompt)
                self.assertNotIn(tidak_ada, prompt)
                self.assertIn("JANGAN menebak", prompt)

    def test_model_sibuk_pindah_ke_model_cadangan(self):
        class ModelsBergantian:
            def __init__(self):
                self.model_dipanggil = []

            def generate_content(self, **kwargs):
                self.model_dipanggil.append(kwargs["model"])
                if len(self.model_dipanggil) == 1:
                    raise Exception("503 UNAVAILABLE. This model is currently experiencing high demand.")
                return FakeResponse(json.dumps(CONTOH_HASIL))

        fake = ModelsBergantian()
        env = {"GEMINI_MODEL": "model-utama, model-cadangan", "GEMINI_THINKING_LEVEL": "LOW"}
        with patch.dict("os.environ", env):
            with patch.object(ocr_service, "_buat_client", return_value=FakeClient(fake)):
                hasil = ocr_service.extract_faktur_from_image(b"gambar", mime_type="image/png")
        self.assertEqual(fake.model_dipanggil, ["model-utama", "model-cadangan"])
        self.assertEqual(hasil["no_faktur"], "INV-2026-00981")

    def test_model_timeout_pindah_ke_model_cadangan(self):
        class ModelsLambat:
            def __init__(self):
                self.model_dipanggil = []

            def generate_content(self, **kwargs):
                self.model_dipanggil.append(kwargs["model"])
                if len(self.model_dipanggil) == 1:
                    raise TimeoutError("The read operation timed out")
                return FakeResponse(json.dumps(CONTOH_HASIL))

        fake = ModelsLambat()
        with patch.dict("os.environ", {"GEMINI_MODEL": "model-utama,model-cadangan"}):
            with patch.object(ocr_service, "_buat_client", return_value=FakeClient(fake)):
                hasil = ocr_service.extract_faktur_from_image(b"gambar", mime_type="image/png")
        self.assertEqual(fake.model_dipanggil, ["model-utama", "model-cadangan"])
        self.assertEqual(hasil["no_faktur"], "INV-2026-00981")

    def test_semua_model_timeout_menjadi_timeout_exception(self):
        # Pesan asli httpx/ssl berbunyi "timed out" (bukan "timeout") dan dulu lolos sebagai error umum
        lambat = FakeModels(exc=Exception("The read operation timed out"))
        with patch.dict("os.environ", {"GEMINI_MODEL": "a,b"}):
            with patch.object(ocr_service, "_buat_client", return_value=FakeClient(lambat)):
                with self.assertRaises(TimeoutOCRException):
                    ocr_service.extract_faktur_from_image(b"gambar")
        self.assertEqual(len(lambat.panggilan), 2)

    def test_timeout_per_model_dibatasi_sisa_anggaran_total(self):
        fake_models = FakeModels(response=FakeResponse(json.dumps(CONTOH_HASIL)))
        env = {"GEMINI_TIMEOUT_MS": "22000", "GEMINI_TOTAL_TIMEOUT_MS": "50000"}
        with patch.dict("os.environ", env):
            with patch.object(ocr_service, "_buat_client", return_value=FakeClient(fake_models)):
                ocr_service.extract_faktur_from_image(b"gambar")
        self.assertEqual(fake_models.panggilan[0]["config"].http_options.timeout, 22000)

    def test_thinking_level_dikirim_dan_bisa_dimatikan(self):
        for level, harapan in [("LOW", "LOW"), ("DEFAULT", None)]:
            with self.subTest(level=level):
                fake_models = FakeModels(response=FakeResponse(json.dumps(CONTOH_HASIL)))
                with patch.dict("os.environ", {"GEMINI_THINKING_LEVEL": level}):
                    with patch.object(ocr_service, "_buat_client", return_value=FakeClient(fake_models)):
                        ocr_service.extract_faktur_from_image(b"gambar")
                tc = fake_models.panggilan[0]["config"].thinking_config
                self.assertEqual(tc.thinking_level.value if tc else None, harapan)

    def test_semua_model_sibuk_pesan_ramah_dan_tidak_mengulang_error_permanen(self):
        sibuk = FakeModels(exc=Exception("503 UNAVAILABLE high demand"))
        with patch.dict("os.environ", {"GEMINI_MODEL": "a,b,c"}):
            with patch.object(ocr_service, "_buat_client", return_value=FakeClient(sibuk)):
                with self.assertRaises(LayananOCRException) as ctx:
                    ocr_service.extract_faktur_from_image(b"gambar")
        self.assertEqual(len(sibuk.panggilan), 3)
        self.assertIn("sibuk", str(ctx.exception))

        key_salah = FakeModels(exc=Exception("API_KEY_INVALID: API key not valid"))
        with patch.dict("os.environ", {"GEMINI_MODEL": "a,b,c"}):
            with patch.object(ocr_service, "_buat_client", return_value=FakeClient(key_salah)):
                with self.assertRaises(KonfigurasiOCRException):
                    ocr_service.extract_faktur_from_image(b"gambar")
        self.assertEqual(len(key_salah.panggilan), 1)

    def test_mode_tidak_dikenal_ditolak(self):
        with self.assertRaises(LayananOCRException):
            ocr_service.extract_faktur_from_image(b"gambar", mode="resep")

    def test_pemetaan_error_gemini(self):
        kasus = [
            (Exception("Error 429 RESOURCE_EXHAUSTED quota"), KuotaOCRException),
            (Exception("API_KEY_INVALID: API key not valid"), KonfigurasiOCRException),
            (Exception("Deadline timeout exceeded"), TimeoutOCRException),
            (Exception("500 internal error"), LayananOCRException),
        ]
        for exc, tipe in kasus:
            fake = FakeModels(exc=exc)
            with patch.object(ocr_service, "_buat_client", return_value=FakeClient(fake)):
                with self.assertRaises(tipe) as ctx:
                    ocr_service.extract_faktur_from_image(b"gambar")
                pesan = str(ctx.exception).lower()
                self.assertTrue(len(pesan) > 10)
                self.assertNotIn("traceback", pesan)

    def test_respons_json_rusak_menjadi_layanan_error(self):
        fake = FakeModels(response=FakeResponse("bukan json"))
        with patch.object(ocr_service, "_buat_client", return_value=FakeClient(fake)):
            with self.assertRaises(LayananOCRException):
                ocr_service.extract_faktur_from_image(b"gambar")


class EndpointOcrFaktur(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(main.app)
        self.patch_secret = patch.object(main, "INTERNAL_SECRET", "")
        self.patch_secret.start()

    def tearDown(self):
        self.patch_secret.stop()

    def test_health_melaporkan_status_ocr(self):
        r = self.client.get("/")
        self.assertEqual(r.status_code, 200)
        self.assertIn("ocr_configured", r.json())

    def test_ocr_sukses_mengembalikan_kontrak_konsisten(self):
        with patch.object(main, "extract_faktur_from_image", return_value=CONTOH_HASIL):
            r = self.client.post(
                "/ocr-faktur",
                files={"file": ("faktur.png", b"isi-gambar", "image/png")},
            )
        self.assertEqual(r.status_code, 200)
        body = r.json()
        self.assertEqual(body["status"], "success")
        self.assertEqual(body["filename"], "faktur.png")
        self.assertEqual(body["data"]["items"][0]["nama_obat"], "Paracetamol 500mg")

    def test_content_type_kosong_ditebak_dari_ekstensi(self):
        tertangkap = {}

        def fake_extract(data, mime_type="image/jpeg", mode="faktur"):
            tertangkap["mime"] = mime_type
            tertangkap["mode"] = mode
            return CONTOH_HASIL

        with patch.object(main, "extract_faktur_from_image", side_effect=fake_extract):
            r = self.client.post(
                "/ocr-faktur",
                files={"file": ("foto.jpg", b"isi", "application/octet-stream")},
            )
        self.assertEqual(r.status_code, 200)
        self.assertEqual(tertangkap["mime"], "image/jpeg")
        self.assertEqual(tertangkap["mode"], "faktur")

    def test_mode_kartu_stok_diteruskan_dan_mode_asing_ditolak(self):
        tertangkap = {}

        def fake_extract(data, mime_type="image/jpeg", mode="faktur"):
            tertangkap["mode"] = mode
            return CONTOH_HASIL

        with patch.object(main, "extract_faktur_from_image", side_effect=fake_extract):
            r = self.client.post(
                "/ocr-faktur",
                files={"file": ("kartu.jpg", b"isi", "image/jpeg")},
                data={"mode": "kartu_stok"},
            )
        self.assertEqual(r.status_code, 200)
        self.assertEqual(tertangkap["mode"], "kartu_stok")
        self.assertEqual(r.json()["mode"], "kartu_stok")

        r = self.client.post(
            "/ocr-faktur",
            files={"file": ("kartu.jpg", b"isi", "image/jpeg")},
            data={"mode": "resep"},
        )
        self.assertEqual(r.status_code, 400)

    def test_mime_tidak_didukung_dan_file_kosong(self):
        r = self.client.post("/ocr-faktur", files={"file": ("a.txt", b"halo", "text/plain")})
        self.assertEqual(r.status_code, 400)
        r = self.client.post("/ocr-faktur", files={"file": ("a.png", b"", "image/png")})
        self.assertEqual(r.status_code, 400)

    def test_secret_salah_ditolak(self):
        with patch.object(main, "INTERNAL_SECRET", "rahasia-benar"):
            r = self.client.post(
                "/ocr-faktur",
                files={"file": ("a.png", b"isi", "image/png")},
                headers={"X-Internal-Secret": "salah"},
            )
        self.assertEqual(r.status_code, 401)

    def test_ukuran_berlebih_ditolak(self):
        with patch.object(main, "MAX_OCR_BYTES", 4):
            r = self.client.post(
                "/ocr-faktur",
                files={"file": ("a.png", b"lebih-dari-empat", "image/png")},
            )
        self.assertEqual(r.status_code, 413)

    def test_exception_ocr_dipetakan_ke_http_status(self):
        kasus = [
            (KonfigurasiOCRException("GEMINI_API_KEY belum diatur"), 503),
            (KuotaOCRException("Kuota Gemini habis"), 429),
            (TimeoutOCRException("Gemini timeout"), 504),
            (LayananOCRException("Gemini gagal"), 502),
        ]
        for exc, kode in kasus:
            with self.subTest(kode=kode):
                with patch.object(main, "extract_faktur_from_image", side_effect=exc):
                    r = self.client.post(
                        "/ocr-faktur",
                        files={"file": ("a.png", b"isi", "image/png")},
                    )
                self.assertEqual(r.status_code, kode)
                self.assertIn("detail", r.json())


if __name__ == "__main__":
    unittest.main(verbosity=2)
