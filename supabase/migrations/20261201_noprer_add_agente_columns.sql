-- ============================================================================
-- SIGERD Mobile - NOPRER: Adiciona colunas de identificação do agente emissor
-- Corrige erro PGRST204 ("Could not find the 'criado_por' column of 'noprer'")
-- ============================================================================

ALTER TABLE public.noprer
    ADD COLUMN IF NOT EXISTS criado_por uuid NULL,
    ADD COLUMN IF NOT EXISTS funcao_agente text NULL;

-- Atualiza o cache de schema do PostgREST
NOTIFY pgrst, 'reload schema';
