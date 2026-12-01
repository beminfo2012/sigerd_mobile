-- ============================================================================
-- SIGERD Mobile - Fundação Multi-Tenant (Multi-Clientes / Multi-Municípios)
-- ============================================================================
-- MIGRAÇÃO SEGURA PARA BANCO EM PRODUÇÃO (ZERO PERDA DE DADOS):
--   1. Cria tabela mestre public.tenants (clientes/municípios) e
--      public.system_settings (configurações gerais da plataforma).
--   2. Cadastra Santa Maria de Jetibá/ES com o UUID canônico
--      '00000000-0000-0000-0000-000000000000' (já utilizado em Nortis,
--      Ofícios, Operações e registros legados).
--   3. Adiciona tenant_id e is_super_admin em public.profiles e vincula
--      TODOS os usuários existentes a Santa Maria de Jetibá.
--   4. Adiciona tenant_id em TODAS as tabelas operacionais existentes,
--      vincula 100% dos registros atuais ao UUID de Santa Maria de Jetibá,
--      define DEFAULT public.current_tenant_id(), NOT NULL, FK, índice,
--      trigger BEFORE INSERT e política RLS RESTRICTIVE de isolamento.
--   5. Ajusta constraints UNIQUE de bairros e logradouros para escopo por
--      tenant_id (permitindo múltiplos municípios com bairro "Centro", etc.).
-- ============================================================================

-- 1. TABELA MESTRE DE CLIENTES / MUNICÍPIOS (TENANTS)
CREATE TABLE IF NOT EXISTS public.tenants (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    slug text NOT NULL UNIQUE,
    nome text NOT NULL,
    nome_curto text,
    uf text NOT NULL DEFAULT 'ES',
    codigo_ibge text,
    cnpj text,
    orgao_nome text DEFAULT 'Coordenadoria Municipal de Proteção e Defesa Civil',
    orgao_sigla text DEFAULT 'COMPDEC',
    logo_prefeitura_url text,
    logo_defesa_civil_url text,
    cor_primaria text NOT NULL DEFAULT '#0B1F3A',
    cor_secundaria text NOT NULL DEFAULT '#1A6FBF',
    dominio_customizado text,
    dominio_redap text,
    email_contato text,
    telefone_contato text,
    endereco_sede text,
    latitude_padrao double precision DEFAULT -20.0246,
    longitude_padrao double precision DEFAULT -40.7464,
    plano text NOT NULL DEFAULT 'COMPLETO',
    modulos_ativos jsonb NOT NULL DEFAULT '{
        "vistorias": true,
        "ocorrencias": true,
        "interdicoes": true,
        "noprer": true,
        "redap": true,
        "abrigos": true,
        "voluntarios": true,
        "mci": true,
        "nortis": true,
        "placon": true,
        "georescue": true,
        "bi": true,
        "alertas": true,
        "oficios": true
    }'::jsonb,
    configuracoes jsonb NOT NULL DEFAULT '{}'::jsonb,
    ativo boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

-- Seed do Município Padrão (Santa Maria de Jetibá/ES) — UUID Canônico
INSERT INTO public.tenants (
    id,
    slug,
    nome,
    nome_curto,
    uf,
    codigo_ibge,
    orgao_nome,
    orgao_sigla,
    cor_primaria,
    cor_secundaria,
    latitude_padrao,
    longitude_padrao,
    plano,
    ativo
) VALUES (
    '00000000-0000-0000-0000-000000000000'::uuid,
    'santa-maria-de-jetiba',
    'Município de Santa Maria de Jetibá',
    'Santa Maria de Jetibá',
    'ES',
    '3204559',
    'Coordenadoria Municipal de Proteção e Defesa Civil — COMPDEC',
    'COMPDEC',
    '#0B1F3A',
    '#1A6FBF',
    -20.0246,
    -40.7464,
    'COMPLETO',
    true
) ON CONFLICT (id) DO NOTHING;

