"""
Training Pipeline: Prediksi Risiko Kedaluwarsa Batch Obat (Apotek Asahan Farma)
Catatan: Menggunakan data sintetis hasil ekspor notebook analisis.
"""

import os
import joblib
import pandas as pd
import numpy as np
import matplotlib.pyplot as plt

from sklearn.model_selection import train_test_split
from sklearn.compose import ColumnTransformer
from sklearn.preprocessing import OneHotEncoder, StandardScaler
from sklearn.pipeline import Pipeline
from sklearn.linear_model import LogisticRegression
from sklearn.ensemble import RandomForestClassifier, HistGradientBoostingClassifier
from sklearn.metrics import (
    classification_report,
    confusion_matrix,
    roc_auc_score,
    f1_score,
    recall_score,
    precision_score,
)

try:
    from xgboost import XGBClassifier
    HAS_XGBOOST = True
except ImportError:
    HAS_XGBOOST = False
    print("[INFO] xgboost belum terinstal. Menggunakan HistGradientBoostingClassifier sebagai pengganti.")


SERVICE_DIR = os.path.dirname(os.path.abspath(__file__))
DATA_PATH = os.path.join(SERVICE_DIR, "data-apotek-bersih-notebook.xlsx")
MODEL_OUTPUT_PATH = os.path.join(SERVICE_DIR, "model_risk.joblib")
CHART_OUTPUT_PATH = os.path.join(SERVICE_DIR, "feature_importance.png")


def load_and_prepare_data(filepath: str):
    if not os.path.exists(filepath):
        raise FileNotFoundError(
            f"File '{filepath}' tidak ditemukan. Jalankan bagian ekspor dataset training "
            "pada datascience-documentation/Analisis_Data_Apotek_Asahan_Farma.ipynb terlebih dahulu."
        )

    obat = pd.read_excel(filepath, sheet_name="04_obat")
    dist = pd.read_excel(filepath, sheet_name="05_distributor")
    batch = pd.read_excel(filepath, sheet_name="06_batch")
    tx = pd.read_excel(filepath, sheet_name="07_transaksi_keluar")
    required_columns = {
        "04_obat": {"obat_id", "kategori", "satuan", "perlu_resep"},
        "05_distributor": {"dist_id", "diskon_umum_persen"},
        "06_batch": {
            "batch_id",
            "obat_id",
            "dist_id",
            "tanpa_exp",
            "qty_masuk",
            "harga",
            "nilai_masuk",
            "umur_exp_hari_saat_masuk",
            "aturan_retur_bulan",
            "boleh_retur",
            "status_akhir",
        },
        "07_transaksi_keluar": {"tanggal", "batch_id", "obat_id", "jumlah", "jenis"},
    }
    for sheet_name, dataframe in [
        ("04_obat", obat),
        ("05_distributor", dist),
        ("06_batch", batch),
        ("07_transaksi_keluar", tx),
    ]:
        missing_columns = required_columns[sheet_name] - set(dataframe.columns)
        if missing_columns:
            raise ValueError(
                f"Sheet '{sheet_name}' pada '{filepath}' tidak memiliki kolom wajib: "
                f"{sorted(missing_columns)}"
            )

    # 1. Buat Target Label (is_risk = 1 jika pernah kedaluwarsa, diretur, atau kedaluwarsa_tersisa)
    exp_batches = set(tx[tx["jenis"] == "kedaluwarsa"]["batch_id"])
    ret_batches = set(tx[tx["jenis"] == "retur"]["batch_id"])
    rem_exp_batches = set(batch[batch["status_akhir"] == "kedaluwarsa_tersisa"]["batch_id"])
    risk_batches = exp_batches | ret_batches | rem_exp_batches

    # 2. Filter hanya produk yang memiliki tanggal kedaluwarsa (tanpa_exp == False)
    #    Hindari 9 kolom dilarang_jadi_fitur (pencegahan data leakage)
    df = batch[batch["tanpa_exp"] == False].copy()
    df = df.merge(
        obat[["obat_id", "kategori", "satuan", "perlu_resep"]],
        on="obat_id",
        how="left",
    )
    df = df.merge(
        dist[["dist_id", "diskon_umum_persen"]],
        on="dist_id",
        how="left",
    )

    # 3. Hitung rata-rata penjualan harian normal (umum & resep) per obat
    sales_tx = tx[tx["jenis"].isin(["umum", "resep"])].copy()
    total_days = (tx["tanggal"].max() - tx["tanggal"].min()).days + 1
    obat_sales = sales_tx.groupby("obat_id")["jumlah"].sum().reset_index()
    obat_sales["rata_rata_penjualan_harian"] = obat_sales["jumlah"] / total_days
    df = df.merge(
        obat_sales[["obat_id", "rata_rata_penjualan_harian"]],
        on="obat_id",
        how="left",
    )
    df["rata_rata_penjualan_harian"] = df["rata_rata_penjualan_harian"].fillna(0.0)

    # 4. Feature Engineering berbasis domain apotek
    df["estimasi_hari_habis"] = df["qty_masuk"] / (df["rata_rata_penjualan_harian"] + 0.01)
    df["rasio_habis_vs_exp"] = df["estimasi_hari_habis"] / (df["umur_exp_hari_saat_masuk"] + 1.0)
    df["umur_efektif_retur_hari"] = df["umur_exp_hari_saat_masuk"] - (df["aturan_retur_bulan"] * 30)

    df["boleh_retur"] = df["boleh_retur"].astype(int)
    df["perlu_resep"] = df["perlu_resep"].astype(int)
    df["is_risk"] = df["batch_id"].isin(risk_batches).astype(int)

    num_features = [
        "qty_masuk",
        "harga",
        "nilai_masuk",
        "umur_exp_hari_saat_masuk",
        "aturan_retur_bulan",
        "umur_efektif_retur_hari",
        "rata_rata_penjualan_harian",
        "estimasi_hari_habis",
        "rasio_habis_vs_exp",
        "boleh_retur",
        "perlu_resep",
    ]
    cat_features = ["kategori", "satuan"]

    X = df[num_features + cat_features]
    y = df["is_risk"]
    return X, y, num_features, cat_features


