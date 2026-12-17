import React, { useState, useRef, useEffect } from 'react';
import {
  FileText,
  FileType2,
  FileSpreadsheet,
  Table,
  Download,
  FileJson,
  Printer,
  CheckCircle2,
} from 'lucide-react';

const EXPORT_FORMATS = [
  {
    id: 'pdf',
    label: 'PDF',
    ext: '.pdf',
    icon: FileText,
    toneClass:
      'border-rose-200/90 bg-rose-50/75 hover:bg-rose-100/80 text-rose-700',
  },
  {
    id: 'word',
    label: 'Word',
    ext: '.docx',
    icon: FileType2,
    toneClass:
      'border-blue-200/90 bg-blue-50/75 hover:bg-blue-100/80 text-blue-700',
  },
  {
    id: 'excel',
    label: 'Excel',
    ext: '.xls',
    icon: FileSpreadsheet,
    toneClass:
      'border-emerald-200/90 bg-emerald-50/75 hover:bg-emerald-100/80 text-emerald-700',
  },
  {
    id: 'xlsx',
    label: 'XLSX',
    ext: '.xlsx',
    icon: Table,
    toneClass:
      'border-teal-200/90 bg-teal-50/75 hover:bg-teal-100/80 text-teal-700',
  },
  {
    id: 'csv',
    label: 'CSV',
    ext: '.csv',
    icon: Download,
    toneClass:
      'border-sky-200/90 bg-sky-50/75 hover:bg-sky-100/80 text-sky-700',
  },
  {
    id: 'json',
    label: 'JSON',
    ext: '.json',
    icon: FileJson,
    toneClass:
      'border-amber-200/90 bg-amber-50/75 hover:bg-amber-100/80 text-amber-800',
  },
  {
    id: 'print',
    label: 'Cetak',
    ext: '',
    icon: Printer,
    toneClass:
      'border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700',
  },
];

/**
 * Toolbar tombol ekspor berbagai format dokumen untuk laporan dan ringkasan apotek.
 */
export function ExportButtonsBar({
  title = 'Ekspor Dokumen & Laporan',
  subtitle = 'Pilih format ekspor yang dibutuhkan.',
  onExportCsv,
  csvTestId,
  disabled = false,
  className = '',
  embedded = false,
}) {
  const [feedback, setFeedback] = useState('');
  const timerRef = useRef(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  const showNotice = (msg) => {
    setFeedback(msg);
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => setFeedback(''), 4000);
  };

  const handleClick = (fmt) => {
    if (disabled) return;
    if (fmt.id === 'csv' && typeof onExportCsv === 'function') {
      onExportCsv();
      showNotice('File ekspor CSV (.csv) sedang diunduh.');
      return;
    }
    const extSuffix = fmt.ext ? ` (${fmt.ext})` : '';
    showNotice(
      `Tombol Ekspor ${fmt.label}${extSuffix} siap — integrasi proses backend menyusul.`
    );
  };

  return (
    <section
      data-testid="export-buttons-bar"
      className={
        embedded
          ? `space-y-3 ${className}`
          : `bg-white/95 rounded-2xl border border-slate-200/85 px-3 py-2.5 sm:px-4 sm:py-3 shadow-[0_1px_3px_rgba(15,23,42,0.03)] space-y-2 ${className}`
      }
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        {!embedded && (
          <div className="min-w-0">
            <h3 className="text-xs font-extrabold text-slate-900">{title}</h3>
            {subtitle && (
              <p className="text-[11px] text-slate-500 mt-0.5">{subtitle}</p>
            )}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-1.5">
          {EXPORT_FORMATS.map((fmt) => {
            const Icon = fmt.icon;
            return (
              <button
                key={fmt.id}
                type="button"
                data-testid={fmt.id === 'csv' && csvTestId ? csvTestId : `export-btn-${fmt.id}`}
                disabled={disabled}
                onClick={() => handleClick(fmt)}
                className={`inline-flex items-center gap-1 h-8 px-2.5 rounded-xl border text-[11px] font-bold transition active:scale-95 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${fmt.toneClass}`}
                title={`Ekspor ${fmt.label}${fmt.ext ? ` (${fmt.ext})` : ''}`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span>{fmt.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {feedback && (
        <div
          data-testid="export-feedback"
          className="px-2.5 py-1.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] font-semibold flex items-center gap-1.5"
        >
          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
          <span>{feedback}</span>
        </div>
      )}
    </section>
  );
}
