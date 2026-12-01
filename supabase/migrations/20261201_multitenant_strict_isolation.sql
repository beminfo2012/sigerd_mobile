-- ============================================================================
-- SIGERD Mobile - Isolamento Estrito Multi-Tenant (RLS + Métricas Admin)
-- ============================================================================
-- Garante separação ABSOLUTA de dados entre clientes (municípios):
--   1. Remove o bypass `is_super_admin()` das tabelas operacionais:
--      cada sessão enxerga ESTRITAMENTE apenas os registros do seu `tenant_id`.
--   2. Inclui tabelas adicionais (`emergency_contracts`, `despachos`).
--   3. Aplica isolamento em `public.profiles` (usuários comuns/admins só veem
--      usuários do próprio município; apenas SuperAdmin vê todos no portal admin).
--   4. Cria RPC SECURITY DEFINER `public.get_tenant_metrics_admin(uuid)` para
--      o SuperAdmin consultar contagens de qualquer cliente sem relaxar o RLS.
--   5. Restringe `public.is_super_admin()` exclusivamente à flag `is_super_admin`
--      ou role `SuperAdmin` / `super_admin`.
-- ============================================================================

-- 1. Função estrita de SuperAdmin
CREATE OR REPLACE FUNCTION public.is_super_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT COALESCE(
        (
            SELECT (
                p.is_super_admin = true
                OR lower(trim(coalesce(p.role, ''))) IN ('superadmin', 'super_admin', 'super admin')
            )
            FROM public.profiles p
            WHERE p.id = auth.uid()
            LIMIT 1
        ),
        false
    );
$$;

-- 2. Isolamento em public.profiles (cada cliente vê apenas seus próprios usuários; SuperAdmin vê todos)
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
    DROP POLICY IF EXISTS profiles_tenant_isolation ON public.profiles;
    CREATE POLICY profiles_tenant_isolation ON public.profiles
        AS RESTRICTIVE
        FOR ALL
        TO authenticated
        USING (
            public.is_super_admin()
            OR id = auth.uid()
            OR tenant_id = public.current_tenant_id()
        )
        WITH CHECK (
            public.is_super_admin()
            OR id = auth.uid()
            OR tenant_id = public.current_tenant_id()
        );
END $$;

