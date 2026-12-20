"""Evaluasi akurasi OCR faktur terhadap ground truth (label manual).

Cara pakai (dari folder ai-service):
    # memanggil Gemini sungguhan untuk tiap gambar di folder evaluasi
    python evaluasi_ocr.py --dir ocr_eval --output OCR_EVALUASI.md

    # menilai ulang memakai prediksi yang sudah pernah disimpan (tanpa kuota)
    python evaluasi_ocr.py --dir ocr_eval --offline --output OCR_EVALUASI.md

Format `ocr_eval/ground_truth.json`:
{
  "test_faktur.png": {
    "nama_supplier": "PT KIMIA FARMA TRADING (PBF)",
    "no_faktur": "INV-2026-00981",
    "tanggal_faktur": "2026-12-06",
    "total_faktur": 310000,
    "items": [
      {"nama_obat": "Paracetamol 500mg", "no_batch": "B2409A",
       "tanggal_expired": "2027-12-01", "qty_masuk": 10, "harga_satuan": 25000}
    ]
  }
}

Skrip ini tidak mengubah model atau layanan; hanya mengukur:
- akurasi field header (supplier, no faktur, tanggal, total),
- item recall / precision / F1 (item yang terlewat atau berlebih),
- akurasi per field item (nama, batch, ED, qty, harga).
"""

from __future__ import annotations

import argparse
import json
import re
import unicodedata
from pathlib import Path
from typing import Any

BASE_DIR = Path(__file__).resolve().parent
DEFAULT_EVAL_DIR = BASE_DIR / "ocr_eval"
DEFAULT_OUTPUT = BASE_DIR / "OCR_EVALUASI.md"

HEADER_FIELDS = ("nama_supplier", "no_faktur", "tanggal_faktur", "total_faktur")
ITEM_FIELDS = ("nama_obat", "no_batch", "tanggal_expired", "qty_masuk", "harga_satuan")
NUMERIC_FIELDS = {"total_faktur", "qty_masuk", "harga_satuan"}
DATE_FIELDS = {"tanggal_faktur", "tanggal_expired"}


def normalisasi_teks(value: Any) -> str:
    teks = unicodedata.normalize("NFKD", str(value or ""))
    teks = teks.encode("ascii", "ignore").decode("ascii").lower()
    teks = re.sub(r"[^a-z0-9]+", " ", teks)
    return re.sub(r"\s+", " ", teks).strip()


def normalisasi_tanggal(value: Any) -> str:
    teks = str(value or "").strip()
    if not teks:
        return ""
    m = re.match(r"^(\d{4})-(\d{1,2})-(\d{1,2})", teks)
    if m:
        return f"{m.group(1)}-{int(m.group(2)):02d}-{int(m.group(3)):02d}"
    m = re.match(r"^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$", teks)
    if m:
        return f"{m.group(3)}-{int(m.group(2)):02d}-{int(m.group(1)):02d}"
    return teks.lower()


def normalisasi_angka(value: Any):
    if value is None or value == "":
        return None
    if isinstance(value, (int, float)):
        return float(value)
    teks = str(value).strip().replace("Rp", "").replace(" ", "")
    if "," in teks and "." in teks:
        teks = teks.replace(".", "").replace(",", ".")
    elif "," in teks:
        teks = teks.replace(",", ".")
    try:
        return float(teks)
    except ValueError:
        return None


def field_cocok(field: str, pred: Any, gt: Any) -> bool:
    if field in NUMERIC_FIELDS:
        p, g = normalisasi_angka(pred), normalisasi_angka(gt)
        if g is None:
            return p is None
        if p is None:
            return False
        return abs(p - g) <= max(0.01, abs(g) * 0.0001)
    if field in DATE_FIELDS:
        p, g = normalisasi_tanggal(pred), normalisasi_tanggal(gt)
        return p == g
    if field == "nama_supplier":
        p, g = normalisasi_teks(pred), normalisasi_teks(gt)
        if not g:
            return not p
        return bool(p) and (p == g or p in g or g in p)
    if field in ("nama_obat", "no_batch"):
        p = re.sub(r"\s+", "", normalisasi_teks(pred))
        g = re.sub(r"\s+", "", normalisasi_teks(gt))
        if not g:
            return not p
        return bool(p) and (p == g or p in g or g in p)
    p, g = normalisasi_teks(pred), normalisasi_teks(gt)
    return p == g


