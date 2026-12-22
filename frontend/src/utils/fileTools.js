import { api } from '../services/api';

const BATAS_FOTO_BYTE = 5 * 1024 * 1024;
const BATAS_DOKUMEN_BYTE = 10 * 1024 * 1024;

// Foto untuk OCR diperkecil dulu agar unggah dan proses Gemini cepat (mencegah timeout).
// 2000 px masih cukup tajam untuk teks faktur; foto yang sudah kecil dikirim apa adanya.
const OCR_SISI_MAKS_PX = 2000;
const OCR_KUALITAS_JPEG = 0.85;
const OCR_LEWATI_DI_BAWAH_BYTE = 800 * 1024;

function muatGambar(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Gambar tidak dapat dibaca'));
    };
    img.src = url;
  });
}

/** Perkecil foto (JPG/PNG/WEBP) sebelum OCR. Bila gagal atau tidak lebih kecil, berkas asli dipakai. */
export async function kecilkanFotoUntukOcr(file) {
  if (typeof document === 'undefined' || !file || !/^image\/(jpeg|png|webp)$/.test(file.type || '')) {
    return file;
  }
  try {
    const img = await muatGambar(file);
    const sisiTerpanjang = Math.max(img.naturalWidth, img.naturalHeight);
    if (sisiTerpanjang <= OCR_SISI_MAKS_PX && file.size <= OCR_LEWATI_DI_BAWAH_BYTE) return file;

    const skala = Math.min(1, OCR_SISI_MAKS_PX / sisiTerpanjang);
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(img.naturalWidth * skala);
    canvas.height = Math.round(img.naturalHeight * skala);
    const ctx = canvas.getContext('2d');
    // Latar putih agar area transparan PNG tidak menjadi hitam di JPEG
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

    const blob = await new Promise((r) => canvas.toBlob(r, 'image/jpeg', OCR_KUALITAS_JPEG));
    if (!blob || blob.size >= file.size) return file;
    const nama = (file.name || 'faktur').replace(/\.[^.]+$/, '') + '.jpg';
    return new File([blob], nama, { type: 'image/jpeg' });
  } catch {
    return file;
  }
}

const AI_CONFIG_KEY = 'simaaf_ai_config';
// API key disimpan terpisah di sessionStorage: hilang saat tab/browser ditutup atau logout,
// tidak menetap di localStorage. Provider & model (bukan rahasia) tetap di localStorage.
const AI_KEY_SESSION_KEY = 'simaaf_ai_key';

const DEFAULT_AI_CONFIG = {
  provider: 'gemini',
  apiKey: '',
  model: 'gemini-2.5-flash',
};

function bacaApiKeySesi() {
  try {
    return sessionStorage.getItem(AI_KEY_SESSION_KEY) || '';
  } catch {
    return '';
  }
}

function tulisApiKeySesi(apiKey) {
  try {
    if (apiKey) sessionStorage.setItem(AI_KEY_SESSION_KEY, apiKey);
    else sessionStorage.removeItem(AI_KEY_SESSION_KEY);
  } catch {
    // sessionStorage tidak tersedia: key hanya hidup di state halaman.
  }
}

export function getAiConfig() {
  try {
    const raw = localStorage.getItem(AI_CONFIG_KEY);
    if (!raw) return { ...DEFAULT_AI_CONFIG, apiKey: bacaApiKeySesi() };
    const parsed = JSON.parse(raw);
    // Versi lama menyimpan apiKey polos di localStorage: pindahkan ke sesi lalu hapus dari localStorage.
    if (parsed.apiKey) {
      if (!bacaApiKeySesi()) tulisApiKeySesi(String(parsed.apiKey).trim());
      delete parsed.apiKey;
      localStorage.setItem(AI_CONFIG_KEY, JSON.stringify(parsed));
    }
    return {
      provider: parsed.provider || 'gemini',
      apiKey: bacaApiKeySesi(),
      model:
        parsed.model ||
        (parsed.provider === 'openai' ? 'gpt-4o-mini' : 'gemini-2.5-flash'),
    };
  } catch {
    return { ...DEFAULT_AI_CONFIG, apiKey: bacaApiKeySesi() };
  }
}

