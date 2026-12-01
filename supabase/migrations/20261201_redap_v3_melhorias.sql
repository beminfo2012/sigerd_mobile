-- ============================================================================
-- SIGERD - MÓDULO REDAP V3 (Melhorias: Prejuízos Privados e Ações Estruturadas)
-- ============================================================================

-- Adiciona diferenciação entre Prejuízos Econômicos Públicos e Privados
ALTER TABLE public.redap_prejuizos
    ADD COLUMN IF NOT EXISTS tipo_prejuizo text NOT NULL DEFAULT 'PUBLICO';

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'redap_prejuizos_tipo_prejuizo_check'
    ) THEN
        ALTER TABLE public.redap_prejuizos
            ADD CONSTRAINT redap_prejuizos_tipo_prejuizo_check
            CHECK (tipo_prejuizo IN ('PUBLICO', 'PRIVADO'));
    END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_redap_prejuizos_tipo
    ON public.redap_prejuizos(relatorio_id, tipo_prejuizo);