def cocokkan_item(pred_items: list[dict], gt_items: list[dict]):
    """Greedy matching: utamakan nama+batch sama, lalu nama obat sama."""
    pred_sisa = set(range(len(pred_items)))
    pasangan = []
    unmatched_gt = []
    for gi, gt in enumerate(gt_items):
        kandidat = None
        for pi in sorted(pred_sisa):
            pred = pred_items[pi]
            if field_cocok("nama_obat", pred.get("nama_obat"), gt.get("nama_obat")) and field_cocok(
                "no_batch", pred.get("no_batch"), gt.get("no_batch")
            ):
                kandidat = pi
                break
        if kandidat is None:
            for pi in sorted(pred_sisa):
                if field_cocok("nama_obat", pred_items[pi].get("nama_obat"), gt.get("nama_obat")):
                    kandidat = pi
                    break
        if kandidat is None:
            unmatched_gt.append(gi)
        else:
            pred_sisa.remove(kandidat)
            pasangan.append((gi, kandidat))
    return pasangan, unmatched_gt, sorted(pred_sisa)


def evaluasi_satu(pred: dict, gt: dict) -> dict:
    pred = pred or {}
    header_detail = {}
    for field in HEADER_FIELDS:
        if gt.get(field) is not None and gt.get(field) != "":
            header_detail[field] = field_cocok(field, pred.get(field), gt.get(field))

    gt_items = gt.get("items") or []
    pred_items = pred.get("items") or []
    pasangan, gt_kurang, pred_lebih = cocokkan_item(pred_items, gt_items)

    field_detail = {f: {"benar": 0, "total": 0} for f in ITEM_FIELDS}
    for gi, pi in pasangan:
        gt_item, pred_item = gt_items[gi], pred_items[pi]
        for field in ITEM_FIELDS:
            if gt_item.get(field) is None or gt_item.get(field) == "":
                continue
            field_detail[field]["total"] += 1
            if field_cocok(field, pred_item.get(field), gt_item.get(field)):
                field_detail[field]["benar"] += 1

    tp = len(pasangan)
    fp = len(pred_lebih)
    fn = len(gt_kurang)
    precision = tp / (tp + fp) if (tp + fp) else 0.0
    recall = tp / (tp + fn) if (tp + fn) else 0.0
    f1 = (2 * precision * recall / (precision + recall)) if (precision + recall) else 0.0

    return {
        "header_detail": header_detail,
        "item_tp": tp,
        "item_fp": fp,
        "item_fn": fn,
        "item_precision": precision,
        "item_recall": recall,
        "item_f1": f1,
        "gt_tersisa": [gt_items[i].get("nama_obat") for i in gt_kurang],
        "pred_berlebih": [pred_items[i].get("nama_obat") for i in pred_lebih],
        "field_detail": field_detail,
    }


def ringkas_hasil(per_gambar: dict[str, dict]) -> dict:
    header_benar = header_total = 0
    tp = fp = fn = 0
    field_total = {f: {"benar": 0, "total": 0} for f in ITEM_FIELDS}
    for hasil in per_gambar.values():
        for ok in hasil["header_detail"].values():
            header_total += 1
            header_benar += int(ok)
        tp += hasil["item_tp"]
        fp += hasil["item_fp"]
        fn += hasil["item_fn"]
        for field in ITEM_FIELDS:
            field_total[field]["benar"] += hasil["field_detail"][field]["benar"]
            field_total[field]["total"] += hasil["field_detail"][field]["total"]
    precision = tp / (tp + fp) if (tp + fp) else 0.0
    recall = tp / (tp + fn) if (tp + fn) else 0.0
    f1 = (2 * precision * recall / (precision + recall)) if (precision + recall) else 0.0
    return {
        "jumlah_gambar": len(per_gambar),
        "header_benar": header_benar,
        "header_total": header_total,
        "item_tp": tp,
        "item_fp": fp,
        "item_fn": fn,
        "item_precision": precision,
        "item_recall": recall,
        "item_f1": f1,
        "field_total": field_total,
    }


def baca_gambar(image_path: Path) -> dict:
    from ocr_service import extract_faktur_from_image

    suffix = image_path.suffix.lower()
    mime = {
        ".png": "image/png",
        ".jpg": "image/jpeg",
        ".jpeg": "image/jpeg",
        ".webp": "image/webp",
        ".pdf": "application/pdf",
    }.get(suffix, "image/jpeg")
    return extract_faktur_from_image(image_path.read_bytes(), mime_type=mime)


