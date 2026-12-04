-- ============================================================================
-- SIGERD - Criação da tabela public.despachos (corrige erro PGRST205 / 404)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.despachos (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id uuid NOT NULL DEFAULT public.current_tenant_id() REFERENCES public.tenants(id) ON DELETE RESTRICT,
    despacho_id text NOT NULL,
    "despachoId" text,
    processo text,
    "vistoriaRef" text,
    vistoria_id text,
    "dataVistoria" text,
    solicitante text,
    interessado text,
    endereco text,
    "classificacaoRisco" text,
    destino jsonb DEFAULT '[]'::jsonb,
    "tipoDespacho" text,
    conteudo text,
    fundamentacao text,
    anexos jsonb DEFAULT '[]'::jsonb,
    responsavel text,
    matricula text,
    assinatura text,
    "dataEmissao" text,
    "createdAt" timestamptz DEFAULT now(),
    "updatedAt" timestamptz DEFAULT now(),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (despacho_id)
);

CREATE INDEX IF NOT EXISTS idx_despachos_tenant_vistoria
    ON public.despachos (tenant_id, vistoria_id, despacho_id);

DROP TRIGGER IF EXISTS trg_tenant_auto_despachos ON public.despachos;
CREATE TRIGGER trg_tenant_auto_despachos
    BEFORE INSERT ON public.despachos
    FOR EACH ROW EXECUTE FUNCTION public.trg_set_tenant_id();

ALTER TABLE public.despachos ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS despachos_tenant_isolation ON public.despachos;
CREATE POLICY despachos_tenant_isolation ON public.despachos
    FOR ALL TO authenticated
    USING (public.is_super_admin() OR tenant_id = public.current_tenant_id())
    WITH CHECK (public.is_super_admin() OR tenant_id = public.current_tenant_id());

-- Atualiza cache de schema do PostgREST
NOTIFY pgrst, 'reload schema';
