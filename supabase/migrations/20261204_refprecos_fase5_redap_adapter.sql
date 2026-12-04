-- ============================================================================
-- SIGERD - Módulo de Referenciais de Preços e Composições de Custos
-- FASE 5: Lado do REDAP — Snapshot Local (Sem FK para refprecos_*)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.redap_refprecos_snapshots (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
    evento_id uuid,
    relatorio_id uuid,
    valoracao_id text NOT NULL,
    versao integer NOT NULL DEFAULT 1,
    natureza text NOT NULL CHECK (natureza IN ('DANO', 'PREJ', 'RESP', 'DESP')),
    maturidade text NOT NULL DEFAULT 'validado',
    valor_total NUMERIC(14,2) NOT NULL DEFAULT 0,
    composicao_codigo text,
    descricao text,
    validado_por_nome text,
    validado_em timestamptz,
    memoria_url text,
    snapshot_json jsonb NOT NULL DEFAULT '{}'::jsonb,
    estimativa_manual_fallback boolean NOT NULL DEFAULT false,
    reconciliado boolean NOT NULL DEFAULT true,
    importado_em timestamptz NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, valoracao_id, versao)
);

CREATE INDEX IF NOT EXISTS idx_redap_refprecos_snap_evento
    ON public.redap_refprecos_snapshots (tenant_id, evento_id, natureza);

DROP TRIGGER IF EXISTS trg_tenant_auto_redap_refprecos_snapshots ON public.redap_refprecos_snapshots;
CREATE TRIGGER trg_tenant_auto_redap_refprecos_snapshots
    BEFORE INSERT ON public.redap_refprecos_snapshots
    FOR EACH ROW EXECUTE FUNCTION public.trg_set_tenant_id();

ALTER TABLE public.redap_refprecos_snapshots ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS redap_refprecos_snapshots_rls ON public.redap_refprecos_snapshots;
CREATE POLICY redap_refprecos_snapshots_rls ON public.redap_refprecos_snapshots
    FOR ALL TO authenticated
    USING (public.is_super_admin() OR tenant_id = public.current_tenant_id())
    WITH CHECK (public.is_super_admin() OR tenant_id = public.current_tenant_id());

-- Habilitar feature flag 'refprecos' nos tenants existentes
UPDATE public.tenants
SET modulos_ativos = jsonb_set(coalesce(modulos_ativos, '{}'::jsonb), '{refprecos}', 'true'::jsonb, true)
WHERE NOT (coalesce(modulos_ativos, '{}'::jsonb) ? 'refprecos');
