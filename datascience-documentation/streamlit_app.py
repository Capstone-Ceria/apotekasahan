from __future__ import annotations

import io
import zipfile
from datetime import date
from pathlib import Path

import joblib
import matplotlib.pyplot as plt
import numpy as np
import pandas as pd
import streamlit as st


PROJECT_ROOT = Path(__file__).resolve().parents[1]
AI_SERVICE_DIR = PROJECT_ROOT / "ai-service"
NOTEBOOK_DATA_PATH = AI_SERVICE_DIR / "data-apotek-bersih-notebook.xlsx"
REFERENCE_DATA_PATH = AI_SERVICE_DIR / "data-apotek-bersih.xlsx"
MODEL_PATH = AI_SERVICE_DIR / "model_risk.joblib"

MODEL_NUM_FEATURES = [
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
MODEL_CAT_FEATURES = ["kategori", "satuan"]
STATUS_LABELS = {
    "tinggi": "Risiko Tinggi",
    "sedang": "Risiko Sedang",
    "rendah": "Risiko Rendah",
    "belum_tersedia": "Belum Tersedia",
}
STATUS_COLORS = {
    "tinggi": "#f43f5e",
    "sedang": "#f59e0b",
    "rendah": "#10b981",
    "belum_tersedia": "#94a3b8",
}
MONTHS_ID = [
    "Januari",
    "Februari",
    "Maret",
    "April",
    "Mei",
    "Juni",
    "Juli",
    "Agustus",
    "September",
    "Oktober",
    "November",
    "Desember",
]
REQUIRED_COLUMNS = {
    "04_obat": {"obat_id", "nama_obat", "kategori", "satuan", "perlu_resep"},
    "05_distributor": {"dist_id", "aturan_retur_bulan", "diskon_umum_persen"},
    "06_batch": {
        "batch_id",
        "obat_id",
        "dist_id",
        "tgl_masuk",
        "exp",
        "qty_masuk",
        "harga",
        "qty_keluar_total",
        "sisa_akhir",
        "status_akhir",
    },
    "07_transaksi_keluar": {"tanggal", "batch_id", "obat_id", "jumlah", "jenis"},
}


def _validate_tables(tables: dict[str, pd.DataFrame]) -> None:
    for sheet_name, required in REQUIRED_COLUMNS.items():
        missing = required - set(tables[sheet_name].columns)
        if missing:
            raise ValueError(
                f"Sheet '{sheet_name}' tidak memiliki kolom wajib: {sorted(missing)}"
            )
        if tables[sheet_name].empty:
            raise ValueError(f"Sheet '{sheet_name}' tidak boleh kosong.")

    for sheet_name, key in [
        ("04_obat", "obat_id"),
        ("05_distributor", "dist_id"),
        ("06_batch", "batch_id"),
    ]:
        if tables[sheet_name][key].duplicated().any():
            raise ValueError(f"Kolom {key} pada sheet '{sheet_name}' harus unik.")


@st.cache_data(show_spinner=False)
def read_training_workbook(workbook_bytes: bytes) -> dict[str, pd.DataFrame]:
    tables: dict[str, pd.DataFrame] = {}
    with pd.ExcelFile(io.BytesIO(workbook_bytes)) as workbook:
        missing_sheets = set(REQUIRED_COLUMNS) - set(workbook.sheet_names)
        if missing_sheets:
            raise ValueError(f"Sheet wajib tidak ditemukan: {sorted(missing_sheets)}")
        for sheet_name in REQUIRED_COLUMNS:
            tables[sheet_name] = pd.read_excel(workbook, sheet_name=sheet_name)
    _validate_tables(tables)
    return tables


@st.cache_resource(show_spinner=False)
def read_model(model_path: str, modified_time: float) -> dict:
    del modified_time
    if not Path(model_path).is_file():
        raise FileNotFoundError(f"Model risiko tidak ditemukan: {model_path}")
    artifact = joblib.load(model_path)
    required_metadata = {"pipeline", "model_name", "num_features", "cat_features"}
    if not isinstance(artifact, dict) or not required_metadata.issubset(artifact):
        raise ValueError("Format model_risk.joblib tidak sesuai kontrak train_model.py.")
    if (
        artifact["num_features"] != MODEL_NUM_FEATURES
        or artifact["cat_features"] != MODEL_CAT_FEATURES
    ):
        raise ValueError("Fitur model berbeda dari kontrak di train_model.py.")
    return artifact


def _as_bool(series: pd.Series, column_name: str) -> pd.Series:
    values = {
        True: True,
        False: False,
        1: True,
        0: False,
        "true": True,
        "false": False,
        "1": True,
        "0": False,
        "ya": True,
        "tidak": False,
    }

    def convert(value: object) -> bool:
        if pd.isna(value):
            raise ValueError(f"Kolom '{column_name}' memiliki nilai kosong.")
        normalized = value.strip().lower() if isinstance(value, str) else value
        if normalized not in values:
            raise ValueError(f"Nilai boolean tidak dikenal pada '{column_name}': {value!r}")
        return values[normalized]

    return series.map(convert).astype(bool)


def build_dashboard_data(
    tables: dict[str, pd.DataFrame],
    artifact: dict,
    selected_month: str,
    reference_date: date | pd.Timestamp,
) -> dict[str, object]:
    _validate_tables(tables)
    if (
        artifact.get("num_features") != MODEL_NUM_FEATURES
        or artifact.get("cat_features") != MODEL_CAT_FEATURES
    ):
        raise ValueError("Metadata fitur model berbeda dari kontrak train_model.py.")

    obat = tables["04_obat"].copy()
    obat["perlu_resep"] = _as_bool(obat["perlu_resep"], "perlu_resep")
    dist = tables["05_distributor"].copy()
    dist["aturan_retur_bulan"] = pd.to_numeric(
        dist["aturan_retur_bulan"], errors="raise"
    )
    batch = tables["06_batch"].copy()
    tx = tables["07_transaksi_keluar"].copy()

    for column in ["tgl_masuk", "exp"]:
        batch[column] = pd.to_datetime(batch[column], errors="coerce")
    placeholder_exp = batch["exp"].dt.year.isin({1930, 1931, 9999})
    batch.loc[placeholder_exp, "exp"] = pd.NaT
    tx["tanggal"] = pd.to_datetime(tx["tanggal"], errors="coerce")
    if tx["tanggal"].isna().any():
        raise ValueError("Transaksi memiliki tanggal kosong atau tidak valid.")
    if tx.empty:
        raise ValueError("Tidak ada transaksi untuk menentukan periode analisis.")

    for column in ["qty_masuk", "harga", "qty_keluar_total", "sisa_akhir"]:
        batch[column] = pd.to_numeric(batch[column], errors="raise")
    tx["jumlah"] = pd.to_numeric(tx["jumlah"], errors="raise")

    batch = batch.drop(columns=["aturan_retur_bulan"], errors="ignore").merge(
        dist[["dist_id", "aturan_retur_bulan"]],
        on="dist_id",
        how="left",
        validate="many_to_one",
    )
    if batch["aturan_retur_bulan"].isna().any():
        raise ValueError("Ada batch yang tidak memiliki aturan retur distributor.")
    batch["tanpa_exp"] = batch["exp"].isna()
    batch["nilai_masuk"] = batch["qty_masuk"] * batch["harga"]
    batch["nilai_sisa"] = batch["sisa_akhir"] * batch["harga"]
    batch["umur_exp_hari_saat_masuk"] = (batch["exp"] - batch["tgl_masuk"]).dt.days
    batch["boleh_retur"] = batch["aturan_retur_bulan"].gt(0)

    reference_timestamp = pd.Timestamp(reference_date)
    batch["batas_retur"] = pd.to_datetime(
        [
            exp - pd.DateOffset(months=int(months))
            if pd.notna(exp) and months > 0
            else pd.NaT
            for exp, months in zip(batch["exp"], batch["aturan_retur_bulan"])
        ]
    )
    batch["lewat_batas_retur"] = (
        batch["boleh_retur"]
        & batch["batas_retur"].notna()
        & batch["batas_retur"].lt(reference_timestamp)
    )

    sales_tx = tx.loc[tx["jenis"].isin(["umum", "resep"])].copy()
    total_days = (tx["tanggal"].max() - tx["tanggal"].min()).days + 1
    if total_days <= 0:
        raise ValueError("Rentang tanggal transaksi tidak valid.")
    obat_sales = sales_tx.groupby("obat_id")["jumlah"].sum()
    model_data = batch.loc[batch["tanpa_exp"].eq(False)].copy()
    model_data = model_data.merge(
        obat[["obat_id", "nama_obat", "kategori", "satuan", "perlu_resep"]],
        on="obat_id",
        how="left",
        validate="many_to_one",
    )
    model_data = model_data.merge(
        dist[["dist_id", "diskon_umum_persen"]],
        on="dist_id",
        how="left",
        validate="many_to_one",
    )
    model_data["rata_rata_penjualan_harian"] = (
        model_data["obat_id"].map(obat_sales).fillna(0.0) / total_days
    )
    model_data["estimasi_hari_habis"] = model_data["qty_masuk"] / (
        model_data["rata_rata_penjualan_harian"] + 0.01
    )
    model_data["rasio_habis_vs_exp"] = model_data["estimasi_hari_habis"] / (
        model_data["umur_exp_hari_saat_masuk"] + 1.0
    )
    model_data["umur_efektif_retur_hari"] = (
        model_data["umur_exp_hari_saat_masuk"]
        - model_data["aturan_retur_bulan"] * 30
    )
    model_data["boleh_retur"] = model_data["boleh_retur"].astype(int)
    model_data["perlu_resep"] = model_data["perlu_resep"].astype(int)

    active_stock = batch.loc[
        batch["status_akhir"].eq("aktif") & batch["sisa_akhir"].gt(0)
    ].copy()
    active_model_data = model_data.loc[
        model_data["batch_id"].isin(active_stock["batch_id"])
    ].copy()
    feature_columns = MODEL_NUM_FEATURES + MODEL_CAT_FEATURES
    missing_features = active_model_data[feature_columns].isna().sum()
    if missing_features.gt(0).any():
        raise ValueError(
            "Fitur prediksi aktif kosong: "
            f"{missing_features[missing_features.gt(0)].to_dict()}"
        )
    if not active_model_data.empty:
        active_model_data["probabilitas_risiko"] = artifact["pipeline"].predict_proba(
            active_model_data[feature_columns]
        )[:, 1]
        active_model_data["status_risiko"] = np.select(
            [
                active_model_data["probabilitas_risiko"].ge(0.70),
                active_model_data["probabilitas_risiko"].ge(0.40),
            ],
            ["tinggi", "sedang"],
            default="rendah",
        )
    else:
        active_model_data["probabilitas_risiko"] = pd.Series(dtype=float)
        active_model_data["status_risiko"] = pd.Series(dtype=str)

    status_counts = active_model_data["status_risiko"].value_counts()
    status_counts["belum_tersedia"] = int(active_stock["tanpa_exp"].sum())
    status_table = pd.DataFrame(
        [
            {
                "status_risiko": status,
                "status": STATUS_LABELS[status],
                "jumlah_batch": int(status_counts.get(status, 0)),
            }
            for status in STATUS_LABELS
        ]
    )
    status_total = int(status_table["jumlah_batch"].sum())
    status_table["persentase"] = (
        status_table["jumlah_batch"] / status_total * 100 if status_total else 0
    )

    sales_detail = sales_tx.merge(
        batch[["batch_id", "harga"]],
        on="batch_id",
        how="left",
        validate="many_to_one",
    ).merge(
        obat[["obat_id", "kategori"]],
        on="obat_id",
        how="left",
        validate="many_to_one",
    )
    if sales_detail["harga"].isna().any():
        raise ValueError("Transaksi penjualan memiliki harga beli batch yang kosong.")
    sales_detail["kategori"] = sales_detail["kategori"].fillna("Tanpa Kategori")
    sales_detail["nilai_penjualan"] = (
        sales_detail["jumlah"] * sales_detail["harga"]
    )

    selected_period = pd.Period(selected_month, freq="M")
    month_sales = sales_detail.loc[
        sales_detail["tanggal"].dt.to_period("M").eq(selected_period)
    ].copy()
    category_summary = (
        month_sales.groupby("kategori")
        .agg(
            total_penjualan=("nilai_penjualan", "sum"),
            jumlah_unit=("jumlah", "sum"),
        )
        .sort_values("total_penjualan", ascending=False)
    )

    month_range = pd.period_range(end=selected_period, periods=12, freq="M")
    sales_detail["bulan"] = sales_detail["tanggal"].dt.to_period("M")
    monthly_performance = (
        sales_detail.groupby("bulan")["nilai_penjualan"]
        .sum()
        .reindex(month_range, fill_value=0)
        .rename("total_penjualan")
        .to_frame()
    )

    month_mask = active_stock["exp"].dt.to_period("M").eq(selected_period)
    monthly_risk_data = active_model_data.loc[
        active_model_data["exp"].dt.to_period("M").eq(selected_period)
        & (
            active_model_data["status_risiko"].eq("tinggi")
            | active_model_data["lewat_batas_retur"].fillna(False)
        )
    ].copy()
    expired_candidates = active_stock.loc[month_mask].copy()
    cannot_return = (
        expired_candidates["batas_retur"].isna()
        | expired_candidates["lewat_batas_retur"].fillna(False)
        | ~expired_candidates["boleh_retur"].fillna(False)
    )
    expired_stock = expired_candidates.loc[cannot_return]

    return {
        "active_stock": active_stock,
        "active_model_data": active_model_data,
        "status_table": status_table,
        "category_summary": category_summary,
        "monthly_performance": monthly_performance,
        "monthly_risk_data": monthly_risk_data,
        "active_inventory_value": active_stock["nilai_sisa"].sum(),
        "monthly_expired_value": (
            expired_stock["sisa_akhir"] * expired_stock["harga"]
        ).sum(),
        "monthly_sales_value": month_sales["nilai_penjualan"].sum(),
        "model_name": artifact["model_name"],
        "selected_period": selected_period,
        "reference_timestamp": reference_timestamp,
    }


def _format_rupiah(value: float) -> str:
    return f"Rp {value:,.0f}".replace(",", ".")


def _format_period(period: pd.Period) -> str:
    return f"{MONTHS_ID[period.month - 1]} {period.year}"


def _render_risk_pie(status_table: pd.DataFrame, model_name: str) -> None:
    plotted = status_table.loc[status_table["jumlah_batch"].gt(0)]
    if plotted.empty:
        st.info("Belum ada batch aktif berstok yang dapat diringkas.")
        return

    fig, ax = plt.subplots(figsize=(7, 4.5))
    wedges, _, _ = ax.pie(
        plotted["jumlah_batch"],
        labels=None,
        colors=[STATUS_COLORS[status] for status in plotted["status_risiko"]],
        startangle=90,
        counterclock=False,
        autopct=lambda pct: f"{pct:.1f}%" if pct >= 3 else "",
        pctdistance=0.72,
        wedgeprops={"edgecolor": "white", "linewidth": 1.5},
    )
    ax.legend(
        wedges,
        [
            f"{row.status} - {row.jumlah_batch:,} batch"
            for row in plotted.itertuples(index=False)
        ],
        title="Status model",
        loc="center left",
        bbox_to_anchor=(1, 0.5),
        frameon=False,
    )
    ax.set_title(f"Status Risiko Batch Aktif · {model_name}")
    ax.axis("equal")
    fig.tight_layout()
    st.pyplot(fig, clear_figure=True)


def _render_dashboard(analysis: dict[str, object]) -> None:
    selected_period = analysis["selected_period"]
    month_label = _format_period(selected_period)
    monthly_performance = analysis["monthly_performance"]
    category_summary = analysis["category_summary"]

    st.markdown(
        """
        <style>
        .stApp { background: #f5f8fc; color: #0f172a; }
        .stApp h1, .stApp h2, .stApp h3, .stApp h4, .stApp p, .stApp label {
            color: #0f172a;
        }
        [data-testid="stMainBlockContainer"] {
            max-width: 100%;
            padding-left: 2rem;
            padding-right: 2rem;
        }
        [data-testid="stSidebar"] { background: #f1f5f9; }
        [data-testid="stMetric"] {
            background: #ffffff;
            border: 1px solid #e2e8f0;
            border-radius: 14px;
            padding: 14px 16px;
        }
        [data-testid="stMetricLabel"] { color: #64748b; font-weight: 700; }
        [data-testid="stMetricValue"] {
            color: #0f172a;
            font-size: clamp(1.1rem, 1.5vw, 1.5rem);
            font-weight: 800;
            white-space: normal;
        }
        [data-testid="stMetricDelta"] { font-size: 0.72rem; white-space: normal; }
        </style>
        """,
        unsafe_allow_html=True,
    )

    st.title("Analitik Persediaan & Penjualan")
    st.caption(
        "Ringkasan nilai stok aktif, risiko, kedaluwarsa, dan penjualan berdasarkan periode."
    )
    st.caption(
        f"Periode laporan: **{month_label}** · "
        f"Tanggal acuan stok: **{analysis['reference_timestamp']:%d-%m-%Y}**"
    )

    metrics = st.columns(4)
    metrics[0].metric(
        "Nilai Persediaan Aktif",
        _format_rupiah(analysis["active_inventory_value"]),
        f"{len(analysis['active_stock']):,} batch berstok",
        delta_color="off",
    )
    metrics[1].metric(
        "Jumlah Batch Berisiko",
        f"{len(analysis['monthly_risk_data']):,}",
        f"Pada periode {month_label}",
        delta_color="off",
    )
    metrics[2].metric(
        "Nilai Stok Kedaluwarsa",
        _format_rupiah(analysis["monthly_expired_value"]),
        f"Sisa stok lewat jendela retur · ED {month_label}",
        delta_color="off",
    )
    metrics[3].metric(
        "Omzet Penjualan Bulanan",
        _format_rupiah(analysis["monthly_sales_value"]),
        f"Penjualan umum & resep × harga beli batch · {month_label}",
        delta_color="off",
    )
    st.caption(
        "Nilai persediaan dan penjualan memakai harga beli batch; angka penjualan "
        "bukan omzet berdasarkan harga jual atau margin."
    )

    risk_column, trend_column = st.columns(2)
    with risk_column:
        st.markdown("#### Persentase Status Risiko Batch")
        st.caption("Distribusi status risiko seluruh batch aktif berstok.")
        _render_risk_pie(analysis["status_table"], analysis["model_name"])

    with trend_column:
        st.markdown("#### Penjualan 12 Bulan Terakhir")
        st.caption("Penjualan umum & resep × harga beli batch.")
        trend = monthly_performance["total_penjualan"]
        positions = np.arange(len(trend))
        fig, ax = plt.subplots(figsize=(8, 4.5))
        ax.plot(positions, trend.to_numpy(), marker="o", color="#059669", linewidth=2.5)
        ax.fill_between(positions, trend.to_numpy(), color="#10b981", alpha=0.1)
        ax.set_xticks(
            positions,
            [_format_period(period) for period in trend.index],
            rotation=35,
            ha="right",
        )
        ax.set_ylabel("Nilai penjualan berbasis harga beli (Rp)")
        ax.grid(axis="y", alpha=0.25)
        ax.yaxis.set_major_formatter(
            plt.FuncFormatter(lambda value, _: f"Rp {value / 1_000_000:.0f} jt")
        )
        fig.tight_layout()
        st.pyplot(fig, clear_figure=True)

    st.markdown(f"#### Penjualan per Kategori · {month_label}")
    st.caption("Penjualan umum & resep × harga beli batch, dikelompokkan menurut kategori.")
    if category_summary.empty:
        st.info(f"Belum ada transaksi keluar pada bulan {month_label}.")
    else:
        ordered = category_summary.sort_values("total_penjualan", ascending=True)
        fig, ax = plt.subplots(figsize=(12, max(4, len(ordered) * 0.32)))
        bars = ax.barh(
            ordered.index,
            ordered["total_penjualan"],
            color="#10b981",
            height=0.68,
        )
        ax.set_xlabel("Nilai penjualan (Rp; harga beli batch)")
        ax.grid(axis="x", alpha=0.22)
        ax.set_axisbelow(True)
        ax.xaxis.set_major_formatter(
            plt.FuncFormatter(lambda value, _: f"Rp {value / 1_000_000:.0f} jt")
        )
        for bar, value in zip(bars, ordered["total_penjualan"]):
            ax.annotate(
                f"Rp {value / 1_000_000:.1f} jt",
                (bar.get_width(), bar.get_y() + bar.get_height() / 2),
                xytext=(5, 0),
                textcoords="offset points",
                va="center",
                fontsize=8,
            )
        fig.tight_layout()
        st.pyplot(fig, clear_figure=True)


def main() -> None:
    st.set_page_config(
        page_title="Analitik Persediaan & Penjualan",
        page_icon="💊",
        layout="wide",
        initial_sidebar_state="expanded",
    )
    with st.sidebar:
        st.header("Filter Dashboard")
        uploaded = st.file_uploader(
            "Workbook analisis (opsional)",
            type=["xlsx"],
            help="Unggah workbook dengan empat sheet yang digunakan train_model.py.",
        )
        if uploaded is not None:
            workbook_bytes = uploaded.getvalue()
            source_name = uploaded.name
        elif NOTEBOOK_DATA_PATH.is_file():
            workbook_bytes = NOTEBOOK_DATA_PATH.read_bytes()
            source_name = NOTEBOOK_DATA_PATH.name
        elif REFERENCE_DATA_PATH.is_file():
            workbook_bytes = REFERENCE_DATA_PATH.read_bytes()
            source_name = REFERENCE_DATA_PATH.name
            st.warning(
                "Workbook ekspor notebook belum ditemukan. Sedang memakai workbook "
                "referensi; jalankan cell ekspor notebook untuk memperbaruinya."
            )
        else:
            st.error("Workbook tidak ditemukan. Jalankan notebook analisis atau unggah file Excel.")
            st.stop()

        reference_date = st.date_input(
            "Tanggal acuan stok",
            value=date(2026, 11, 1),
        )
        st.caption(f"Sumber data: `{source_name}`")

    if not MODEL_PATH.is_file():
        st.error(f"Model risiko tidak ditemukan: `{MODEL_PATH}`")
        st.stop()

    try:
        tables = read_training_workbook(workbook_bytes)
        transaction_dates = pd.to_datetime(
            tables["07_transaksi_keluar"]["tanggal"], errors="coerce"
        ).dropna()
        if transaction_dates.empty:
            raise ValueError("Workbook tidak memiliki tanggal transaksi yang valid.")
        periods = pd.period_range(
            transaction_dates.min().to_period("M"),
            transaction_dates.max().to_period("M"),
            freq="M",
        )
    except (
        ValueError,
        KeyError,
        OSError,
        zipfile.BadZipFile,
        pd.errors.ParserError,
    ) as error:
        st.error(f"Workbook analisis tidak dapat dibaca: {error}")
        st.stop()

    with st.sidebar:
        selected_month = st.selectbox(
            "Bulan laporan",
            options=[str(period) for period in periods],
            index=len(periods) - 1,
            format_func=lambda value: _format_period(pd.Period(value, freq="M")),
        )

    try:
        artifact = read_model(str(MODEL_PATH), MODEL_PATH.stat().st_mtime)
        dashboard_data = build_dashboard_data(
            tables,
            artifact,
            selected_month,
            pd.Timestamp(reference_date),
        )
    except (FileNotFoundError, ValueError, KeyError, OSError, ImportError) as error:
        st.error(f"Dashboard tidak dapat dimuat: {error}")
        st.stop()

    _render_dashboard(dashboard_data)


if __name__ == "__main__":
    main()
