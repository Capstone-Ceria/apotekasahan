// Penyimpanan cache dua tingkat untuk frontend SIMAAF:
// L1: Map memori (< 1ms saat pindah tab)
// L2: IndexedDB persisten (tahan refresh halaman & mode baca-saja saat offline)

const DB_NAME = 'simaaf_api_cache_v1';
const DB_VERSION = 1;
const STORE_NAME = 'entries';
const DEFAULT_MAX_AGE_MS = 24 * 60 * 60 * 1000; // 24 jam fallback baca-saja offline
const MAX_L1_ENTRIES = 150;

const memoryStore = new Map();
let dbPromise = null;
let idbAvailable = null;

function hasIndexedDb() {
  if (idbAvailable !== null) return idbAvailable;
  idbAvailable = typeof indexedDB !== 'undefined' && indexedDB !== null;
  return idbAvailable;
}

function openDb() {
  if (!hasIndexedDb()) return Promise.resolve(null);
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          const store = db.createObjectStore(STORE_NAME, { keyPath: 'fullKey' });
          store.createIndex('by_scope', 'scope', { unique: false });
          store.createIndex('by_savedAt', 'savedAt', { unique: false });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => {
        idbAvailable = false;
        resolve(null);
      };
    } catch {
      idbAvailable = false;
      resolve(null);
    }
  });

  return dbPromise;
}

function buildFullKey(scope, key) {
  return `${scope || 'anon'}::${key}`;
}

function estimateBytes(value) {
  try {
    const str = typeof value === 'string' ? value : JSON.stringify(value);
    return str ? str.length * 2 : 0;
  } catch {
    return 0;
  }
}

function setMemory(fullKey, record) {
  if (memoryStore.has(fullKey)) {
    memoryStore.delete(fullKey);
  } else if (memoryStore.size >= MAX_L1_ENTRIES) {
    const oldest = memoryStore.keys().next().value;
    if (oldest !== undefined) memoryStore.delete(oldest);
  }
  memoryStore.set(fullKey, record);
}

export async function getCacheEntry(scope, key, now = Date.now()) {
  const fullKey = buildFullKey(scope, key);
  const mem = memoryStore.get(fullKey);
  if (mem) {
    if (now < mem.expiresAt) return mem;
    memoryStore.delete(fullKey);
  }

  const db = await openDb();
  if (!db) return null;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(fullKey);
      req.onsuccess = () => {
        const rec = req.result || null;
        if (!rec || now >= rec.expiresAt) {
          resolve(null);
          return;
        }
        setMemory(fullKey, rec);
        resolve(rec);
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function setCacheEntry(
  scope,
  key,
  { path, data, freshMs = 30_000, maxAgeMs = DEFAULT_MAX_AGE_MS, now = Date.now() } = {}
) {
  const fullKey = buildFullKey(scope, key);
  const record = {
    fullKey,
    scope: scope || 'anon',
    key,
    path: path || '/',
    data,
    savedAt: now,
    freshUntil: now + Math.max(0, freshMs),
    expiresAt: now + Math.max(freshMs, maxAgeMs),
    sizeBytes: estimateBytes(data),
  };

  setMemory(fullKey, record);

  const db = await openDb();
  if (!db) return record;

  await new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });

  return record;
}

export async function invalidateCachePrefixes(scope, prefixes) {
  const matchPrefix = (path) => {
    if (!Array.isArray(prefixes) || prefixes.length === 0) return true;
    return prefixes.some((pref) => path === pref || path.startsWith(`${pref}/`));
  };

  for (const [fullKey, rec] of memoryStore.entries()) {
    if ((!scope || rec.scope === scope) && matchPrefix(rec.path)) {
      memoryStore.delete(fullKey);
    }
  }

  const db = await openDb();
  if (!db) return;

  await new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.openCursor();
      req.onsuccess = () => {
        const cursor = req.result;
        if (!cursor) return;
        const rec = cursor.value;
        if ((!scope || rec.scope === scope) && matchPrefix(rec.path)) {
          cursor.delete();
        }
        cursor.continue();
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function clearAllCache() {
  memoryStore.clear();
  const db = await openDb();
  if (!db) return;

  await new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function getCacheStats(scope = null, now = Date.now()) {
  const db = await openDb();
  if (!db) {
    let count = 0;
    let totalBytes = 0;
    let lastSyncedAt = null;
    for (const rec of memoryStore.values()) {
      if (scope && rec.scope !== scope) continue;
      if (now >= rec.expiresAt) continue;
      count += 1;
      totalBytes += rec.sizeBytes || 0;
      if (!lastSyncedAt || rec.savedAt > lastSyncedAt) lastSyncedAt = rec.savedAt;
    }
    return { backend: 'Memori', count, totalBytes, lastSyncedAt };
  }

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => {
        const rows = Array.isArray(req.result) ? req.result : [];
        let count = 0;
        let totalBytes = 0;
        let lastSyncedAt = null;
        for (const rec of rows) {
          if (scope && rec.scope !== scope) continue;
          if (now >= rec.expiresAt) continue;
          count += 1;
          totalBytes += rec.sizeBytes || 0;
          if (!lastSyncedAt || rec.savedAt > lastSyncedAt) lastSyncedAt = rec.savedAt;
        }
        resolve({ backend: 'IndexedDB', count, totalBytes, lastSyncedAt });
      };
      req.onerror = () => resolve({ backend: 'Memori', count: memoryStore.size, totalBytes: 0, lastSyncedAt: null });
    } catch {
      resolve({ backend: 'Memori', count: memoryStore.size, totalBytes: 0, lastSyncedAt: null });
    }
  });
}

export { DEFAULT_MAX_AGE_MS };
