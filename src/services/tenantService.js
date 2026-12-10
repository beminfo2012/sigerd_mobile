import { supabase } from './supabase';

export const DEFAULT_TENANT_ID = '00000000-0000-0000-0000-000000000000';

/**
 * Lê de forma síncrona os dados do cliente (tenant) ativo no cache local.
 * Usado por serviços fora da árvore React (ex: orthofotoService, cemaden, api).
 */
export const getActiveTenantSync = () => {
    try {
        const cached = localStorage.getItem('sigerd_active_tenant_v1');
        if (cached) {
            const parsed = JSON.parse(cached);
            if (parsed && parsed.id) return parsed;
        }
    } catch {
        // ignore
    }
    try {
        const rawProfile = localStorage.getItem('userProfile');
        if (rawProfile) {
            const profile = JSON.parse(rawProfile);
            if (profile?.tenant_id && profile.tenant_id !== DEFAULT_TENANT_ID) {
                return { ...DEFAULT_TENANT_FALLBACK, id: profile.tenant_id };
            }
        }
    } catch {
        // ignore
    }
    return DEFAULT_TENANT_FALLBACK;
};

/**
 * Verifica estritamente se o usuário possui perfil SuperAdmin.
 * Admins comuns de um cliente NÃO têm acesso ao painel Multi-Tenant.
 */
export const isStrictSuperAdmin = (userProfile) => {
    if (!userProfile) return false;
    if (userProfile.is_super_admin === true) return true;
    const role = String(userProfile.role || '').trim().toLowerCase();
    return role === 'superadmin' || role === 'super_admin' || role === 'super admin';
};

export const DEFAULT_TENANT_FALLBACK = {
    id: DEFAULT_TENANT_ID,
    slug: 'santa-maria-de-jetiba',
    nome: 'Município de Santa Maria de Jetibá',
    nome_curto: 'Santa Maria de Jetibá',
    uf: 'ES',
    codigo_ibge: '3204559',
    orgao_nome: 'Coordenadoria Municipal de Proteção e Defesa Civil — COMPDEC',
    orgao_sigla: 'COMPDEC',
    cor_primaria: '#0B1F3A',
    cor_secundaria: '#1A6FBF',
    latitude_padrao: -20.0246,
    longitude_padrao: -40.7464,
    plano: 'COMPLETO',
    ativo: true,
    modulos_ativos: {
        vistorias: true,
        ocorrencias: true,
        interdicoes: true,
        noprer: true,
        redap: true,
        abrigos: true,
        voluntarios: true,
        mci: true,
        nortis: true,
        placon: true,
        georescue: true,
        bi: true,
        pluviometros: true,
        alertas: true,
        agenda: true,
        legado: true,
        oficios: true,
        mrcr: true,
        refprecos: true,
        localidades: true,
        orthofotos: true,
        checklist_saida: true,
    },
    configuracoes: {},
};

