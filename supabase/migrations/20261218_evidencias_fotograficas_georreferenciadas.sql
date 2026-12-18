-- ============================================================================
-- SIGERD Mobile - Evidências Fotográficas Georreferenciadas (V2)
-- ============================================================================
-- Migração aditiva, idempotente e compatível com multi-tenancy (RLS estrito).
-- Tabelas criadas:
--   1. public.evidencias_fotograficas (acervo estruturado, originais, derivadas)
--   2. public.evidencias_auditoria (trilha imutável de revisões e ações)
--   3. public.relatorios_versoes (snapshots emitidos, manifesto e QR)
--   4. Bucket privado 'evidencias_privadas' + políticas de acesso por tenant
--   5. Feature flags em public.tenants.configuracoes
-- ============================================================================

-- 1. TABELA PRINCIPAL: EVIDÊNCIAS FOTOGRÁFICAS
CREATE TABLE IF NOT EXISTS public.evidencias_fotograficas (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id uuid NOT NULL DEFAULT public.current_tenant_id() REFERENCES public.tenants(id),
    module text NOT NULL CHECK (module IN ('vistoria', 'ocorrencia', 'interdicao', 'desinterdicao', 'noprer', 'redap')),
    parent_id text NOT NULL,
    parent_codigo text,

    -- Identificação e ordem
    display_code text NOT NULL,
    sequence integer NOT NULL DEFAULT 1,
    is_featured boolean NOT NULL DEFAULT false,
    included_in_report boolean NOT NULL DEFAULT true,

    -- Autoria e canal de captura
    created_by uuid,
    created_by_name text,
    captured_by uuid,
    captured_by_name text,
    capture_channel text NOT NULL DEFAULT 'imported_file' CHECK (capture_channel IN ('camera_app', 'imported_file', 'legacy')),
    origin text,

    -- Tempo (captura vs servidor)
    captured_at_utc timestamptz,
    captured_local text,
    capture_tz text,
    time_source text NOT NULL DEFAULT 'unknown' CHECK (time_source IN ('device', 'exif', 'manual', 'unknown')),
    clock_divergent boolean NOT NULL DEFAULT false,
    uploaded_at timestamptz,
    ingested_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),

    -- Georreferenciamento (WGS 84 / EPSG:4326)
    latitude double precision CHECK (latitude IS NULL OR (latitude >= -90 AND latitude <= 90)),
    longitude double precision CHECK (longitude IS NULL OR (longitude >= -180 AND longitude <= 180)),
    crs text NOT NULL DEFAULT 'EPSG:4326',
    location_source text NOT NULL DEFAULT 'unknown' CHECK (location_source IN ('device', 'exif', 'inspection_reference', 'manual', 'unknown')),
    gps_fix_at timestamptz,
    horizontal_accuracy_m double precision CHECK (horizontal_accuracy_m IS NULL OR horizontal_accuracy_m > 0),
    altitude_m double precision,
    azimuth_deg double precision CHECK (azimuth_deg IS NULL OR (azimuth_deg >= 0 AND azimuth_deg < 360)),
    azimuth_ref text CHECK (azimuth_ref IS NULL OR azimuth_ref IN ('true_north', 'magnetic_north')),

    -- Legenda e revisão (incluindo IA assistida)
    caption text NOT NULL DEFAULT '',
    caption_source text NOT NULL DEFAULT 'manual' CHECK (caption_source IN ('manual', 'ai_suggested', 'legacy')),
    caption_status text NOT NULL DEFAULT 'draft' CHECK (caption_status IN ('draft', 'approved')),
    caption_reviewed_by uuid,
    caption_reviewed_by_name text,
    caption_reviewed_at timestamptz,
    ai_model_version text,

    -- Armazenamento e integridade (original imutável + derivada limpa)
    original_key text,
    original_sha256 text,
    mime text,
    byte_size bigint,
    width integer,
    height integer,
    derivative_key text,
    derivative_sha256 text,
    transform_version text,
    thumb_key text,

    -- Controle de concorrência, idempotência, legado e ciclo de vida
    idempotency_key text,
    legacy_ref text,
    revision integer NOT NULL DEFAULT 1,
    status text NOT NULL DEFAULT 'rascunho' CHECK (status IN (
        'rascunho', 'aguardando_envio', 'processando', 'sincronizado',
        'falha_recuperavel', 'indisponivel', 'arquivada', 'removida_rascunho'
    )),
    deleted_at timestamptz
);

