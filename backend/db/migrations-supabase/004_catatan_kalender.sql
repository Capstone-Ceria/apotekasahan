-- Migrasi Supabase 004: Tabel catatan harian kalender operasional (non-destruktif / idempoten)
-- Mempromosikan draf 013_catatan_kalender.sql ke skema Supabase aktif agar catatan sinkron lintas shift/perangkat.

CREATE TABLE IF NOT EXISTS public.catatan_kalender (
    id SERIAL PRIMARY KEY,
    tanggal DATE NOT NULL,
    teks TEXT NOT NULL,
    kategori VARCHAR(20) NOT NULL DEFAULT 'merah'
        CHECK (kategori IN ('merah', 'pbf', 'opname')),
    selesai BOOLEAN NOT NULL DEFAULT false,
    user_id INTEGER REFERENCES public.pengguna(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_catatan_kalender_tanggal
    ON public.catatan_kalender(tanggal);

ALTER TABLE public.catatan_kalender ENABLE ROW LEVEL SECURITY;
