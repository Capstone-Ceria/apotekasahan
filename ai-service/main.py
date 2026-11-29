import os
from typing import List, Optional
from dotenv import load_dotenv
from fastapi import FastAPI, UploadFile, File, HTTPException
from pydantic import BaseModel
from google import genai
from google.genai import types

# Muat GEMINI_API_KEY dari file .env
load_dotenv()
api_key = os.getenv("GEMINI_API_KEY")
if not api_key:
    raise ValueError("GEMINI_API_KEY tidak ditemukan di file .env")

client = genai.Client(api_key=api_key)
app = FastAPI(title="Apotek Asahan - AI Service")

# --- Skema Data (Kontrak JSON) ---
class InvoiceItem(BaseModel):
    nama_obat: str
    jumlah: int
    nomor_batch: Optional[str] = None
    tanggal_expired: Optional[str] = None  # Format YYYY-MM-DD jika ada

class InvoiceResponse(BaseModel):
    nama_supplier: Optional[str] = None
    tanggal_faktur: Optional[str] = None
    items: List[InvoiceItem]

class RiskInput(BaseModel):
    batch_id: int
    sisa_stok: int
    sisa_hari_retur: int
    rata_rata_penjualan_harian: float

# --- Endpoints ---
@app.get("/")
def root():
    return {"status": "AI Service aktif!"}

@app.post("/extract-invoice", response_model=InvoiceResponse)
async def extract_invoice(file: UploadFile = File(...)):
    if not file.content_type or not file.content_type.startswith("image/"):
        raise HTTPException(status_code=400, detail="File harus berupa gambar (JPG/PNG).")

    try:
        image_bytes = await file.read()
        prompt = (
            "Ekstrak informasi dari foto faktur pembelian obat apotek ini. "
            "Ambil nama supplier, tanggal faktur, dan daftar obat (nama obat, jumlah, "
            "nomor batch jika ada, dan tanggal expired dalam format YYYY-MM-DD jika ada)."
        )

        response = client.models.generate_content(
            model="gemini-2.5-flash",
            contents=[
                types.Part.from_bytes(data=image_bytes, mime_type=file.content_type),
                prompt,
            ],
            config=types.GenerateContentConfig(
                response_mime_type="application/json",
                response_schema=InvoiceResponse,
            ),
        )
        return InvoiceResponse.model_validate_json(response.text)
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Gagal memproses faktur: {str(e)}")

@app.post("/extract-stock-card")
async def extract_stock_card(file: UploadFile = File(...)):
    # Dummy response (target lanjutan)
    return {
        "filename": file.filename,
        "nama_obat": "Amoxicillin 500mg",
        "sisa_stok_fisik": 45
    }

@app.post("/predict-risk")
def predict_risk(data: RiskInput):
    # Dummy response (target Minggu 2 setelah model ML dilatih)
    return {
        "batch_id": data.batch_id,
        "is_risk": 1,
        "probabilitas_risiko": 0.82
    }