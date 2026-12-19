"""Training Pipeline: Prediksi Risiko Kedaluwarsa Batch Obat (Apotek Asahan Farma).

Pipeline bersama ada di `features.py` (fitur, label, time-based split) sehingga
hasil latih dan laporan evaluasi selalu sinkron. Kontrak 13 fitur yang
dihasilkan modul ini harus sama dengan `main.py::_bangun_baris`.
"""

import os

import joblib
import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
import pandas as pd
from sklearn.compose import ColumnTransformer
from sklearn.ensemble import HistGradientBoostingClassifier, RandomForestClassifier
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

from features import (
    ALL_FEATURES,
    CAT_FEATURES,
    DATA_CANDIDATES,
    NUM_FEATURES,
    SIM_END,
    TRAIN_END,
    TEST_START,
    fitur_dan_target,
    ringkasan_data,
    siapkan_dataset,
    split_berdasarkan_waktu,
)

try:
    from xgboost import XGBClassifier

    HAS_XGBOOST = True
except ImportError:  # pragma: no cover - xgboost opsional
    HAS_XGBOOST = False

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DATA_PATH = next((p for p in DATA_CANDIDATES if p.exists()), DATA_CANDIDATES[0])
MODEL_OUTPUT_PATH = os.path.join(BASE_DIR, "model_risk.joblib")
CHART_OUTPUT_PATH = os.path.join(BASE_DIR, "feature_importance.png")

BASELINE_NAME = "Aturan Sederhana (Baseline)"


def buat_preprocessor(scale_numerik: bool) -> ColumnTransformer:
    return ColumnTransformer(
        transformers=[
            ("num", StandardScaler() if scale_numerik else "passthrough", NUM_FEATURES),
            ("cat", OneHotEncoder(handle_unknown="ignore", sparse_output=False), CAT_FEATURES),
        ]
    )


def buat_model(y_train):
    """Kandidat model dengan penanganan class imbalance yang eksplisit."""
    negatif = int((y_train == 0).sum())
    positif = int((y_train == 1).sum())
    scale_pos_weight = negatif / max(positif, 1)

    models = {
        "Logistic Regression": Pipeline(
            [
                ("prep", buat_preprocessor(scale_numerik=True)),
                (
                    "clf",
                    LogisticRegression(class_weight="balanced", max_iter=1000, random_state=42),
                ),
            ]
        ),
        "Random Forest": Pipeline(
            [
                ("prep", buat_preprocessor(scale_numerik=False)),
                (
                    "clf",
                    RandomForestClassifier(
                        n_estimators=200,
                        max_depth=8,
                        min_samples_leaf=3,
                        class_weight="balanced",
                        random_state=42,
                    ),
                ),
            ]
        ),
        "HistGradientBoosting (scikit-learn)": Pipeline(
            [
                ("prep", buat_preprocessor(scale_numerik=False)),
                (
                    "clf",
                    HistGradientBoostingClassifier(
                        max_iter=200,
                        max_depth=4,
                        learning_rate=0.05,
                        class_weight="balanced",
                        random_state=42,
                    ),
                ),
            ]
        ),
    }

    if HAS_XGBOOST:
        models["XGBoost"] = Pipeline(
            [
                ("prep", buat_preprocessor(scale_numerik=False)),
                (
                    "clf",
                    XGBClassifier(
                        n_estimators=200,
                        max_depth=4,
                        learning_rate=0.05,
                        scale_pos_weight=scale_pos_weight,
                        eval_metric="logloss",
                        random_state=42,
                    ),
                ),
            ]
        )

    return models


def metrik_ringkas(nama, y_true, y_pred, y_prob=None):
    tn, fp, fn, tp = confusion_matrix(y_true, y_pred).ravel()
    return {
        "Model": nama,
        "F1-Score": round(f1_score(y_true, y_pred, zero_division=0), 4),
        "Precision": round(precision_score(y_true, y_pred, zero_division=0), 4),
        "Recall": round(recall_score(y_true, y_pred, zero_division=0), 4),
        "Accuracy": round(accuracy_score(y_true, y_pred), 4),
        "ROC-AUC": round(roc_auc_score(y_true, y_prob), 4) if y_prob is not None else "-",
        "TN": int(tn),
        "FP": int(fp),
        "FN": int(fn),
        "TP": int(tp),
    }


