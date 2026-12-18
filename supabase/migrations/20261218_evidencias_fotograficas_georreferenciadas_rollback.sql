-- ============================================================================
-- SIGERD Mobile - Rollback Seguro (Não-Destrutivo) das Evidências V2
-- ============================================================================
-- Conforme diretriz do projeto: rollback desativa apenas a feature flag e
-- retorna ao fluxo legado sem apagar evidências novas, auditorias ou versões.
-- ============================================================================

UPDATE public.tenants
SET configuracoes = COALESCE(configuracoes, '{}'::jsonb) || jsonb_build_object(
    'evidencias_v2_enabled', false,
    'evidencias_v2_modules', jsonb_build_object(
        'vistoria', false,
        'ocorrencia', false,
        'interdicao', false,
        'desinterdicao', false,
        'noprer', false,
        'redap', false
    )
);