CREATE INDEX IF NOT EXISTS idx_evidencias_tenant_parent
    ON public.evidencias_fotograficas (tenant_id, module, parent_id)
    WHERE deleted_at IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_evidencias_idempotency
    ON public.evidencias_fotograficas (tenant_id, module, parent_id, idempotency_key)
    WHERE idempotency_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_evidencias_display_code
    ON public.evidencias_fotograficas (tenant_id, display_code);

-- 2. TABELA DE AUDITORIA DE EVIDÊNCIAS (APPEND-ONLY)
CREATE TABLE IF NOT EXISTS public.evidencias_auditoria (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id uuid NOT NULL DEFAULT public.current_tenant_id() REFERENCES public.tenants(id),
    evidence_id uuid REFERENCES public.evidencias_fotograficas(id) ON DELETE SET NULL,
    module text NOT NULL,
    parent_id text NOT NULL,
    action text NOT NULL,
    actor_id uuid,
    actor_name text,
    previous_value jsonb,
    new_value jsonb,
    reason text,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_evidencias_auditoria_evidence
    ON public.evidencias_auditoria (tenant_id, evidence_id, created_at DESC);

-- 3. TABELA DE VERSÕES DE RELATÓRIOS E MANIFESTO DE INTEGRIDADE
CREATE TABLE IF NOT EXISTS public.relatorios_versoes (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id uuid NOT NULL DEFAULT public.current_tenant_id() REFERENCES public.tenants(id),
    module text NOT NULL CHECK (module IN ('vistoria', 'ocorrencia', 'interdicao', 'desinterdicao', 'noprer', 'redap')),
    parent_id text NOT NULL,
    parent_codigo text,
    version_number integer NOT NULL DEFAULT 1,
    verification_code text NOT NULL UNIQUE,
    template_version text NOT NULL DEFAULT 'RF-A4-V2.0',
    evidences_snapshot jsonb NOT NULL DEFAULT '[]'::jsonb,
    manifest_json jsonb NOT NULL DEFAULT '{}'::jsonb,
    manifest_sha256 text NOT NULL,
    pdf_storage_key text,
    pdf_sha256 text,
    status text NOT NULL DEFAULT 'emitido' CHECK (status IN ('emitido', 'incompleto', 'supersedido', 'revogado')),
    superseded_by uuid REFERENCES public.relatorios_versoes(id),
    issued_by uuid,
    issued_by_name text,
    issued_at timestamptz NOT NULL DEFAULT now(),
    signed_at timestamptz
);

CREATE INDEX IF NOT EXISTS idx_relatorios_versoes_parent
    ON public.relatorios_versoes (tenant_id, module, parent_id, version_number DESC);

CREATE INDEX IF NOT EXISTS idx_relatorios_versoes_verification
    ON public.relatorios_versoes (verification_code);

-- 4. RLS ESTRITO MULTI-TENANT
ALTER TABLE public.evidencias_fotograficas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.evidencias_auditoria ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.relatorios_versoes ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
    -- evidencias_fotograficas
    DROP POLICY IF EXISTS evidencias_tenant_isolation ON public.evidencias_fotograficas;
    CREATE POLICY evidencias_tenant_isolation ON public.evidencias_fotograficas
        AS RESTRICTIVE FOR ALL TO authenticated
        USING (tenant_id = public.current_tenant_id())
        WITH CHECK (tenant_id = public.current_tenant_id());

    DROP POLICY IF EXISTS evidencias_authenticated_rw ON public.evidencias_fotograficas;
    CREATE POLICY evidencias_authenticated_rw ON public.evidencias_fotograficas
        FOR ALL TO authenticated
        USING (true) WITH CHECK (true);

    -- evidencias_auditoria (append-only: SELECT e INSERT apenas)
    DROP POLICY IF EXISTS evidencias_auditoria_tenant_isolation ON public.evidencias_auditoria;
    CREATE POLICY evidencias_auditoria_tenant_isolation ON public.evidencias_auditoria
        AS RESTRICTIVE FOR ALL TO authenticated
        USING (tenant_id = public.current_tenant_id())
        WITH CHECK (tenant_id = public.current_tenant_id());

    DROP POLICY IF EXISTS evidencias_auditoria_select ON public.evidencias_auditoria;
    CREATE POLICY evidencias_auditoria_select ON public.evidencias_auditoria
        FOR SELECT TO authenticated USING (true);

    DROP POLICY IF EXISTS evidencias_auditoria_insert ON public.evidencias_auditoria;
    CREATE POLICY evidencias_auditoria_insert ON public.evidencias_auditoria
        FOR INSERT TO authenticated WITH CHECK (true);

    -- relatorios_versoes
    DROP POLICY IF EXISTS relatorios_versoes_tenant_isolation ON public.relatorios_versoes;
    CREATE POLICY relatorios_versoes_tenant_isolation ON public.relatorios_versoes
        AS RESTRICTIVE FOR ALL TO authenticated
        USING (tenant_id = public.current_tenant_id())
        WITH CHECK (tenant_id = public.current_tenant_id());

    DROP POLICY IF EXISTS relatorios_versoes_authenticated_rw ON public.relatorios_versoes;
    CREATE POLICY relatorios_versoes_authenticated_rw ON public.relatorios_versoes
        FOR ALL TO authenticated
        USING (true) WITH CHECK (true);
END $$;

-- 5. RPC DE VERIFICAÇÃO PÚBLICA SEGURA (SEM PII / SEM COORDENADAS)
CREATE OR REPLACE FUNCTION public.verificar_documento_publico(p_code text)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT jsonb_build_object(
        'found', true,
        'verification_code', rv.verification_code,
        'module', rv.module,
        'parent_codigo', rv.parent_codigo,
        'version_number', rv.version_number,
        'template_version', rv.template_version,
        'status', rv.status,
        'manifest_sha256', rv.manifest_sha256,
        'pdf_sha256', rv.pdf_sha256,
        'issued_at', rv.issued_at,
        'signed_at', rv.signed_at,
        'orgao_nome', t.orgao_nome,
        'municipio_nome', t.nome,
        'uf', t.uf,
        'evidencias_count', jsonb_array_length(rv.evidences_snapshot)
    )
    FROM public.relatorios_versoes rv
    JOIN public.tenants t ON t.id = rv.tenant_id
    WHERE rv.verification_code = trim(p_code)
    LIMIT 1;
$$;

-- 6. BUCKET PRIVADO PARA EVIDÊNCIAS ORIGINAIS E DERIVADAS
INSERT INTO storage.buckets (id, name, public)
VALUES ('evidencias_privadas', 'evidencias_privadas', false)
ON CONFLICT (id) DO NOTHING;

DO $$
BEGIN
    DROP POLICY IF EXISTS evidencias_privadas_tenant_read ON storage.objects;
    CREATE POLICY evidencias_privadas_tenant_read ON storage.objects
        FOR SELECT TO authenticated
        USING (
            bucket_id = 'evidencias_privadas'
            AND (storage.foldername(name))[1] = public.current_tenant_id()::text
        );

    DROP POLICY IF EXISTS evidencias_privadas_tenant_insert ON storage.objects;
    CREATE POLICY evidencias_privadas_tenant_insert ON storage.objects
        FOR INSERT TO authenticated
        WITH CHECK (
            bucket_id = 'evidencias_privadas'
            AND (storage.foldername(name))[1] = public.current_tenant_id()::text
        );
END $$;

-- 7. FEATURE FLAGS POR MUNICÍPIO (ATIVAÇÃO CONTROLADA)
UPDATE public.tenants
SET configuracoes = COALESCE(configuracoes, '{}'::jsonb) || jsonb_build_object(
    'evidencias_v2_enabled', true,
    'evidencias_v2_modules', jsonb_build_object(
        'vistoria', true,
        'ocorrencia', true,
        'interdicao', true,
        'desinterdicao', true,
        'noprer', true,
        'redap', true
    ),
    'evidencias_ia_enabled', true
)
WHERE NOT (COALESCE(configuracoes, '{}'::jsonb) ? 'evidencias_v2_enabled');
