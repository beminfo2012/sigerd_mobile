-- ============================================================================
-- SIGERD Mobile - Cadastro Editável de Bairros e Logradouros (Ruas)
-- Permite consultar, incluir, editar e remover bairros e ruas na tela de
-- Configurações, sincronizados em banco de dados.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.bairros (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    nome text NOT NULL UNIQUE,
    ativo boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.logradouros (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    nome text NOT NULL,
    bairro text NOT NULL,
    ativo boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT logradouros_nome_bairro_unique UNIQUE (nome, bairro)
);

CREATE INDEX IF NOT EXISTS idx_bairros_nome ON public.bairros (nome);
CREATE INDEX IF NOT EXISTS idx_logradouros_nome ON public.logradouros (nome);
CREATE INDEX IF NOT EXISTS idx_logradouros_bairro ON public.logradouros (bairro);

ALTER TABLE public.bairros ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.logradouros ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'bairros' AND policyname = 'bairros_select_auth') THEN
        CREATE POLICY bairros_select_auth ON public.bairros FOR SELECT TO authenticated USING (true);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'bairros' AND policyname = 'bairros_insert_auth') THEN
        CREATE POLICY bairros_insert_auth ON public.bairros FOR INSERT TO authenticated WITH CHECK (true);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'bairros' AND policyname = 'bairros_update_auth') THEN
        CREATE POLICY bairros_update_auth ON public.bairros FOR UPDATE TO authenticated USING (true) WITH CHECK (true);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'bairros' AND policyname = 'bairros_delete_auth') THEN
        CREATE POLICY bairros_delete_auth ON public.bairros FOR DELETE TO authenticated USING (true);
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'logradouros' AND policyname = 'logradouros_select_auth') THEN
        CREATE POLICY logradouros_select_auth ON public.logradouros FOR SELECT TO authenticated USING (true);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'logradouros' AND policyname = 'logradouros_insert_auth') THEN
        CREATE POLICY logradouros_insert_auth ON public.logradouros FOR INSERT TO authenticated WITH CHECK (true);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'logradouros' AND policyname = 'logradouros_update_auth') THEN
        CREATE POLICY logradouros_update_auth ON public.logradouros FOR UPDATE TO authenticated USING (true) WITH CHECK (true);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'logradouros' AND policyname = 'logradouros_delete_auth') THEN
        CREATE POLICY logradouros_delete_auth ON public.logradouros FOR DELETE TO authenticated USING (true);
    END IF;
END $$;

NOTIFY pgrst, 'reload schema';