def train_and_evaluate():
    X, y, num_features, cat_features = load_and_prepare_data(DATA_PATH)
    print(f"Total batch ber-ED: {len(X)} | Berisiko (1): {y.sum()} ({y.mean()*100:.2f}%)")

    X_train, X_test, y_train, y_test = train_test_split(
        X, y, test_size=0.2, random_state=42, stratify=y
    )

    prep_tree = ColumnTransformer(
        transformers=[
            ("num", "passthrough", num_features),
            ("cat", OneHotEncoder(handle_unknown="ignore", sparse_output=False), cat_features),
        ]
    )
    prep_lr = ColumnTransformer(
        transformers=[
            ("num", StandardScaler(), num_features),
            ("cat", OneHotEncoder(handle_unknown="ignore", sparse_output=False), cat_features),
        ]
    )

    neg_count = (y_train == 0).sum()
    pos_count = (y_train == 1).sum()
    scale_pos_weight = neg_count / pos_count

    models = {
        "Logistic Regression (Baseline)": Pipeline([
            ("prep", prep_lr),
            ("clf", LogisticRegression(class_weight="balanced", max_iter=1000, random_state=42)),
        ]),
        "Random Forest": Pipeline([
            ("prep", prep_tree),
            ("clf", RandomForestClassifier(
                n_estimators=200,
                max_depth=8,
                min_samples_leaf=3,
                class_weight="balanced",
                random_state=42,
            )),
        ]),
    }

    if HAS_XGBOOST:
        models["XGBoost"] = Pipeline([
            ("prep", prep_tree),
            ("clf", XGBClassifier(
                n_estimators=200,
                max_depth=4,
                learning_rate=0.05,
                scale_pos_weight=scale_pos_weight,
                eval_metric="logloss",
                random_state=42,
            )),
        ])
    else:
        models["HistGradientBoosting"] = Pipeline([
            ("prep", prep_tree),
            ("clf", HistGradientBoostingClassifier(
                max_iter=200,
                max_depth=4,
                learning_rate=0.05,
                class_weight="balanced",
                random_state=42,
            )),
        ])

    results = []
    trained_pipes = {}

    for name, pipe in models.items():
        pipe.fit(X_train, y_train)
        trained_pipes[name] = pipe

        y_pred = pipe.predict(X_test)
        y_prob = pipe.predict_proba(X_test)[:, 1]

        rec = recall_score(y_test, y_pred)
        prec = precision_score(y_test, y_pred, zero_division=0)
        f1 = f1_score(y_test, y_pred)
        auc = roc_auc_score(y_test, y_prob)

        results.append({
            "Model": name,
            "Recall": round(rec, 4),
            "Precision": round(prec, 4),
            "F1-Score": round(f1, 4),
            "ROC-AUC": round(auc, 4),
        })

        print(f"\n=== {name} ===")
        print("Confusion Matrix:\n", confusion_matrix(y_test, y_pred))
        print(classification_report(y_test, y_pred, digits=4))

    res_df = pd.DataFrame(results).sort_values(by=["Recall", "F1-Score", "ROC-AUC"], ascending=False)
    print("\n=== RINGKASAN PERBANDINGAN MODEL ===")
    print(res_df.to_string(index=False))

    # Pilih 1 model terbaik (prioritas Recall, lalu F1-Score, lalu ROC-AUC)
    best_model_name = res_df.iloc[0]["Model"]
    best_pipe = trained_pipes[best_model_name]

    # Simpan model terbaik + metadata fitur
    artifact = {
        "model_name": best_model_name,
        "pipeline": best_pipe,
        "num_features": num_features,
        "cat_features": cat_features,
    }
    joblib.dump(artifact, MODEL_OUTPUT_PATH)
    print(f"\n[SUKSES] Model terbaik ({best_model_name}) disimpan ke: {MODEL_OUTPUT_PATH}")

    rf_pipe = trained_pipes["Random Forest"]
    ohe_names = rf_pipe.named_steps["prep"].named_transformers_["cat"].get_feature_names_out(cat_features)
    all_names = num_features + list(ohe_names)
    importances = rf_pipe.named_steps["clf"].feature_importances_
    fi_df = (
        pd.DataFrame({"Fitur": all_names, "Importance": importances})
        .sort_values("Importance", ascending=False)
        .head(10)
    )

    plt.figure(figsize=(9, 5))
    plt.barh(fi_df["Fitur"][::-1], fi_df["Importance"][::-1], color="#2b6cb0")
    plt.xlabel("Tingkat Kepentingan (Feature Importance)")
    plt.title("Top 10 Fitur Penentu Risiko Kedaluwarsa Batch Obat (Random Forest)")
    plt.tight_layout()
    plt.savefig(CHART_OUTPUT_PATH, dpi=150)
    plt.close()
    print(f"[SUKSES] Grafik Feature Importance disimpan ke: {CHART_OUTPUT_PATH}")


if __name__ == "__main__":
    train_and_evaluate()
