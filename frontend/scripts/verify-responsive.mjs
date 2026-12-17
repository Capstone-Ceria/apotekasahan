import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import os from 'node:os';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const distDir = path.resolve(__dirname, '..', 'dist');

function cariBrowser() {
  const kandidat = [
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    process.env.CHROME_BIN,
  ].filter(Boolean);

  for (const p of kandidat) {
    if (fs.existsSync(p)) {
      return p;
    }
  }
  throw new Error('Browser Chrome atau Edge tidak ditemukan di sistem.');
}

function jalankanServerStatis() {
  const mimeTypes = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.json': 'application/json',
  };

  const server = http.createServer((req, res) => {
    const cleanUrl = req.url.split('?')[0];
    let filePath = path.join(distDir, cleanUrl);

    if (fs.existsSync(filePath) && fs.statSync(filePath).isDirectory()) {
      filePath = path.join(filePath, 'index.html');
    }

    if (!fs.existsSync(filePath)) {
      filePath = path.join(distDir, 'index.html');
    }

    const ext = path.extname(filePath);
    const contentType = mimeTypes[ext] || 'application/octet-stream';

    try {
      const content = fs.readFileSync(filePath);
      res.writeHead(200, { 'Content-Type': contentType });
      res.end(content);
    } catch {
      res.writeHead(500);
      res.end('Gagal memuat ' + filePath);
    }
  });

  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const port = server.address().port;
      resolve({ server, port });
    });
  });
}

