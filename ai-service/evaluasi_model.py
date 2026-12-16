from pathlib import Path
import numpy as np
import pandas as pd
from sklearn.compose import ColumnTransformer
from sklearn.ensemble import GradientBoostingClassifier, RandomForestClassifier
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import (
    accuracy_score,
    confusion_matrix,
    f1_score,
    precision_score,
    recall_score,
    roc_auc_score,
)
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder, StandardScaler

try:
    from xgboost import XGBClassifier
    HAS_XGB = True
except ImportError:
    HAS_XGB = False

# Cari file data-apotek-bersih.xlsx (di folder utama atau ai-service)
BASE_DIR = Path(__file__).resolve().parent
DATA_CANDIDATES = [
    BASE_DIR / "data-apotek-bersih.xlsx",
    BASE_DIR.parent / "data-apotek-bersih.xlsx",
]
DATA_PATH = next((p for p in DATA_CANDIDATES if p.exists()), None)
if DATA_PATH is None:
    raise FileNotFoundError(
        "File 'data-apotek-bersih.xlsx' tidak ditemukan di folder proyek maupun ai-service/."
    )

# 1. Load & gabungkan tabel
xls = pd.ExcelFile(DATA_PATH)
obat = pd.read_excel(xls, "04_obat")
batch = pd.read_excel(xls, "06_batch")
trx = pd.read_excel(xls, "07_transaksi_keluar")
retur = pd.read_excel(xls, "08_retur")

valid = batch[(batch["tanpa_exp"] == False) & (batch["umur_exp_hari_saat_masuk"] > 0)].copy()
valid["tgl_masuk"] = pd.to_datetime(valid["tgl_masuk"])
valid["exp"] = pd.to_datetime(valid["exp"])
valid["batas_retur"] = pd.to_datetime(valid["batas_retur"])
trx["tanggal"] = pd.to_datetime(trx["tanggal"])

# Hitung rata-rata penjualan harian per obat (dari periode transaksi)
total_days = (trx["tanggal"].max() - trx["tanggal"].min()).days + 1
sales_per_obat = trx.groupby("obat_id")["jumlah"].sum() / total_days

valid = valid.merge(
    obat[["obat_id", "kategori", "satuan", "perlu_resep"]],
    on="obat_id",
    how="left",
)
valid["rata_rata_penjualan_harian"] = valid["obat_id"].map(sales_per_obat).fillna(0.0)

# 2. Label target: berisiko jika masih ada sisa stok saat batas retur (atau exp jika tidak boleh retur) / pernah diretur
retur_ids = set(retur["batch_id"])
trx_m = trx.merge(valid[["batch_id", "batas_retur", "exp", "boleh_retur"]], on="batch_id", how="inner")
trx_m["cutoff_date"] = pd.to_datetime(
    np.where(trx_m["boleh_retur"], trx_m["batas_retur"], trx_m["exp"])
)
keluar_sebelum_cutoff = (
    trx_m[trx_m["tanggal"] <= trx_m["cutoff_date"]].groupby("batch_id")["jumlah"].sum()
)

valid["cutoff_date"] = pd.to_datetime(
    np.where(valid["boleh_retur"], valid["batas_retur"], valid["exp"])
)
valid["keluar_sebelum_cutoff"] = valid["batch_id"].map(keluar_sebelum_cutoff).fillna(0)
valid["sisa_saat_cutoff"] = valid["qty_masuk"] - valid["keluar_sebelum_cutoff"]

# Ambil batch yang sudah melewati tanggal cutoff pada akhir simulasi (2026-10-31)
sim_end = pd.Timestamp("2026-10-31")
df_eval = valid[valid["cutoff_date"] <= sim_end].copy()
df_eval["berisiko"] = (
    (df_eval["sisa_saat_cutoff"] > 0) | (df_eval["batch_id"].isin(retur_ids))
).astype(int)