-- 2. TABELA DE CONFIGURAÇÕES GERAIS DA PLATAFORMA (SUPER-ADMIN)
CREATE TABLE IF NOT EXISTS public.system_settings (
    key text PRIMARY KEY,
    value jsonb NOT NULL DEFAULT '{}'::jsonb,
    description text,
    updated_by uuid,
    updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.system_settings (key, value, description) VALUES (
    'platform_general',
    '{
        "platform_name": "SIGERD — Sistema Integrado de Gestão de Riscos e Desastres",
        "support_email": "defesacivil@pmsmj.es.gov.br",
        "support_phone": "",
        "maintenance_mode": false,
        "maintenance_message": "Sistema em manutenção programada. Voltamos em breve.",
        "global_banner_enabled": false,
        "global_banner_text": "",
        "allow_self_registration": false,
        "default_timezone": "America/Sao_Paulo",
        "integrations": {
            "cemaden": true,
            "inmet": true,
            "open_meteo": true,
            "nortis_ia": true
        }
    }'::jsonb,
    'Configurações gerais e integrações globais da plataforma multi-tenant SIGERD.'
) ON CONFLICT (key) DO NOTHING;

-- 3. PROFILES: ADICIONA tenant_id E is_super_admin SEM PERDER DADOS
ALTER TABLE public.profiles
    ADD COLUMN IF NOT EXISTS tenant_id uuid REFERENCES public.tenants(id) DEFAULT '00000000-0000-0000-0000-000000000000'::uuid,
    ADD COLUMN IF NOT EXISTS is_super_admin boolean NOT NULL DEFAULT false;

-- Vincula todos os perfis existentes ao município de Santa Maria de Jetibá
UPDATE public.profiles
SET tenant_id = '00000000-0000-0000-0000-000000000000'::uuid
WHERE tenant_id IS NULL;

-- Promove administradores atuais para is_super_admin (caso nenhum ainda seja)
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE is_super_admin = true) THEN
        UPDATE public.profiles
        SET is_super_admin = true
        WHERE lower(coalesce(role, '')) IN ('admin', 'administrador', 'superadmin', 'super_admin');
    END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_profiles_tenant_id ON public.profiles (tenant_id);

-- 4. FUNÇÕES AUXILIARES MULTI-TENANT (SECURITY DEFINER)
CREATE OR REPLACE FUNCTION public.current_tenant_id()
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT COALESCE(
        (SELECT p.tenant_id FROM public.profiles p WHERE p.id = auth.uid() LIMIT 1),
        '00000000-0000-0000-0000-000000000000'::uuid
    );
$$;

CREATE OR REPLACE FUNCTION public.is_super_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT COALESCE(
        (
            SELECT (p.is_super_admin = true OR lower(coalesce(p.role, '')) IN ('superadmin', 'super_admin'))
            FROM public.profiles p
            WHERE p.id = auth.uid()
            LIMIT 1
        ),
        false
    );
$$;

-- Trigger genérica BEFORE INSERT: garante tenant_id preenchido mesmo se payload enviar NULL
CREATE OR REPLACE FUNCTION public.trg_set_tenant_id()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    IF NEW.tenant_id IS NULL THEN
        NEW.tenant_id := public.current_tenant_id();
    END IF;
    RETURN NEW;
END;
$$;

-- 5. RLS NAS TABELAS MESTRE (tenants e system_settings)
ALTER TABLE public.tenants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.system_settings ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
    -- tenants: qualquer usuário autenticado lê seu próprio tenant; super_admin lê e gerencia todos
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'tenants' AND policyname = 'tenants_select_own_or_super') THEN
        CREATE POLICY tenants_select_own_or_super ON public.tenants
            FOR SELECT TO authenticated
            USING (public.is_super_admin() OR id = public.current_tenant_id());
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'tenants' AND policyname = 'tenants_manage_super_admin') THEN
        CREATE POLICY tenants_manage_super_admin ON public.tenants
            FOR ALL TO authenticated
            USING (public.is_super_admin())
            WITH CHECK (public.is_super_admin());
    END IF;

    -- system_settings: leitura por autenticados, escrita apenas super_admin
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'system_settings' AND policyname = 'system_settings_select_auth') THEN
        CREATE POLICY system_settings_select_auth ON public.system_settings
            FOR SELECT TO authenticated
            USING (true);
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'system_settings' AND policyname = 'system_settings_manage_super') THEN
        CREATE POLICY system_settings_manage_super ON public.system_settings
            FOR ALL TO authenticated
            USING (public.is_super_admin())
            WITH CHECK (public.is_super_admin());
    END IF;
END $$;

