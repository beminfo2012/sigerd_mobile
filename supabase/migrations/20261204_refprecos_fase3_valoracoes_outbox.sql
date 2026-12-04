-- ============================================================================
-- SIGERD - Módulo de Referenciais de Preços e Composições de Custos (refprecos)
-- FASE 3: Valorações, Snapshots Imutáveis, Memória de Cálculo e Outbox
-- ============================================================================
-- Regras arquiteturais:
--   1. Nenhuma FK entre refprecos_valoracoes e tabelas do REDAP; ligação via
--      referência externa opaca (origem_sistema, origem_tipo, origem_id).
--   2. Confirmação humana obrigatória: validado_por e validado_em.
--   3. Snapshot imutável dos preços, fatores e composição usados no cálculo.
--   4. Outbox transacional para entrega assíncrona com retry e dead-letter.
--   5. Pagamento confirmado é atributo exclusivo de DESP.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. VALORAÇÕES
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.refprecos_valoracoes (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
    chave_idempotencia text,
    natureza text NOT NULL CHECK (natureza IN ('DANO', 'PREJ', 'RESP', 'DESP')),
    maturidade text NOT NULL DEFAULT 'estimado' CHECK (maturidade IN ('preliminar', 'estimado', 'validado')),
    status_ciclo text NOT NULL DEFAULT 'rascunho' CHECK (status_ciclo IN ('rascunho', 'em_validacao', 'validada', 'revogada')),
    versao integer NOT NULL DEFAULT 1 CHECK (versao >= 1),
    valoracao_anterior_id uuid REFERENCES public.refprecos_valoracoes(id) ON DELETE SET NULL,
    recurso_id text,
    composicao_id uuid REFERENCES public.refprecos_composicoes(id) ON DELETE RESTRICT,
    composicao_codigo text,
    composicao_versao integer,
    origem_sistema text NOT NULL DEFAULT 'AVULSA',
    origem_tipo text,
    origem_id text,
    evento_nome text,
    descricao text,
    valor_total NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (valor_total >= 0),
    documento_comprobatorio text,
    pagamento_confirmado boolean NOT NULL DEFAULT false,
    pagamento_documento text,
    pagamento_data date,
    validado_por uuid,
    validado_por_nome text,
    validado_em timestamptz,
    revogado_por uuid,
    revogado_por_nome text,
    revogado_em timestamptz,
    motivo_revogacao text,
    criado_por uuid,
    criado_por_nome text,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT chk_refprecos_val_validacao_humana CHECK (
        status_ciclo <> 'validada'
        OR (validado_por IS NOT NULL AND validado_em IS NOT NULL AND maturidade = 'validado')
    ),
    CONSTRAINT chk_refprecos_val_pagamento_desp CHECK (
        pagamento_confirmado = false OR natureza = 'DESP'
    )
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_refprecos_val_idempotencia
    ON public.refprecos_valoracoes (tenant_id, chave_idempotencia)
    WHERE chave_idempotencia IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_refprecos_val_origem
    ON public.refprecos_valoracoes (tenant_id, origem_sistema, origem_tipo, origem_id);

CREATE INDEX IF NOT EXISTS idx_refprecos_val_recurso
    ON public.refprecos_valoracoes (tenant_id, recurso_id)
    WHERE recurso_id IS NOT NULL;

-- ----------------------------------------------------------------------------
-- 2. QUANTITATIVOS DA VALORAÇÃO
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.refprecos_valoracao_quantitativos (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    valoracao_id uuid NOT NULL REFERENCES public.refprecos_valoracoes(id) ON DELETE CASCADE,
    tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
    variavel text NOT NULL,
    valor NUMERIC(14,4) NOT NULL CHECK (valor >= 0),
    unidade text,
    created_at timestamptz NOT NULL DEFAULT now()
);

-- ----------------------------------------------------------------------------
-- 3. SNAPSHOT IMUTÁVEL (preços, parâmetros e composição no momento do cálculo)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.refprecos_valoracao_snapshots (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    valoracao_id uuid NOT NULL UNIQUE REFERENCES public.refprecos_valoracoes(id) ON DELETE CASCADE,
    tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
    composicao_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
    precos_snapshot jsonb NOT NULL DEFAULT '[]'::jsonb,
    parametros_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
    created_at timestamptz NOT NULL DEFAULT now()
);

-- ----------------------------------------------------------------------------
-- 4. MEMÓRIA DE CÁLCULO (JSON estruturado)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.refprecos_valoracao_memorias (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    valoracao_id uuid NOT NULL UNIQUE REFERENCES public.refprecos_valoracoes(id) ON DELETE CASCADE,
    tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
    memoria_json jsonb NOT NULL,
    alertas_json jsonb NOT NULL DEFAULT '[]'::jsonb,
    created_at timestamptz NOT NULL DEFAULT now()
);

-- ----------------------------------------------------------------------------
-- 5. ESTIMATIVA PRELIMINAR (sem composição do catálogo)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.refprecos_valoracao_estimativas_preliminares (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    valoracao_id uuid NOT NULL UNIQUE REFERENCES public.refprecos_valoracoes(id) ON DELETE CASCADE,
    tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
    metodologia text NOT NULL,
    quantitativos_texto text,
    justificativa text NOT NULL,
    valor_estimado NUMERIC(14,2) NOT NULL CHECK (valor_estimado >= 0),
    created_at timestamptz NOT NULL DEFAULT now()
);

-- ----------------------------------------------------------------------------
-- 6. OUTBOX TRANSACIONAL DE EVENTOS
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.refprecos_outbox_eventos (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE RESTRICT,
    evento_tipo text NOT NULL CHECK (evento_tipo IN ('valoracao.validada', 'valoracao.revogada')),
    agregado_id uuid NOT NULL,
    payload jsonb NOT NULL,
    status text NOT NULL DEFAULT 'pendente' CHECK (status IN ('pendente', 'entregue', 'dead_letter')),
    tentativas integer NOT NULL DEFAULT 0,
    max_tentativas integer NOT NULL DEFAULT 5,
    proxima_tentativa_em timestamptz NOT NULL DEFAULT now(),
    ultimo_erro text,
    entregue_em timestamptz,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_refprecos_outbox_pendentes
    ON public.refprecos_outbox_eventos (status, proxima_tentativa_em)
    WHERE status = 'pendente';

-- ----------------------------------------------------------------------------
-- 7. TRIGGERS DE TENANT E UPDATED_AT
-- ----------------------------------------------------------------------------
DROP TRIGGER IF EXISTS trg_updated_at_refprecos_valoracoes ON public.refprecos_valoracoes;
CREATE TRIGGER trg_updated_at_refprecos_valoracoes
    BEFORE UPDATE ON public.refprecos_valoracoes
    FOR EACH ROW EXECUTE FUNCTION public.trg_refprecos_set_updated_at();

DO $$
DECLARE
    tbl text;
BEGIN
    FOR tbl IN SELECT unnest(ARRAY[
        'refprecos_valoracoes',
        'refprecos_valoracao_quantitativos',
        'refprecos_valoracao_snapshots',
        'refprecos_valoracao_memorias',
        'refprecos_valoracao_estimativas_preliminares',
        'refprecos_outbox_eventos'
    ])
    LOOP
        EXECUTE format('DROP TRIGGER IF EXISTS trg_tenant_auto_%I ON public.%I', tbl, tbl);
        EXECUTE format('CREATE TRIGGER trg_tenant_auto_%I BEFORE INSERT ON public.%I FOR EACH ROW EXECUTE FUNCTION public.trg_set_tenant_id()', tbl, tbl);
    END LOOP;
END $$;

-- ----------------------------------------------------------------------------
-- 8. ROW LEVEL SECURITY (RLS) MULTI-TENANT ESTRITA
-- ----------------------------------------------------------------------------
DO $$
DECLARE
    tbl text;
BEGIN
    FOR tbl IN SELECT unnest(ARRAY[
        'refprecos_valoracoes',
        'refprecos_valoracao_quantitativos',
        'refprecos_valoracao_snapshots',
        'refprecos_valoracao_memorias',
        'refprecos_valoracao_estimativas_preliminares',
        'refprecos_outbox_eventos'
    ])
    LOOP
        EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tbl);

        EXECUTE format('DROP POLICY IF EXISTS %I_tenant_isolation ON public.%I', tbl, tbl);
        EXECUTE format($p$
            CREATE POLICY %I_tenant_isolation ON public.%I
            FOR ALL TO authenticated
            USING (public.is_super_admin() OR tenant_id = public.current_tenant_id())
            WITH CHECK (public.is_super_admin() OR tenant_id = public.current_tenant_id())
        $p$, tbl, tbl);
    END LOOP;
END $$;
