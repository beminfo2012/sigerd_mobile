-- ============================================================================
-- SIGERD Mobile - NORTIS v2: Central de Inteligência Normativa e Técnica
-- ============================================================================
-- MIGRAÇÃO SEGURA E IDEMPOTENTE (ZERO PERDA DE DADOS):
--   1. Evolui `nortis_normas` com metadados completos, governança de vigência
--      ('nao_verificado' por padrão até validação), níveis de confiança,
--      controle de versão, qualidade de extração, hash SHA-256 para
--      duplicidade, direitos autorais e escopo multi-tenant (global/municipal).
--   2. Cria `nortis_norma_versoes`, `nortis_document_chunks` (com página e
--      dispositivo + busca full-text GIN), `nortis_fontes_monitoradas`,
--      `nortis_monitoring_events` e `nortis_audit_logs`.
--   3. Evolui `nortis_citacoes_internas` com snapshot imutável da versão e
--      trecho utilizado nos relatórios do SIGERD.
--   4. Seed das 10 categorias temáticas iniciais em `nortis_temas`.
--   5. Políticas RLS multi-tenant: acervo 'global' validado pode ser lido
--      pelos municípios; acervo 'municipal' é isolado estritamente por
--      `tenant_id = public.current_tenant_id()`.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS unaccent;

-- 1. EVOLUÇÃO DE nortis_normas
ALTER TABLE public.nortis_normas
    ADD COLUMN IF NOT EXISTS titulo_oficial TEXT,
    ADD COLUMN IF NOT EXISTS area_tematica VARCHAR(120),
    ADD COLUMN IF NOT EXISTS subcategoria VARCHAR(120),
    ADD COLUMN IF NOT EXISTS ente_federativo VARCHAR(120),
    ADD COLUMN IF NOT EXISTS data_inicio_vigencia DATE,
    ADD COLUMN IF NOT EXISTS data_fim_vigencia DATE,
    ADD COLUMN IF NOT EXISTS ultima_verificacao_vigencia TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS nivel_confianca VARCHAR(40) NOT NULL DEFAULT 'origem_nao_confirmada',
    ADD COLUMN IF NOT EXISTS status_validacao VARCHAR(30) NOT NULL DEFAULT 'pendente',
    ADD COLUMN IF NOT EXISTS validado_por UUID,
    ADD COLUMN IF NOT EXISTS validado_em TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS escopo_acesso VARCHAR(20) NOT NULL DEFAULT 'municipal', -- global | municipal | restrito
    ADD COLUMN IF NOT EXISTS idioma VARCHAR(20) NOT NULL DEFAULT 'pt-BR',
    ADD COLUMN IF NOT EXISTS palavras_chave TEXT[] DEFAULT '{}',
    ADD COLUMN IF NOT EXISTS hash_arquivo VARCHAR(128),
    ADD COLUMN IF NOT EXISTS nome_arquivo_original TEXT,
    ADD COLUMN IF NOT EXISTS mime_type VARCHAR(120),
    ADD COLUMN IF NOT EXISTS tamanho_bytes BIGINT,
    ADD COLUMN IF NOT EXISTS total_paginas INTEGER,
    ADD COLUMN IF NOT EXISTS status_processamento VARCHAR(30) NOT NULL DEFAULT 'concluido', -- na_fila | processando | concluido | concluido_com_ressalvas | falhou
    ADD COLUMN IF NOT EXISTS qualidade_extracao VARCHAR(30) NOT NULL DEFAULT 'media', -- alta | media | baixa | ocr_necessario | falha
    ADD COLUMN IF NOT EXISTS erro_processamento TEXT,
    ADD COLUMN IF NOT EXISTS restrito_direitos_autorais BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS licenca_info TEXT,
    ADD COLUMN IF NOT EXISTS versao_atual INTEGER NOT NULL DEFAULT 1,
    ADD COLUMN IF NOT EXISTS arquivado BOOLEAN NOT NULL DEFAULT false;

