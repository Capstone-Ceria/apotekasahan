'use strict';

/**
 * Ganti password akun yang sudah ada di database.
 * Dipakai untuk mengganti password demo (admin123/karyawan123) pada akun
 * yang terlanjur dibuat sebelum seed mewajibkan password dari env.
 *
 *   PASSWORD_BARU='...' npm run db:ganti-password -- admin@apotek.local
 *
 * Password dibaca dari env (bukan argumen) supaya tidak tersimpan di riwayat shell.
 */

const { buatPool } = require('../src/db');
const { hashPassword } = require('../src/auth');
const { ambilPasswordSeed } = require('./migrateSupabase');

async function gantiPassword(pool, email, passwordBaru) {
  const hash = hashPassword(passwordBaru);
  const { rows } = await pool.query(
    `UPDATE public.pengguna
        SET password_hash = $2, updated_at = NOW()
      WHERE LOWER(email) = LOWER($1)
      RETURNING email, role`,
    [email, hash]
  );
  return rows[0] || null;
}

if (require.main === module) {
  const email = String(process.argv[2] || '').trim();
  if (!email) {
    console.error('Pemakaian: PASSWORD_BARU=... npm run db:ganti-password -- <email>');
    process.exit(1);
  }
  let passwordBaru;
  try {
    passwordBaru = ambilPasswordSeed({ envPassword: 'PASSWORD_BARU', email });
  } catch (err) {
    console.error(`[ganti-password] ${err.message}`);
    process.exit(1);
  }
  const pool = buatPool(process.env.DATABASE_URL);
  gantiPassword(pool, email, passwordBaru)
    .then((hasil) => {
      if (!hasil) {
        console.error(`[ganti-password] akun ${email} tidak ditemukan`);
        process.exitCode = 1;
        return;
      }
      console.log(`[ganti-password] password ${hasil.email} (${hasil.role}) berhasil diganti`);
    })
    .catch((err) => {
      console.error(`[ganti-password] ${err.message}`);
      process.exitCode = 1;
    })
    .finally(() => pool.end());
}

module.exports = { gantiPassword };
