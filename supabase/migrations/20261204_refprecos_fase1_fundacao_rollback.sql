-- ============================================================================
-- ROLLBACK — FASE 1: Módulo de Referenciais de Preços (refprecos)
-- ============================================================================
DROP TABLE IF EXISTS public.refprecos_importacao_itens CASCADE;
DROP TABLE IF EXISTS public.refprecos_importacoes CASCADE;
DROP TABLE IF EXISTS public.refprecos_precos CASCADE;
DROP TABLE IF EXISTS public.refprecos_insumos CASCADE;
DROP TABLE IF EXISTS public.refprecos_referenciais CASCADE;
DROP TABLE IF EXISTS public.refprecos_auditoria CASCADE;
DROP TABLE IF EXISTS public.refprecos_s2id_correspondencia CASCADE;

DROP FUNCTION IF EXISTS public.trg_refprecos_set_updated_at() CASCADE;
DROP FUNCTION IF EXISTS public.trg_refprecos_enforce_tenant() CASCADE;
