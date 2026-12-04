-- ============================================================================
-- SIGERD - Módulo de Referenciais de Preços e Composições de Custos (refprecos)
-- FASE 1: Fundação (Schema, RLS Multi-Tenant, Auditoria, Referenciais,
--         Insumos, Preços e Importação com Conferência)
-- ============================================================================
-- Regras arquiteturais:
--   1. Contexto delimitado próprio (prefixo refprecos_*).
--   2. Nenhuma FK para tabelas do REDAP (nem do REDAP para refprecos_*).
--   3. Multi-tenancy com RLS:
--      - escopo = 'central': legível por todos os tenants autenticados,
--        gerido apenas por super_admin.
--      - escopo = 'municipal': isolado por tenant_id = current_tenant_id().
--   4. Aritmética monetária estritamente em NUMERIC(14,4).
--   5. Nenhum preço sem origem/fonte e competência.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. REFERENCIAIS DE PREÇOS (SINAPI, DER-ES, SICRO, ORSE, MUNICIPAIS, etc.)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.refprecos_referenciais (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id uuid REFERENCES public.tenants(id) ON DELETE RESTRICT,
    escopo text NOT NULL CHECK (escopo IN ('central', 'municipal')),
    nome text NOT NULL,
    orgao_responsavel text NOT NULL,
    uf text NOT NULL DEFAULT 'ES',
    competencia text NOT NULL,
    data_publicacao date,
    regime text NOT NULL DEFAULT 'nao_aplicavel' CHECK (regime IN ('desonerado', 'nao_desonerado', 'nao_aplicavel')),
    fonte_externa_db text,
    fonte_externa_catalog_id uuid,
    arquivo_original_nome text,
    arquivo_original_url text,
    arquivo_original_hash text,
    data_importacao timestamptz NOT NULL DEFAULT now(),
    responsavel_id uuid,
    responsavel_nome text,
    situacao text NOT NULL DEFAULT 'ativo' CHECK (situacao IN ('ativo', 'historico', 'inativo')),
    versao integer NOT NULL DEFAULT 1 CHECK (versao >= 1),
    referencial_anterior_id uuid REFERENCES public.refprecos_referenciais(id) ON DELETE SET NULL,
    justificativa text,
    documento_origem text,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT chk_refprecos_ref_escopo_tenant CHECK (
        (escopo = 'central' AND tenant_id IS NULL)
        OR (escopo = 'municipal' AND tenant_id IS NOT NULL)
    ),
    CONSTRAINT chk_refprecos_ref_municipal_origem CHECK (
        escopo <> 'municipal'
        OR (NULLIF(trim(coalesce(justificativa, '')), '') IS NOT NULL AND NULLIF(trim(coalesce(documento_origem, '')), '') IS NOT NULL)
    )
);

CREATE INDEX IF NOT EXISTS idx_refprecos_ref_tenant_situacao
    ON public.refprecos_referenciais (tenant_id, escopo, situacao, nome, competencia);

