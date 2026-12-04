-- ============================================================================
-- SIGERD - Módulo de Referenciais de Preços e Composições de Custos (refprecos)
-- FASE 2: Catálogo de Composições Versionado e Parâmetros Técnicos Transversais
-- ============================================================================
-- Regras arquiteturais:
--   1. Estritamente aditivo; zero FKs com tabelas do REDAP.
--   2. Multi-tenancy com RLS (central = leitura todos / escrita super_admin;
--      municipal = isolado por tenant_id).
--   3. Composições versionadas: alteração gera nova versão.
--   4. Parâmetros técnicos com fonte, vigência, escopo e situação.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. CATÁLOGO DE COMPOSIÇÕES (VERSIONADO)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.refprecos_composicoes (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id uuid REFERENCES public.tenants(id) ON DELETE RESTRICT,
    escopo text NOT NULL CHECK (escopo IN ('central', 'municipal')),
    codigo text NOT NULL,
    grupo text NOT NULL CHECK (grupo IN ('LIM', 'DES', 'MAQ', 'TRA', 'DRE', 'VIA', 'HUM', 'ALO', 'EST', 'SER')),
    descricao text NOT NULL,
    unidade_medicao text NOT NULL,
    tipo_volume text NOT NULL DEFAULT 'nao_aplicavel' CHECK (tipo_volume IN ('corte', 'empolado', 'nao_aplicavel')),
    tipo_calculo text NOT NULL DEFAULT 'composto_itens' CHECK (tipo_calculo IN (
        'hora_maquina',
        'volume_empolado',
        'distancia_viagem',
        'unitario_simples',
        'composto_itens',
        'nao_calculavel'
    )),
    calculavel boolean NOT NULL DEFAULT true,
    formula_declarativa jsonb NOT NULL DEFAULT '{}'::jsonb,
    variaveis_entrada jsonb NOT NULL DEFAULT '[]'::jsonb,
    versao integer NOT NULL DEFAULT 1 CHECK (versao >= 1),
    situacao text NOT NULL DEFAULT 'ativa' CHECK (situacao IN ('rascunho', 'em_analise', 'ativa', 'historica', 'inativa')),
    composicao_origem_id uuid REFERENCES public.refprecos_composicoes(id) ON DELETE SET NULL,
    composicao_origem_versao integer,
    justificativa text,
    documento_origem text,
    created_by uuid,
    created_by_nome text,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT chk_refprecos_comp_escopo_tenant CHECK (
        (escopo = 'central' AND tenant_id IS NULL)
        OR (escopo = 'municipal' AND tenant_id IS NOT NULL)
    ),
    CONSTRAINT chk_refprecos_comp_municipal_justificativa CHECK (
        escopo <> 'municipal'
        OR situacao = 'rascunho'
        OR (NULLIF(trim(coalesce(justificativa, '')), '') IS NOT NULL)
    )
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_refprecos_comp_central_versao
    ON public.refprecos_composicoes (codigo, versao)
    WHERE escopo = 'central';

CREATE UNIQUE INDEX IF NOT EXISTS uq_refprecos_comp_municipal_versao
    ON public.refprecos_composicoes (tenant_id, codigo, versao)
    WHERE escopo = 'municipal';

CREATE INDEX IF NOT EXISTS idx_refprecos_comp_busca
    ON public.refprecos_composicoes (escopo, tenant_id, grupo, situacao);

-- ----------------------------------------------------------------------------
-- 2. ITENS DA COMPOSIÇÃO (INSUMOS, COEFICIENTES E FLAGS DE INCLUSÃO)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.refprecos_composicao_itens (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    composicao_id uuid NOT NULL REFERENCES public.refprecos_composicoes(id) ON DELETE CASCADE,
    tenant_id uuid REFERENCES public.tenants(id) ON DELETE RESTRICT,
    escopo text NOT NULL CHECK (escopo IN ('central', 'municipal')),
    ordem integer NOT NULL DEFAULT 1,
    insumo_id uuid REFERENCES public.refprecos_insumos(id) ON DELETE SET NULL,
    insumo_codigo_ref text,
    descricao_item text NOT NULL,
    unidade text NOT NULL,
    coeficiente NUMERIC(14,6) NOT NULL DEFAULT 1 CHECK (coeficiente >= 0),
    variavel_quantidade text,
    papel text NOT NULL DEFAULT 'principal' CHECK (papel IN ('principal', 'secundario', 'equipamento', 'transporte', 'destinacao', 'mao_de_obra')),
    inclui_operador boolean NOT NULL DEFAULT false,
    inclui_motorista boolean NOT NULL DEFAULT false,
    inclui_combustivel boolean NOT NULL DEFAULT false,
    inclui_lubrificantes boolean NOT NULL DEFAULT false,
    inclui_manutencao boolean NOT NULL DEFAULT false,
    inclui_depreciacao boolean NOT NULL DEFAULT false,
    inclui_encargos_sociais boolean NOT NULL DEFAULT false,
    inclui_bdi boolean NOT NULL DEFAULT false,
    inclui_outros text,
    observacoes text,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_refprecos_comp_itens_comp
    ON public.refprecos_composicao_itens (composicao_id, ordem);

-- ----------------------------------------------------------------------------
-- 3. PARÂMETROS TÉCNICOS: EMPOLAMENTO
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.refprecos_parametros_empolamento (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id uuid REFERENCES public.tenants(id) ON DELETE RESTRICT,
    escopo text NOT NULL CHECK (escopo IN ('central', 'municipal')),
    material text NOT NULL,
    fator NUMERIC(8,4) NOT NULL CHECK (fator > 0),
    fonte text NOT NULL,
    documento_origem text,
    vigencia_inicio date,
    vigencia_fim date,
    situacao text NOT NULL DEFAULT 'ativo' CHECK (situacao IN ('ativo', 'em_analise', 'inativo')),
    created_by uuid,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT chk_refprecos_emp_escopo_tenant CHECK (
        (escopo = 'central' AND tenant_id IS NULL)
        OR (escopo = 'municipal' AND tenant_id IS NOT NULL)
    )
);

-- ----------------------------------------------------------------------------
-- 4. PARÂMETROS TÉCNICOS: ENCARGOS SOCIAIS E BDI
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.refprecos_parametros_encargos_bdi (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id uuid REFERENCES public.tenants(id) ON DELETE RESTRICT,
    escopo text NOT NULL CHECK (escopo IN ('central', 'municipal')),
    regime_encargos text NOT NULL CHECK (regime_encargos IN ('desonerado', 'nao_desonerado')),
    bdi_percentual NUMERIC(8,4) NOT NULL DEFAULT 0 CHECK (bdi_percentual >= 0),
    fonte text NOT NULL,
    justificativa text,
    documento_origem text,
    aplica_apenas_contratado boolean NOT NULL DEFAULT true,
    vigencia_inicio date,
    vigencia_fim date,
    situacao text NOT NULL DEFAULT 'ativo' CHECK (situacao IN ('ativo', 'em_analise', 'inativo')),
    created_by uuid,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT chk_refprecos_bdi_escopo_tenant CHECK (
        (escopo = 'central' AND tenant_id IS NULL)
        OR (escopo = 'municipal' AND tenant_id IS NOT NULL)
    )
);

-- ----------------------------------------------------------------------------
-- 5. PARÂMETROS TÉCNICOS: ÍNDICES DE REAJUSTE (aplicação explícita)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.refprecos_indices_reajuste (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id uuid REFERENCES public.tenants(id) ON DELETE RESTRICT,
    escopo text NOT NULL CHECK (escopo IN ('central', 'municipal')),
    nome text NOT NULL,
    periodo_inicio text NOT NULL,
    periodo_fim text NOT NULL,
    variacao_percentual NUMERIC(10,4) NOT NULL,
    fonte text NOT NULL,
    documento_origem text,
    situacao text NOT NULL DEFAULT 'ativo' CHECK (situacao IN ('ativo', 'historico', 'inativo')),
    created_by uuid,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT chk_refprecos_ind_escopo_tenant CHECK (
        (escopo = 'central' AND tenant_id IS NULL)
        OR (escopo = 'municipal' AND tenant_id IS NOT NULL)
    )
);

-- ----------------------------------------------------------------------------
-- 6. PARÂMETROS TÉCNICOS: CUSTO-HORA DE SERVIDORES (RESP)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.refprecos_parametros_custo_hora_servidor (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id uuid REFERENCES public.tenants(id) ON DELETE RESTRICT,
    escopo text NOT NULL CHECK (escopo IN ('central', 'municipal')),
    criterio text NOT NULL,
    documento_referencia text NOT NULL,
    tratamento_horas_extras_diarias text NOT NULL DEFAULT 'Registradas como DESP',
    valor_hora_base NUMERIC(14,4) CHECK (valor_hora_base IS NULL OR valor_hora_base >= 0),
    vigencia_inicio date,
    vigencia_fim date,
    situacao text NOT NULL DEFAULT 'ativo' CHECK (situacao IN ('ativo', 'em_analise', 'inativo')),
    created_by uuid,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT chk_refprecos_srv_escopo_tenant CHECK (
        (escopo = 'central' AND tenant_id IS NULL)
        OR (escopo = 'municipal' AND tenant_id IS NOT NULL)
    )
);

-- ----------------------------------------------------------------------------
-- 7. TRIGGERS DE TENANT E UPDATED_AT
-- ----------------------------------------------------------------------------
DO $$
DECLARE
    tbl text;
BEGIN
    FOR tbl IN SELECT unnest(ARRAY[
        'refprecos_composicoes',
        'refprecos_parametros_empolamento',
        'refprecos_parametros_encargos_bdi',
        'refprecos_indices_reajuste',
        'refprecos_parametros_custo_hora_servidor'
    ])
    LOOP
        EXECUTE format('DROP TRIGGER IF EXISTS trg_updated_at_%I ON public.%I', tbl, tbl);
        EXECUTE format('CREATE TRIGGER trg_updated_at_%I BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.trg_refprecos_set_updated_at()', tbl, tbl);

        EXECUTE format('DROP TRIGGER IF EXISTS trg_tenant_%I ON public.%I', tbl, tbl);
        EXECUTE format('CREATE TRIGGER trg_tenant_%I BEFORE INSERT ON public.%I FOR EACH ROW EXECUTE FUNCTION public.trg_refprecos_enforce_tenant()', tbl, tbl);
    END LOOP;

    -- composicao_itens só precisa do tenant_id quando municipal
    EXECUTE 'DROP TRIGGER IF EXISTS trg_tenant_refprecos_composicao_itens ON public.refprecos_composicao_itens';
    EXECUTE 'CREATE TRIGGER trg_tenant_refprecos_composicao_itens BEFORE INSERT ON public.refprecos_composicao_itens FOR EACH ROW EXECUTE FUNCTION public.trg_refprecos_enforce_tenant()';
END $$;

-- ----------------------------------------------------------------------------
-- 8. ROW LEVEL SECURITY (RLS) MULTI-TENANT
-- ----------------------------------------------------------------------------
ALTER TABLE public.refprecos_composicoes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.refprecos_composicao_itens ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.refprecos_parametros_empolamento ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.refprecos_parametros_encargos_bdi ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.refprecos_indices_reajuste ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.refprecos_parametros_custo_hora_servidor ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
    tbl text;
BEGIN
    FOR tbl IN SELECT unnest(ARRAY[
        'refprecos_composicoes',
        'refprecos_composicao_itens',
        'refprecos_parametros_empolamento',
        'refprecos_parametros_encargos_bdi',
        'refprecos_indices_reajuste',
        'refprecos_parametros_custo_hora_servidor'
    ])
    LOOP
        EXECUTE format('DROP POLICY IF EXISTS %I_select ON public.%I', tbl, tbl);
        EXECUTE format($p$
            CREATE POLICY %I_select ON public.%I
            FOR SELECT TO authenticated
            USING (
                escopo = 'central'
                OR public.is_super_admin()
                OR tenant_id = public.current_tenant_id()
            )
        $p$, tbl, tbl);

        EXECUTE format('DROP POLICY IF EXISTS %I_insert ON public.%I', tbl, tbl);
        EXECUTE format($p$
            CREATE POLICY %I_insert ON public.%I
            FOR INSERT TO authenticated
            WITH CHECK (
                (escopo = 'central' AND public.is_super_admin())
                OR (escopo = 'municipal' AND (public.is_super_admin() OR tenant_id = public.current_tenant_id()))
            )
        $p$, tbl, tbl);

        EXECUTE format('DROP POLICY IF EXISTS %I_update ON public.%I', tbl, tbl);
        EXECUTE format($p$
            CREATE POLICY %I_update ON public.%I
            FOR UPDATE TO authenticated
            USING (
                (escopo = 'central' AND public.is_super_admin())
                OR (escopo = 'municipal' AND (public.is_super_admin() OR tenant_id = public.current_tenant_id()))
            )
            WITH CHECK (
                (escopo = 'central' AND public.is_super_admin())
                OR (escopo = 'municipal' AND (public.is_super_admin() OR tenant_id = public.current_tenant_id()))
            )
        $p$, tbl, tbl);

        EXECUTE format('DROP POLICY IF EXISTS %I_delete ON public.%I', tbl, tbl);
        EXECUTE format($p$
            CREATE POLICY %I_delete ON public.%I
            FOR DELETE TO authenticated
            USING (
                (escopo = 'central' AND public.is_super_admin())
                OR (escopo = 'municipal' AND (public.is_super_admin() OR tenant_id = public.current_tenant_id()))
            )
        $p$, tbl, tbl);
    END LOOP;
END $$;
