import hmac
import os
from typing import List, Optional
import joblib
import pandas as pd
from fastapi import FastAPI, File, Form, Header, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
from ocr_service import (
    KonfigurasiOCRException,
    KuotaOCRException,
    LayananOCRException,
    MODE_FAKTUR,
    MODE_OCR,
    OCRException,
    TimeoutOCRException,
    extract_faktur_from_image,
    gemini_configured,
)

MODEL_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), "model_risk.joblib")
INTERNAL_SECRET = (os.getenv("INTERNAL_SECRET") or "").strip()
MAX_OCR_BYTES = int(os.getenv("MAX_OCR_BYTES", str(12 * 1024 * 1024)))
CORS_ORIGINS = [o.strip() for o in (os.getenv("CORS_ORIGINS") or "*").split(",") if o.strip()] or ["*"]
MIME_DARI_EKSTENSI = {
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".png": "image/png",
    ".webp": "image/webp",
    ".pdf": "application/pdf",
}

app = FastAPI(
    title="Apotek Asahan Farma - AI Risk Service",
    description="API Prediksi Risiko Kedaluwarsa Batch Obat & OCR Faktur",
    version="1.2.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=CORS_ORIGINS,
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)

if not os.path.exists(MODEL_PATH):
    raise RuntimeError(
        f"File '{MODEL_PATH}' tidak ditemukan. Jalankan 'python train_model.py' terlebih dahulu."
    )

artifact = joblib.load(MODEL_PATH)
model_pipeline = artifact["pipeline"]
model_name = artifact["model_name"]
num_features = artifact["num_features"]
cat_features = artifact["cat_features"]


class BatchInput(BaseModel):
    qty_masuk: int = Field(..., gt=0, example=100, description="Jumlah stok masuk")
    harga: float = Field(..., gt=0, example=15000, description="Harga beli per satuan (Rp)")
    umur_exp_hari_saat_masuk: int = Field(..., gt=0, example=180, description="Sisa hari menuju ED saat masuk")
    aturan_retur_bulan: int = Field(default=3, ge=0, example=3, description="Batas retur distributor (bulan sebelum ED)")
    rata_rata_penjualan_harian: float = Field(..., ge=0, example=0.3, description="Rata-rata unit terjual per hari")
    boleh_retur: bool = Field(default=True, example=True)
    perlu_resep: bool = Field(default=False, example=False)
    kategori: str = Field(..., example="Obat Keras", description="Kategori obat")
    satuan: str = Field(..., example="strip", description="Satuan obat (box, strip, botol, dll)")


class BatchRiskItem(BatchInput):
    batch_id: Optional[str] = Field(default=None, description="ID batch opsional untuk pencocokan respons massal")


class BatchPredictRequest(BaseModel):
    items: List[BatchRiskItem] = Field(..., min_length=1, max_length=2000)


def _verifikasi_secret(header_secret: Optional[str]) -> None:
    if not INTERNAL_SECRET:
        return
    if not header_secret or not hmac.compare_digest(header_secret, INTERNAL_SECRET):
        raise HTTPException(status_code=401, detail="X-Internal-Secret tidak valid")


def _bangun_baris(data: BatchInput) -> dict:
    # Hitung fitur turunan otomatis (persis seperti di train_model.py)
    nilai_masuk = data.qty_masuk * data.harga
    estimasi_hari_habis = data.qty_masuk / (data.rata_rata_penjualan_harian + 0.01)
    rasio_habis_vs_exp = estimasi_hari_habis / (data.umur_exp_hari_saat_masuk + 1.0)
    umur_efektif_retur_hari = data.umur_exp_hari_saat_masuk - (data.aturan_retur_bulan * 30)

    return {
        "qty_masuk": data.qty_masuk,
        "harga": data.harga,
        "nilai_masuk": nilai_masuk,
        "umur_exp_hari_saat_masuk": data.umur_exp_hari_saat_masuk,
        "aturan_retur_bulan": data.aturan_retur_bulan,
        "umur_efektif_retur_hari": umur_efektif_retur_hari,
        "rata_rata_penjualan_harian": data.rata_rata_penjualan_harian,
        "estimasi_hari_habis": estimasi_hari_habis,
        "rasio_habis_vs_exp": rasio_habis_vs_exp,
        "boleh_retur": int(data.boleh_retur),
        "perlu_resep": int(data.perlu_resep),
        "kategori": data.kategori,
        "satuan": data.satuan,
    }


