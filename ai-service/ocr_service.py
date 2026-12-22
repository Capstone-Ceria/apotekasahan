import os
import time
from typing import List, Optional

from dotenv import load_dotenv
from google import genai
from google.genai import types
from pydantic import BaseModel, Field

load_dotenv()

# Model dicoba berurutan: bila satu model sibuk (503), kena kuota (429), atau tidak tersedia
# untuk key ini (404), OCR otomatis pindah ke model berikutnya. GEMINI_MODEL boleh berisi
# satu nama atau daftar dipisah koma.
DEFAULT_GEMINI_MODEL = "gemini-3.5-flash,gemini-3.5-flash-lite,gemini-3.1-flash-lite"
# Batas per model sengaja pendek: bila model depan lambat, model cadangan masih kebagian waktu.
DEFAULT_TIMEOUT_MS = 22_000
# Total waktu semua percobaan; harus di bawah OCR_TIMEOUT_MS backend (default 60 detik).
DEFAULT_TOTAL_TIMEOUT_MS = 50_000
# Sisa waktu minimum agar model berikutnya masih layak dicoba.
MIN_SISA_MS = 5_000
# OCR hanya menyalin teks, jadi "thinking" model diturunkan agar jauh lebih cepat.
# Isi GEMINI_THINKING_LEVEL=DEFAULT untuk memakai bawaan model.
DEFAULT_THINKING_LEVEL = "LOW"


class OCRException(Exception):
    """Kesalahan OCR yang pesannya aman ditampilkan ke pengguna."""


class KonfigurasiOCRException(OCRException):
    """GEMINI_API_KEY belum diisi atau ditolak oleh Google."""


class KuotaOCRException(OCRException):
    """Kuota / rate limit Gemini habis (HTTP 429)."""


class TimeoutOCRException(OCRException):
    """Permintaan ke Gemini melebihi batas waktu."""


class LayananOCRException(OCRException):
    """Kegagalan lain dari layanan Gemini atau respons tidak valid."""


class ItemFaktur(BaseModel):
    nama_obat: str = Field(description="Nama obat lengkap beserta dosis jika ada")
    no_batch: Optional[str] = Field(None, description="Nomor batch produksi")
    tanggal_expired: Optional[str] = Field(None, description="Format YYYY-MM-DD")
    qty_masuk: Optional[int] = Field(None, description="Jumlah kuantitas barang masuk")
    satuan: Optional[str] = Field(None, description="Satuan seperti box, strip, botol, pcs")
    harga_satuan: Optional[float] = Field(None, description="Harga beli per satuan (angka murni)")
    diskon_persen: Optional[float] = Field(0.0, description="Persentase diskon jika ada, default 0")
    subtotal: Optional[float] = Field(None, description="Total harga per baris item (angka murni)")


class HasilOCRFaktur(BaseModel):
    nama_supplier: Optional[str] = Field(None, description="Nama PBF atau distributor")
    no_faktur: Optional[str] = Field(None, description="Nomor faktur pembelian")
    tanggal_faktur: Optional[str] = Field(None, description="Format YYYY-MM-DD")
    tanggal_jatuh_tempo: Optional[str] = Field(None, description="Format YYYY-MM-DD jika ada")
    total_faktur: Optional[float] = Field(None, description="Grand total faktur (angka murni)")
    items: List[ItemFaktur] = Field(default_factory=list, description="Daftar seluruh item obat di tabel faktur")


def gemini_configured() -> bool:
    return bool((os.getenv("GEMINI_API_KEY") or "").strip())


def _buat_client() -> genai.Client:
    api_key = (os.getenv("GEMINI_API_KEY") or "").strip()
    if not api_key:
        raise KonfigurasiOCRException(
            "GEMINI_API_KEY belum diatur di server AI service. "
            "Isi variabel tersebut di environment VPS, lalu restart layanan."
        )
    return genai.Client(api_key=api_key)


def _daftar_model() -> List[str]:
    mentah = os.getenv("GEMINI_MODEL") or DEFAULT_GEMINI_MODEL
    daftar = [m.strip() for m in mentah.split(",") if m.strip()]
    return daftar or [m.strip() for m in DEFAULT_GEMINI_MODEL.split(",")]