-- 6. MIGRAÇÃO AUTOMÁTICA, IDEMPOTENTE E SEGURA DE TODAS AS TABELAS OPERACIONAIS
-- Vincula 100% dos dados existentes ao UUID de Santa Maria de Jetibá
-- ('00000000-0000-0000-0000-000000000000') e aplica isolamento RLS RESTRICTIVE.
DO $$
DECLARE
    v_smj_id CONSTANT uuid := '00000000-0000-0000-0000-000000000000'::uuid;
    v_legacy_placon_id CONSTANT uuid := '00000000-0000-0000-0000-000000000001'::uuid;
    v_table text;
    v_tables text[] := ARRAY[
        -- Núcleo Operacional
        'vistorias',
        'vistorias_fotos',
        'ocorrencias_operacionais',
        'ocorrencias_fotos',
        'interdicoes',
        'interdicoes_fotos',
        'desinterdicoes',
        'noprer',
        'noprer_rascunhos',
        'noprer_revistoria',
        'agenda_vistorias',
        'oficios_compdec',
        'legado_oficios',
        'laudos_legados_pdf',
        'notifications',
        'user_notifications',
        -- Localidades & GIS
        'bairros',
        'logradouros',
        'sigerd_orthofotos',
        'electrical_installations',
        -- Abrigos & Assistência Humanitária
        'shelters',
        'shelter_occupants',
        'shelter_inventory',
        'shelter_distributions',
        'shelter_donations',
        'desalojados',
        'operacao_assistencia_humanitaria',
        'operacao_diario',
        'abrigo_planta_baixa',
        'abrigo_planta_area_vinculada',
        'abrigo_regra_convivencia',
        'abrigo_rotina_item',
        'abrigo_rotina_execucao',
        'animal_estimacao',
        'animal_encaminhamento',
        -- Voluntários & MCI
        'voluntarios',
        'voluntario_area',
        'areas_atuacao',
        'disponibilidade',
        'programas_voluntariado',
        'mci_recursos',
        'mci_requisicoes',
        'mci_log_auditoria',
        -- REDAP
        'redap_eventos',
        'redap_modelos',
        'redap_relatorios',
        'redap_danos',
        'redap_prejuizos',
        'redap_equipes',
        'redap_recursos',
        'redap_despesas',
        'redap_anexos',
        'redap_pendencias',
        'redap_historico',
        'redap_usuario_secretaria',
        'redap_records',
        'redap_registros',
        'redap_secoes',
        'redap_documentos',
        'redap_assinaturas',
        'redap_fluxo_aprovacao',
        'redap_historico_acoes',
        -- NORTIS
        'nortis_normas',
        'nortis_dispositivos',
        'nortis_arquivos',
        'nortis_temas',
        'nortis_ia_sugestoes',
        'nortis_sugestoes_curadoria',
        'nortis_embeddings',
        'documentos_capturados',
        'execucoes_captura_log',
        'lista_exclusao_captura',
        'palavras_chave',
        'revisoes_legislativas',
        -- Plano de Contingência (PLACON)
        'planos_contingencia',
        'placon_orgaos',
        'placon_atribuicoes',
        'placon_contatos',
        'placon_recursos',
        'placon_recursos_log',
        'placon_assinaturas',
        'placon_versoes',
        'placon_usuario_orgao',
        -- Monitoramento, Alertas, SCO, SAH, Contratos & MRCR
        'alertas_cemaden',
        'alertas_cemaden_log',
        'alertas_cemaden_versoes',
        'alertas_inmet',
        'pluviometros_cemaden',
        'estacoes_hidro',
        'sco_estrutura',
        'sco_membros',
        'sah_solicitacoes',
        'eventos_desastre',
        'contratos',
        'mrcr_tipologias',
        'mrcr_composicoes',
        'mrcr_historico_precos',
        'mrcr_atualizacoes_log'
    ];
    v_has_table boolean;
    v_has_fk boolean;
    v_has_trigger boolean;
    v_has_policy boolean;