export const AVAILABLE_MODULES = [
    { key: 'vistorias', label: 'Vistorias Técnicas', desc: 'Laudos e vistorias em campo' },
    { key: 'ocorrencias', label: 'Ocorrências Operacionais', desc: 'Registro e acompanhamento de ocorrências' },
    { key: 'interdicoes', label: 'Interdições e Desinterdições', desc: 'Termos e controle de imóveis interditados' },
    { key: 'noprer', label: 'NOPRER', desc: 'Notificação Preliminar de Risco e revistorias' },
    { key: 'redap', label: 'REDAP Setorial', desc: 'Coleta integrada de danos e prejuízos' },
    { key: 'refprecos', label: 'Referenciais de Preços', desc: 'Orçamentação, composições e memória de cálculo' },
    { key: 'abrigos', label: 'Assistência Humanitária / Abrigos', desc: 'Abrigos, desalojados, doações e estoque' },
    { key: 'voluntarios', label: 'Voluntários', desc: 'Cadastro, missões e acionamentos' },
    { key: 'mci', label: 'MCI — Recursos', desc: 'Inventário e requisições de recursos' },
    { key: 'nortis', label: 'NORTIS (IA & Normas)', desc: 'Base normativa e inteligência artificial' },
    { key: 'placon', label: 'Plano de Contingência', desc: 'PLACON, órgãos, contatos e matrizes' },
    { key: 'georescue', label: 'GeoRescue', desc: 'Monitoramento de UCs e rede elétrica' },
    { key: 'bi', label: 'BI & Indicadores', desc: 'Painéis estratégicos e mapas de calor' },
    { key: 'pluviometros', label: 'Monitoramento / Pluviômetros', desc: 'Estações pluviométricas, bacias e leituras' },
    { key: 'alertas', label: 'Alertas CEMADEN / INMET', desc: 'Monitoramento hidrometeorológico e avisos' },
    { key: 'agenda', label: 'Agenda de Prazos', desc: 'Calendário e prazos operacionais' },
    { key: 'legado', label: 'Acervo Legado', desc: 'Histórico institucional de vistorias e pareceres' },
    { key: 'oficios', label: 'Ofícios COMPDEC', desc: 'Emissão e numeração de ofícios' },
    { key: 'mrcr', label: 'Módulo MRCR', desc: 'Referências de custo e composições' },
    { key: 'localidades', label: 'Bairros e Ruas', desc: 'Base de localidades e logradouros' },
    { key: 'orthofotos', label: 'Gerenciar Orthofotos', desc: 'Camadas GIS e ortofotos' },
    { key: 'checklist_saida', label: 'Checklist de Saída', desc: 'Conferência de equipamentos de campo' },
];

const MODULE_KEY_ALIASES = {
    vistorias: 'vistorias',
    ocorrencias: 'ocorrencias',
    interdicoes: 'interdicoes',
    interdicao: 'interdicoes',
    noprer: 'noprer',
    redap: 'redap',
    abrigos: 'abrigos',
    humanitaria: 'abrigos',
    assisthumanitaria: 'abrigos',
    voluntarios: 'voluntarios',
    mci: 'mci',
    nortis: 'nortis',
    placon: 'placon',
    contingencia: 'placon',
    georescue: 'georescue',
    bi: 'bi',
    pluviometros: 'pluviometros',
    monitoramento: 'pluviometros',
    alertas: 'alertas',
    agenda: 'agenda',
    legado: 'legado',
    oficios: 'oficios',
    mrcr: 'mrcr',
    localidades: 'localidades',
    orthofotos: 'orthofotos',
    configuracoes: 'orthofotos',
    checklist_saida: 'checklist_saida',
};

/**
 * Verifica se um módulo está habilitado para o tenant (cliente) informado.
 * Módulos centrais (dashboard, usuarios, perfis, configuracoes, menu, agenda) ficam sempre liberados.
 */
export const isTenantModuleEnabled = (tenant, moduleKey) => {
    if (!moduleKey) return true;
    const canonical = MODULE_KEY_ALIASES[String(moduleKey).toLowerCase()];
    if (!canonical) return true;
    const modulos = tenant?.modulos_ativos;
    if (!modulos || typeof modulos !== 'object') return true;
    return modulos[canonical] !== false;
};

export const PLANOS_TENANT = [
    { value: 'BASICO', label: 'Básico' },
    { value: 'PRO', label: 'Profissional' },
    { value: 'COMPLETO', label: 'Completo (Todos os Módulos)' },
    { value: 'ESTADUAL', label: 'Estadual / Consórcio' },
];

export const UF_LIST = [
    'AC', 'AL', 'AP', 'AM', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MT', 'MS', 'MG',
    'PA', 'PB', 'PR', 'PE', 'PI', 'RJ', 'RN', 'RS', 'RO', 'RR', 'SC', 'SP', 'SE', 'TO',
];

