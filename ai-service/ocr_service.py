import os
from typing import List, Optional
from dotenv import load_dotenv
from google import genai
from google.genai import types
from pydantic import BaseModel, Field

load_dotenv()
GEMINI_MODEL = os.getenv("GEMINI_MODEL", "gemini-3.5-flash-lite")

client = genai.Client(api_key=os.getenv("GEMINI_API_KEY"))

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

def extract_faktur_from_image(image_bytes: bytes, mime_type: str = "image/jpeg") -> dict:
    prompt = """
    Kamu adalah sistem OCR khusus faktur pembelian apotek (PBF) di Indonesia.
    Ekstrak seluruh informasi dari gambar faktur pembelian ini secara akurat.

    Aturan wajib:
    1. Ubah semua tanggal (termasuk format '12/26', 'Des 2026', '31-12-2026') menjadi format YYYY-MM-DD. Jika hanya tertera bulan dan tahun (misal '08/27'), gunakan tanggal 01 (contoh: '2027-08-01').
    2. Semua nominal uang (harga_satuan, subtotal, total_faktur) harus berupa angka murni tanpa simbol 'Rp', titik ribuan, atau koma desimal yang membingungkan.
    3. Ekstrak SEMUA baris obat yang ada di dalam tabel faktur, jangan ada yang terlewat.
    4. Jika suatu field tidak tertera atau tidak terbaca jelas di gambar, isi dengan null (jangan mengarang data).
    """

    response = client.models.generate_content(
        model=GEMINI_MODEL,
        contents=[
            types.Part.from_bytes(data=image_bytes, mime_type=mime_type),
            prompt,
        ],
        config=types.GenerateContentConfig(
            response_mime_type="application/json",
            response_schema=HasilOCRFaktur,
            temperature=0.1,
        ),
    )

    return HasilOCRFaktur.model_validate_json(response.text).model_dump()