BEGIN
    FOREACH v_table IN ARRAY v_tables LOOP
        -- Verifica se a tabela existe neste banco
        SELECT EXISTS (
            SELECT 1
            FROM information_schema.tables
            WHERE table_schema = 'public'
              AND table_name = v_table
              AND table_type = 'BASE TABLE'
        ) INTO v_has_table;

        IF NOT v_has_table THEN
            CONTINUE;
        END IF;

        -- 6.1 Adiciona coluna tenant_id (se ainda não existir)
        EXECUTE format('ALTER TABLE public.%I ADD COLUMN IF NOT EXISTS tenant_id uuid', v_table);

        -- 6.2 Vincula TODOS os registros existentes (NULL ou legado ...0001) a Santa Maria de Jetibá
        EXECUTE format(
            'UPDATE public.%I SET tenant_id = %L::uuid WHERE tenant_id IS NULL OR tenant_id = %L::uuid',
            v_table, v_smj_id, v_legacy_placon_id
        );

        -- 6.3 Define DEFAULT automático + NOT NULL
        EXECUTE format('ALTER TABLE public.%I ALTER COLUMN tenant_id SET DEFAULT public.current_tenant_id()', v_table);
        EXECUTE format('ALTER TABLE public.%I ALTER COLUMN tenant_id SET NOT NULL', v_table);

        -- 6.4 Índice em tenant_id
        EXECUTE format('CREATE INDEX IF NOT EXISTS %I ON public.%I (tenant_id)', 'idx_' || v_table || '_tenant_id', v_table);

        -- 6.5 Foreign Key para public.tenants(id) (idempotente)
        SELECT EXISTS (
            SELECT 1
            FROM information_schema.table_constraints
            WHERE table_schema = 'public'
              AND table_name = v_table
              AND constraint_name = 'fk_' || v_table || '_tenant'
        ) INTO v_has_fk;

        IF NOT v_has_fk THEN
            EXECUTE format(
                'ALTER TABLE public.%I ADD CONSTRAINT %I FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON UPDATE CASCADE',
                v_table, 'fk_' || v_table || '_tenant'
            );
        END IF;

        -- 6.6 Trigger BEFORE INSERT para preencher tenant_id se vier NULL
        SELECT EXISTS (
            SELECT 1
            FROM pg_trigger
            WHERE tgrelid = format('public.%I', v_table)::regclass
              AND tgname = 'trg_' || v_table || '_set_tenant_id'
        ) INTO v_has_trigger;

        IF NOT v_has_trigger THEN
            EXECUTE format(
                'CREATE TRIGGER %I BEFORE INSERT ON public.%I FOR EACH ROW EXECUTE FUNCTION public.trg_set_tenant_id()',
                'trg_' || v_table || '_set_tenant_id', v_table
            );
        END IF;

        -- 6.7 Habilita RLS e adiciona política RESTRICTIVE de isolamento por tenant
        -- (mantém todas as políticas permissivas existentes intactas)
        EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', v_table);

        SELECT EXISTS (
            SELECT 1
            FROM pg_policies
            WHERE schemaname = 'public'
              AND tablename = v_table
              AND policyname = 'tenant_isolation_policy'
        ) INTO v_has_policy;

        IF NOT v_has_policy THEN
            EXECUTE format(
                'CREATE POLICY tenant_isolation_policy ON public.%I AS RESTRICTIVE FOR ALL TO authenticated USING (public.is_super_admin() OR tenant_id = public.current_tenant_id()) WITH CHECK (public.is_super_admin() OR tenant_id = public.current_tenant_id())',
                v_table
            );
        END IF;
    END LOOP;
END $$;

-- 7. AJUSTA CONSTRAINTS UNIQUE DE BAIRROS E LOGRADOUROS PARA ESCOPO POR TENANT
-- Permite que municípios diferentes possuam bairros/ruas com o mesmo nome (ex: "Centro")
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'bairros') THEN
        ALTER TABLE public.bairros DROP CONSTRAINT IF EXISTS bairros_nome_key;
        IF NOT EXISTS (
            SELECT 1 FROM pg_constraint WHERE conname = 'bairros_tenant_nome_unique'
        ) THEN
            ALTER TABLE public.bairros ADD CONSTRAINT bairros_tenant_nome_unique UNIQUE (tenant_id, nome);
        END IF;
    END IF;

    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'logradouros') THEN
        ALTER TABLE public.logradouros DROP CONSTRAINT IF EXISTS logradouros_nome_bairro_unique;
        IF NOT EXISTS (
            SELECT 1 FROM pg_constraint WHERE conname = 'logradouros_tenant_nome_bairro_unique'
        ) THEN
            ALTER TABLE public.logradouros ADD CONSTRAINT logradouros_tenant_nome_bairro_unique UNIQUE (tenant_id, nome, bairro);
        END IF;
    END IF;
END $$;

-- Recarrega schema cache do PostgREST
NOTIFY pgrst, 'reload schema';