def jalankan_perbandingan(path=DATA_PATH):
    """Latih & evaluasi semua kandidat pada split waktu yang sama.

    Dipakai oleh `train_model.py` (menyimpan model + grafik) dan
    `evaluasi_model.py` (menulis laporan) supaya metriknya identik.
    """
    df = siapkan_dataset(path)
    latih, uji = split_berdasarkan_waktu(df)
    X_train, y_train = fitur_dan_target(latih)
    X_test, y_test = fitur_dan_target(uji)

    # Baseline aturan sederhana: estimasi hari habis > hari efektif sebelum batas retur.
    hari_efektif = (uji["umur_exp_hari_saat_masuk"] - uji["aturan_retur_bulan"] * 30).clip(lower=1)
    estimasi_habis = uji["qty_masuk"] / uji["rata_rata_penjualan_harian"].replace(0, 0.001)
    y_pred_rule = (estimasi_habis > hari_efektif).astype(int)

    rows = [metrik_ringkas(BASELINE_NAME, y_test, y_pred_rule)]
    trained = {}
    for nama, pipe in buat_model(y_train).items():
        pipe.fit(X_train, y_train)
        trained[nama] = pipe
        y_pred = pipe.predict(X_test)
        y_prob = pipe.predict_proba(X_test)[:, 1]
        rows.append(metrik_ringkas(nama, y_test, y_pred, y_prob))

    hasil = pd.DataFrame(rows)
    ml = hasil[hasil["Model"] != BASELINE_NAME].sort_values(
        ["ROC-AUC", "F1-Score", "Recall"], ascending=False
    )
    urutan = [BASELINE_NAME] + ml["Model"].tolist()
    hasil = hasil.set_index("Model").loc[urutan].reset_index()

    terbaik = ml.iloc[0]["Model"]

    return {
        "data": df,
        "latih": latih,
        "uji": uji,
        "hasil": hasil,
        "models": trained,
        "terbaik": terbaik,
        "ringkasan_total": ringkasan_data(df),
        "ringkasan_latih": ringkasan_data(latih),
        "ringkasan_uji": ringkasan_data(uji),
    }


def simpan_grafik_feature_importance(rf_pipe, output_path=CHART_OUTPUT_PATH):
    prep = rf_pipe.named_steps["prep"]
    ohe_names = prep.named_transformers_["cat"].get_feature_names_out(CAT_FEATURES)
    all_names = NUM_FEATURES + list(ohe_names)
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
    plt.savefig(output_path, dpi=150)
    plt.close()
    return fi_df


def train_and_evaluate():
    hasil = jalankan_perbandingan()
    print(f"Total batch (cutoff <= {SIM_END.date()}): {len(hasil['data'])}")
    print(f"Latih (cutoff <= {TRAIN_END.date()}): {len(hasil['latih'])} batch, {int(hasil['latih']['is_risk'].sum())} berisiko")
    print(f"Uji ({TEST_START.date()} s.d. {SIM_END.date()}): {len(hasil['uji'])} batch, {int(hasil['uji']['is_risk'].sum())} berisiko")
    print("\n=== PERBANDINGAN MODEL (TIME-BASED SPLIT) ===")
    kolom_tampil = ["Model", "F1-Score", "Precision", "Recall", "Accuracy", "ROC-AUC", "TN", "FP", "FN", "TP"]
    print(hasil["hasil"][kolom_tampil].to_string(index=False))

    terbaik = hasil["terbaik"]
    model_pipeline = hasil["models"][terbaik]
    artifact = {
        "model_name": terbaik,
        "pipeline": model_pipeline,
        "num_features": NUM_FEATURES,
        "cat_features": CAT_FEATURES,
        "trained_until": TRAIN_END.strftime("%Y-%m-%d"),
        "evaluated_until": SIM_END.strftime("%Y-%m-%d"),
        "metrics": hasil["hasil"].set_index("Model").to_dict(orient="index"),
    }
    joblib.dump(artifact, MODEL_OUTPUT_PATH)
    print(f"\n[OK] Model terbaik ({terbaik}) disimpan ke: {MODEL_OUTPUT_PATH}")

    rf_pipe = hasil["models"]["Random Forest"]
    fi_df = simpan_grafik_feature_importance(rf_pipe)
    print(f"[OK] Grafik Feature Importance (Random Forest) disimpan ke: {CHART_OUTPUT_PATH}")
    print(fi_df.to_string(index=False))


if __name__ == "__main__":
    train_and_evaluate()