export function saveAiConfig(config) {
  const normalized = {
    provider: config.provider || 'gemini',
    apiKey: (config.apiKey || '').trim(),
    model:
      (config.model || '').trim() ||
      (config.provider === 'openai' ? 'gpt-4o-mini' : 'gemini-2.5-flash'),
  };
  const { apiKey, ...tanpaKey } = normalized;
  localStorage.setItem(AI_CONFIG_KEY, JSON.stringify(tanpaKey));
  tulisApiKeySesi(apiKey);
  return normalized;
}

/** Dipanggil saat logout / sesi habis agar API key tidak tertinggal untuk user berikutnya. */
export function clearAiApiKey() {
  tulisApiKeySesi('');
  try {
    const raw = localStorage.getItem(AI_CONFIG_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && parsed.apiKey) {
        delete parsed.apiKey;
        localStorage.setItem(AI_CONFIG_KEY, JSON.stringify(parsed));
      }
    }
  } catch {
    // abaikan
  }
}

function triggerDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function exportToExcelCsv(filename, headers, rows) {
  const escapeCell = (val) => {
    const str = String(val ?? '');
    if (/[",\n\r;]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const lines = [
    headers.map(escapeCell).join(','),
    ...rows.map((row) => row.map(escapeCell).join(',')),
  ];

  const csvContent = '\uFEFF' + lines.join('\r\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const finalName = filename.endsWith('.csv') ? filename : `${filename}.csv`;
  triggerDownload(blob, finalName);
}

export function downloadTemplateFakturCsv() {
  const headers = [
    'Nama Obat',
    'Nomor Batch',
    'Tanggal Kedaluwarsa',
    'Jumlah',
    'Harga Beli Satuan',
    'Satuan',
    'Distributor (PBF)',
  ];
  const sampleRows = [
    ['Amoxicillin 500mg', 'AMX-2611-A1', '2027-08-15', 25, 42000, 'box', 'PBF Enseval Putera Megatrading'],
    ['Paracetamol Sirup 60ml', 'PCT-2611-B2', '2027-09-20', 30, 18500, 'botol', 'PBF Enseval Putera Megatrading'],
    ['Ibuprofen 400mg Tablet', 'IBP-2611-C3', '2027-07-10', 40, 6800, 'strip', 'PBF Kimia Farma Trading & Distribution'],
  ];
  exportToExcelCsv('template_faktur_simaaf.csv', headers, sampleRows);
}

export function downloadTemplateOpnameCsv() {
  const headers = [
    'Nama Obat',
    'Nomor Batch',
    'Tanggal Kedaluwarsa',
    'Jumlah Fisik',
    'Harga Beli Satuan',
    'Satuan',
    'Distributor PBF',
  ];
  const sampleRows = [
    ['Cefixime 100mg Kapsul', 'CFX-2601-A', '2027-02-15', 14, 78000, 'box', 'PBF Enseval Putera Megatrading'],
    ['Paracetamol 500mg Strip', 'PCT-2608-M1', '2027-11-30', 65, 4500, 'strip', 'PBF Kimia Farma Trading & Distribution'],
    ['Vitamin C 500mg Tablet', 'VTC-2610-R2', '2028-03-20', 40, 35000, 'botol', 'PBF Penta Valent Medan'],
  ];
  exportToExcelCsv('template_opname_migrasi_simaaf.csv', headers, sampleRows);
}

export function exportCalendarIcs(filename, milestones = []) {
  const formatIcsDate = (dateStr) => String(dateStr || '').replace(/[^0-9]/g, '').slice(0, 8);
  const escapeText = (text) =>
    String(text || '')
      .replace(/\\/g, '\\\\')
      .replace(/\n/g, '\\n')
      .replace(/,/g, '\\,')
      .replace(/;/g, '\\;');

  const events = milestones
    .filter((m) => m.date)
    .map((m, idx) => {
      const dt = formatIcsDate(m.date);
      const uid = `simaaf-${dt}-${idx}@apotekasahan.local`;
      const summary = escapeText(m.title || 'Tenggat Obat SIMAAF');
      const desc = escapeText(
        `${m.desc || ''} | Nilai: Rp ${Number(m.batch?.nilai_total || 0).toLocaleString('id-ID')}`
      );
      return [
        'BEGIN:VEVENT',
        `UID:${uid}`,
        `DTSTART;VALUE=DATE:${dt}`,
        `DTEND;VALUE=DATE:${dt}`,
        `SUMMARY:${summary}`,
        `DESCRIPTION:${desc}`,
        'END:VEVENT',
      ].join('\r\n');
    });

  const content = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//SIMAAF//Apotek Asahan Farma//ID',
    'CALSCALE:GREGORIAN',
    ...events,
    'END:VCALENDAR',
  ].join('\r\n');

  const blob = new Blob([content], { type: 'text/calendar;charset=utf-8;' });
  const finalName = filename.endsWith('.ics') ? filename : `${filename}.ics`;
  triggerDownload(blob, finalName);
}

// Tanggal yang tidak terbaca dikembalikan kosong (bukan tanggal karangan)
// supaya user wajib mengisinya sendiri di tabel koreksi.
function normalizeDate(raw) {
  const s = String(raw || '').trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const dmy = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
  if (dmy) {
    return `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
  }
  return '';
}

// Angka dari sel berkas: sel kosong/tanpa digit -> '' (wajib diisi user), selain itu angkanya apa adanya (0 tetap 0).
function angkaDariSel(raw) {
  if (raw === null || raw === undefined) return '';
  if (typeof raw === 'number') return Number.isFinite(raw) && raw >= 0 ? raw : '';
  const digit = String(raw).replace(/[^0-9]/g, '');
  return digit === '' ? '' : Number(digit);
}

// Angka dari JSON (AI / berkas .json): angka valid dipakai langsung (42000.5 tetap 42000.5),
// teks seperti "Rp 42.000" dibersihkan seperti sel CSV.
function angkaDariJson(raw) {
  if (raw === null || raw === undefined || raw === '') return '';
  const n = Number(raw);
  if (Number.isFinite(n)) return n >= 0 ? n : '';
  return angkaDariSel(raw);
}

function getNamaObat(o) {
  return String(o?.nama_obat || o?.nama || '').trim();
}

function matchObatItem(rawName, obatList = []) {
  const cleanName = String(rawName || '').trim();
  const q = cleanName.toLowerCase();
  if (!q) {
    // Nama obat tidak terbaca: biarkan kosong, jangan ditebak sebagai obat pertama di master
    return { id: '', nama: '', nama_obat: '', satuan: 'box' };
  }
  const exact = obatList.find((o) => getNamaObat(o).toLowerCase() === q);
  if (exact) {
    return { ...exact, nama: getNamaObat(exact), nama_obat: getNamaObat(exact) };
  }
  const partial = obatList.find((o) => {
    const n = getNamaObat(o).toLowerCase();
    return n && (n.includes(q) || q.includes(n));
  });
  if (partial) {
    return { ...partial, nama: getNamaObat(partial), nama_obat: getNamaObat(partial) };
  }
  return { id: '', nama: cleanName, nama_obat: cleanName, satuan: 'strip' };
}

// Distributor yang tidak dikenali dikembalikan '' supaya user memilih sendiri,
// bukan diam-diam memakai distributor pertama (aturan retur bisa salah).
export function matchDistributorId(rawDist, distributors = []) {
  const q = String(rawDist || '').toLowerCase().trim();
  if (!q || distributors.length === 0) return '';
  const found = distributors.find((d) => {
    const nama = String(d?.nama || '').toLowerCase();
    const firstToken = nama.replace(/^pbf\s+/, '').split(' ')[0];
    return (nama && nama.includes(q)) || (firstToken && firstToken.length >= 3 && q.includes(firstToken));
  });
  return found ? found.id : '';
}

function parseDelimitedText(text, obatList) {
  const rawLines = text
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  if (rawLines.length === 0) return [];

  const firstLine = rawLines[0];
  const delimiter = firstLine.includes(';')
    ? ';'
    : firstLine.includes('\t')
    ? '\t'
    : ',';

  const splitRow = (line) => {
    const cells = [];
    let current = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          current += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === delimiter && !inQuotes) {
        cells.push(current.trim());
        current = '';
      } else {
        current += ch;
      }
    }
    cells.push(current.trim());
    return cells;
  };

  const rows = rawLines.map(splitRow);
  const hasHeader = /nama|obat|batch|jumlah|exp|kedaluwarsa|harga/i.test(
    rows[0].join(' ')
  );
  const dataRows = hasHeader ? rows.slice(1) : rows;

  return dataRows
    .filter((cols) => cols.length >= 2 && cols.some((c) => c.length > 0))
    .map((cols) => {
      const namaInput = cols[0] || '';
      const matched = matchObatItem(namaInput, obatList);

      return {
        obat_id: matched.id,
        nama_obat: matched.nama,
        nomor_batch: (cols[1] || '').trim(),
        tanggal_kedaluwarsa: normalizeDate(cols[2]),
        jumlah: angkaDariSel(cols[3]),
        harga_beli_satuan: angkaDariSel(cols[4]),
        satuan: (cols[5] || matched.satuan || 'box').trim(),
        nama_distributor_raw: (cols[6] || '').trim(),
      };
    });
}

/**
 * Mengekstrak entri teks dari arsip ZIP (.docx atau .xlsx) secara langsung di browser.
 */
async function extractTextFromOfficeZip(file) {
  const buf = await file.arrayBuffer();
  const bytes = new Uint8Array(buf);
  const view = new DataView(buf);
  const textDecoder = new TextDecoder('utf-8', { fatal: false });
  const collected = [];

  // Membaca local file header ZIP (signature PK\x03\x04 = 0x04034b50)
  let offset = 0;
  while (offset + 30 < bytes.length) {
    if (
      bytes[offset] !== 0x50 ||
      bytes[offset + 1] !== 0x4b ||
      bytes[offset + 2] !== 0x03 ||
      bytes[offset + 3] !== 0x04
    ) {
      offset++;
      continue;
    }

    const compression = view.getUint16(offset + 8, true);
    const compSize = view.getUint32(offset + 18, true);
    const nameLen = view.getUint16(offset + 26, true);
    const extraLen = view.getUint16(offset + 28, true);
    const dataStart = offset + 30 + nameLen + extraLen;
    const entryName = textDecoder.decode(bytes.slice(offset + 30, offset + 30 + nameLen));

    const isTargetXml =
      entryName.endsWith('.xml') &&
      (entryName.includes('word/document') ||
        entryName.includes('sharedStrings') ||
        entryName.includes('worksheets/sheet'));

    if (isTargetXml && compSize > 0 && dataStart + compSize <= bytes.length) {
      const slice = bytes.slice(dataStart, dataStart + compSize);
      try {
        let xmlStr = '';
        if (compression === 0) {
          xmlStr = textDecoder.decode(slice);
        } else if (compression === 8 && typeof DecompressionStream !== 'undefined') {
          const ds = new DecompressionStream('deflate-raw');
          const writer = ds.writable.getWriter();
          writer.write(slice);
          writer.close();
          const outBuf = await new Response(ds.readable).arrayBuffer();
          xmlStr = textDecoder.decode(outBuf);
        }

        if (xmlStr) {
          const stripped = xmlStr
            .replace(/<\/(w:tr|w:p|row|si)>/gi, '\n')
            .replace(/<\/(w:tc|c|t)>/gi, ' | ')
            .replace(/<[^>]+>/g, '')
            .replace(/&amp;/g, '&')
            .replace(/&lt;/g, '<')
            .replace(/&gt;/g, '>')
            .replace(/[ \t]+\|/g, ' | ')
            .trim();
          if (stripped) collected.push(stripped);
        }
      } catch {
        // Lewati entri XML yang tidak bisa didekompresi
      }
    }

    offset = compSize > 0 ? dataStart + compSize : offset + 30 + nameLen + extraLen;
  }

  return collected.join('\n');
}

function parseAiJsonResponse(rawText, obatList, distributors) {
  const cleaned = String(rawText || '')
    .replace(/```json/gi, '')
    .replace(/```/g, '')
    .trim();

  const jsonStart = cleaned.indexOf('{');
  const jsonEnd = cleaned.lastIndexOf('}');
  if (jsonStart === -1 || jsonEnd === -1) {
    throw new Error('Respons AI tidak mengandung struktur JSON yang valid.');
  }

  const parsed = JSON.parse(cleaned.slice(jsonStart, jsonEnd + 1));
  const rawItems = Array.isArray(parsed.items) ? parsed.items : [];

  const mappedItems = rawItems.map((it) => {
    const matched = matchObatItem(it.nama_obat, obatList);
    return {
      obat_id: matched.id,
      nama_obat: matched.nama,
      nomor_batch: String(it.nomor_batch || '').trim(),
      tanggal_kedaluwarsa: normalizeDate(it.tanggal_kedaluwarsa),
      jumlah: angkaDariJson(it.jumlah),
      harga_beli_satuan: angkaDariJson(it.harga_beli_satuan),
      satuan: it.satuan || matched.satuan || 'box',
    };
  });

  return {
    nomor_faktur: parsed.nomor_faktur || null,
    distributor_id: matchDistributorId(parsed.nama_distributor, distributors),
    items: mappedItems,
  };
}

/**
 * Memanggil API Gemini atau OpenAI secara langsung dari browser jika token AI tersedia.
 */
async function callAiExtraction({ aiConfig, isImage, mimeType, base64, documentText, obatList, distributors }) {
  const obatRef = obatList.map((o) => getNamaObat(o)).filter(Boolean).slice(0, 25).join(', ');
  const pbfRef = distributors.map((d) => d.nama).filter(Boolean).slice(0, 14).join(', ');

  const instruction = [
    'Ekstrak daftar penerimaan faktur obat apotek dari berkas berikut.',
    `Daftar referensi obat apotek: [${obatRef}].`,
    `Daftar referensi distributor PBF: [${pbfRef}].`,
    'Jika berkas berupa kartu stok atau catatan stok (ada kolom masuk/keluar/sisa), isi "jumlah" dengan SISA STOK TERAKHIR (nilai "sisa akhir" atau kolom sisa pada baris paling bawah), bukan jumlah masuk.',
    'Jika teks tidak terbaca jelas (buram, terpotong, atau gelap), JANGAN menebak: kembalikan "items": [].',
    'Kembalikan HANYA JSON valid dengan format:',
    '{"nomor_faktur":"string","nama_distributor":"string","items":[{"nama_obat":"string","nomor_batch":"string","tanggal_kedaluwarsa":"YYYY-MM-DD","jumlah":number,"harga_beli_satuan":number,"satuan":"string"}]}',
  ].join('\n');

  if (aiConfig.provider === 'openai') {
    const model = aiConfig.model || 'gpt-4o-mini';
    const contentPayload = isImage
      ? [
          { type: 'text', text: instruction },
          { type: 'image_url', image_url: { url: `data:${mimeType};base64,${base64}` } },
        ]
      : `${instruction}\n\nIsi Dokumen:\n${documentText.slice(0, 12000)}`;

    const res = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${aiConfig.apiKey}`,
      },
      body: JSON.stringify({
        model,
        temperature: 0.1,
        messages: [{ role: 'user', content: contentPayload }],
      }),
    });

    if (!res.ok) {
      throw new Error(`OpenAI API HTTP ${res.status}`);
    }

    const json = await res.json();
    const raw = json?.choices?.[0]?.message?.content || '';
    return parseAiJsonResponse(raw, obatList, distributors);
  }

  const model = aiConfig.model || 'gemini-2.5-flash';
  const parts = isImage
    ? [{ text: instruction }, { inlineData: { mimeType, data: base64 } }]
    : [{ text: `${instruction}\n\nIsi Dokumen:\n${documentText.slice(0, 12000)}` }];

  // API key dikirim lewat header, bukan query URL, supaya tidak tercatat di log/riwayat jaringan
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model
  )}:generateContent`;

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': aiConfig.apiKey },
    body: JSON.stringify({
      contents: [{ parts }],
      generationConfig: { temperature: 0.1 },
    }),
  });

  if (!res.ok) {
    throw new Error(`Gemini API HTTP ${res.status}`);
  }

  const json = await res.json();
  const raw = json?.candidates?.[0]?.content?.parts?.[0]?.text || '';
  return parseAiJsonResponse(raw, obatList, distributors);
}

function mapOcrServerResult(data, obatList = [], distributors = []) {
  const d = data || {};
  const items = (Array.isArray(d.items) ? d.items : []).map((it) => {
    const matched = matchObatItem(it.nama_obat, obatList);
    const jumlah = Number(it.jumlah ?? it.qty_masuk);
    const harga = Number(it.harga_beli_satuan ?? it.harga_satuan);
    const batchMentah = String(it.nomor_batch || it.no_batch || '').trim();
    const tanggalMentah = String(it.tanggal_kedaluwarsa || it.tanggal_expired || '').trim();
    return {
      obat_id: matched.id,
      nama_obat: matched.nama,
      nomor_batch: batchMentah,
      tanggal_kedaluwarsa: tanggalMentah ? normalizeDate(tanggalMentah) : '',
      jumlah: jumlah > 0 ? jumlah : 0,
      harga_beli_satuan: harga > 0 ? harga : 0,
      satuan: String(it.satuan || '').trim() || matched.satuan || 'box',
    };
  });
  return {
    nomor_faktur: d.nomor_faktur || d.no_faktur || null,
    distributor_id: matchDistributorId(d.nama_distributor || d.nama_supplier, distributors),
    nama_distributor: d.nama_distributor || d.nama_supplier || '',
    tanggal_faktur: d.tanggal_faktur || null,
    total_faktur: d.total_faktur ?? null,
    items,
  };
}

/**
 * Membaca dan mengekstrak item faktur dari foto, Excel/CSV, atau Word/TXT.
 * Foto/PDF selalu diproses server (backend -> FastAPI /ocr-faktur -> Gemini);
 * kegagalan OCR dilempar sebagai error agar UI menampilkan pesan jelas.
 * Tidak pernah mengisi data contoh/simulasi.
 */
export async function parseUploadedDocument(file, obatList = [], distributors = [], { mode = 'faktur' } = {}) {
  const name = (file?.name || '').toLowerCase();
  const mime = file?.type || 'application/octet-stream';
  const isImage = mime.startsWith('image/') || /\.(jpg|jpeg|png|webp)$/i.test(name);
  const isPdf = mime === 'application/pdf' || name.endsWith('.pdf');
  const isDelimited = /\.(csv|tsv)$/i.test(name);
  const isOfficeZip = /\.(docx|xlsx)$/i.test(name);
  const aiConfig = getAiConfig();
  const hasToken = Boolean(aiConfig.apiKey);

  // Batas ukuran berlaku untuk semua halaman yang memakai parser ini (Input Faktur, Inventori, Stok Opname).
  // Foto/PDF 5 MB sesuai kontrak API; Excel/CSV/dokumen lebih longgar karena berkas stok bisa besar.
  const ukuran = Number(file?.size) || 0;
  if ((isImage || isPdf) && ukuran > BATAS_FOTO_BYTE) {
    throw new Error('Ukuran berkas melebihi batas maksimal 5MB. Silakan kompres atau pilih foto lain.');
  }
  if (!isImage && !isPdf && ukuran > BATAS_DOKUMEN_BYTE) {
    throw new Error('Ukuran berkas melebihi batas maksimal 10MB. Pecah berkas menjadi beberapa bagian.');
  }

  // Alur gambar atau PDF: selalu panggil OCR server-side (Gemini di AI service).
  // Tanpa fallback ke data simulasi; kegagalan dilempar sebagai error yang jelas.
  if (isImage || isPdf) {
    const berkasOcr = isImage ? await kecilkanFotoUntukOcr(file) : file;
    const hasil = await api.ekstrakFakturFoto(berkasOcr, { mode });
    if (!hasil || !hasil.sukses) {
      throw new Error((hasil && hasil.pesan) || 'Layanan OCR gagal memproses faktur.');
    }
    const mapped = mapOcrServerResult(hasil.data, obatList, distributors);
    if (!mapped.items.length) {
      throw new Error(
        mode === 'kartu_stok'
          ? 'Teks kartu stok tidak terbaca jelas. Silakan foto ulang lebih jelas atau isi stok fisik secara manual.'
          : 'Teks tidak terbaca jelas. Silakan lengkapi lewat form manual di bawah.'
      );
    }
    return {
      sukses: true,
      metode: hasil.metode || 'Gemini OCR (server)',
      data: mapped,
      pesan: hasil.pesan || `Berkas "${file.name}" berhasil diekstrak oleh layanan OCR server.`,
    };
  }

  // Ekstraksi teks mentah dari Excel/CSV/Word/TXT/JSON
  let rawText = '';
  if (isOfficeZip) {
    rawText = await extractTextFromOfficeZip(file);
  }
  if (!rawText) {
    rawText = await file.text();
  }

  // Cek format JSON langsung
  if (name.endsWith('.json')) {
    try {
      const parsed = JSON.parse(rawText);
      const list = Array.isArray(parsed) ? parsed : parsed.items || [];
      if (list.length > 0) {
        return {
          sukses: true,
          metode: 'Parser JSON',
          data: {
            nomor_faktur: parsed.nomor_faktur || null,
            distributor_id: matchDistributorId(parsed.nama_distributor, distributors),
            items: list.map((it) => {
              const m = matchObatItem(it.nama_obat, obatList);
              return {
                obat_id: m.id,
                nama_obat: m.nama,
                nomor_batch: String(it.nomor_batch || '').trim(),
                tanggal_kedaluwarsa: normalizeDate(it.tanggal_kedaluwarsa),
                jumlah: angkaDariJson(it.jumlah),
                harga_beli_satuan: angkaDariJson(it.harga_beli_satuan),
                satuan: it.satuan || m.satuan || 'box',
              };
            }),
          },
          pesan: `Berhasil membaca ${list.length} item obat dari berkas JSON.`,
        };
      }
    } catch {
      // Lanjutkan ke parser teks atau AI jika bukan JSON valid
    }
  }

  // Jika ada token AI dan berkas adalah dokumen Word/Excel/TXT kompleks, prioritaskan AI terlebih dahulu
  if (hasToken && !isDelimited && rawText.trim().length > 10) {
    try {
      const aiResult = await callAiExtraction({
        aiConfig,
        isImage: false,
        mimeType: mime,
        base64: '',
        documentText: rawText,
        obatList,
        distributors,
      });
      if (aiResult.items.length > 0) {
        return {
          sukses: true,
          metode: `AI (${aiConfig.provider.toUpperCase()})`,
          data: aiResult,
          pesan: `Dokumen "${file.name}" berhasil dibaca oleh AI dan dipetakan ke tabel.`,
        };
      }
    } catch {
      // Lanjutkan ke parser lokal bila pemanggilan AI gagal
    }
  }

  // Parser lokal tabel CSV/TSV atau teks dokumen
  const normalizedForRows = isDelimited
    ? rawText
    : rawText.replace(/\s\|\s/g, ',');
  const parsedItems = parseDelimitedText(normalizedForRows, obatList);

  if (parsedItems.length > 0) {
    return {
      sukses: true,
      metode: isDelimited ? 'Parser Excel / CSV' : 'Parser Dokumen Lokal',
      data: {
        nomor_faktur: null,
        distributor_id: matchDistributorId(
          parsedItems.find((it) => it.nama_distributor_raw)?.nama_distributor_raw,
          distributors
        ),
        items: parsedItems,
      },
      pesan: `Berhasil membaca ${parsedItems.length} baris obat dari "${file.name}".`,
    };
  }

  throw new Error(
    `Isi berkas "${file.name}" belum bisa dibaca. Gunakan "Template CSV" atau isi baris obat secara manual.`
  );
}
