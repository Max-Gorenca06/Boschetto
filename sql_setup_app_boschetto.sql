-- =====================================================================================
-- SETUP APP MOBILE (DIPENDENTI + MODALITÀ CAPO + NOTIFICHE PUSH) PER ALBERGO BOSCHETTO
-- Eseguire UNA VOLTA nell'SQL Editor del progetto Supabase Cloud di Boschetto:
-- https://supabase.com/dashboard/project/fwmixkwojjdgljcynycu/sql/new
-- Script completamente idempotente (sicuro da rieseguire).
-- =====================================================================================

-- 1. Colonne email, PIN (password) e flag primo cambio PIN su public.staff
ALTER TABLE public.staff
  ADD COLUMN IF NOT EXISTS email TEXT,
  ADD COLUMN IF NOT EXISTS password TEXT,
  ADD COLUMN IF NOT EXISTS pin_cambiato BOOLEAN NOT NULL DEFAULT false;

-- 2. Tabella conferme lettura turni
CREATE TABLE IF NOT EXISTS public.conferme_turni (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    data_lunedi DATE NOT NULL,
    nome_dipendente TEXT NOT NULL,
    confermato_il TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    UNIQUE (data_lunedi, nome_dipendente)
);

CREATE INDEX IF NOT EXISTS idx_conferme_turni_week
    ON public.conferme_turni (data_lunedi);

ALTER TABLE public.conferme_turni ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Conferme turni select" ON public.conferme_turni;
DROP POLICY IF EXISTS "Conferme turni insert" ON public.conferme_turni;
DROP POLICY IF EXISTS "Conferme turni update" ON public.conferme_turni;
DROP POLICY IF EXISTS "Conferme turni admin delete" ON public.conferme_turni;

CREATE POLICY "Conferme turni select" ON public.conferme_turni
  FOR SELECT USING (true);

CREATE POLICY "Conferme turni insert" ON public.conferme_turni
  FOR INSERT WITH CHECK (
    data_lunedi IS NOT NULL
    AND length(trim(nome_dipendente)) > 0
  );

CREATE POLICY "Conferme turni update" ON public.conferme_turni
  FOR UPDATE
  USING (true)
  WITH CHECK (length(trim(nome_dipendente)) > 0);

CREATE POLICY "Conferme turni admin delete" ON public.conferme_turni
  FOR DELETE TO authenticated
  USING (true);

GRANT SELECT, INSERT, UPDATE ON public.conferme_turni TO anon, authenticated;
GRANT DELETE ON public.conferme_turni TO authenticated;