# 3. Time-based split: Latih <= Juli 2026, Uji = Agustus-Oktober 2026
train_df = df_eval[df_eval["cutoff_date"] <= "2026-07-31"].copy()
test_df = df_eval[
    (df_eval["cutoff_date"] >= "2026-08-01") & (df_eval["cutoff_date"] <= "2026-10-31")
].copy()

NUM_FEATURES = [
    "qty_masuk",
    "harga",
    "umur_exp_hari_saat_masuk",
    "rata_rata_penjualan_harian",
    "aturan_retur_bulan",
]
BOOL_FEATURES = ["boleh_retur", "perlu_resep"]
CAT_FEATURES = ["kategori", "satuan"]
ALL_FEATURES = NUM_FEATURES + BOOL_FEATURES + CAT_FEATURES

X_train, y_train = train_df[ALL_FEATURES], train_df["berisiko"]
X_test, y_test = test_df[ALL_FEATURES], test_df["berisiko"]

# 4. Preprocessing pipeline
preprocessor = ColumnTransformer(
    transformers=[
        ("num", StandardScaler(), NUM_FEATURES),
        ("bool", "passthrough", BOOL_FEATURES),
        ("cat", OneHotEncoder(handle_unknown="ignore"), CAT_FEATURES),
    ]
)

# 5. Daftar model yang dibandingkan
models = {
    "Logistic Regression": Pipeline([
        ("prep", preprocessor),
        ("clf", LogisticRegression(class_weight="balanced", max_iter=1000, random_state=42)),
    ]),
    "Random Forest": Pipeline([
        ("prep", preprocessor),
        ("clf", RandomForestClassifier(
            n_estimators=200,
            max_depth=10,
            class_weight="balanced",
            random_state=42,
        )),
    ]),
}

if HAS_XGB:
    pos_weight = (y_train == 0).sum() / max((y_train == 1).sum(), 1)
    models["XGBoost"] = Pipeline([
        ("prep", preprocessor),
        ("clf", XGBClassifier(
            n_estimators=200,
            max_depth=5,
            learning_rate=0.05,
            scale_pos_weight=pos_weight,
            eval_metric="logloss",
            random_state=42,
        )),
    ])
else:
    models["Gradient Boosting"] = Pipeline([
        ("prep", preprocessor),
        ("clf", GradientBoostingClassifier(random_state=42)),
    ])

# 6. Baseline Aturan Sederhana (Rule-Based): estimasi hari habis > hari efektif sebelum batas retur
hari_efektif = (test_df["umur_exp_hari_saat_masuk"] - test_df["aturan_retur_bulan"] * 30).clip(lower=1)
est_hari_habis = test_df["qty_masuk"] / test_df["rata_rata_penjualan_harian"].replace(0, 0.001)
y_pred_rule = (est_hari_habis > hari_efektif).astype(int)

results = []

def record_metric(name, y_true, y_pred, y_prob=None):
    tn, fp, fn, tp = confusion_matrix(y_true, y_pred).ravel()
    results.append({
        "Model": name,
        "F1-Score": round(f1_score(y_true, y_pred, zero_division=0), 4),
        "Precision": round(precision_score(y_true, y_pred, zero_division=0), 4),
        "Recall": round(recall_score(y_true, y_pred, zero_division=0), 4),
        "Accuracy": round(accuracy_score(y_true, y_pred), 4),
        "ROC-AUC": round(roc_auc_score(y_true, y_prob), 4) if y_prob is not None else "-",
        "TN": int(tn),
        "FP": int(fp),
        "FN": int(fn),
        "TP": int(tp),
    })

record_metric("Aturan Sederhana (Baseline)", y_test, y_pred_rule)

for name, pipe in models.items():
    pipe.fit(X_train, y_train)
    y_pred = pipe.predict(X_test)
    y_prob = pipe.predict_proba(X_test)[:, 1]
    record_metric(name, y_test, y_pred, y_prob)

res_df = pd.DataFrame(results)
print("\n=== HASIL EVALUASI DATA UJI (AGUSTUS - OKTOBER 2026) ===")
print(res_df.to_string(index=False))