export const DEFAULT_PLATFORM_SETTINGS = {
    platform_name: 'SIGERD — Sistema Integrado de Gestão de Riscos e Desastres',
    support_email: 'defesacivil@pmsmj.es.gov.br',
    support_phone: '',
    maintenance_mode: false,
    maintenance_message: 'Sistema em manutenção programada. Voltamos em breve.',
    global_banner_enabled: false,
    global_banner_text: '',
    allow_self_registration: false,
    default_timezone: 'America/Sao_Paulo',
    integrations: {
        cemaden: true,
        inmet: true,
        open_meteo: true,
        nortis_ia: true,
    },
};

export const slugifyTenant = (text = '') =>
    String(text)
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 60);

/**
 * Busca o GeoJSON oficial do limite municipal na API de Malhas do IBGE (v3).
 */
export const fetchIbgeMunicipioGeojson = async (codigoIbge) => {
    const clean = String(codigoIbge || '').replace(/\D/g, '').trim();
    if (clean.length < 6) {
        throw new Error('Informe um código IBGE válido (7 dígitos).');
    }
    const url = `https://servicodados.ibge.gov.br/api/v3/malhas/municipios/${clean}?formato=application/vnd.geo+json`;
    const res = await fetch(url);
    if (!res.ok) {
        throw new Error(`IBGE retornou status ${res.status} para o código ${clean}.`);
    }
    const geojson = await res.json();
    if (!geojson || (!geojson.features && !geojson.geometry && geojson.type !== 'FeatureCollection' && geojson.type !== 'Feature')) {
        throw new Error('GeoJSON inválido retornado pelo IBGE.');
    }
    return geojson;
};

/**
 * Calcula o centroide e a bounding box [minLat, maxLat, minLng, maxLng] de um GeoJSON.
 */
export const computeGeojsonBoundsAndCenter = (geojson) => {
    if (!geojson) return null;
    let obj = geojson;
    if (typeof obj === 'string') {
        try { obj = JSON.parse(obj); } catch { return null; }
    }
    let minLat = Infinity, maxLat = -Infinity, minLng = Infinity, maxLng = -Infinity;
    const visitCoords = (coords) => {
        if (!Array.isArray(coords)) return;
        if (typeof coords[0] === 'number' && typeof coords[1] === 'number') {
            const lng = coords[0];
            const lat = coords[1];
            if (Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180) {
                if (lat < minLat) minLat = lat;
                if (lat > maxLat) maxLat = lat;
                if (lng < minLng) minLng = lng;
                if (lng > maxLng) maxLng = lng;
            }
            return;
        }
        for (const item of coords) visitCoords(item);
    };
    const visitGeom = (g) => {
        if (!g) return;
        if (g.type === 'FeatureCollection' && Array.isArray(g.features)) {
            g.features.forEach(visitGeom);
        } else if (g.type === 'Feature') {
            visitGeom(g.geometry);
        } else if (g.type === 'GeometryCollection' && Array.isArray(g.geometries)) {
            g.geometries.forEach(visitGeom);
        } else if (g.coordinates) {
            visitCoords(g.coordinates);
        }
    };
    visitGeom(obj);
    if (!Number.isFinite(minLat) || !Number.isFinite(minLng)) return null;
    return {
        center: [Number(((minLat + maxLat) / 2).toFixed(6)), Number(((minLng + maxLng) / 2).toFixed(6))],
        bounds: { minLat, maxLat, minLng, maxLng },
    };
};

/**
 * Resolve o centro [lat, lng] confiável do município ativo:
 * se houver `limite_municipal_geojson` e a lat/lng cadastrada estiver ausente ou fora dos limites
 * (ex: erro de digitação caindo no mar), usa automaticamente o centroide oficial do GeoJSON.
 */
