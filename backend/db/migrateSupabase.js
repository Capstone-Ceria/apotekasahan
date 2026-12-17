'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { buatPool } = require('../src/db');
const { hashPassword } = require('../src/auth');

const FOLDER = path.join(__dirname, 'migrations-supabase');

const AKUN_AWAL = [
  {
    nama: 'Ibu Anni (Komisaris)',
    email: 'admin@apotek.local',
    password: process.env.SEED_ADMIN_PASSWORD || 'admin123',
    role: 'admin',
  },
  {
    nama: 'Karyawan Shift Apotek',
    email: 'karyawan@apotek.local',
    password: process.env.SEED_KARYAWAN_PASSWORD || 'karyawan123',
    role: 'karyawan',
  },
];

async function seedPenggunaAwal(pool, { logger = console } = {}) {
  for (const akun of AKUN_AWAL) {
    const existing = await pool.query('SELECT id FROM public.pengguna WHERE email = $1', [akun.email]);
    if (existing.rows.length > 0) continue;
    const hash = hashPassword(akun.password);
    await pool.query(
      `INSERT INTO public.pengguna (nama, email, password_hash, role, is_active)
       VALUES ($1, $2, $3, $4, true)
       ON CONFLICT (email) DO NOTHING`,
      [akun.nama, akun.email, hash, akun.role]
    );
    logger.log(`[migrasi-supabase] seed akun ${akun.email} (${akun.role})`);
  }
}

async function jalankanMigrasiSupabase(pool, { logger = console } = {}) {
  await pool.query(`CREATE TABLE IF NOT EXISTS public._migrasi_supabase (
    nama VARCHAR(255) PRIMARY KEY,
    dijalankan_pada TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`);
  await pool.query('ALTER TABLE public._migrasi_supabase ENABLE ROW LEVEL SECURITY');

  const sudah = new Set((await pool.query('SELECT nama FROM public._migrasi_supabase')).rows.map((r) => r.nama));
  const files = fs.readdirSync(FOLDER).filter((f) => f.endsWith('.sql')).sort();
  const baru = files.filter((f) => !sudah.has(f));

  for (const nama of baru) {
    const sql = fs.readFileSync(path.join(FOLDER, nama), 'utf8');
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(sql);
      await client.query('INSERT INTO public._migrasi_supabase (nama) VALUES ($1)', [nama]);
      await client.query('COMMIT');
      logger.log(`[migrasi-supabase] ok  ${nama}`);
    } catch (err) {
      await client.query('ROLLBACK');
      throw new Error(`migrasi-supabase ${nama} gagal: ${err.message}`);
    } finally {
      client.release();
    }
  }

  await seedPenggunaAwal(pool, { logger });

  if (!baru.length) logger.log('[migrasi-supabase] skema sudah terbaru, tidak ada file baru dijalankan');
  return baru;
}

if (require.main === module) {
  const pool = buatPool(process.env.DATABASE_URL);
  jalankanMigrasiSupabase(pool)
    .catch((err) => {
      console.error(`[migrasi-supabase] ${err.message}`);
      process.exitCode = 1;
    })
    .finally(() => pool.end());
}

module.exports = { jalankanMigrasiSupabase, seedPenggunaAwal };
