"""Feature engineering, label, dan split data bersama untuk layanan risiko SIMAAF.

Modul ini adalah satu-satunya sumber kebenaran untuk:
- kontrak 13 fitur yang juga dipakai `main.py::_bangun_baris`,
- fitur turunan (nilai_masuk, estimasi_hari_habis, rasio_habis_vs_exp,
  umur_efektif_retur_hari),
- `rata_rata_penjualan_harian` yang hanya memakai penjualan normal
  SEBELUM tanggal masuk batch (bebas temporal leakage),
- target label dan time-based split Latih/Uji.

Dipakai oleh `train_model.py` dan `evaluasi_model.py` agar keduanya konsisten.
"""

from pathlib import Path

import numpy as np
import pandas as pd

BASE_DIR = Path(__file__).resolve().parent
DATA_CANDIDATES = [
    BASE_DIR / "data-apotek-bersih-notebook.xlsx",
    BASE_DIR / "data-apotek-bersih.xlsx",
    BASE_DIR.parent / "data-apotek-bersih.xlsx",
]

# Akhir periode simulasi dan batas time-based split.
SIM_END = pd.Timestamp("2026-10-31")
TRAIN_END = pd.Timestamp("2026-07-31")
TEST_START = pd.Timestamp("2026-08-01")

# Kontrak 13 fitur -- HARUS sama dengan main.py::_bangun_baris (urutan numerik
# dan kategorikal juga sama agar pipeline model menerima DataFrame yang benar).
NUM_FEATURES = [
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
CAT_FEATURES = ["kategori", "satuan"]
ALL_FEATURES = NUM_FEATURES + CAT_FEATURES

# Hanya transaksi penjualan normal; retur & kedaluwarsa bukan penjualan.
SALES_TYPES = ("umum", "resep")


def resolve_data_path(explicit=None) -> Path:
    if explicit:
        kandidat = [Path(explicit), BASE_DIR / explicit, BASE_DIR.parent / explicit]
        for p in kandidat:
            if p.exists():
                return p
    for p in DATA_CANDIDATES:
        if p.exists():
            return p
    raise FileNotFoundError(
        "File 'data-apotek-bersih.xlsx' tidak ditemukan di folder ai-service/ maupun folder proyek."
    )


def load_tables(path=None):
    """Baca sheet yang diperlukan; tanggal dinormalisasi ke pandas Timestamp."""
    xls = pd.ExcelFile(resolve_data_path(path))
    obat = pd.read_excel(xls, "04_obat")
    batch = pd.read_excel(xls, "06_batch")
    transaksi = pd.read_excel(xls, "07_transaksi_keluar")
    if "08_retur" in xls.sheet_names:
        retur = pd.read_excel(xls, "08_retur")
    else:
        # Workbook hasil ekspor notebook bisa tidak membawa sheet retur;
        # turunkan daftar batch retur dari transaksi keluar berjenis "retur".
        retur = pd.DataFrame(
            {"batch_id": transaksi.loc[transaksi["jenis"] == "retur", "batch_id"].unique()}
        )

    for kolom in ("tgl_masuk", "exp", "batas_retur"):
        batch[kolom] = pd.to_datetime(batch[kolom])
    transaksi["tanggal"] = pd.to_datetime(transaksi["tanggal"])
    if "tanggal_retur" in retur.columns:
        retur["tanggal_retur"] = pd.to_datetime(retur["tanggal_retur"])
    return obat, batch, transaksi, retur


def hitung_rata_penjualan_historis(batch_df: pd.DataFrame, transaksi: pd.DataFrame) -> pd.DataFrame:
    """Rata-rata penjualan normal harian per batch, hanya dari masa SEBELUM batch masuk.

    - Transaksi yang dihitung hanya `jenis` in ('umum', 'resep'); retur dan
      kedaluwarsa tidak dianggap penjualan.
    - Untuk setiap batch, jendela observasi = tanggal transaksi normal pertama
      obat tersebut sampai H-1 `tgl_masuk` batch (tanggal == tgl_masuk tidak ikut).
    - Obat/batch tanpa riwayat penjualan sebelum tanggal masuk mendapat 0.0
      (setara obat baru, sama seperti backend mengirim 0.0).
    """
    sales = transaksi[transaksi["jenis"].isin(SALES_TYPES)].copy()
    if sales.empty:
        hasil = batch_df[["batch_id"]].copy()
        hasil["rata_rata_penjualan_harian"] = 0.0
        return hasil

    harian = (
        sales.groupby(["obat_id", "tanggal"], as_index=False)["jumlah"]
        .sum()
        .sort_values("tanggal")
    )
    harian["kumulatif"] = harian.groupby("obat_id")["jumlah"].cumsum()
    tanggal_pertama = harian.groupby("obat_id")["tanggal"].min()

    kiri = (
        batch_df[["batch_id", "obat_id", "tgl_masuk"]]
        .sort_values("tgl_masuk")
        .reset_index(drop=True)
    )
    cocok = pd.merge_asof(
        kiri,
        harian[["obat_id", "tanggal", "kumulatif"]],
        left_on="tgl_masuk",
        right_on="tanggal",
        by="obat_id",
        direction="backward",
        allow_exact_matches=False,
    )
    cocok["tanggal_pertama"] = cocok["obat_id"].map(tanggal_pertama)
    umur_pengamatan = (cocok["tgl_masuk"] - cocok["tanggal_pertama"]).dt.days
    pembagi = umur_pengamatan.where(umur_pengamatan > 0)
    cocok["rata_rata_penjualan_harian"] = (
        (cocok["kumulatif"].fillna(0.0) / pembagi).fillna(0.0).clip(lower=0.0)
    )
    return cocok[["batch_id", "rata_rata_penjualan_harian"]]


def tambah_fitur_turunan(df: pd.DataFrame) -> pd.DataFrame:
    """Hitung 4 fitur turunan persis seperti main.py::_bangun_baris."""
    df = df.copy()
    df["nilai_masuk"] = df["qty_masuk"] * df["harga"]
    df["estimasi_hari_habis"] = df["qty_masuk"] / (df["rata_rata_penjualan_harian"] + 0.01)
    df["rasio_habis_vs_exp"] = df["estimasi_hari_habis"] / (df["umur_exp_hari_saat_masuk"] + 1.0)
    df["umur_efektif_retur_hari"] = df["umur_exp_hari_saat_masuk"] - (df["aturan_retur_bulan"] * 30)
    df["boleh_retur"] = df["boleh_retur"].astype(int)
    df["perlu_resep"] = df["perlu_resep"].astype(int)
    return df


def siapkan_dataset(path=None) -> pd.DataFrame:
    """Gabungkan fitur + label untuk batch yang sudah melewati cutoff_date.

    Label `is_risk` = 1 bila pada cutoff_date (batas retur untuk batch yang
    boleh diretur, selain itu tanggal kedaluwarsa) masih ada sisa stok, atau
    batch pernah tercatat diretur di sheet 08_retur.
    """
    obat, batch, transaksi, retur = load_tables(path)

    df = batch[(batch["tanpa_exp"] == False) & (batch["umur_exp_hari_saat_masuk"] > 0)].copy()
    df = df.merge(
        obat[["obat_id", "kategori", "satuan", "perlu_resep"]],
        on="obat_id",
        how="left",
    )

    df = df.merge(hitung_rata_penjualan_historis(df, transaksi), on="batch_id", how="left")
    df["rata_rata_penjualan_harian"] = df["rata_rata_penjualan_harian"].fillna(0.0)
    df = tambah_fitur_turunan(df)

    df["cutoff_date"] = pd.to_datetime(
        np.where(df["boleh_retur"].astype(bool), df["batas_retur"], df["exp"])
    )

    # Hanya penjualan normal yang dihitung sebagai keluar sebelum cutoff.
    penjualan = transaksi[transaksi["jenis"].isin(SALES_TYPES)]
    gabung = penjualan.merge(df[["batch_id", "cutoff_date"]], on="batch_id", how="inner")
    keluar = (
        gabung[gabung["tanggal"] <= gabung["cutoff_date"]]
        .groupby("batch_id")["jumlah"]
        .sum()
    )
    df["keluar_sebelum_cutoff"] = df["batch_id"].map(keluar).fillna(0)
    df["sisa_saat_cutoff"] = df["qty_masuk"] - df["keluar_sebelum_cutoff"]

    retur_ids = set(retur["batch_id"])
    df["is_risk"] = (
        (df["sisa_saat_cutoff"] > 0) | df["batch_id"].isin(retur_ids)
    ).astype(int)

    # Bias right-censoring: hanya batch yang cutoff-nya sudah terlewati.
    return df[df["cutoff_date"] <= SIM_END].copy()


def split_berdasarkan_waktu(df: pd.DataFrame):
    """Time-based split: Latih cutoff <= 2026-07-31, Uji Agustus-Oktober 2026."""
    latih = df[df["cutoff_date"] <= TRAIN_END].copy()
    uji = df[(df["cutoff_date"] >= TEST_START) & (df["cutoff_date"] <= SIM_END)].copy()
    return latih, uji


def fitur_dan_target(df: pd.DataFrame):
    return df[ALL_FEATURES].copy(), df["is_risk"].copy()


def ringkasan_data(df: pd.DataFrame) -> dict:
    return {
        "total_batch": int(len(df)),
        "berisiko": int(df["is_risk"].sum()),
        "persen_berisiko": round(float(df["is_risk"].mean() * 100), 2) if len(df) else 0.0,
        "tanpa_riwayat_penjualan": int((df["rata_rata_penjualan_harian"] == 0).sum()),
        "tanggal_awal_cutoff": df["cutoff_date"].min().strftime("%Y-%m-%d") if len(df) else None,
        "tanggal_akhir_cutoff": df["cutoff_date"].max().strftime("%Y-%m-%d") if len(df) else None,
    }