def _thinking_config() -> Optional[types.ThinkingConfig]:
    level = (os.getenv("GEMINI_THINKING_LEVEL") or DEFAULT_THINKING_LEVEL).strip().upper()
    if level in ("", "DEFAULT", "NONE"):
        return None
    return types.ThinkingConfig(thinking_level=level)


def _adalah_timeout(exc: Exception) -> bool:
    """Timeout jaringan/Gemini, termasuk 'The read operation timed out' dari httpx/ssl."""
    # Cek nama kelas agar tidak bergantung pada library HTTP internal SDK (httpx/httpx2/requests)
    if isinstance(exc, TimeoutError) or any("Timeout" in k.__name__ for k in type(exc).__mro__):
        return True
    if getattr(exc, "code", None) == 504:
        return True
    pesan = str(exc or "").lower()
    return any(k in pesan for k in ("timeout", "timed out", "deadline"))


def _boleh_coba_model_lain(exc: Exception) -> bool:
    """Error sementara/khusus model: model berikutnya mungkin berhasil."""
    kode = getattr(exc, "code", None)
    pesan = str(exc or "").lower()
    if kode in (404, 429, 500, 503) or _adalah_timeout(exc):
        return True
    return any(
        k in pesan
        for k in ("503", "unavailable", "high demand", "overloaded", "429", "resource_exhausted", "404", "not_found")
    )


def _petakan_error(exc: Exception) -> OCRException:
    kode = getattr(exc, "code", None)
    pesan = str(exc or "")
    pesan_lower = pesan.lower()

    if kode == 429 or "429" in pesan or "resource_exhausted" in pesan_lower or "quota" in pesan_lower:
        return KuotaOCRException(
            "Kuota atau batas laju Gemini API sedang habis. "
            "Coba lagi beberapa menit lagi atau isi faktur secara manual."
        )
    if kode in (401, 403) or "api_key_invalid" in pesan_lower or "api key" in pesan_lower or "permission_denied" in pesan_lower:
        return KonfigurasiOCRException(
            "GEMINI_API_KEY ditolak oleh Google. Periksa kembali nilai kunci di environment server."
        )
    if kode == 503 or "unavailable" in pesan_lower or "high demand" in pesan_lower or "overloaded" in pesan_lower:
        return LayananOCRException(
            "Layanan Gemini sedang sibuk (semua model cadangan penuh). Coba unggah ulang 1-2 menit lagi atau isi manual."
        )
    if _adalah_timeout(exc):
        return TimeoutOCRException(
            "Layanan OCR tidak merespons dalam batas waktu. Coba unggah ulang foto yang lebih kecil/jelas."
        )
    ringkas = pesan.strip().replace("\n", " ")[:240]
    return LayananOCRException(f"Gemini gagal memproses faktur: {ringkas or 'kesalahan tidak diketahui'}")


MODE_FAKTUR = "faktur"
MODE_KARTU_STOK = "kartu_stok"
MODE_OCR = (MODE_FAKTUR, MODE_KARTU_STOK)

_ATURAN_TANGGAL = (
    "Ubah semua tanggal (termasuk format '12/26', 'Des 2026', '31-12-2026') menjadi format YYYY-MM-DD. "
    "Jika hanya tertera bulan dan tahun (misal '08/27'), gunakan tanggal 01 (contoh: '2027-08-01')."
)
_ATURAN_BURAM = (
    "Jika gambar buram, gelap, terpotong, atau teksnya tidak terbaca jelas secara keseluruhan, "
    "JANGAN menebak: kembalikan semua field header null dan items daftar kosong."
)

PROMPT_FAKTUR = f"""
Kamu adalah sistem OCR khusus faktur pembelian apotek (PBF) di Indonesia.
Ekstrak seluruh informasi dari gambar faktur pembelian ini secara akurat.

Aturan wajib:
1. {_ATURAN_TANGGAL}
2. Semua nominal uang (harga_satuan, subtotal, total_faktur) harus berupa angka murni tanpa simbol 'Rp', titik ribuan, atau koma desimal yang membingungkan.
3. Ekstrak SEMUA baris obat yang ada di dalam tabel faktur, jangan ada yang terlewat.
4. Jika suatu field tidak tertera atau tidak terbaca jelas di gambar, isi dengan null (jangan mengarang data).
5. Jika gambar bukan faktur pembelian (misalnya foto kartu stok atau catatan persediaan), jangan mengarang data faktur: kembalikan semua field header null dan items daftar kosong.
6. {_ATURAN_BURAM}
"""

