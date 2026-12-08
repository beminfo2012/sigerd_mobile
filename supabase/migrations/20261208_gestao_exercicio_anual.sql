-- ============================================================================
-- SIGERD Mobile - Gestão por Exercício Anual (ano_referencia + Sequência Anual)
-- ============================================================================
-- MIGRAÇÃO SEGURA PARA BANCO EM PRODUÇÃO (ZERO PERDA DE DADOS):
--   1. Acrescenta a coluna `ano_referencia` (INTEGER) às tabelas operacionais
--      com ciclo anual, preservando 100% dos registros históricos e IDs.
--   2. Classifica registros existentes pela DATA DO FATO/ATIVIDADE (e não
--      apenas pela data de cadastramento), com fallback seguro para `created_at`
--      ou ano extraído de identificadores legados (`001/2026`).
--   3. Cria índices compostos `(tenant_id, ano_referencia)` para otimizar
--      consultas multi-tenant por exercício anual.
--   4. Cria triggers BEFORE INSERT/UPDATE para preencher `ano_referencia`
--      automaticamente a partir da data do fato em novos registros.
--   5. Cria tabela `public.annual_sequences` e função atômica
--      `public.next_annual_sequence(p_tenant_id, p_modulo, p_ano)` para
--      numeração sequencial anual isolada por município e exercício, sem
--      colisões em operações simultâneas e sem alterar os números de 2026.
--   6. Mantém integralmente as políticas RLS RESTRICTIVE de isolamento
--      multi-tenant (`tenant_id = public.current_tenant_id()`).
-- ============================================================================

-- 1. FUNÇÃO AUXILIAR PARA EXTRAIR ANO DE TEXTOS/DATAS COM SEGURANÇA
CREATE OR REPLACE FUNCTION public.safe_extract_year(p_text text, p_fallback timestamptz DEFAULT now())
RETURNS integer
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
    v_year integer;
    v_match text[];
BEGIN
    IF p_text IS NOT NULL AND length(trim(p_text)) > 0 THEN
        -- Tenta formato ISO YYYY-MM-DD...
        IF trim(p_text) ~ '^\d{4}-\d{2}-\d{2}' THEN
            v_year := substring(trim(p_text) from 1 for 4)::integer;
            IF v_year BETWEEN 2000 AND 2100 THEN
                RETURN v_year;
            END IF;
        END IF;

        -- Tenta formato BR DD/MM/YYYY
        v_match := regexp_match(trim(p_text), '^(\d{2})/(\d{2})/(\d{4})');
        IF v_match IS NOT NULL THEN
            v_year := v_match[3]::integer;
            IF v_year BETWEEN 2000 AND 2100 THEN
                RETURN v_year;
            END IF;
        END IF;

        -- Tenta sufixo /YYYY (ex: 001/2026)
        v_match := regexp_match(trim(p_text), '/(\d{4})$');
        IF v_match IS NOT NULL THEN
            v_year := v_match[1]::integer;
            IF v_year BETWEEN 2000 AND 2100 THEN
                RETURN v_year;
            END IF;
        END IF;
    END IF;

    RETURN EXTRACT(YEAR FROM COALESCE(p_fallback, now()))::integer;
END;
$$;

-- 2. ADICIONA COLUNA ano_referencia, BACKFILL E ÍNDICES POR MÓDULO
DO $$
DECLARE
    v_cfg record;
    v_sql text;
    v_has_table boolean;
    v_has_col boolean;
