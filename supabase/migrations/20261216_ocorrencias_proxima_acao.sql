-- ============================================================================
-- SIGERD - Módulo de Ocorrências: Campos estruturados para Próxima Ação
-- Retrocompatível: colunas opcionais; registros antigos continuam válidos.
-- ============================================================================
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'ocorrencias_operacionais' AND column_name = 'proxima_acao_providencia'
    ) THEN
        ALTER TABLE public.ocorrencias_operacionais ADD COLUMN proxima_acao_providencia text;
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'ocorrencias_operacionais' AND column_name = 'proxima_acao_unidade'
    ) THEN
        ALTER TABLE public.ocorrencias_operacionais ADD COLUMN proxima_acao_unidade text;
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'ocorrencias_operacionais' AND column_name = 'proxima_acao_prazo'
    ) THEN
        ALTER TABLE public.ocorrencias_operacionais ADD COLUMN proxima_acao_prazo text;
    END IF;
END $$;

NOTIFY pgrst, 'reload schema';
