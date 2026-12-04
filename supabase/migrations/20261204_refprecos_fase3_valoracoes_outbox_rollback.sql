-- ============================================================================
-- ROLLBACK — FASE 3: Valorações, Snapshots, Memória e Outbox
-- ============================================================================
DROP TABLE IF EXISTS public.refprecos_outbox_eventos CASCADE;
DROP TABLE IF EXISTS public.refprecos_valoracao_estimativas_preliminares CASCADE;
DROP TABLE IF EXISTS public.refprecos_valoracao_memorias CASCADE;
DROP TABLE IF EXISTS public.refprecos_valoracao_snapshots CASCADE;
DROP TABLE IF EXISTS public.refprecos_valoracao_quantitativos CASCADE;
DROP TABLE IF EXISTS public.refprecos_valoracoes CASCADE;
