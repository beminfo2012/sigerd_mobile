-- ============================================================================
-- SIGERD - Módulo de Referenciais de Preços e Composições de Custos (refprecos)
-- MIGRAÇÃO RETROCOMPATÍVEL: Melhorias de Valoração, Workflow e Integração REDAP
-- ============================================================================

-- 1. Evolução de refprecos_composicoes
ALTER TABLE public.refprecos_composicoes
    ADD COLUMN IF NOT EXISTS naturezas_aplicaveis text[] NOT NULL DEFAULT ARRAY['DANO', 'RESP', 'DESP']::text[],
    ADD COLUMN IF NOT EXISTS modo_composicao text NOT NULL DEFAULT 'padronizada',
    ADD COLUMN IF NOT EXISTS fonte_tecnica text;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'chk_refprecos_comp_modo'
    ) THEN
        ALTER TABLE public.refprecos_composicoes
            ADD CONSTRAINT chk_refprecos_comp_modo
            CHECK (modo_composicao IN ('padronizada', 'recursos_medidos'));
    END IF;
END $$;

-- 2. Evolução de refprecos_valoracoes (revisão/devolução, vínculo setorial, conflito manual)
ALTER TABLE public.refprecos_valoracoes
    ADD COLUMN IF NOT EXISTS relatorio_id uuid,
    ADD COLUMN IF NOT EXISTS item_origem_id text,
    ADD COLUMN IF NOT EXISTS item_origem_tipo text,
    ADD COLUMN IF NOT EXISTS modo_composicao text NOT NULL DEFAULT 'padronizada',
    ADD COLUMN IF NOT EXISTS justificativa_ajuste text,
    ADD COLUMN IF NOT EXISTS enviado_revisao_por uuid,
    ADD COLUMN IF NOT EXISTS enviado_revisao_por_nome text,
    ADD COLUMN IF NOT EXISTS enviado_revisao_em timestamptz,
    ADD COLUMN IF NOT EXISTS devolvido_por uuid,
    ADD COLUMN IF NOT EXISTS devolvido_por_nome text,
    ADD COLUMN IF NOT EXISTS devolvido_em timestamptz,
    ADD COLUMN IF NOT EXISTS motivo_devolucao text,
    ADD COLUMN IF NOT EXISTS recurso_vinculado_descricao text,
    ADD COLUMN IF NOT EXISTS valor_manual_prevalece boolean,
    ADD COLUMN IF NOT EXISTS convertida_de_preliminar_id uuid REFERENCES public.refprecos_valoracoes(id) ON DELETE SET NULL;

-- Atualizar constraint de status_ciclo para incluir 'devolvida'
DO $$
DECLARE
    v_rec record;
BEGIN
    FOR v_rec IN
        SELECT conname
        FROM pg_constraint
        WHERE conrelid = 'public.refprecos_valoracoes'::regclass
          AND contype = 'c'
          AND pg_get_constraintdef(oid) LIKE '%status_ciclo%'
    LOOP
        EXECUTE format('ALTER TABLE public.refprecos_valoracoes DROP CONSTRAINT IF EXISTS %I', v_rec.conname);
    END LOOP;

    ALTER TABLE public.refprecos_valoracoes
        DROP CONSTRAINT IF EXISTS refprecos_valoracoes_status_ciclo_check;

    ALTER TABLE public.refprecos_valoracoes
        ADD CONSTRAINT refprecos_valoracoes_status_ciclo_check
        CHECK (status_ciclo IN ('rascunho', 'em_validacao', 'validada', 'devolvida', 'revogada'));
END $$;

CREATE INDEX IF NOT EXISTS idx_refprecos_val_relatorio_item
    ON public.refprecos_valoracoes (tenant_id, relatorio_id, item_origem_id)
    WHERE relatorio_id IS NOT NULL;

-- 3. Criação (caso fase 5 não tenha rodado) e evolução de redap_refprecos_snapshots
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

ALTER TABLE public.redap_refprecos_snapshots ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS redap_refprecos_snapshots_rls ON public.redap_refprecos_snapshots;
CREATE POLICY redap_refprecos_snapshots_rls ON public.redap_refprecos_snapshots
    FOR ALL TO authenticated
    USING (public.is_super_admin() OR tenant_id = public.current_tenant_id())
    WITH CHECK (public.is_super_admin() OR tenant_id = public.current_tenant_id());

ALTER TABLE public.redap_refprecos_snapshots
    ADD COLUMN IF NOT EXISTS item_origem_id text,
    ADD COLUMN IF NOT EXISTS item_origem_tipo text,
    ADD COLUMN IF NOT EXISTS status_ciclo text NOT NULL DEFAULT 'validada',
    ADD COLUMN IF NOT EXISTS recurso_id text,
    ADD COLUMN IF NOT EXISTS valor_manual_prevalece boolean;