-- 3. Isolamento ESTRITO em TODAS as tabelas operacionais (sem bypass de super_admin)
DO $$
DECLARE
    v_smj_id CONSTANT uuid := '00000000-0000-0000-0000-000000000000'::uuid;
    v_legacy_placon_id CONSTANT uuid := '00000000-0000-0000-0000-000000000001'::uuid;
    v_table text;
    v_tables text[] := ARRAY[
        'vistorias',
        'vistorias_fotos',
        'ocorrencias_operacionais',
        'ocorrencias_fotos',
        'interdicoes',
        'interdicoes_fotos',
        'desinterdicoes',
        'despachos',
        'noprer',
        'noprer_rascunhos',
        'noprer_revistoria',
        'agenda_vistorias',
        'oficios_compdec',
        'legado_oficios',
        'laudos_legados_pdf',
        'notifications',
        'user_notifications',
        'bairros',
        'logradouros',
        'sigerd_orthofotos',
        'electrical_installations',
        'shelters',
        'shelter_occupants',
        'shelter_inventory',
        'shelter_distributions',
        'shelter_donations',
        'desalojados',
        'emergency_contracts',
        'operacao_assistencia_humanitaria',
        'operacao_diario',
        'abrigo_planta_baixa',
        'abrigo_planta_area_vinculada',
        'abrigo_regra_convivencia',
        'abrigo_rotina_item',
        'abrigo_rotina_execucao',
        'animal_estimacao',
        'animal_encaminhamento',
        'voluntarios',
        'voluntario_area',
        'areas_atuacao',
        'disponibilidade',
        'programas_voluntariado',
        'mci_recursos',
        'mci_requisicoes',
        'mci_log_auditoria',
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
        'planos_contingencia',
        'placon_orgaos',
        'placon_atribuicoes',
        'placon_contatos',
        'placon_recursos',
        'placon_recursos_log',
        'placon_assinaturas',
        'placon_versoes',
        'placon_usuario_orgao',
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
BEGIN
    FOREACH v_table IN ARRAY v_tables LOOP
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

        -- Garante coluna, backfill para SMJ, default, NOT NULL, índice, FK e trigger
        EXECUTE format('ALTER TABLE public.%I ADD COLUMN IF NOT EXISTS tenant_id uuid', v_table);
        EXECUTE format(
            'UPDATE public.%I SET tenant_id = %L::uuid WHERE tenant_id IS NULL OR tenant_id = %L::uuid',
            v_table, v_smj_id, v_legacy_placon_id
        );
        EXECUTE format('ALTER TABLE public.%I ALTER COLUMN tenant_id SET DEFAULT public.current_tenant_id()', v_table);
        EXECUTE format('ALTER TABLE public.%I ALTER COLUMN tenant_id SET NOT NULL', v_table);
        EXECUTE format('CREATE INDEX IF NOT EXISTS %I ON public.%I (tenant_id)', 'idx_' || v_table || '_tenant_id', v_table);

        SELECT EXISTS (
            SELECT 1 FROM information_schema.table_constraints
            WHERE table_schema = 'public' AND table_name = v_table AND constraint_name = 'fk_' || v_table || '_tenant'
        ) INTO v_has_fk;

        IF NOT v_has_fk THEN
            EXECUTE format(
                'ALTER TABLE public.%I ADD CONSTRAINT %I FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON UPDATE CASCADE',
                v_table, 'fk_' || v_table || '_tenant'
            );
        END IF;

        SELECT EXISTS (
            SELECT 1 FROM pg_trigger
            WHERE tgrelid = format('public.%I', v_table)::regclass
              AND tgname = 'trg_' || v_table || '_set_tenant_id'
        ) INTO v_has_trigger;

        IF NOT v_has_trigger THEN
            EXECUTE format(
                'CREATE TRIGGER %I BEFORE INSERT ON public.%I FOR EACH ROW EXECUTE FUNCTION public.trg_set_tenant_id()',
                'trg_' || v_table || '_set_tenant_id', v_table
            );
        END IF;

        -- RLS ESTRITO: cada usuário só enxerga e grava no seu próprio tenant_id
        EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', v_table);
        EXECUTE format('DROP POLICY IF EXISTS tenant_isolation_policy ON public.%I', v_table);
        EXECUTE format(
            'CREATE POLICY tenant_isolation_policy ON public.%I AS RESTRICTIVE FOR ALL TO authenticated USING (tenant_id = public.current_tenant_id()) WITH CHECK (tenant_id = public.current_tenant_id())',
            v_table
        );

        -- Se a tabela não tinha nenhuma política PERMISSIVE antes (ex: noprer v2), cria a base para não retornar 0 linhas
        IF NOT EXISTS (
            SELECT 1
            FROM pg_policies
            WHERE schemaname = 'public'
              AND tablename = v_table
              AND permissive = 'PERMISSIVE'
        ) THEN
            EXECUTE format(
                'CREATE POLICY tenant_authenticated_base_access ON public.%I AS PERMISSIVE FOR ALL TO authenticated USING (tenant_id = public.current_tenant_id()) WITH CHECK (tenant_id = public.current_tenant_id())',
                v_table
            );
        END IF;
    END LOOP;
END $$;

-- 4. RPC segura para o Portal SuperAdmin consultar métricas de qualquer cliente
CREATE OR REPLACE FUNCTION public.get_tenant_metrics_admin(p_tenant_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_usuarios bigint := 0;
    v_vistorias bigint := 0;
    v_ocorrencias bigint := 0;
    v_interdicoes bigint := 0;
    v_noprer bigint := 0;
    v_redap bigint := 0;
    v_bairros bigint := 0;
    v_logradouros bigint := 0;
BEGIN
    IF NOT public.is_super_admin() THEN
        RAISE EXCEPTION 'Acesso negado: apenas SuperAdmin pode consultar métricas globais.';
    END IF;

    SELECT count(*) INTO v_usuarios FROM public.profiles WHERE tenant_id = p_tenant_id;

    IF to_regclass('public.vistorias') IS NOT NULL THEN
        EXECUTE 'SELECT count(*) FROM public.vistorias WHERE tenant_id = $1' INTO v_vistorias USING p_tenant_id;
    END IF;
    IF to_regclass('public.ocorrencias_operacionais') IS NOT NULL THEN
        EXECUTE 'SELECT count(*) FROM public.ocorrencias_operacionais WHERE tenant_id = $1' INTO v_ocorrencias USING p_tenant_id;
    END IF;
    IF to_regclass('public.interdicoes') IS NOT NULL THEN
        EXECUTE 'SELECT count(*) FROM public.interdicoes WHERE tenant_id = $1' INTO v_interdicoes USING p_tenant_id;
    END IF;
    IF to_regclass('public.noprer') IS NOT NULL THEN
        EXECUTE 'SELECT count(*) FROM public.noprer WHERE tenant_id = $1' INTO v_noprer USING p_tenant_id;
    END IF;
    IF to_regclass('public.redap_eventos') IS NOT NULL THEN
        EXECUTE 'SELECT count(*) FROM public.redap_eventos WHERE tenant_id = $1' INTO v_redap USING p_tenant_id;
    END IF;
    IF to_regclass('public.bairros') IS NOT NULL THEN
        EXECUTE 'SELECT count(*) FROM public.bairros WHERE tenant_id = $1' INTO v_bairros USING p_tenant_id;
    END IF;
    IF to_regclass('public.logradouros') IS NOT NULL THEN
        EXECUTE 'SELECT count(*) FROM public.logradouros WHERE tenant_id = $1' INTO v_logradouros USING p_tenant_id;
    END IF;

    RETURN jsonb_build_object(
        'usuarios', v_usuarios,
        'vistorias', v_vistorias,
        'ocorrencias', v_ocorrencias,
        'interdicoes', v_interdicoes,
        'noprer', v_noprer,
        'redap', v_redap,
        'bairros', v_bairros,
        'logradouros', v_logradouros
    );
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_tenant_metrics_admin(uuid) TO authenticated;

NOTIFY pgrst, 'reload schema';
