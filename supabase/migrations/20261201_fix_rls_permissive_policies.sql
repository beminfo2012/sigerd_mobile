-- ============================================================================
-- SIGERD Mobile - Fix RLS: Garante política PERMISSIVE base em tabelas
-- multi-tenant que possuíam apenas a política RESTRICTIVE (ex: noprer,
-- noprer_revistoria, noprer_rascunhos, etc.).
-- ============================================================================
-- No PostgreSQL, quando RLS está habilitado e existe APENAS política
-- RESTRICTIVE (sem nenhuma política PERMISSIVE), o acesso retorna 0 registros.
-- Este script verifica todas as tabelas com `tenant_isolation_policy` e,
-- caso a tabela ainda não possua nenhuma política PERMISSIVE, cria a política
-- base restrita ao `tenant_id = public.current_tenant_id()`.
-- ============================================================================

DO $$
DECLARE
    r record;
    v_has_permissive boolean;
BEGIN
    FOR r IN
        SELECT DISTINCT tablename
        FROM pg_policies
        WHERE schemaname = 'public'
          AND policyname = 'tenant_isolation_policy'
    LOOP
        SELECT EXISTS (
            SELECT 1
            FROM pg_policies
            WHERE schemaname = 'public'
              AND tablename = r.tablename
              AND permissive = 'PERMISSIVE'
        ) INTO v_has_permissive;

        IF NOT v_has_permissive THEN
            EXECUTE format(
                'CREATE POLICY tenant_authenticated_base_access ON public.%I AS PERMISSIVE FOR ALL TO authenticated USING (tenant_id = public.current_tenant_id()) WITH CHECK (tenant_id = public.current_tenant_id())',
                r.tablename
            );
            RAISE NOTICE 'Política PERMISSIVE base criada para public.%', r.tablename;
        END IF;
    END LOOP;
END $$;

-- Garantia explícita para as tabelas do módulo NOPRER
DO $$
DECLARE
    v_table text;
    v_has_permissive boolean;
BEGIN
    FOREACH v_table IN ARRAY ARRAY['noprer', 'noprer_revistoria', 'noprer_rascunhos'] LOOP
        IF to_regclass('public.' || v_table) IS NULL THEN
            CONTINUE;
        END IF;

        SELECT EXISTS (
            SELECT 1
            FROM pg_policies
            WHERE schemaname = 'public'
              AND tablename = v_table
              AND permissive = 'PERMISSIVE'
        ) INTO v_has_permissive;

        IF NOT v_has_permissive THEN
            EXECUTE format(
                'CREATE POLICY tenant_authenticated_base_access ON public.%I AS PERMISSIVE FOR ALL TO authenticated USING (tenant_id = public.current_tenant_id()) WITH CHECK (tenant_id = public.current_tenant_id())',
                v_table
            );
        END IF;
    END LOOP;
END $$;

NOTIFY pgrst, 'reload schema';
