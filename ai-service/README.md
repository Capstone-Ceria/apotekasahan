# SIMAAF AI Risk Service

API FastAPI untuk prediksi risiko kedaluwarsa batch obat (Apotek Asahan Farma).

| Method | Path | Keterangan |
|---|---|---|
| GET | `/` | Health check |
| POST | `/predict-risk` | Prediksi satu batch |
| POST | `/predict-risk/batch` | Prediksi banyak batch |

Jika variabel `INTERNAL_SECRET` diisi, setiap request POST wajib membawa header `X-Internal-Secret` dengan nilai yang sama.

Jalankan lokal:

```bash
pip install -r requirements.txt
uvicorn main:app --port 8002
```

Deploy ke Vercel: buat project baru dengan Root Directory `ai-service`. Vercel mendeteksi FastAPI dari `main.py` (variabel `app`). Isi env `INTERNAL_SECRET` bila perlu.

Dashboard analitik Streamlit berada di `datascience-documentation/streamlit_app.py`. Lihat [petunjuk dashboard dan metrik](../datascience-documentation/README.md) untuk menyiapkan workbook hasil notebook dan menjalankan UI. Dashboard hanya menyajikan kartu KPI serta pie, line, dan bar chart; tidak menampilkan analisis distribusi/probabilitas.