PROMPT_KARTU_STOK = f"""
Kamu adalah sistem OCR kartu stok obat apotek di Indonesia (untuk stok opname / cek fisik).
Kartu stok berisi riwayat per tanggal dengan kolom seperti Masuk, Keluar, dan Sisa/Saldo.

Aturan wajib:
1. Buat satu item per obat/batch yang tertera pada kartu stok.
2. Isi "qty_masuk" dengan SISA STOK TERAKHIR: nilai "sisa akhir"/"saldo akhir" bila tertulis,
   atau angka kolom Sisa/Saldo pada baris PALING BAWAH yang terisi. JANGAN pakai angka kolom Masuk atau Keluar.
3. Isi nama_obat, no_batch, tanggal_expired, dan satuan bila tertera. {_ATURAN_TANGGAL}
4. harga_satuan, subtotal, total_faktur, no_faktur, dan tanggal_jatuh_tempo isi null (kartu stok tidak memuat harga faktur).
5. Jika suatu field tidak tertera atau tidak terbaca jelas, isi dengan null (jangan mengarang data).
6. {_ATURAN_BURAM}
"""


def extract_faktur_from_image(
    image_bytes: bytes, mime_type: str = "image/jpeg", mode: str = MODE_FAKTUR
) -> dict:
    if not image_bytes:
        raise LayananOCRException("Berkas faktur kosong.")
    if mime_type not in ("image/jpeg", "image/png", "image/webp", "application/pdf"):
        raise LayananOCRException(
            "Format berkas tidak didukung. Gunakan JPG, PNG, WEBP, atau PDF."
        )
    if mode not in MODE_OCR:
        raise LayananOCRException("Mode OCR tidak dikenal. Gunakan 'faktur' atau 'kartu_stok'.")

    prompt = PROMPT_KARTU_STOK if mode == MODE_KARTU_STOK else PROMPT_FAKTUR
    timeout_ms = int(os.getenv("GEMINI_TIMEOUT_MS", str(DEFAULT_TIMEOUT_MS)))
    total_ms = int(os.getenv("GEMINI_TOTAL_TIMEOUT_MS", str(DEFAULT_TOTAL_TIMEOUT_MS)))
    thinking = _thinking_config()
    isi = [types.Part.from_bytes(data=image_bytes, mime_type=mime_type), prompt]

    client = _buat_client()
    mulai = time.monotonic()
    response = None
    error_terakhir: Optional[Exception] = None
    for model_name in _daftar_model():
        sisa_ms = total_ms - int((time.monotonic() - mulai) * 1000)
        if sisa_ms < MIN_SISA_MS:
            break
        konfig = dict(
            response_mime_type="application/json",
            response_schema=HasilOCRFaktur,
            temperature=0.1,
            http_options=types.HttpOptions(timeout=min(timeout_ms, sisa_ms)),
        )
        if thinking is not None:
            konfig["thinking_config"] = thinking
        try:
            response = client.models.generate_content(
                model=model_name,
                contents=isi,
                config=types.GenerateContentConfig(**konfig),
            )
            break
        except OCRException:
            raise
        except Exception as exc:  # noqa: BLE001 - semua error upstream dipetakan ke pesan ramah pengguna
            error_terakhir = exc
            if not _boleh_coba_model_lain(exc):
                raise _petakan_error(exc) from exc

    if response is None:
        if error_terakhir is None:
            raise TimeoutOCRException(
                "Layanan OCR tidak merespons dalam batas waktu. Coba unggah ulang foto yang lebih kecil/jelas."
            )
        raise _petakan_error(error_terakhir) from error_terakhir

    teks = (getattr(response, "text", None) or "").strip()
    if not teks:
        raise LayananOCRException("Model OCR tidak mengembalikan data JSON.")

    try:
        return HasilOCRFaktur.model_validate_json(teks).model_dump()
    except Exception as exc:  # noqa: BLE001
        raise LayananOCRException(
            "Respons OCR tidak sesuai skema faktur. Coba foto ulang dengan pencahayaan lebih baik."
        ) from exc
