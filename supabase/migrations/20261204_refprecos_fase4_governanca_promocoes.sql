-- ============================================================================
-- SIGERD - Módulo de Referenciais de Preços e Composições de Custos (refprecos)
-- FASE 4: Governança, Perfis de Acesso e Promoção de Composição a Padrão
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. PERFIS DE ACESSO ESPECÍFICOS DO MÓDULO (MÍNIMO PRIVILÉGIO)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.refprecos_perfis_acesso (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
    user_id uuid NOT NULL,
    perfil text NOT NULL CHECK (perfil IN (
        'consulta',
        'lancamento',
        'validacao_tecnica',
        'admin_municipio',
        'admin_plataforma'
    )),
    ativo boolean NOT NULL DEFAULT true,
    atribuido_por uuid,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, user_id)
);

-- ----------------------------------------------------------------------------
-- 2. PROMOÇÃO DE COMPOSIÇÃO MUNICIPAL A PADRÃO DA PLATAFORMA (4 ETAPAS)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.refprecos_promocoes_composicao (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
    composicao_municipal_id uuid NOT NULL REFERENCES public.refprecos_composicoes(id) ON DELETE RESTRICT,
    composicao_origem_central_id uuid REFERENCES public.refprecos_composicoes(id) ON DELETE SET NULL,
    composicao_central_gerada_id uuid REFERENCES public.refprecos_composicoes(id) ON DELETE SET NULL,
    etapa_atual integer NOT NULL DEFAULT 2 CHECK (etapa_atual BETWEEN 1 AND 4),
    etapa_nome text NOT NULL DEFAULT 'analise_tecnica' CHECK (etapa_nome IN (
        'proposta_municipio',
        'analise_tecnica',
        'validacao_fontes',
        'aprovacao_publicacao'
    )),
    status text NOT NULL DEFAULT 'em_andamento' CHECK (status IN (
        'em_andamento',
        'devolvida',
        'aprovada',
        'cancelada'
    )),
    justificativa_proposta text NOT NULL,
    parecer_atual text,
    checklist_analise jsonb NOT NULL DEFAULT '{
        "coeficientes_compativeis": false,
        "unidade_criterio_claros": false,
        "aplicavel_outros_municipios": false,
        "sem_duplicidade_custos": false
    }'::jsonb,
    etapas_historico jsonb NOT NULL DEFAULT '[]'::jsonb,
    proposto_por uuid,
    proposto_por_nome text,
    aprovado_por uuid,
    aprovado_por_nome text,
    aprovado_em timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_refprecos_promocoes_status
    ON public.refprecos_promocoes_composicao (status, etapa_atual, tenant_id);

-- ----------------------------------------------------------------------------
-- 3. TRIGGERS E RLS
-- ----------------------------------------------------------------------------
DROP TRIGGER IF EXISTS trg_updated_at_refprecos_perfis_acesso ON public.refprecos_perfis_acesso;
CREATE TRIGGER trg_updated_at_refprecos_perfis_acesso
    BEFORE UPDATE ON public.refprecos_perfis_acesso
    FOR EACH ROW EXECUTE FUNCTION public.trg_refprecos_set_updated_at();

DROP TRIGGER IF EXISTS trg_updated_at_refprecos_promocoes ON public.refprecos_promocoes_composicao;
CREATE TRIGGER trg_updated_at_refprecos_promocoes
    BEFORE UPDATE ON public.refprecos_promocoes_composicao
    FOR EACH ROW EXECUTE FUNCTION public.trg_refprecos_set_updated_at();

DROP TRIGGER IF EXISTS trg_tenant_auto_refprecos_perfis_acesso ON public.refprecos_perfis_acesso;
CREATE TRIGGER trg_tenant_auto_refprecos_perfis_acesso
    BEFORE INSERT ON public.refprecos_perfis_acesso
    FOR EACH ROW EXECUTE FUNCTION public.trg_set_tenant_id();

DROP TRIGGER IF EXISTS trg_tenant_auto_refprecos_promocoes ON public.refprecos_promocoes_composicao;
CREATE TRIGGER trg_tenant_auto_refprecos_promocoes
    BEFORE INSERT ON public.refprecos_promocoes_composicao
    FOR EACH ROW EXECUTE FUNCTION public.trg_set_tenant_id();

ALTER TABLE public.refprecos_perfis_acesso ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.refprecos_promocoes_composicao ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS refprecos_perfis_acesso_rls ON public.refprecos_perfis_acesso;
CREATE POLICY refprecos_perfis_acesso_rls ON public.refprecos_perfis_acesso
    FOR ALL TO authenticated
    USING (public.is_super_admin() OR tenant_id = public.current_tenant_id())
    WITH CHECK (public.is_super_admin() OR tenant_id = public.current_tenant_id());

DROP POLICY IF EXISTS refprecos_promocoes_select ON public.refprecos_promocoes_composicao;
CREATE POLICY refprecos_promocoes_select ON public.refprecos_promocoes_composicao
    FOR SELECT TO authenticated
    USING (public.is_super_admin() OR tenant_id = public.current_tenant_id());

DROP POLICY IF EXISTS refprecos_promocoes_insert ON public.refprecos_promocoes_composicao;
CREATE POLICY refprecos_promocoes_insert ON public.refprecos_promocoes_composicao
    FOR INSERT TO authenticated
    WITH CHECK (public.is_super_admin() OR tenant_id = public.current_tenant_id());

DROP POLICY IF EXISTS refprecos_promocoes_update ON public.refprecos_promocoes_composicao;
CREATE POLICY refprecos_promocoes_update ON public.refprecos_promocoes_composicao
    FOR UPDATE TO authenticated
    USING (public.is_super_admin() OR tenant_id = public.current_tenant_id())
    WITH CHECK (public.is_super_admin() OR tenant_id = public.current_tenant_id());