export const resolveTenantCenter = (tenant) => {
    const rawLat = Number(tenant?.latitude_padrao);
    const rawLng = Number(tenant?.longitude_padrao);
    const hasValidRaw = Number.isFinite(rawLat) && Number.isFinite(rawLng) && Math.abs(rawLat) > 0.01 && Math.abs(rawLng) > 0.01;

    const geoInfo = computeGeojsonBoundsAndCenter(tenant?.limite_municipal_geojson);
    if (geoInfo) {
        if (!hasValidRaw) return geoInfo.center;
        const { minLat, maxLat, minLng, maxLng } = geoInfo.bounds;
        const pad = 0.15;
        const inside =
            rawLat >= minLat - pad &&
            rawLat <= maxLat + pad &&
            rawLng >= minLng - pad &&
            rawLng <= maxLng + pad;
        return inside ? [rawLat, rawLng] : geoInfo.center;
    }

    return hasValidRaw ? [rawLat, rawLng] : [-20.0246, -40.7464];
};

const isTableMissingError = (error) => {
    if (!error) return false;
    const code = String(error.code || '');
    const msg = String(error.message || '').toLowerCase();
    return (
        code === '42P01' ||
        code === 'PGRST205' ||
        msg.includes('could not find the table') ||
        msg.includes('does not exist')
    );
};

// ======================== TENANTS (CLIENTES) ========================

export const listTenants = async () => {
    try {
        const { data, error } = await supabase
            .from('tenants')
            .select('*')
            .order('created_at', { ascending: true });

        if (error) {
            if (isTableMissingError(error)) {
                return { data: [DEFAULT_TENANT_FALLBACK], tableMissing: true };
            }
            throw error;
        }

        return { data: data || [], tableMissing: false };
    } catch (err) {
        console.error('[tenantService] Erro ao listar tenants:', err);
        return {
            data: [DEFAULT_TENANT_FALLBACK],
            tableMissing: isTableMissingError(err),
            error: err,
        };
    }
};

export const getTenantById = async (id) => {
    const targetId = id || DEFAULT_TENANT_ID;
    try {
        const { data, error } = await supabase
            .from('tenants')
            .select('*')
            .eq('id', targetId)
            .maybeSingle();

        if (error) {
            if (isTableMissingError(error)) return DEFAULT_TENANT_FALLBACK;
            throw error;
        }
        return data || DEFAULT_TENANT_FALLBACK;
    } catch (err) {
        console.warn('[tenantService] Fallback para tenant padrão:', err?.message);
        return DEFAULT_TENANT_FALLBACK;
    }
};

export const createTenant = async (payload) => {
    const nome = String(payload.nome || '').trim();
    if (!nome) throw new Error('Informe o nome oficial do município / cliente.');

    const slug = slugifyTenant(payload.slug || payload.nome_curto || nome);
    if (!slug) throw new Error('Slug inválido para o cliente.');

    const insertData = {
        nome,
        nome_curto: String(payload.nome_curto || nome).trim(),
        slug,
        uf: String(payload.uf || 'ES').toUpperCase().slice(0, 2),
        codigo_ibge: payload.codigo_ibge ? String(payload.codigo_ibge).trim() : null,
        cnpj: payload.cnpj ? String(payload.cnpj).trim() : null,
        orgao_nome: payload.orgao_nome ? String(payload.orgao_nome).trim() : 'Coordenadoria Municipal de Proteção e Defesa Civil',
        orgao_sigla: payload.orgao_sigla ? String(payload.orgao_sigla).trim().toUpperCase() : 'COMPDEC',
        logo_prefeitura_url: payload.logo_prefeitura_url || null,
        logo_defesa_civil_url: payload.logo_defesa_civil_url || null,
        cor_primaria: payload.cor_primaria || '#0B1F3A',
        cor_secundaria: payload.cor_secundaria || '#1A6FBF',
        dominio_customizado: payload.dominio_customizado ? String(payload.dominio_customizado).trim() : null,
        dominio_redap: payload.dominio_redap ? String(payload.dominio_redap).trim() : null,
        email_contato: payload.email_contato ? String(payload.email_contato).trim() : null,
        telefone_contato: payload.telefone_contato ? String(payload.telefone_contato).trim() : null,
        endereco_sede: payload.endereco_sede ? String(payload.endereco_sede).trim() : null,
        latitude_padrao: payload.latitude_padrao !== '' && payload.latitude_padrao != null ? Number(payload.latitude_padrao) : -20.0246,
        longitude_padrao: payload.longitude_padrao !== '' && payload.longitude_padrao != null ? Number(payload.longitude_padrao) : -40.7464,
        plano: payload.plano || 'COMPLETO',
        modulos_ativos: payload.modulos_ativos || DEFAULT_TENANT_FALLBACK.modulos_ativos,
        configuracoes: payload.configuracoes || {},
        limite_municipal_geojson: payload.limite_municipal_geojson || null,
        estacoes_ana: Array.isArray(payload.estacoes_ana) ? payload.estacoes_ana : [],
        ativo: payload.ativo !== false,
    };

    const { data, error } = await supabase
        .from('tenants')
        .insert(insertData)
        .select()
        .single();

    if (error) throw error;
    return data;
};