-- ----------------------------------------------------------------------------
-- 2. INSUMOS (materiais, mão de obra, máquinas, veículos, serviços, etc.)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.refprecos_insumos (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id uuid REFERENCES public.tenants(id) ON DELETE RESTRICT,
    escopo text NOT NULL CHECK (escopo IN ('central', 'municipal')),
    codigo text NOT NULL,
    descricao text NOT NULL,
    unidade text NOT NULL,
    tipo text NOT NULL CHECK (tipo IN (
        'material',
        'mao_de_obra',
        'equipamento',
        'maquina',
        'veiculo',
        'servico',
        'transporte',
        'destinacao',
        'humanitario',
        'agropecuario'
    )),
    fonte_banco text NOT NULL,
    codigo_externo text,
    ativo boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT chk_refprecos_insumo_escopo_tenant CHECK (
        (escopo = 'central' AND tenant_id IS NULL)
        OR (escopo = 'municipal' AND tenant_id IS NOT NULL)
    )
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_refprecos_insumo_central
    ON public.refprecos_insumos (fonte_banco, codigo)
    WHERE escopo = 'central';

CREATE UNIQUE INDEX IF NOT EXISTS uq_refprecos_insumo_municipal
    ON public.refprecos_insumos (tenant_id, fonte_banco, codigo)
    WHERE escopo = 'municipal';

CREATE INDEX IF NOT EXISTS idx_refprecos_insumos_busca
    ON public.refprecos_insumos (escopo, tenant_id, tipo, ativo);

-- ----------------------------------------------------------------------------
-- 3. PREÇOS UNITÁRIOS (sempre vinculados a insumo + referencial + competência)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.refprecos_precos (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id uuid REFERENCES public.tenants(id) ON DELETE RESTRICT,
    escopo text NOT NULL CHECK (escopo IN ('central', 'municipal')),
    insumo_id uuid NOT NULL REFERENCES public.refprecos_insumos(id) ON DELETE RESTRICT,
    referencial_id uuid NOT NULL REFERENCES public.refprecos_referenciais(id) ON DELETE RESTRICT,
    valor NUMERIC(14,4) NOT NULL CHECK (valor >= 0),
    custo_horario_produtivo NUMERIC(14,4) CHECK (custo_horario_produtivo IS NULL OR custo_horario_produtivo >= 0),
    custo_horario_improdutivo NUMERIC(14,4) CHECK (custo_horario_improdutivo IS NULL OR custo_horario_improdutivo >= 0),
    competencia text NOT NULL,
    regime text NOT NULL DEFAULT 'nao_aplicavel' CHECK (regime IN ('desonerado', 'nao_desonerado', 'nao_aplicavel')),
    condicoes_aplicacao text,
    inclui_operador boolean NOT NULL DEFAULT false,
    inclui_motorista boolean NOT NULL DEFAULT false,
    inclui_combustivel boolean NOT NULL DEFAULT false,
    inclui_lubrificantes boolean NOT NULL DEFAULT false,
    inclui_manutencao boolean NOT NULL DEFAULT false,
    inclui_depreciacao boolean NOT NULL DEFAULT false,
    inclui_encargos_sociais boolean NOT NULL DEFAULT false,
    inclui_bdi boolean NOT NULL DEFAULT false,
    inclui_outros text,
    justificativa text,
    documento_origem text,
    situacao text NOT NULL DEFAULT 'ativo' CHECK (situacao IN ('ativo', 'historico', 'inativo')),
    created_by uuid,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT chk_refprecos_preco_escopo_tenant CHECK (
        (escopo = 'central' AND tenant_id IS NULL)
        OR (escopo = 'municipal' AND tenant_id IS NOT NULL)
    ),
    CONSTRAINT chk_refprecos_preco_municipal_origem CHECK (
        escopo <> 'municipal'
        OR (NULLIF(trim(coalesce(justificativa, '')), '') IS NOT NULL AND NULLIF(trim(coalesce(documento_origem, '')), '') IS NOT NULL)
    )
);

CREATE INDEX IF NOT EXISTS idx_refprecos_precos_lookup
    ON public.refprecos_precos (insumo_id, referencial_id, situacao, competencia);

CREATE INDEX IF NOT EXISTS idx_refprecos_precos_tenant
    ON public.refprecos_precos (tenant_id, escopo, situacao);

-- ----------------------------------------------------------------------------
-- 4. IMPORTAÇÃO DE REFERENCIAIS (STAGING -> CONFERÊNCIA -> PUBLICAÇÃO)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.refprecos_importacoes (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id uuid REFERENCES public.tenants(id) ON DELETE RESTRICT,
    escopo text NOT NULL CHECK (escopo IN ('central', 'municipal')),
    referencial_id uuid REFERENCES public.refprecos_referenciais(id) ON DELETE SET NULL,
    fonte_tipo text NOT NULL CHECK (fonte_tipo IN (
        'planilha',
        'manual',
        'neon_sinapi',
        'neon_der_rodovias',
        'neon_der_edificacoes',
        'neon_sicro',
        'neon_orse'
    )),
    nome_referencial text NOT NULL,
    orgao_responsavel text NOT NULL,
    uf text NOT NULL DEFAULT 'ES',
    competencia text NOT NULL,
    regime text NOT NULL DEFAULT 'nao_aplicavel' CHECK (regime IN ('desonerado', 'nao_desonerado', 'nao_aplicavel')),
    arquivo_nome text,
    arquivo_hash text,
    justificativa text,
    documento_origem text,
    status text NOT NULL DEFAULT 'staging' CHECK (status IN ('staging', 'conferida', 'publicada', 'cancelada')),
    total_itens integer NOT NULL DEFAULT 0,
    itens_ok integer NOT NULL DEFAULT 0,
    itens_revisar integer NOT NULL DEFAULT 0,
    itens_erro integer NOT NULL DEFAULT 0,
    mapeamento_colunas jsonb NOT NULL DEFAULT '{}'::jsonb,
    resumo_conferencia jsonb NOT NULL DEFAULT '{}'::jsonb,
    criado_por uuid,
    criado_por_nome text,
    publicado_por uuid,
    publicado_em timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT chk_refprecos_imp_escopo_tenant CHECK (
        (escopo = 'central' AND tenant_id IS NULL)
        OR (escopo = 'municipal' AND tenant_id IS NOT NULL)
    )
);

CREATE TABLE IF NOT EXISTS public.refprecos_importacao_itens (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    importacao_id uuid NOT NULL REFERENCES public.refprecos_importacoes(id) ON DELETE CASCADE,
    tenant_id uuid REFERENCES public.tenants(id) ON DELETE RESTRICT,
    escopo text NOT NULL CHECK (escopo IN ('central', 'municipal')),
    linha_numero integer NOT NULL,
    codigo text,
    descricao text,
    unidade text,
    tipo_insumo text,
    valor NUMERIC(14,4),
    custo_horario_produtivo NUMERIC(14,4),
    custo_horario_improdutivo NUMERIC(14,4),
    competencia text,
    fonte text,
    documento_origem text,
    justificativa text,
    flags_inclusao jsonb NOT NULL DEFAULT '{}'::jsonb,
    status_conferencia text NOT NULL DEFAULT 'ok' CHECK (status_conferencia IN ('ok', 'revisar', 'erro', 'ignorado', 'publicado')),
    mensagens_validacao jsonb NOT NULL DEFAULT '[]'::jsonb,
    duplicado_de_item_id uuid,
    insumo_id_destino uuid REFERENCES public.refprecos_insumos(id) ON DELETE SET NULL,
    preco_id_destino uuid REFERENCES public.refprecos_precos(id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_refprecos_imp_itens_importacao
    ON public.refprecos_importacao_itens (importacao_id, status_conferencia);

-- ----------------------------------------------------------------------------
-- 5. AUDITORIA DO MÓDULO
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.refprecos_auditoria (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id uuid REFERENCES public.tenants(id) ON DELETE RESTRICT,
    entidade text NOT NULL,
    entidade_id uuid,
    acao text NOT NULL,
    usuario_id uuid,
    usuario_nome text,
    dados_anteriores jsonb,
    dados_novos jsonb,
    detalhes text,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_refprecos_auditoria_tenant
    ON public.refprecos_auditoria (tenant_id, entidade, created_at DESC);

-- ----------------------------------------------------------------------------
-- 6. TABELA DE CORRESPONDÊNCIA NORMATIVA (SIGERD <-> S2iD / FIDE)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.refprecos_s2id_correspondencia (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id uuid REFERENCES public.tenants(id) ON DELETE RESTRICT,
    escopo text NOT NULL DEFAULT 'central' CHECK (escopo IN ('central', 'municipal')),
    natureza text NOT NULL CHECK (natureza IN ('DANO', 'PREJ', 'RESP', 'DESP')),
    categoria_s2id text NOT NULL,
    subcategoria_fide text,
    permite_consolidacao boolean NOT NULL DEFAULT false,
    observacoes text,
    ativo boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT chk_refprecos_s2id_escopo_tenant CHECK (
        (escopo = 'central' AND tenant_id IS NULL)
        OR (escopo = 'municipal' AND tenant_id IS NOT NULL)
    )
);

-- ----------------------------------------------------------------------------
-- 7. TRIGGERS DE TENANT E UPDATED_AT
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.trg_refprecos_set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    NEW.updated_at := now();
    RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.trg_refprecos_enforce_tenant()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    IF NEW.escopo = 'municipal' AND NEW.tenant_id IS NULL THEN
        NEW.tenant_id := public.current_tenant_id();
    END IF;
    RETURN NEW;
END;
$$;

DO $$
DECLARE
    tbl text;
BEGIN
    FOR tbl IN SELECT unnest(ARRAY[
        'refprecos_referenciais',
        'refprecos_insumos',
        'refprecos_precos',
        'refprecos_importacoes',
        'refprecos_s2id_correspondencia'
    ])
    LOOP
        EXECUTE format('DROP TRIGGER IF EXISTS trg_updated_at_%I ON public.%I', tbl, tbl);
        EXECUTE format('CREATE TRIGGER trg_updated_at_%I BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.trg_refprecos_set_updated_at()', tbl, tbl);

        EXECUTE format('DROP TRIGGER IF EXISTS trg_tenant_%I ON public.%I', tbl, tbl);
        EXECUTE format('CREATE TRIGGER trg_tenant_%I BEFORE INSERT ON public.%I FOR EACH ROW EXECUTE FUNCTION public.trg_refprecos_enforce_tenant()', tbl, tbl);
    END LOOP;
END $$;

-- ----------------------------------------------------------------------------
-- 8. ROW LEVEL SECURITY (RLS) MULTI-TENANT
-- ----------------------------------------------------------------------------
ALTER TABLE public.refprecos_referenciais ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.refprecos_insumos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.refprecos_precos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.refprecos_importacoes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.refprecos_importacao_itens ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.refprecos_auditoria ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.refprecos_s2id_correspondencia ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
    tbl text;
BEGIN
    -- Tabelas com escopo central + municipal
    FOR tbl IN SELECT unnest(ARRAY[
        'refprecos_referenciais',
        'refprecos_insumos',
        'refprecos_precos',
        'refprecos_importacoes',
        'refprecos_importacao_itens',
        'refprecos_s2id_correspondencia'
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

-- Auditoria: leitura restrita ao tenant (ou super_admin); inserção permitida para autenticados no próprio tenant
DROP POLICY IF EXISTS refprecos_auditoria_select ON public.refprecos_auditoria;
CREATE POLICY refprecos_auditoria_select ON public.refprecos_auditoria
    FOR SELECT TO authenticated
    USING (public.is_super_admin() OR tenant_id = public.current_tenant_id() OR tenant_id IS NULL);

DROP POLICY IF EXISTS refprecos_auditoria_insert ON public.refprecos_auditoria;
CREATE POLICY refprecos_auditoria_insert ON public.refprecos_auditoria
    FOR INSERT TO authenticated
    WITH CHECK (public.is_super_admin() OR tenant_id = public.current_tenant_id() OR tenant_id IS NULL);