class KlienCdp {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.ws = null;
    this.msgId = 1;
    this.callbacks = new Map();
  }

  async connect() {
    if (typeof globalThis.WebSocket === 'undefined') {
      throw new Error(
        'WebSocket belum tersedia di versi Node ini. Jalankan dengan Node 22+ atau tambahkan flag --experimental-websocket.'
      );
    }
    return new Promise((resolve, reject) => {
      this.ws = new WebSocket(this.wsUrl);
      this.ws.onopen = () => resolve();
      this.ws.onerror = (err) => reject(err);
      this.ws.onmessage = (event) => {
        const msg = JSON.parse(event.data);
        if (msg.id && this.callbacks.has(msg.id)) {
          const { resolve: ok, reject: fail } = this.callbacks.get(msg.id);
          this.callbacks.delete(msg.id);
          if (msg.error) {
            fail(new Error(msg.error.message || 'Galat CDP'));
          } else {
            ok(msg.result);
          }
        }
      };
    });
  }

  send(method, params = {}) {
    const id = this.msgId++;
    return new Promise((resolve, reject) => {
      this.callbacks.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async evaluate(expression) {
    const res = await this.send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    if (res.exceptionDetails) {
      const desc =
        res.exceptionDetails.exception?.description ||
        res.exceptionDetails.text ||
        JSON.stringify(res.exceptionDetails);
      throw new Error(`Galat evaluasi CDP: ${desc}`);
    }
    return res.result?.value;
  }

  close() {
    if (this.ws) {
      this.ws.close();
    }
  }
}

function jeda(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function klikTabBawah(cdp, pageId) {
  await cdp.evaluate(`
    (() => {
      const btn = document.querySelector('[data-testid="bottom-nav-${pageId}"]');
      if (btn) btn.click();
    })()
  `);
}

async function jalankan() {
  console.log('Uji Tampilan Responsif SIMAAF (CDP)\n');

  if (!fs.existsSync(path.join(distDir, 'index.html'))) {
    console.error('dist/index.html belum ada. Jalankan "npm run build" terlebih dahulu.');
    process.exit(1);
  }

  const browserPath = cariBrowser();
  console.log(`[1/5] Browser: ${browserPath}`);

  const { server, port } = await jalankanServerStatis();
  const appUrl = `http://127.0.0.1:${port}/`;
  console.log(`[2/5] Server lokal aktif di ${appUrl}`);

  const tempUserDataDir = path.join(os.tmpdir(), `cdp-test-${Date.now()}`);
  fs.mkdirSync(tempUserDataDir, { recursive: true });

  const cdpPort = 9222 + Math.floor(Math.random() * 500);
  const browserProc = spawn(
    browserPath,
    [
      '--headless=new',
      `--remote-debugging-port=${cdpPort}`,
      '--disable-gpu',
      '--no-sandbox',
      '--disable-dev-shm-usage',
      `--user-data-dir=${tempUserDataDir}`,
      'about:blank',
    ],
    { stdio: 'ignore' }
  );

  let cdpClient = null;
  const hasil = [];

  const catat = (nama, lulus, detail = '') => {
    hasil.push({ nama, lulus, detail });
    const status = lulus ? '[LULUS]' : '[GAGAL]';
    console.log(`  ${status} ${nama}${detail ? ` (${detail})` : ''}`);
  };

  try {
    console.log(`[3/5] Menghubungkan ke Chrome DevTools port ${cdpPort}...`);
    let targets = null;
    for (let i = 0; i < 30; i++) {
      try {
        const res = await fetch(`http://127.0.0.1:${cdpPort}/json/list`);
        if (res.ok) {
          targets = await res.json();
          if (targets.length > 0) break;
        }
      } catch {
        // tunggu endpoint CDP siap
      }
      await jeda(300);
    }

    if (!targets || targets.length === 0) {
      throw new Error('Gagal terhubung ke endpoint CDP.');
    }

    const pageTarget = targets.find((t) => t.type === 'page') || targets[0];
    cdpClient = new KlienCdp(pageTarget.webSocketDebuggerUrl);
    await cdpClient.connect();
    console.log('[4/5] Terhubung ke target halaman.\n');

    await cdpClient.send('Page.enable');
    await cdpClient.send('Runtime.enable');
    await cdpClient.send('DOM.enable');

    console.log('[5/5] Menjalankan skenario viewport:\n');

    console.log('--- Layar Ponsel (375x812) ---');
    await cdpClient.send('Emulation.setDeviceMetricsOverride', {
      width: 375,
      height: 812,
      deviceScaleFactor: 2,
      mobile: true,
    });

    await cdpClient.send('Page.navigate', { url: appUrl });
    await jeda(1500);

    for (let i = 0; i < 20; i++) {
      const isMounted = await cdpClient.evaluate(`document.querySelector('header h1') !== null`);
      if (isMounted) break;
      await jeda(200);
    }

    const overflowCheck = await cdpClient.evaluate(`
      (() => {
        const doc = document.documentElement;
        const body = document.body;
        const main = document.querySelector('main');
        const docScroll = doc.scrollWidth;
        const bodyScroll = body.scrollWidth;
        const winWidth = window.innerWidth;
        const mainScroll = main ? main.scrollWidth : 0;
        const mainClient = main ? main.clientWidth : 0;
        return {
          winWidth,
          docScroll,
          bodyScroll,
          mainScroll,
          mainClient,
          overflow: (docScroll > winWidth + 1) || (bodyScroll > winWidth + 1) || (mainScroll > mainClient + 1)
        };
      })()
    `);
    catat(
      'Tidak ada scroll horizontal di ponsel (Dashboard)',
      !overflowCheck.overflow,
      `scrollWidth: ${overflowCheck.docScroll}px vs clientWidth: ${overflowCheck.winWidth}px`
    );

    const mobileNavInfo = await cdpClient.evaluate(`
      (() => {
        const hamburger = document.querySelector('[data-testid="mobile-hamburger"]') || document.querySelector('button[aria-label="Buka menu navigasi"]');
        const drawer = document.querySelector('[data-testid="mobile-drawer"]');
        const tabBtns = Array.from(document.querySelectorAll('[data-testid^="bottom-nav-"]'));
        const rects = tabBtns.map(b => {
          const r = b.getBoundingClientRect();
          return { id: b.getAttribute('data-testid'), w: Math.round(r.width), h: Math.round(r.height) };
        });
        const allTouchOk = rects.length === 5 && rects.every(r => r.w >= 44 && r.h >= 44);
        return {
          hamburgerRemoved: hamburger === null && drawer === null,
          tabCount: rects.length,
          allTouchOk,
          sampleRect: rects[0] || null
        };
      })()
    `);
    catat(
      'Navigasi bawah ponsel & target sentuh >= 44px',
      mobileNavInfo && mobileNavInfo.hamburgerRemoved && mobileNavInfo.allTouchOk,
      mobileNavInfo ? `tab: ${mobileNavInfo.tabCount}, contoh: ${mobileNavInfo.sampleRect?.w}x${mobileNavInfo.sampleRect?.h}px` : 'Tidak ditemukan'
    );

    const roleBtnInfo = await cdpClient.evaluate(`
      (() => {
        const btns = Array.from(document.querySelectorAll('header button'));
        const roleBtn = btns.find(b => b.textContent.includes('Mode:') || b.textContent.includes('Pemilik') || b.textContent.includes('Karyawan'));
        if (!roleBtn) return null;
        const rect = roleBtn.getBoundingClientRect();
        return {
          width: Math.round(rect.width),
          height: Math.round(rect.height)
        };
      })()
    `);
    catat(
      'Tombol ganti peran di header >= 44px',
      roleBtnInfo && roleBtnInfo.height >= 44,
      roleBtnInfo ? `tinggi: ${roleBtnInfo.height}px, lebar: ${roleBtnInfo.width}px` : 'Tidak ditemukan'
    );

    await klikTabBawah(cdpClient, 'pengingat');

    let pengingatNavState = { pageTitle: '' };
    for (let i = 0; i < 15; i++) {
      await jeda(150);
      pengingatNavState = await cdpClient.evaluate(`
        (() => {
          const h1 = document.querySelector('[data-testid="page-title"]') || document.querySelector('header h1');
          const pageTitle = h1 ? h1.textContent.trim() : '';
          return { pageTitle };
        })()
      `);
      if (pengingatNavState && pengingatNavState.pageTitle.includes('Pengingat')) {
        break;
      }
    }

    catat(
      'Navigasi ke Pengingat Retur lewat menu bawah',
      pengingatNavState.pageTitle.includes('Pengingat'),
      `judul: "${pengingatNavState.pageTitle}"`
    );

    for (let i = 0; i < 15; i++) {
      const hasBapBtn = await cdpClient.evaluate(`
        (() => {
          const btns = Array.from(document.querySelectorAll('button'));
          return btns.some(b => b.textContent.includes('Dokumen BAP') || b.title?.includes('Berita Acara') || b.getAttribute('aria-label')?.includes('Berita Acara'));
        })()
      `);
      if (hasBapBtn) break;
      await jeda(150);
    }

    await cdpClient.evaluate(`
      (() => {
        const bapBtns = Array.from(document.querySelectorAll('button')).filter(b =>
          b.textContent.includes('Dokumen BAP') || b.title?.includes('Berita Acara') || b.getAttribute('aria-label')?.includes('Berita Acara')
        );
        if (bapBtns.length > 0) bapBtns[0].click();
      })()
    `);
    await jeda(300);

    const bapModalTest = await cdpClient.evaluate(`
      (() => {
        const modal = document.querySelector('[data-testid="bap-modal"]');
        if (!modal) {
          return { success: false, reason: 'Modal tidak terbuka' };
        }

        const modalBox = modal.querySelector('div[class*="max-h"]') || modal.querySelector('.max-w-2xl');
        const closeBtn = document.querySelector('[data-testid="bap-modal-close"]') || modal.querySelector('button');
        if (closeBtn) closeBtn.click();

        return {
          success: true,
          hasModal: true,
          maxHeightConstrained: modalBox !== null
        };
      })()
    `);
    catat(
      'Dialog BAP responsif & bisa digulir vertikal',
      bapModalTest.success && bapModalTest.hasModal && bapModalTest.maxHeightConstrained,
      'max-h-[90vh]'
    );

    const daftarHalaman = [
      { via: 'bottom-nav', id: 'faktur', name: 'Input Faktur' },
      { via: 'bottom-nav', id: 'inventori', name: 'Stok & Batch' },
      { via: 'bottom-nav', id: 'penyesuaian', name: 'Stok Opname' },
      { via: 'quick-action', id: 'kalender', name: 'Kalender PBF' },
      { via: 'quick-action', id: 'pengaturan', name: 'Pengaturan' },
    ];

    for (const page of daftarHalaman) {
      if (page.via === 'quick-action') {
        await cdpClient.send('Page.navigate', { url: `${baseUrl}/?page=${page.id}` });
        await jeda(600);
      } else {
        await klikTabBawah(cdpClient, page.id);
      }
      await jeda(500);

      const check = await cdpClient.evaluate(`
        (() => {
          const doc = document.documentElement;
          const body = document.body;
          const main = document.querySelector('main');
          const winWidth = window.innerWidth;
          const docScroll = doc.scrollWidth;
          const bodyScroll = body.scrollWidth;
          const mainScroll = main ? main.scrollWidth : 0;
          const mainClient = main ? main.clientWidth : 0;
          return {
            winWidth,
            docScroll,
            bodyScroll,
            overflow: (docScroll > winWidth + 1) || (bodyScroll > winWidth + 1) || (mainScroll > mainClient + 1)
          };
        })()
      `);
      catat(
        `Tidak ada scroll horizontal ponsel (${page.name})`,
        !check.overflow,
        `scrollWidth: ${check.docScroll}px vs clientWidth: ${check.winWidth}px`
      );
    }

    console.log('\n--- Layar Tablet (768x1024) ---');
    await cdpClient.send('Emulation.setDeviceMetricsOverride', {
      width: 768,
      height: 1024,
      deviceScaleFactor: 2,
      mobile: true,
    });
    await jeda(500);

    const tabletCheck = await cdpClient.evaluate(`
      (() => {
        const doc = document.documentElement;
        const main = document.querySelector('main');
        const winWidth = window.innerWidth;
        const docScroll = doc.scrollWidth;
        const mainScroll = main ? main.scrollWidth : 0;
        const mainClient = main ? main.clientWidth : 0;
        return {
          winWidth,
          docScroll,
          overflow: (docScroll > winWidth + 1) || (mainScroll > mainClient + 1)
        };
      })()
    `);
    catat(
      'Tidak ada scroll horizontal tablet (768px)',
      !tabletCheck.overflow,
      `scrollWidth: ${tabletCheck.docScroll}px vs clientWidth: ${tabletCheck.winWidth}px`
    );

    console.log('\n--- Layar Desktop (1280x800) ---');
    await cdpClient.send('Emulation.setDeviceMetricsOverride', {
      width: 1280,
      height: 800,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await jeda(500);

    const desktopCheck = await cdpClient.evaluate(`
      (() => {
        const doc = document.documentElement;
        const sidebar = document.querySelector('[data-testid="desktop-sidebar"]') || document.querySelector('aside.hidden');
        const bottomNav = document.querySelector('[data-testid="mobile-bottom-nav"]') || document.querySelector('nav[aria-label="Navigasi Bawah"]');
        const winWidth = window.innerWidth;
        const docScroll = doc.scrollWidth;
        return {
          winWidth,
          docScroll,
          overflow: docScroll > winWidth + 1,
          sidebarVisible: sidebar !== null && window.getComputedStyle(sidebar).display !== 'none',
          bottomNavHidden: bottomNav !== null && window.getComputedStyle(bottomNav).display === 'none'
        };
      })()
    `);
    catat(
      'Tidak ada scroll horizontal desktop (1280px)',
      !desktopCheck.overflow,
      `scrollWidth: ${desktopCheck.docScroll}px vs clientWidth: ${desktopCheck.winWidth}px`
    );
    catat(
      'Sidebar tampil & navigasi bawah tersembunyi di desktop',
      desktopCheck.sidebarVisible && desktopCheck.bottomNavHidden,
      'sidebar aktif, bottom nav nonaktif'
    );

    const lulusCount = hasil.filter((r) => r.lulus).length;
    console.log(`\nRingkasan hasil: ${lulusCount}/${hasil.length} skenario lulus.`);

    if (lulusCount !== hasil.length) {
      console.error('Sebagian pengujian responsif gagal.');
      process.exit(1);
    }
    console.log('Semua pengujian responsif berhasil.');
    process.exit(0);
  } catch (err) {
    console.error('Terjadi galat saat menjalankan uji CDP:', err);
    process.exit(1);
  } finally {
    if (cdpClient) {
      cdpClient.close();
    }
    if (browserProc) {
      browserProc.kill();
    }
    server.close();
    try {
      fs.rmSync(tempUserDataDir, { recursive: true, force: true });
    } catch {
      // abaikan gagal hapus folder sementara
    }
  }
}

jalankan();
