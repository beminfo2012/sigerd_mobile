-- ============================================================================
-- ROLLBACK — FASE 2: Catálogo de Composições e Parâmetros Técnicos
-- ============================================================================
DROP TABLE IF EXISTS public.refprecos_composicao_itens CASCADE;
DROP TABLE IF EXISTS public.refprecos_composicoes CASCADE;
DROP TABLE IF EXISTS public.refprecos_parametros_empolamento CASCADE;
DROP TABLE IF EXISTS public.refprecos_parametros_encargos_bdi CASCADE;
DROP TABLE IF EXISTS public.refprecos_indices_reajuste CASCADE;
DROP TABLE IF EXISTS public.refprecos_parametros_custo_hora_servidor CASCADE;