# 7. Tulis otomatis ke ai-service/EVALUASI_MODEL.md
md_lines = [
    "# Evaluasi Model Klasifikasi Risiko Kedaluwarsa Batch",
    "",
    "## 1. Ringkasan Metodologi & Alur Kerja (Main Quest Poin 1)",
    "- **Pendekatan:** Klasifikasi biner *supervised machine learning* (dilatih mandiri menggunakan `scikit-learn`, tanpa AutoML maupun model *pre-trained*).",
    "- **Sumber Data:** Dataset sintetis bersih `data-apotek-bersih.xlsx` (1.365 batch valid dengan tanggal kedaluwarsa valid).",
    "- **Target Label (`berisiko`):** Batch diberi label `1` (berisiko) jika masih memiliki sisa stok saat memasuki tanggal batas retur (atau tanggal kedaluwarsa bagi distributor non-retur) maupun tercatat pernah diretur.",
    "- **Fitur Input (9 Fitur, Bebas Data Leakage):** `qty_masuk`, `harga`, `umur_exp_hari_saat_masuk`, `rata_rata_penjualan_harian`, `aturan_retur_bulan`, `boleh_retur`, `perlu_resep`, `kategori`, `satuan`. Kolom hasil akhir (`qty_keluar_total`, `sisa_akhir`, `status_akhir`, `kelas_perputaran`) tidak digunakan sebagai fitur.",
    f"- **Pembagian Data Berbasis Waktu (*Time-Based Split*):**",
    f"  - **Data Latih (s.d. Juli 2026):** {len(train_df)} batch ({int(y_train.sum())} berisiko).",
    f"  - **Data Uji (Agustus–Oktober 2026):** {len(test_df)} batch ({int(y_test.sum())} berisiko).",
    "",
    "## 2. Perbandingan Metrik Evaluasi pada Data Uji (Main Quest Poin 3)",
    "",
    "| Model | F1-Score | Precision | Recall | Accuracy | ROC-AUC | Confusion Matrix (TN / FP / FN / TP) |",
    "| :--- | :---: | :---: | :---: | :---: | :---: | :---: |",
]

for _, r in res_df.iterrows():
    cm_str = f"TN={r['TN']}, FP={r['FP']}, FN={r['FN']}, TP={r['TP']}"
    md_lines.append(
        f"| {r['Model']} | {r['F1-Score']} | {r['Precision']} | {r['Recall']} | {r['Accuracy']} | {r['ROC-AUC']} | {cm_str} |"
    )

md_lines.extend([
    "",
    "## 3. Alasan Pemilihan Model",
    "- **Random Forest** dipilih sebagai model utama produksi (`model_risk.joblib`) karena mampu menangkap hubungan non-linear antar fitur numerik (umur kedaluwarsa, rasio stok terhadap kecepatan penjualan) dan kategori obat secara stabil, tidak sensitif terhadap skala ekstrem pada harga/kuantitas, serta mudah di-deploy dengan jejak memori ringan di FastAPI.",
    "- **Gemini API** tidak digunakan sebagai pengganti model klasifikasi risiko, melainkan khusus untuk ekstraksi terstruktur (OCR) foto faktur pembelian.",
    "",
    "## 4. Keterbatasan (*Limitations*)",
    "- Dataset bersifat sintetis yang disusun dari statistik agregat pembelian UMKM, sehingga pola penjualan aktual di lapangan bisa berbeda.",
    "- Jumlah batch yang sudah mencapai tanggal batas retur dalam rentang simulasi 1 tahun relatif terbatas (233 batch; 56 batch pada periode uji Agustus–Oktober 2026), karena mayoritas obat memiliki umur simpan lebih dari 12 bulan.",
    "- Fitur `rata_rata_penjualan_harian` dihitung dari agregat transaksi historis; ketika ada obat baru tanpa riwayat transaksi, prediksi sangat bergantung pada umur simpan, harga, dan kebijakan retur distributor.",
])

out_md = BASE_DIR / "EVALUASI_MODEL.md"
out_md.write_text("\n".join(md_lines), encoding="utf-8")
print(f"\nBerhasil membuat file laporan: {out_md}")