BEGIN
    FOR v_cfg IN
        SELECT * FROM (VALUES
            ('vistorias',                        'data_hora',          'vistoria_id'),
            ('ocorrencias_operacionais',         'data_ocorrencia',    'ocorrencia_id_format'),
            ('interdicoes',                      'data_hora',          'interdicao_id'),
            ('desinterdicoes',                   'data_desinterdicao', NULL),
            ('despachos',                        'data_despacho',      NULL),
            ('noprer',                           'data_abertura',      'numero_processo'),
            ('agenda_vistorias',                 'data_agendada',      NULL),
            ('oficios_compdec',                  'data_emissao',       'ano'),
            ('redap_eventos',                    'data_inicio',        NULL),
            ('redap_relatorios',                 'data_ocorrencia',    NULL),
            ('redap_registros',                  'created_at',         NULL),
            ('redap_records',                    'created_at',         NULL),
            ('operacao_assistencia_humanitaria', 'data_hora_inicio',   NULL),
            ('shelters',                         'created_at',         NULL),
            ('desalojados',                      'data_registro',      NULL),
            ('emergency_contracts',              'data_assinatura',    NULL)
        ) AS t(tbl_name, fact_col, id_col)
    LOOP
        SELECT EXISTS (
            SELECT 1 FROM information_schema.tables
            WHERE table_schema = 'public' AND table_name = v_cfg.tbl_name
        ) INTO v_has_table;

        IF NOT v_has_table THEN
            CONTINUE;
        END IF;

        -- Adiciona coluna ano_referencia
        EXECUTE format(
            'ALTER TABLE public.%I ADD COLUMN IF NOT EXISTS ano_referencia integer',
            v_cfg.tbl_name
        );

        -- Verifica se a coluna de data do fato existe
        SELECT EXISTS (
            SELECT 1 FROM information_schema.columns
            WHERE table_schema = 'public' AND table_name = v_cfg.tbl_name AND column_name = v_cfg.fact_col
        ) INTO v_has_col;

        -- Backfill seguro apenas onde ano_referencia IS NULL
        IF v_cfg.tbl_name = 'oficios_compdec' THEN
            EXECUTE format(
                'UPDATE public.%I SET ano_referencia = COALESCE(ano, EXTRACT(YEAR FROM created_at)::integer, 2026) WHERE ano_referencia IS NULL',
                v_cfg.tbl_name
            );
        ELSIF v_has_col AND v_cfg.id_col IS NOT NULL THEN
            EXECUTE format(
                'UPDATE public.%I SET ano_referencia = public.safe_extract_year(COALESCE(%I::text, %I::text), created_at) WHERE ano_referencia IS NULL',
                v_cfg.tbl_name, v_cfg.fact_col, v_cfg.id_col
            );
        ELSIF v_has_col THEN
            EXECUTE format(
                'UPDATE public.%I SET ano_referencia = public.safe_extract_year(%I::text, created_at) WHERE ano_referencia IS NULL',
                v_cfg.tbl_name, v_cfg.fact_col
            );
        ELSE
            EXECUTE format(
                'UPDATE public.%I SET ano_referencia = EXTRACT(YEAR FROM COALESCE(created_at, now()))::integer WHERE ano_referencia IS NULL',
                v_cfg.tbl_name
            );
        END IF;

        -- Índices compostos para consultas multi-tenant + exercício
        IF EXISTS (
            SELECT 1 FROM information_schema.columns
            WHERE table_schema = 'public' AND table_name = v_cfg.tbl_name AND column_name = 'tenant_id'
        ) THEN
            EXECUTE format(
                'CREATE INDEX IF NOT EXISTS %I ON public.%I (tenant_id, ano_referencia)',
                'idx_' || v_cfg.tbl_name || '_tenant_ano',
                v_cfg.tbl_name
            );
        ELSE
            EXECUTE format(
                'CREATE INDEX IF NOT EXISTS %I ON public.%I (ano_referencia)',
                'idx_' || v_cfg.tbl_name || '_ano',
                v_cfg.tbl_name
            );
        END IF;
    END LOOP;
END $$;

-- 3. TRIGGER AUTOMÁTICO PARA CLASSIFICAÇÃO ANUAL EM NOVOS REGISTROS
CREATE OR REPLACE FUNCTION public.trg_set_ano_referencia()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
    v_row jsonb;
    v_fact text;
    v_fallback timestamptz;
BEGIN
    IF NEW.ano_referencia IS NOT NULL AND NEW.ano_referencia BETWEEN 2000 AND 2100 THEN
        RETURN NEW;
    END IF;

    v_row := to_jsonb(NEW);
    v_fact := COALESCE(
        NULLIF(v_row->>'data_ocorrencia', ''),
        NULLIF(v_row->>'data_hora', ''),
        NULLIF(v_row->>'data_desinterdicao', ''),
        NULLIF(v_row->>'data_despacho', ''),
        NULLIF(v_row->>'data_abertura', ''),
        NULLIF(v_row->>'data_agendada', ''),
        NULLIF(v_row->>'data_emissao', ''),
        NULLIF(v_row->>'data_inicio', ''),
        NULLIF(v_row->>'data_hora_inicio', ''),
        NULLIF(v_row->>'data_registro', ''),
        NULLIF(v_row->>'data_assinatura', ''),
        NULLIF(v_row->>'ano', '')
    );

    v_fallback := COALESCE(
        NULLIF(v_row->>'created_at', '')::timestamptz,
        now()
    );

    NEW.ano_referencia := public.safe_extract_year(v_fact, v_fallback);
    RETURN NEW;
END;
$$;

