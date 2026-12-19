function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatPrintTimestamp() {
  return new Date().toLocaleString('id-ID', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export async function exportToPdf({
  filename,
  title = 'Laporan & Audit SIMAAF',
  subtitle = 'Apotek Asahan Farma',
  headers = [],
  rows = [],
}) {
  const [{ jsPDF }, { autoTable }] = await Promise.all([
    import('jspdf'),
    import('jspdf-autotable'),
  ]);

  const orientation = headers.length > 6 ? 'landscape' : 'portrait';
  const doc = new jsPDF({ orientation, unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.setTextColor(6, 78, 59);
  doc.text('SIMAAF — APOTEK ASAHAN FARMA', 14, 14);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  doc.text(String(title), 14, 20);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(100, 116, 139);
  doc.text(`${subtitle} • Dicetak ${formatPrintTimestamp()} • ${rows.length} baris`, 14, 25);

  autoTable(doc, {
    startY: 29,
    head: [headers],
    body: rows.map((r) => r.map((cell) => String(cell ?? ''))),
    styles: {
      fontSize: headers.length > 8 ? 7 : 8,
      cellPadding: 2,
      textColor: [30, 41, 59],
      lineColor: [226, 232, 240],
      lineWidth: 0.1,
      overflow: 'linebreak',
    },
    headStyles: {
      fillColor: [5, 150, 105],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      halign: 'left',
    },
    alternateRowStyles: {
      fillColor: [248, 250, 252],
    },
    margin: { top: 29, left: 14, right: 14, bottom: 14 },
    didDrawPage: (data) => {
      const pageCount = doc.internal.getNumberOfPages();
      doc.setFontSize(7.5);
      doc.setTextColor(148, 163, 184);
      doc.text(
        `Halaman ${data.pageNumber} dari ${pageCount}`,
        pageWidth - 14,
        doc.internal.pageSize.getHeight() - 7,
        { align: 'right' }
      );
    },
  });

  const finalName = filename.endsWith('.pdf') ? filename : `${filename}.pdf`;
  doc.save(finalName);
}

export async function exportToExcelWorkbook({
  filename,
  sheetName = 'Laporan',
  headers = [],
  rows = [],
  bookType = 'xlsx',
}) {
  const XLSX = await import('xlsx');
  const aoa = [headers, ...rows];
  const worksheet = XLSX.utils.aoa_to_sheet(aoa);

  worksheet['!cols'] = headers.map((h, colIdx) => {
    let maxLen = String(h ?? '').length;
    for (const row of rows) {
      const len = String(row[colIdx] ?? '').length;
      if (len > maxLen) maxLen = len;
    }
    return { wch: Math.min(42, Math.max(10, maxLen + 3)) };
  });

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, sheetName.slice(0, 31));

  const isLegacyXls = bookType === 'xls' || bookType === 'biff8';
  const actualType = isLegacyXls ? 'biff8' : 'xlsx';
  const ext = isLegacyXls ? '.xls' : '.xlsx';
  const mime = isLegacyXls
    ? 'application/vnd.ms-excel'
    : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

  const buffer = XLSX.write(workbook, { bookType: actualType, type: 'array' });
  const finalName = filename.replace(/\.(xlsx|xls)$/i, '') + ext;
  downloadBlob(new Blob([buffer], { type: mime }), finalName);
}

export async function exportToWordDocx({
  filename,
  title = 'Laporan & Audit SIMAAF',
  subtitle = 'Apotek Asahan Farma',
  headers = [],
  rows = [],
}) {
  const docx = await import('docx');
  const {
    Document,
    Packer,
    Paragraph,
    TextRun,
    Table,
    TableRow,
    TableCell,
    WidthType,
    PageOrientation,
    BorderStyle,
    ShadingType,
  } = docx;

  const isLandscape = headers.length > 6;
  const thinBorder = { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' };
  const cellBorders = {
    top: thinBorder,
    bottom: thinBorder,
    left: thinBorder,
    right: thinBorder,
  };

  const headerRow = new TableRow({
    tableHeader: true,
    children: headers.map(
      (h) =>
        new TableCell({
          borders: cellBorders,
          shading: { type: ShadingType.CLEAR, color: 'auto', fill: '059669' },
          children: [
            new Paragraph({
              children: [
                new TextRun({
                  text: String(h ?? ''),
                  bold: true,
                  color: 'FFFFFF',
                  size: 16,
                }),
              ],
            }),
          ],
        })
    ),
  });

  const bodyRows = rows.map(
    (row, idx) =>
      new TableRow({
        children: row.map(
          (cell) =>
            new TableCell({
              borders: cellBorders,
              ...(idx % 2 === 1
                ? { shading: { type: ShadingType.CLEAR, color: 'auto', fill: 'F8FAFC' } }
                : {}),
              children: [
                new Paragraph({
                  children: [
                    new TextRun({
                      text: String(cell ?? ''),
                      color: '1E293B',
                      size: 16,
                    }),
                  ],
                }),
              ],
            })
        ),
      })
  );

  const doc = new Document({
    sections: [
      {
        properties: {
          page: {
            size: {
              orientation: isLandscape ? PageOrientation.LANDSCAPE : PageOrientation.PORTRAIT,
            },
            margin: { top: 720, bottom: 720, left: 720, right: 720 },
          },
        },
        children: [
          new Paragraph({
            children: [
              new TextRun({
                text: 'SIMAAF — APOTEK ASAHAN FARMA',
                bold: true,
                color: '064E3B',
                size: 24,
              }),
            ],
          }),
          new Paragraph({
            spacing: { before: 80, after: 40 },
            children: [
              new TextRun({
                text: String(title),
                bold: true,
                color: '0F172A',
                size: 22,
              }),
            ],
          }),
          new Paragraph({
            spacing: { after: 200 },
            children: [
              new TextRun({
                text: `${subtitle} • Dicetak ${formatPrintTimestamp()} • ${rows.length} baris`,
                color: '64748B',
                size: 18,
              }),
            ],
          }),
          new Table({
            width: { size: 100, type: WidthType.PERCENTAGE },
            rows: [headerRow, ...bodyRows],
          }),
        ],
      },
    ],
  });

  const blob = await Packer.toBlob(doc);
  const finalName = filename.endsWith('.docx') ? filename : `${filename}.docx`;
  downloadBlob(blob, finalName);
}

export function exportToJsonFile({
  filename,
  title = 'Laporan & Audit SIMAAF',
  subtitle = 'Apotek Asahan Farma',
  headers = [],
  rows = [],
  records = null,
}) {
  const mappedRows = Array.isArray(records)
    ? records
    : rows.map((row) =>
        Object.fromEntries(headers.map((h, idx) => [String(h), row[idx] ?? null]))
      );

  const payload = {
    aplikasi: 'SIMAAF Apotek Asahan Farma',
    judul: title,
    keterangan: subtitle,
    diekspor_pada: new Date().toISOString(),
    total_baris: mappedRows.length,
    data: mappedRows,
  };

  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: 'application/json;charset=utf-8;',
  });
  const finalName = filename.endsWith('.json') ? filename : `${filename}.json`;
  downloadBlob(blob, finalName);
}

export function printTableDocument({
  title = 'Laporan & Audit SIMAAF',
  subtitle = 'Apotek Asahan Farma',
  headers = [],
  rows = [],
}) {
  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  document.body.appendChild(iframe);

  const headHtml = headers.map((h) => `<th>${escapeHtml(h)}</th>`).join('');
  const bodyHtml = rows
    .map(
      (row) =>
        `<tr>${row.map((cell) => `<td>${escapeHtml(cell)}</td>`).join('')}</tr>`
    )
    .join('');

  const html = `<!doctype html>
<html lang="id">
<head>
<meta charset="utf-8" />
<title>${escapeHtml(title)}</title>
<style>
  @page { size: ${headers.length > 6 ? 'landscape' : 'portrait'}; margin: 12mm; }
  body { font-family: system-ui, -apple-system, sans-serif; color: #0f172a; margin: 0; font-size: 11px; }
  .brand { font-size: 13px; font-weight: 800; color: #064e3b; letter-spacing: 0.02em; }
  h1 { font-size: 15px; margin: 4px 0 2px; }
  .meta { font-size: 10px; color: #475569; margin-bottom: 10px; }
  table { width: 100%; border-collapse: collapse; }
  th, td { border: 1px solid #cbd5e1; padding: 5px 6px; text-align: left; vertical-align: top; }
  th { background: #059669; color: #ffffff; font-weight: 700; font-size: 10px; }
  tr:nth-child(even) td { background: #f8fafc; }
</style>
</head>
<body>
  <div class="brand">SIMAAF — APOTEK ASAHAN FARMA</div>
  <h1>${escapeHtml(title)}</h1>
  <div class="meta">${escapeHtml(subtitle)} • Dicetak ${escapeHtml(formatPrintTimestamp())} • ${rows.length} baris</div>
  <table>
    <thead><tr>${headHtml}</tr></thead>
    <tbody>${bodyHtml}</tbody>
  </table>
</body>
</html>`;

  const doc = iframe.contentWindow?.document;
  if (!doc) {
    document.body.removeChild(iframe);
    window.print();
    return;
  }

  doc.open();
  doc.write(html);
  doc.close();

  setTimeout(() => {
    try {
      iframe.contentWindow.focus();
      iframe.contentWindow.print();
    } finally {
      setTimeout(() => {
        if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
      }, 1000);
    }
  }, 150);
}
