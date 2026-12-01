-- ============================================================================
-- SIGERD - REDAP V3: Vínculo explícito entre Usuários e Secretarias
-- Permite vincular um ou mais órgãos/secretarias a cada usuário diretamente
-- na tela do Portal REDAP (ex: usuário da SECURB preenchendo SECOBR).
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.redap_usuario_secretaria (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    secretaria_key text NOT NULL,
    created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
    created_at timestamp with time zone NOT NULL DEFAULT now(),
    CONSTRAINT uq_redap_usuario_secretaria UNIQUE (user_id, secretaria_key)
);

CREATE INDEX IF NOT EXISTS idx_redap_usuario_secretaria_user
    ON public.redap_usuario_secretaria(user_id);

CREATE INDEX IF NOT EXISTS idx_redap_usuario_secretaria_sec
    ON public.redap_usuario_secretaria(secretaria_key);

ALTER TABLE public.redap_usuario_secretaria ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "redap_user_sec_select" ON public.redap_usuario_secretaria;
CREATE POLICY "redap_user_sec_select"
    ON public.redap_usuario_secretaria
    FOR SELECT
    TO authenticated
    USING (true);

DROP POLICY IF EXISTS "redap_user_sec_manage" ON public.redap_usuario_secretaria;
CREATE POLICY "redap_user_sec_manage"
    ON public.redap_usuario_secretaria
    FOR ALL
    TO authenticated
    USING (true)
    WITH CHECK (true);