DO $$
DECLARE
    v_tbl text;
    v_tables text[] := ARRAY[
        'vistorias',
        'ocorrencias_operacionais',
        'interdicoes',
        'desinterdicoes',
        'despachos',
        'noprer',
        'agenda_vistorias',
        'oficios_compdec',
        'redap_eventos',
        'redap_relatorios',
        'redap_registros',
        'redap_records',
        'operacao_assistencia_humanitaria',
        'shelters',
        'desalojados',
        'emergency_contracts'
    ];
BEGIN
    FOREACH v_tbl IN ARRAY v_tables LOOP
        IF EXISTS (
            SELECT 1 FROM information_schema.tables
            WHERE table_schema = 'public' AND table_name = v_tbl
        ) THEN
            EXECUTE format('DROP TRIGGER IF EXISTS trg_%I_ano_referencia ON public.%I', v_tbl, v_tbl);
            EXECUTE format(
                'CREATE TRIGGER trg_%I_ano_referencia BEFORE INSERT OR UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.trg_set_ano_referencia()',
                v_tbl, v_tbl
            );
        END IF;
    END LOOP;
END $$;

-- 4. CONTROLE ATÔMICO DE NUMERAÇÃO ANUAL POR MUNICÍPIO E MÓDULO
CREATE TABLE IF NOT EXISTS public.annual_sequences (
    tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
    modulo text NOT NULL,
    ano integer NOT NULL,
    last_seq integer NOT NULL DEFAULT 0,
    updated_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (tenant_id, modulo, ano)
);

ALTER TABLE public.annual_sequences ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS annual_sequences_tenant_isolation ON public.annual_sequences;
CREATE POLICY annual_sequences_tenant_isolation ON public.annual_sequences
    AS RESTRICTIVE
    FOR ALL
    TO authenticated
    USING (tenant_id = public.current_tenant_id())
    WITH CHECK (tenant_id = public.current_tenant_id());

DROP POLICY IF EXISTS annual_sequences_authenticated_all ON public.annual_sequences;
CREATE POLICY annual_sequences_authenticated_all ON public.annual_sequences
    FOR ALL
    TO authenticated
    USING (tenant_id = public.current_tenant_id())
    WITH CHECK (tenant_id = public.current_tenant_id());

-- Função atômica para gerar o próximo número sequencial anual sem colisões
CREATE OR REPLACE FUNCTION public.next_annual_sequence(
    p_tenant_id uuid,
    p_modulo text,
    p_ano integer
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_effective_tenant uuid;
    v_current_max integer := 0;
    v_next integer;
BEGIN
    -- Garante isolamento: usuário comum só gera sequência no próprio tenant
    v_effective_tenant := COALESCE(public.current_tenant_id(), p_tenant_id);
    IF p_tenant_id IS NOT NULL AND p_tenant_id <> v_effective_tenant AND NOT public.is_super_admin() THEN
        RAISE EXCEPTION 'Acesso negado ao tenant solicitado';
    END IF;

    -- Descobre maior número já existente no módulo para o tenant e ano (seguro para 2026+)
    IF p_modulo = 'vistorias' THEN
        SELECT COALESCE(MAX(NULLIF(regexp_replace(split_part(vistoria_id, '/', 1), '\D', '', 'g'), '')::integer), 0)
        INTO v_current_max
        FROM public.vistorias
        WHERE tenant_id = v_effective_tenant
          AND vistoria_id LIKE '%/' || p_ano::text;
    ELSIF p_modulo = 'ocorrencias' THEN
        SELECT COALESCE(MAX(NULLIF(regexp_replace(split_part(ocorrencia_id_format, '/', 1), '\D', '', 'g'), '')::integer), 0)
        INTO v_current_max
        FROM public.ocorrencias_operacionais
        WHERE tenant_id = v_effective_tenant
          AND ocorrencia_id_format LIKE '%/' || p_ano::text;
    ELSIF p_modulo = 'interdicoes' THEN
        SELECT COALESCE(MAX(NULLIF(regexp_replace(split_part(interdicao_id, '/', 1), '\D', '', 'g'), '')::integer), 0)
        INTO v_current_max
        FROM public.interdicoes
        WHERE tenant_id = v_effective_tenant
          AND interdicao_id LIKE '%/' || p_ano::text;
    END IF;

    INSERT INTO public.annual_sequences (tenant_id, modulo, ano, last_seq, updated_at)
    VALUES (v_effective_tenant, p_modulo, p_ano, GREATEST(v_current_max, 0) + 1, now())
    ON CONFLICT (tenant_id, modulo, ano)
    DO UPDATE SET
        last_seq = GREATEST(public.annual_sequences.last_seq, v_current_max) + 1,
        updated_at = now()
    RETURNING last_seq INTO v_next;

    RETURN v_next;
END;
$$;
