# Gunakan Python versi ringan
FROM python:3.11-slim

# Set folder kerja di dalam container
WORKDIR /app

# Salin dan install daftar library lebih dulu (agar proses build lebih cepat)
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

# Salin seluruh kode aplikasi dan file model (.joblib) ke dalam container
COPY . .

# Buka port 8002
EXPOSE 8002

# Jalankan FastAPI (mendukung variabel $PORT otomatis saat deploy ke Render/Railway)
CMD ["sh", "-c", "uvicorn main:app --host 0.0.0.0 --port ${PORT:-7860}"]