-- 3. Tabella notifiche in-app & Realtime
CREATE TABLE IF NOT EXISTS public.notifiche (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    destinatario TEXT NOT NULL DEFAULT 'TUTTI',
    titolo TEXT NOT NULL,
    messaggio TEXT NOT NULL,
    tipo TEXT NOT NULL DEFAULT 'info',
    letto BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_notifiche_dest
    ON public.notifiche (destinatario, created_at DESC);

ALTER TABLE public.notifiche ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Notifiche select" ON public.notifiche;
DROP POLICY IF EXISTS "Notifiche insert anon admin" ON public.notifiche;
DROP POLICY IF EXISTS "Notifiche update read" ON public.notifiche;
DROP POLICY IF EXISTS "Notifiche admin manage" ON public.notifiche;

CREATE POLICY "Notifiche select" ON public.notifiche
  FOR SELECT USING (true);

CREATE POLICY "Notifiche insert anon admin" ON public.notifiche
  FOR INSERT WITH CHECK (
    destinatario = 'ADMIN'
    AND length(trim(titolo)) > 0
    AND length(trim(messaggio)) > 0
  );

CREATE POLICY "Notifiche update read" ON public.notifiche
  FOR UPDATE
  USING (true)
  WITH CHECK (letto = true);

CREATE POLICY "Notifiche admin manage" ON public.notifiche
  FOR ALL TO authenticated
  USING (true)
  WITH CHECK (true);

GRANT SELECT, INSERT, UPDATE ON public.notifiche TO anon, authenticated;
GRANT DELETE ON public.notifiche TO authenticated;

-- 4. Tabella sottoscrizioni Web Push
CREATE TABLE IF NOT EXISTS public.push_subscriptions (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    nome_dipendente TEXT NOT NULL,
    subscription JSONB NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_push_subs_nome
    ON public.push_subscriptions (nome_dipendente);

ALTER TABLE public.push_subscriptions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Push subs insert" ON public.push_subscriptions;
DROP POLICY IF EXISTS "Push subs admin manage" ON public.push_subscriptions;

CREATE POLICY "Push subs insert" ON public.push_subscriptions
  FOR INSERT WITH CHECK (
    length(trim(nome_dipendente)) > 0
    AND subscription IS NOT NULL
  );

CREATE POLICY "Push subs admin manage" ON public.push_subscriptions
  FOR ALL TO authenticated
  USING (true)
  WITH CHECK (true);

GRANT SELECT, INSERT ON public.push_subscriptions TO anon, authenticated;
GRANT UPDATE, DELETE ON public.push_subscriptions TO authenticated;

-- 5. RPC sicura per login dipendente (Nome o Email + PIN/Password)
DROP FUNCTION IF EXISTS public.verify_staff_credentials(TEXT, TEXT);
CREATE OR REPLACE FUNCTION public.verify_staff_credentials(
    p_login TEXT,
    p_password TEXT
)
RETURNS TABLE (
    id BIGINT,
    name TEXT,
    email TEXT,
    "group" TEXT,
    pin_cambiato BOOLEAN
)
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
    SELECT s.id, s.name, s.email, s."group", coalesce(s.pin_cambiato, false)
    FROM public.staff s
    WHERE s.password IS NOT NULL
      AND length(trim(s.password)) > 0
      AND s.password = trim(p_password)
      AND (
          lower(coalesce(s.email, '')) = lower(trim(p_login))
          OR lower(s.name) = lower(trim(p_login))
      )
    LIMIT 1;
$$;

GRANT EXECUTE ON FUNCTION public.verify_staff_credentials(TEXT, TEXT) TO anon, authenticated;

-- 5b. RPC sicura per permettere al dipendente di cambiare autonomamente il proprio PIN
DROP FUNCTION IF EXISTS public.change_staff_pin(BIGINT, TEXT, TEXT);
CREATE OR REPLACE FUNCTION public.change_staff_pin(
    p_staff_id BIGINT,
    p_old_password TEXT,
    p_new_password TEXT
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    updated_count INTEGER;
BEGIN
    IF length(trim(coalesce(p_new_password, ''))) < 4 THEN
        RAISE EXCEPTION 'Il nuovo PIN deve avere almeno 4 caratteri.';
    END IF;

    UPDATE public.staff
    SET password = trim(p_new_password),
        pin_cambiato = true
    WHERE id = p_staff_id
      AND password IS NOT NULL
      AND password = trim(p_old_password);

    GET DIAGNOSTICS updated_count = ROW_COUNT;
    RETURN updated_count = 1;
END;
$$;

GRANT EXECUTE ON FUNCTION public.change_staff_pin(BIGINT, TEXT, TEXT) TO anon, authenticated;

-- 5c. RPC per segnare che il dipendente ha scelto di mantenere il PIN iniziale
DROP FUNCTION IF EXISTS public.mark_staff_pin_kept(BIGINT, TEXT);
CREATE OR REPLACE FUNCTION public.mark_staff_pin_kept(
    p_staff_id BIGINT,
    p_current_password TEXT
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    updated_count INTEGER;
BEGIN
    UPDATE public.staff
    SET pin_cambiato = true
    WHERE id = p_staff_id
      AND password IS NOT NULL
      AND password = trim(p_current_password);

    GET DIAGNOSTICS updated_count = ROW_COUNT;
    RETURN updated_count = 1;
END;
$$;

GRANT EXECUTE ON FUNCTION public.mark_staff_pin_kept(BIGINT, TEXT) TO anon, authenticated;

-- 6. RPC per recuperare le subscription Push del Capo ('ADMIN') quando un dipendente conferma o invia ferie
DROP FUNCTION IF EXISTS public.get_admin_push_subscriptions();
CREATE OR REPLACE FUNCTION public.get_admin_push_subscriptions()
RETURNS TABLE (
    subscription JSONB
)
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
    SELECT ps.subscription
    FROM public.push_subscriptions ps
    WHERE ps.nome_dipendente = 'ADMIN';
$$;

GRANT EXECUTE ON FUNCTION public.get_admin_push_subscriptions() TO anon, authenticated;

-- 7. Abilita Supabase Realtime sulle tabelle usate dall'App (idempotente)
DO $$
DECLARE
    tbl TEXT;
BEGIN
    FOREACH tbl IN ARRAY ARRAY['conferme_turni', 'notifiche', 'assenze_globali', 'turni_salvati']
    LOOP
        IF NOT EXISTS (
            SELECT 1 FROM pg_publication_tables
            WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = tbl
        ) THEN
            EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', tbl);
        END IF;
    END LOOP;
END;
$$;

-- 8. Protezione colonne sensibili (email, password) su public.staff
REVOKE SELECT ON public.staff FROM anon;
GRANT SELECT (id, created_at, name, "group", "maxShifts", is_fisso, fa_camere) ON public.staff TO anon;
GRANT SELECT ON public.staff TO authenticated;

NOTIFY pgrst, 'reload schema';