export const updateTenant = async (id, payload) => {
    const updateData = {
        ...payload,
        updated_at: new Date().toISOString(),
    };
    delete updateData.id;
    delete updateData.created_at;

    if (updateData.slug) {
        updateData.slug = slugifyTenant(updateData.slug);
    }
    if (updateData.uf) {
        updateData.uf = String(updateData.uf).toUpperCase().slice(0, 2);
    }

    const { data, error } = await supabase
        .from('tenants')
        .update(updateData)
        .eq('id', id)
        .select()
        .single();

    if (error) throw error;
    return data;
};

export const toggleTenantActive = async (id, ativo) => {
    if (id === DEFAULT_TENANT_ID && ativo === false) {
        throw new Error('O município principal (Santa Maria de Jetibá) não pode ser desativado.');
    }
    return updateTenant(id, { ativo: Boolean(ativo) });
};

// ======================== MÉTRICAS POR TENANT ========================

export const getTenantMetrics = async (tenantId) => {
    // 1. Tenta via RPC SECURITY DEFINER (funciona mesmo com RLS estrito nas tabelas operacionais)
    try {
        const { data, error } = await supabase.rpc('get_tenant_metrics_admin', {
            p_tenant_id: tenantId,
        });
        if (!error && data && typeof data === 'object') {
            return data;
        }
    } catch {
        // Fallback abaixo caso a RPC ainda não tenha sido aplicada
    }

    const safeCount = async (table) => {
        try {
            const { count, error } = await supabase
                .from(table)
                .select('*', { count: 'exact', head: true })
                .eq('tenant_id', tenantId);
            if (error) return null;
            return count ?? 0;
        } catch {
            return null;
        }
    };

    const [usuarios, vistorias, ocorrencias, interdicoes, noprer, redap, bairros, logradouros] = await Promise.all([
        safeCount('profiles'),
        safeCount('vistorias'),
        safeCount('ocorrencias_operacionais'),
        safeCount('interdicoes'),
        safeCount('noprer'),
        safeCount('redap_eventos'),
        safeCount('bairros'),
        safeCount('logradouros'),
    ]);

    return { usuarios, vistorias, ocorrencias, interdicoes, noprer, redap, bairros, logradouros };
};

// ======================== USUÁRIOS & VÍNCULOS TENANT ========================

export const listUsersWithTenants = async () => {
    try {
        const { data, error } = await supabase
            .from('profiles')
            .select('id, full_name, email, role, cargo, is_active, tenant_id, is_super_admin, created_at')
            .order('full_name', { ascending: true });

        if (error) throw error;
        return data || [];
    } catch (err) {
        console.error('[tenantService] Erro ao listar usuários:', err);
        // Fallback caso coluna tenant_id / is_super_admin ainda não exista no banco
        try {
            const { data } = await supabase
                .from('profiles')
                .select('id, full_name, email, role, cargo, is_active, created_at')
                .order('full_name', { ascending: true });
            return (data || []).map((u) => ({
                ...u,
                tenant_id: DEFAULT_TENANT_ID,
                is_super_admin: ['admin', 'administrador'].includes(String(u.role || '').toLowerCase()),
            }));
        } catch {
            return [];
        }
    }
};