def jalankan_evaluasi(
    eval_dir: Path = DEFAULT_EVAL_DIR,
    offline: bool = False,
    simpan_prediksi: bool = False,
) -> tuple[dict, dict]:
    gt_path = eval_dir / "ground_truth.json"
    if not gt_path.exists():
        raise FileNotFoundError(f"Ground truth tidak ditemukan: {gt_path}")
    ground_truth = json.loads(gt_path.read_text(encoding="utf-8"))
    pred_dir = eval_dir / "predictions"
    per_gambar = {}
    prediksi_mentah = {}

    for nama, gt in ground_truth.items():
        kandidat = [eval_dir / nama, BASE_DIR / nama]
        image_path = next((p for p in kandidat if p.exists()), None)
        pred_path = pred_dir / f"{Path(nama).stem}.json"

        pred = None
        if offline:
            if pred_path.exists():
                pred = json.loads(pred_path.read_text(encoding="utf-8"))
            else:
                raise FileNotFoundError(f"Prediksi offline tidak ada: {pred_path}")
        elif image_path is not None:
            pred = baca_gambar(image_path)
            if simpan_prediksi:
                pred_dir.mkdir(parents=True, exist_ok=True)
                pred_path.write_text(json.dumps(pred, ensure_ascii=False, indent=2), encoding="utf-8")
        else:
            raise FileNotFoundError(f"Gambar untuk '{nama}' tidak ditemukan di {eval_dir} atau {BASE_DIR}")

        prediksi_mentah[nama] = pred
        per_gambar[nama] = evaluasi_satu(pred, gt)

    return per_gambar, ringkas_hasil(per_gambar)


def buat_markdown(per_gambar: dict, ringkasan: dict) -> str:
    def persen(n, d):
        return f"{(100.0 * n / d):.1f}%" if d else "-"

    lines = [
        "# Evaluasi Akurasi OCR Faktur",
        "",
        "Dihasilkan oleh `evaluasi_ocr.py` dari `ocr_eval/ground_truth.json`.",
        "",
        "## Ringkasan",
        f"- Jumlah gambar uji: **{ringkasan['jumlah_gambar']}**",
        f"- Akurasi field header: **{persen(ringkasan['header_benar'], ringkasan['header_total'])}** "
        f"({ringkasan['header_benar']}/{ringkasan['header_total']})",
        f"- Item: TP={ringkasan['item_tp']}, FP={ringkasan['item_fp']}, FN={ringkasan['item_fn']}",
        f"- Item recall: **{persen(ringkasan['item_tp'], ringkasan['item_tp'] + ringkasan['item_fn'])}**, "
        f"precision: **{persen(ringkasan['item_tp'], ringkasan['item_tp'] + ringkasan['item_fp'])}**, "
        f"F1: **{ringkasan['item_f1']:.3f}**",
        "",
        "| Gambar | Header benar | Item P / R / F1 | Catatan |",
        "| :--- | :---: | :---: | :--- |",
    ]
    for nama, h in per_gambar.items():
        hb = sum(1 for v in h["header_detail"].values() if v)
        ht = len(h["header_detail"])
        catatan = []
        if h["gt_tersisa"]:
            catatan.append("terlewat: " + ", ".join(str(x) for x in h["gt_tersisa"]))
        if h["pred_berlebih"]:
            catatan.append("berlebih: " + ", ".join(str(x) for x in h["pred_berlebih"]))
        lines.append(
            f"| {nama} | {persen(hb, ht)} ({hb}/{ht}) | "
            f"{h['item_precision']:.2f} / {h['item_recall']:.2f} / {h['item_f1']:.2f} | "
            f"{'; '.join(catatan) or '-'} |"
        )

    lines.extend(
        [
            "",
            "## Akurasi per Field Item",
            "",
            "| Field | Benar | Total | Akurasi |",
            "| :--- | :---: | :---: | :---: |",
        ]
    )
    for field in ITEM_FIELDS:
        d = ringkasan["field_total"][field]
        lines.append(f"| `{field}` | {d['benar']} | {d['total']} | {persen(d['benar'], d['total'])} |")
    lines.append("")
    return "\n".join(lines)


def main():
    parser = argparse.ArgumentParser(description="Evaluasi akurasi OCR faktur terhadap ground truth")
    parser.add_argument("--dir", default=str(DEFAULT_EVAL_DIR), help="Folder berisi ground_truth.json dan gambar")
    parser.add_argument("--offline", action="store_true", help="Pakai prediksi tersimpan di <dir>/predictions")
    parser.add_argument("--simpan-prediksi", action="store_true", help="Simpan hasil OCR ke <dir>/predictions")
    parser.add_argument("--output", default=None, help="Tulis laporan Markdown ke path ini")
    args = parser.parse_args()

    eval_dir = Path(args.dir)
    if not eval_dir.is_absolute():
        eval_dir = (Path.cwd() / eval_dir).resolve()

    per_gambar, ringkasan = jalankan_evaluasi(
        eval_dir=eval_dir,
        offline=args.offline,
        simpan_prediksi=args.simpan_prediksi,
    )
    markdown = buat_markdown(per_gambar, ringkasan)
    print(markdown)
    if args.output:
        Path(args.output).write_text(markdown, encoding="utf-8")
        print(f"\nLaporan ditulis ke: {args.output}")


if __name__ == "__main__":
    main()