-- Atualiza titulo_oficial onde ainda for nulo, usando tipo/numero/ano/ementa
UPDATE public.nortis_normas
SET titulo_oficial = COALESCE(
    titulo_oficial,
    trim(concat_ws(' ', upper(tipo), CASE WHEN numero IS NOT NULL AND numero <> '' THEN 'Nº ' || numero ELSE NULL END, CASE WHEN ano IS NOT NULL THEN '/' || ano::text ELSE NULL END))
)
WHERE titulo_oficial IS NULL;

CREATE INDEX IF NOT EXISTS idx_nortis_normas_hash ON public.nortis_normas (hash_arquivo) WHERE hash_arquivo IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_nortis_normas_escopo ON public.nortis_normas (escopo_acesso, situacao, status_validacao);
CREATE INDEX IF NOT EXISTS idx_nortis_normas_area ON public.nortis_normas (area_tematica);

-- 2. CONTROLE DE VERSÕES (nortis_norma_versoes)
CREATE TABLE IF NOT EXISTS public.nortis_norma_versoes (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    norma_id        UUID NOT NULL REFERENCES public.nortis_normas(id) ON DELETE CASCADE,
    tenant_id       UUID NOT NULL,
    versao          INTEGER NOT NULL DEFAULT 1,
    titulo_oficial  TEXT,
    ementa          TEXT,
    texto_integral  TEXT,
    arquivo_pdf_path TEXT,
    hash_arquivo    VARCHAR(128),
    situacao        VARCHAR(30),
    observacao_alteracao TEXT,
    criado_por      UUID,
    criado_em       TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_nortis_versoes_norma ON public.nortis_norma_versoes (norma_id, versao DESC);
ALTER TABLE public.nortis_norma_versoes ENABLE ROW LEVEL SECURITY;

-- 3. TRECHOS INDEXADOS COM PÁGINA E DISPOSITIVO (nortis_document_chunks)
CREATE TABLE IF NOT EXISTS public.nortis_document_chunks (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    norma_id        UUID NOT NULL REFERENCES public.nortis_normas(id) ON DELETE CASCADE,
    tenant_id       UUID NOT NULL,
    versao          INTEGER NOT NULL DEFAULT 1,
    ordem           INTEGER NOT NULL DEFAULT 0,
    pagina_inicial  INTEGER NOT NULL DEFAULT 1,
    pagina_final    INTEGER NOT NULL DEFAULT 1,
    dispositivo_ref VARCHAR(160), -- ex: 'Art. 8º, § 1º' ou 'Seção 3.2'
    localizacao     VARCHAR(160),
    conteudo        TEXT NOT NULL,
    busca_vetor     TSVECTOR,
    criado_em       TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_nortis_chunks_norma ON public.nortis_document_chunks (norma_id, versao, ordem);
CREATE INDEX IF NOT EXISTS idx_nortis_chunks_busca ON public.nortis_document_chunks USING GIN (busca_vetor);
CREATE INDEX IF NOT EXISTS idx_nortis_chunks_tenant ON public.nortis_document_chunks (tenant_id);
ALTER TABLE public.nortis_document_chunks ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.nortis_chunks_tsvector_update() RETURNS trigger AS $$
BEGIN
    NEW.busca_vetor :=
        setweight(to_tsvector('portuguese', unaccent(coalesce(NEW.dispositivo_ref, ''))), 'A') ||
        setweight(to_tsvector('portuguese', unaccent(coalesce(NEW.conteudo, ''))), 'B');
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_nortis_chunks_tsvector ON public.nortis_document_chunks;
CREATE TRIGGER trg_nortis_chunks_tsvector
BEFORE INSERT OR UPDATE ON public.nortis_document_chunks
FOR EACH ROW EXECUTE FUNCTION public.nortis_chunks_tsvector_update();

-- 4. FONTES MONITORADAS E EVENTOS DE MONITORAMENTO NORMATIVO
CREATE TABLE IF NOT EXISTS public.nortis_fontes_monitoradas (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id           UUID NOT NULL,
    nome                VARCHAR(200) NOT NULL,
    url                 TEXT NOT NULL,
    esfera              VARCHAR(30) NOT NULL DEFAULT 'federal', -- federal | estadual | municipal | tecnica
    nivel_confianca     VARCHAR(40) NOT NULL DEFAULT 'fonte_oficial_confirmada',
    frequencia_horas    INTEGER NOT NULL DEFAULT 24,
    ativo               BOOLEAN NOT NULL DEFAULT true,
    ultima_verificacao  TIMESTAMPTZ,
    ultimo_hash_conteudo VARCHAR(128),
    ultimo_status       VARCHAR(40) DEFAULT 'aguardando',
    criado_por          UUID,
    criado_em           TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.nortis_fontes_monitoradas ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public.nortis_monitoring_events (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id           UUID NOT NULL,
    fonte_id            UUID REFERENCES public.nortis_fontes_monitoradas(id) ON DELETE SET NULL,
    norma_id            UUID REFERENCES public.nortis_normas(id) ON DELETE SET NULL,
    tipo_evento         VARCHAR(50) NOT NULL DEFAULT 'possivel_atualizacao', -- possivel_atualizacao | nova_publicacao | divergencia_versao
    status              VARCHAR(50) NOT NULL DEFAULT 'possivel_atualizacao_aguardando_validacao',
    resumo              TEXT NOT NULL,
    url_evidencia       TEXT,
    revisado_por        UUID,
    revisado_em         TIMESTAMPTZ,
    criado_em           TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.nortis_monitoring_events ENABLE ROW LEVEL SECURITY;

-- 5. EVOLUÇÃO DE nortis_citacoes_internas (PRESERVAÇÃO DE VERSÃO E TRECHO NOS RELATÓRIOS)
ALTER TABLE public.nortis_citacoes_internas
    ADD COLUMN IF NOT EXISTS versao_citada INTEGER NOT NULL DEFAULT 1,
    ADD COLUMN IF NOT EXISTS dispositivo_citado VARCHAR(200),
    ADD COLUMN IF NOT EXISTS pagina_citada INTEGER,
    ADD COLUMN IF NOT EXISTS trecho_snapshot TEXT,
    ADD COLUMN IF NOT EXISTS tipo_citacao VARCHAR(20) NOT NULL DEFAULT 'literal', -- literal | resumida
    ADD COLUMN IF NOT EXISTS referencia_bibliografica TEXT,
    ADD COLUMN IF NOT EXISTS url_fonte TEXT,
    ADD COLUMN IF NOT EXISTS usuario_id UUID,
    ADD COLUMN IF NOT EXISTS nota_contextual TEXT;

-- 6. TRILHA DE AUDITORIA (nortis_audit_logs)
CREATE TABLE IF NOT EXISTS public.nortis_audit_logs (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id       UUID NOT NULL,
    usuario_id      UUID,
    acao            VARCHAR(60) NOT NULL, -- incluir | validar | atualizar | arquivar | citar | monitorar | reprocessar
    entidade        VARCHAR(60) NOT NULL DEFAULT 'nortis_normas',
    entidade_id     UUID,
    detalhes        JSONB NOT NULL DEFAULT '{}'::jsonb,
    criado_em       TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_nortis_audit_tenant ON public.nortis_audit_logs (tenant_id, criado_em DESC);
ALTER TABLE public.nortis_audit_logs ENABLE ROW LEVEL SECURITY;

-- 7. POLÍTICAS RLS MULTI-TENANT (ACERVO GLOBAL COMPARTILHÁVEL + ISOLAMENTO MUNICIPAL)
DO $$
DECLARE
    v_tbl text;
    v_tables text[] := ARRAY[
        'nortis_norma_versoes',
        'nortis_document_chunks',
        'nortis_fontes_monitoradas',
        'nortis_monitoring_events',
        'nortis_audit_logs'
    ];
BEGIN
    FOREACH v_tbl IN ARRAY v_tables LOOP
        EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', v_tbl || '_tenant_select', v_tbl);
        EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', v_tbl || '_tenant_write', v_tbl);

        IF v_tbl IN ('nortis_norma_versoes', 'nortis_document_chunks') THEN
            EXECUTE format(
                'CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (tenant_id = public.current_tenant_id() OR EXISTS (SELECT 1 FROM public.nortis_normas n WHERE n.id = norma_id AND n.escopo_acesso = ''global'' AND n.status_validacao = ''validado''))',
                v_tbl || '_tenant_select', v_tbl
            );
        ELSE
            EXECUTE format(
                'CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (tenant_id = public.current_tenant_id())',
                v_tbl || '_tenant_select', v_tbl
            );
        END IF;

        EXECUTE format(
            'CREATE POLICY %I ON public.%I FOR ALL TO authenticated USING (tenant_id = public.current_tenant_id()) WITH CHECK (tenant_id = public.current_tenant_id())',
            v_tbl || '_tenant_write', v_tbl
        );
    END LOOP;
END $$;

-- Atualiza política de leitura em nortis_normas para suportar acervo global validado + acervo municipal isolado
DROP POLICY IF EXISTS nortis_normas_escopo_select ON public.nortis_normas;
CREATE POLICY nortis_normas_escopo_select ON public.nortis_normas
    FOR SELECT
    TO authenticated
    USING (
        tenant_id = public.current_tenant_id()
        OR (escopo_acesso = 'global' AND status_validacao = 'validado' AND arquivado = false)
    );

-- 8. SEED DAS 10 CATEGORIAS TEMÁTICAS INICIAIS
INSERT INTO public.nortis_temas (nome) VALUES
    ('Defesa Civil e Proteção Comunitária'),
    ('Engenharia, Obras e Infraestrutura'),
    ('Meio Ambiente'),
    ('Recursos Hídricos'),
    ('Geologia e Geotecnia'),
    ('Urbanismo e Ordenamento Territorial'),
    ('Segurança de Edificações e Instalações'),
    ('Administração Pública, Licitações e Contratos'),
    ('Saúde, Assistência e Abrigamento'),
    ('Normas Técnicas e Manuais Operacionais')
ON CONFLICT (nome) DO NOTHING;

-- 9. FUNÇÃO RPC DE BUSCA FULL-TEXT EM TRECHOS (CHUNKS) COM PÁGINA E RELEVÂNCIA
CREATE OR REPLACE FUNCTION public.nortis_search_chunks(
    p_query text,
    p_tenant_id uuid DEFAULT NULL,
    p_limit integer DEFAULT 25
)
RETURNS TABLE (
    chunk_id uuid,
    norma_id uuid,
    pagina_inicial integer,
    pagina_final integer,
    dispositivo_ref varchar,
    conteudo text,
    rank real
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    WITH q AS (
        SELECT plainto_tsquery('portuguese', unaccent(coalesce(p_query, ''))) AS tsq
    )
    SELECT
        c.id AS chunk_id,
        c.norma_id,
        c.pagina_inicial,
        c.pagina_final,
        c.dispositivo_ref,
        c.conteudo,
        ts_rank_cd(c.busca_vetor, q.tsq) AS rank
    FROM public.nortis_document_chunks c
    JOIN public.nortis_normas n ON n.id = c.norma_id
    CROSS JOIN q
    WHERE n.arquivado = false
      AND (
          n.tenant_id = COALESCE(public.current_tenant_id(), p_tenant_id)
          OR (n.escopo_acesso = 'global' AND n.status_validacao = 'validado')
      )
      AND (
          q.tsq @@ c.busca_vetor
          OR c.conteudo ILIKE '%' || p_query || '%'
          OR coalesce(c.dispositivo_ref, '') ILIKE '%' || p_query || '%'
      )
    ORDER BY rank DESC, c.pagina_inicial ASC, c.ordem ASC
    LIMIT LEAST(GREATEST(p_limit, 1), 100);
$$;