export const updateUserTenant = async (userId, { tenant_id, is_super_admin }) => {
    const updates = {};
    if (tenant_id !== undefined) updates.tenant_id = tenant_id;
    if (is_super_admin !== undefined) updates.is_super_admin = Boolean(is_super_admin);

    const { data, error } = await supabase
        .from('profiles')
        .update(updates)
        .eq('id', userId)
        .select('id, full_name, email, role, cargo, is_active, tenant_id, is_super_admin')
        .single();

    if (error) throw error;
    return data;
};

// ======================== CONFIGURAÇÕES GERAIS DA PLATAFORMA ========================

export const getPlatformGeneralSettings = async () => {
    try {
        const { data, error } = await supabase
            .from('system_settings')
            .select('*')
            .eq('key', 'platform_general')
            .maybeSingle();

        if (error) {
            if (isTableMissingError(error) || error.code === 'PGRST116') {
                return { value: DEFAULT_PLATFORM_SETTINGS, tableMissing: isTableMissingError(error) };
            }
            throw error;
        }

        return {
            value: {
                ...DEFAULT_PLATFORM_SETTINGS,
                ...(data?.value || {}),
                integrations: {
                    ...DEFAULT_PLATFORM_SETTINGS.integrations,
                    ...(data?.value?.integrations || {}),
                },
            },
            updated_at: data?.updated_at,
            tableMissing: false,
        };
    } catch (err) {
        console.warn('[tenantService] Fallback system_settings:', err?.message);
        return { value: DEFAULT_PLATFORM_SETTINGS, tableMissing: isTableMissingError(err) };
    }
};

export const savePlatformGeneralSettings = async (settingsValue, userId = null) => {
    const { data, error } = await supabase
        .from('system_settings')
        .upsert(
            {
                key: 'platform_general',
                value: settingsValue,
                updated_by: userId || null,
                updated_at: new Date().toISOString(),
            },
            { onConflict: 'key' }
        )
        .select()
        .single();

    if (error) throw error;
    return data;
};

export const TENANT_LOGOS_BUCKET = 'tenant_logos';

export const uploadTenantLogo = async (tenantKey, slot, file) => {
    if (!file) throw new Error('Nenhum arquivo selecionado.');
    const allowedTypes = ['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml'];
    if (file.type && !allowedTypes.includes(file.type)) {
        throw new Error('Formato inválido. Use PNG, JPG, WebP ou SVG.');
    }
    if (file.size > 5 * 1024 * 1024) {
        throw new Error('A logo excede o tamanho máximo de 5 MB.');
    }

    const ext = (file.name.split('.').pop() || 'png').toLowerCase();
    const safeKey = String(tenantKey || 'novo').replace(/[^a-zA-Z0-9_-]/g, '_');
    const safeSlot = slot === 'defesa_civil' ? 'defesa_civil' : 'prefeitura';
    const path = `${safeKey}/${safeSlot}_${Date.now()}.${ext}`;

    const { error: uploadError } = await supabase.storage
        .from(TENANT_LOGOS_BUCKET)
        .upload(path, file, { upsert: true });

    if (uploadError) {
        console.error('[tenantService] Erro upload logo:', uploadError);
        throw new Error('Falha ao enviar logo para o bucket tenant_logos. Verifique se a migration foi aplicada.');
    }

    const { data } = supabase.storage.from(TENANT_LOGOS_BUCKET).getPublicUrl(path);
    return data?.publicUrl || '';
};