def _format_hasil(prob: float, row: dict) -> dict:
    persen = round(prob * 100, 2)
    if prob >= 0.70:
        level = "KRITIS"
        rekomendasi = (
            "Risiko kedaluwarsa sangat tinggi. Prioritaskan penjualan (FEFO), "
            "pertimbangkan diskon/promo, atau siapkan retur ke distributor sebelum melewati batas."
        )
    elif prob >= 0.40:
        level = "WASPADA"
        rekomendasi = (
            "Pantau pergerakan stok secara berkala dan pastikan rak menggunakan urutan FEFO."
        )
    else:
        level = "AMAN"
        rekomendasi = "Stok diprediksi habis terjual jauh sebelum tanggal kedaluwarsa."

    return {
        "model_used": model_name,
        "risk_probability": round(prob, 4),
        "risk_percentage": persen,
        "risk_level": level,
        "rekomendasi": rekomendasi,
        "detail_kalkulasi": {
            "nilai_masuk": row["nilai_masuk"],
            "estimasi_hari_habis": round(row["estimasi_hari_habis"], 1),
            "rasio_habis_vs_exp": round(row["rasio_habis_vs_exp"], 2),
            "umur_efektif_retur_hari": row["umur_efektif_retur_hari"],
        },
    }


@app.get("/")
def health_check():
    return {
        "status": "ok",
        "service": "Apotek Asahan Farma AI Risk Service",
        "model_loaded": model_name,
        "supports_batch": True,
        "ocr_configured": gemini_configured(),
    }


@app.post("/predict-risk")
def predict_risk(
    data: BatchInput,
    x_internal_secret: Optional[str] = Header(default=None),
):
    _verifikasi_secret(x_internal_secret)
    try:
        row = _bangun_baris(data)
        df_input = pd.DataFrame([row])[num_features + cat_features]
        prob = float(model_pipeline.predict_proba(df_input)[0][1])
        return _format_hasil(prob, row)
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Gagal memproses prediksi: {str(e)}")


@app.post("/predict-risk/batch")
def predict_risk_batch(
    payload: BatchPredictRequest,
    x_internal_secret: Optional[str] = Header(default=None),
):
    _verifikasi_secret(x_internal_secret)
    try:
        rows = [_bangun_baris(item) for item in payload.items]
        df_input = pd.DataFrame(rows)[num_features + cat_features]
        probs = model_pipeline.predict_proba(df_input)[:, 1]
        results = []
        for item, prob, row in zip(payload.items, probs, rows):
            hasil = _format_hasil(float(prob), row)
            if item.batch_id is not None:
                hasil = {"batch_id": item.batch_id, **hasil}
            results.append(hasil)
        return {
            "model_used": model_name,
            "total": len(results),
            "results": results,
        }
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Gagal memproses prediksi massal: {str(e)}")


@app.post("/ocr-faktur")
async def scan_faktur(
    file: UploadFile = File(...),
    mode: str = Form(MODE_FAKTUR),
    x_internal_secret: Optional[str] = Header(default=None),
):
    _verifikasi_secret(x_internal_secret)

    mode = (mode or MODE_FAKTUR).strip().lower()
    if mode not in MODE_OCR:
        raise HTTPException(
            status_code=400,
            detail="Mode OCR tidak dikenal. Gunakan 'faktur' atau 'kartu_stok'.",
        )

    mime = (file.content_type or "").lower().strip()
    if mime in ("", "application/octet-stream"):
        ekstensi = os.path.splitext(file.filename or "")[1].lower()
        mime = MIME_DARI_EKSTENSI.get(ekstensi, mime)
    if mime not in ("image/jpeg", "image/png", "image/webp", "application/pdf"):
        raise HTTPException(
            status_code=400,
            detail="Format file tidak didukung. Gunakan JPG, PNG, WEBP, atau PDF.",
        )

    ukuran = getattr(file, "size", None)
    if ukuran is not None and ukuran > MAX_OCR_BYTES:
        raise HTTPException(
            status_code=413,
            detail=f"Ukuran berkas terlalu besar (maksimal {MAX_OCR_BYTES // (1024 * 1024)} MB).",
        )

    try:
        file_bytes = await file.read()
        if not file_bytes:
            raise HTTPException(status_code=400, detail="Berkas faktur kosong.")
        if len(file_bytes) > MAX_OCR_BYTES:
            raise HTTPException(
                status_code=413,
                detail=f"Ukuran berkas terlalu besar (maksimal {MAX_OCR_BYTES // (1024 * 1024)} MB).",
            )
        hasil = extract_faktur_from_image(file_bytes, mime_type=mime, mode=mode)
        return {
            "status": "success",
            "filename": file.filename,
            "mode": mode,
            "data": hasil,
        }
    except HTTPException:
        raise
    except KonfigurasiOCRException as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except KuotaOCRException as exc:
        raise HTTPException(status_code=429, detail=str(exc)) from exc
    except TimeoutOCRException as exc:
        raise HTTPException(status_code=504, detail=str(exc)) from exc
    except LayananOCRException as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc
    except OCRException as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(
            status_code=500,
            detail="Gagal memproses OCR faktur karena kesalahan internal layanan AI.",
        ) from exc