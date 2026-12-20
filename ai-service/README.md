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

Deploy: berjalan sebagai container di VPS bersama backend lewat `deploy/docker-compose.yml`. Container ini tidak dibuka ke internet; backend memanggilnya di `http://ai:8000` dengan header `X-Internal-Secret` (env `PREDIKSI_SECRET`).

Dashboard analitik Streamlit berada di `datascience-documentation/streamlit_app.py`. Lihat [petunjuk dashboard dan metrik](../datascience-documentation/README.md) untuk menyiapkan workbook hasil notebook dan menjalankan UI. Dashboard hanya menyajikan kartu KPI serta pie, line, dan bar chart; tidak menampilkan analisis distribusi/probabilitas.