-- 4. Atualizar metadados e seed de itens para EST-001 (Ponte de madeira)
UPDATE public.refprecos_composicoes
SET
    naturezas_aplicaveis = ARRAY['DANO', 'DESP']::text[],
    modo_composicao = 'padronizada',
    tipo_calculo = 'composto_itens',
    fonte_tecnica = 'Ficha Técnica SIGERD EST-001 (SINAPI/DER-ES)',
    variaveis_entrada = '[
        {"nome":"area","label":"Área do tabuleiro (ou informe comprimento x largura)","unidade":"m²"},
        {"nome":"comprimento","label":"Comprimento da ponte (opcional se área informada)","unidade":"m"},
        {"nome":"largura","label":"Largura da ponte (opcional se área informada)","unidade":"m"}
    ]'::jsonb
WHERE codigo = 'EST-001' AND escopo = 'central' AND versao = 1;

INSERT INTO public.refprecos_composicao_itens (
    composicao_id, tenant_id, escopo, ordem, insumo_codigo_ref, descricao_item, unidade, coeficiente, variavel_quantidade, papel,
    inclui_operador, inclui_motorista, inclui_combustivel, inclui_manutencao
)
SELECT c.id, NULL, 'central', x.ordem, x.insumo_codigo_ref, x.descricao_item, x.unidade, x.coeficiente, x.variavel_quantidade, x.papel,
       false, false, false, false
FROM public.refprecos_composicoes c
CROSS JOIN (VALUES
    (1, 'EST-MAD-PRANCHAO', 'Pranchão / madeira serrada estrutural', 'm²', 1.100000, 'area', 'principal'),
    (2, 'EST-MAD-VIGA', 'Vigas e longarinas de madeira de lei', 'm³', 0.080000, 'area', 'principal'),
    (3, 'EST-FIX-METAL', 'Fixações (pregos, parafusos e chapas metálicas)', 'kg', 1.500000, 'area', 'secundario'),
    (4, 'EST-MO-CARP', 'Mão de obra — carpinteiro e ajudante', 'h', 1.600000, 'area', 'mao_de_obra'),
    (5, 'EST-TRA-MAD', 'Transporte local de madeira e materiais', 'm³.km', 1.200000, 'area', 'transporte')
) AS x(ordem, insumo_codigo_ref, descricao_item, unidade, coeficiente, variavel_quantidade, papel)
WHERE c.codigo = 'EST-001' AND c.escopo = 'central' AND c.versao = 1
  AND NOT EXISTS (SELECT 1 FROM public.refprecos_composicao_itens i WHERE i.composicao_id = c.id);

-- 5. Atualizar metadados e seed de itens para LIM-001 (Limpeza manual de vias públicas após inundação)
UPDATE public.refprecos_composicoes
SET
    naturezas_aplicaveis = ARRAY['RESP', 'DESP']::text[],
    modo_composicao = 'recursos_medidos',
    tipo_calculo = 'composto_itens',
    fonte_tecnica = 'Ficha Técnica SIGERD LIM-001 (Recursos Mobilizados)',
    variaveis_entrada = '[
        {"nome":"area","label":"Área limpa","unidade":"m²"},
        {"nome":"horas","label":"Duração da operação","unidade":"h"}
    ]'::jsonb
WHERE codigo = 'LIM-001' AND escopo = 'central' AND versao = 1;

INSERT INTO public.refprecos_composicao_itens (
    composicao_id, tenant_id, escopo, ordem, insumo_codigo_ref, descricao_item, unidade, coeficiente, variavel_quantidade, papel,
    inclui_operador, inclui_motorista, inclui_combustivel, inclui_manutencao
)
SELECT c.id, NULL, 'central', x.ordem, x.insumo_codigo_ref, x.descricao_item, x.unidade, x.coeficiente, x.variavel_quantidade, x.papel,
       x.inclui_operador, x.inclui_motorista, x.inclui_combustivel, x.inclui_manutencao
FROM public.refprecos_composicoes c
CROSS JOIN (VALUES
    (1, 'LIM-MO-EQUIPE', 'Equipe operacional (servidores mobilizados)', 'h', 1.000000, 'horas_equipe', 'mao_de_obra', false, false, false, false),
    (2, 'LIM-EQ-RETRO', 'Retroescavadeira com operador e combustível', 'h', 1.000000, 'horas_retroescavadeira', 'equipamento', true, false, true, true),
    (3, 'LIM-TR-CAMINHAO', 'Caminhão caçamba com motorista e combustível', 'h', 1.000000, 'horas_caminhao', 'transporte', false, true, true, false)
) AS x(ordem, insumo_codigo_ref, descricao_item, unidade, coeficiente, variavel_quantidade, papel, inclui_operador, inclui_motorista, inclui_combustivel, inclui_manutencao)
WHERE c.codigo = 'LIM-001' AND c.escopo = 'central' AND c.versao = 1
  AND NOT EXISTS (SELECT 1 FROM public.refprecos_composicao_itens i WHERE i.composicao_id = c.id);
