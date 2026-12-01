import { supabase } from './supabase';
import { DEFAULT_TENANT_ID, getActiveTenantSync } from './tenantService';

export const ORTOFOTOS_API_URL = 'https://orto-smj.vercel.app/api/layers';
export const ORTOFOTOS_API_KEY = '7f32cd5f-98a7-ae07-a93a-20752a63e762';

const BUCKET = 'orthofotos';
const TABLE = 'sigerd_orthofotos';

const getTenantScopedKeys = () => {
    const tenant = getActiveTenantSync();
    const tid = tenant?.id || DEFAULT_TENANT_ID;
    return {
        tenant,
        tenantId: tid,
        isSmj: tid === DEFAULT_TENANT_ID,
        prefsKey: `sigerd_orthofotos_preferences_${tid}`,
        cacheKey: `sigerd_orthofotos_api_cache_${tid}`,
        customKey: `sigerd_orthofotos_custom_${tid}`,
        storagePrefix: tid === DEFAULT_TENANT_ID ? 'global/' : `tenants/${tid}/`,
    };
};

/**
 * Lê as preferências do usuário salvas localmente (ativo e opacidade de cada camada) para o cliente ativo
 */
export const getOrthofotoPreferences = () => {
    const { prefsKey } = getTenantScopedKeys();
    try {
        const raw = localStorage.getItem(prefsKey);
        return raw ? JSON.parse(raw) : {};
    } catch {
        return {};
    }
};

/**
 * Salva as preferências de uma camada (ativo e/ou opacidade) para o cliente ativo
 */
export const saveOrthofotoPreference = (id, updates) => {
    const { prefsKey } = getTenantScopedKeys();
    try {
        const current = getOrthofotoPreferences();
        current[id] = { ...current[id], ...updates };
        localStorage.setItem(prefsKey, JSON.stringify(current));
        window.dispatchEvent(new CustomEvent('orthofotos-updated'));
        return current[id];
    } catch (e) {
        console.error('[orthofotoService] Erro ao salvar preferências:', e);
    }
};

/**
 * Busca o catálogo da API de ortofotos do cliente ativo.
 * A API de SMJ (orto-smj.vercel.app) só é consultada para Santa Maria de Jetibá
 * ou se outro cliente possuir `configuracoes.orthofotos_api_url` configurado.
 */
export const fetchOrtofotosFromApi = async () => {
    const { tenant, isSmj, cacheKey } = getTenantScopedKeys();
    const customApiUrl = tenant?.configuracoes?.orthofotos_api_url || '';
    const customApiKey = tenant?.configuracoes?.orthofotos_api_key || '';

    const targetUrl = isSmj ? ORTOFOTOS_API_URL : customApiUrl;
    const targetKey = isSmj ? ORTOFOTOS_API_KEY : customApiKey;

    if (!targetUrl) {
        return [];
    }

    try {
        const headers = targetKey ? { 'x-api-key': targetKey } : {};
        const res = await fetch(targetUrl, { headers });

        if (!res.ok) {
            throw new Error(`API de Ortofotos retornou status ${res.status}`);
        }

        const json = await res.json();
        if (json && Array.isArray(json.data)) {
            localStorage.setItem(cacheKey, JSON.stringify(json.data));
            return json.data;
        }
        return [];
    } catch (err) {
        console.warn('[orthofotoService] Falha ao consultar API remota de ortofotos, tentando cache local:', err);
        try {
            const cached = localStorage.getItem(cacheKey);
            if (cached) return JSON.parse(cached);
        } catch {}
        return [];
    }
};

/**
 * Lista todas as orthofotos do cliente ativo (API do cliente + camadas no Supabase + custom locais)
 * @returns {Promise<Array>}
 */
export const listOrthofotos = async () => {
    const { tenantId, cacheKey, customKey } = getTenantScopedKeys();
    const prefs = getOrthofotoPreferences();
    let apiLayers = [];

    try {
        apiLayers = await fetchOrtofotosFromApi();
    } catch (e) {
        console.warn('[orthofotoService] Erro ao listar da API:', e);
    }

    if (apiLayers.length === 0) {
        try {
            const cached = localStorage.getItem(cacheKey);
            if (cached) apiLayers = JSON.parse(cached);
        } catch {}
    }

    const formattedApiLayers = apiLayers.map(layer => {
        const pref = prefs[layer.id] || {};
        return {
            id: layer.id,
            nome: layer.nome,
            descricao: layer.descricao || (layer.ano_captura ? `Captura aérea: ${layer.ano_captura}` : ''),
            url: layer.tms_url,
            tipo: 'TILES',
            ano_captura: layer.ano_captura,
            gsd_cm: layer.gsd_cm,
            bounds: layer.bbox || null,
            ativo: pref.ativo !== undefined ? pref.ativo : true,
            opacidade: pref.opacidade !== undefined ? pref.opacidade : 0.75,
            isApiLayer: true,
            created_at: layer.criado_em
        };
    });

    // Camadas customizadas locais do cliente
    let customLayers = [];
    try {
        const rawCustom = localStorage.getItem(customKey);
        if (rawCustom) customLayers = JSON.parse(rawCustom);
    } catch {}

    // Camadas salvas no Supabase filtradas pelo tenant_id do cliente ativo
    let supabaseLayers = [];
    try {
        const { data, error } = await supabase
            .from(TABLE)
            .select('*')
            .eq('tenant_id', tenantId)
            .order('created_at', { ascending: false });
        if (!error && data) {
            supabaseLayers = data.map(o => ({
                ...o,
                bounds: o.bounds ? (typeof o.bounds === 'string' ? JSON.parse(o.bounds) : o.bounds) : null
            }));
        }
    } catch {}

    return [...formattedApiLayers, ...supabaseLayers, ...customLayers];
};

/**
 * Atualiza os metadados ou preferências de uma orthofoto.
 */
export const updateOrthofoto = async (id, updates) => {
    const { customKey } = getTenantScopedKeys();

    // 1. Preferências locais (para camadas da API)
    saveOrthofotoPreference(id, updates);

    // 2. Atualiza camadas customizadas locais se pertencer a elas
    try {
        const rawCustom = localStorage.getItem(customKey);
        if (rawCustom) {
            const list = JSON.parse(rawCustom);
            const idx = list.findIndex(l => l.id === id);
            if (idx >= 0) {
                list[idx] = { ...list[idx], ...updates };
                localStorage.setItem(customKey, JSON.stringify(list));
                window.dispatchEvent(new CustomEvent('orthofotos-updated'));
                return list[idx];
            }
        }
    } catch {}

    // 3. Atualiza no Supabase se existir
    try {
        const payload = { ...updates };
        if (payload.bounds && typeof payload.bounds !== 'string') {
            payload.bounds = JSON.stringify(payload.bounds);
        }
        const { data } = await supabase
            .from(TABLE)
            .update(payload)
            .eq('id', id)
            .select()
            .single();
        if (data) {
            return { ...data, bounds: data.bounds ? (typeof data.bounds === 'string' ? JSON.parse(data.bounds) : data.bounds) : null };
        }
    } catch {}

    return { id, ...updates };
};

/**
 * Remove uma orthofoto customizada ou desativa camada da API
 */
export const deleteOrthofoto = async (orthofoto) => {
    const { customKey } = getTenantScopedKeys();

    if (orthofoto.isApiLayer) {
        saveOrthofotoPreference(orthofoto.id, { ativo: false });
        return true;
    }

    try {
        const rawCustom = localStorage.getItem(customKey);
        if (rawCustom) {
            const list = JSON.parse(rawCustom).filter(l => l.id !== orthofoto.id);
            localStorage.setItem(customKey, JSON.stringify(list));
            window.dispatchEvent(new CustomEvent('orthofotos-updated'));
        }
    } catch {}

    try {
        if (orthofoto.storage_path) {
            await supabase.storage.from(BUCKET).remove([orthofoto.storage_path]);
        }
        await supabase.from(TABLE).delete().eq('id', orthofoto.id);
    } catch {}

    return true;
};

/**
 * Registra uma camada de tiles (XYZ) externa personalizada vinculada ao cliente ativo.
 */
export const registerTilesLayer = async (metadata = {}) => {
    const { tenantId, customKey } = getTenantScopedKeys();

    const dbPayload = {
        nome: metadata.nome,
        descricao: metadata.descricao || '',
        url: metadata.url,
        tipo: 'TILES',
        bounds: metadata.bounds ? JSON.stringify(metadata.bounds) : null,
        opacidade: metadata.opacidade ?? 0.75,
        ativo: true,
        tenant_id: tenantId,
    };

    try {
        const { data, error } = await supabase
            .from(TABLE)
            .insert(dbPayload)
            .select()
            .single();

        if (!error && data) {
            window.dispatchEvent(new CustomEvent('orthofotos-updated'));
            return {
                ...data,
                bounds: data.bounds ? (typeof data.bounds === 'string' ? JSON.parse(data.bounds) : data.bounds) : null,
            };
        }
    } catch {}

    const newLayer = {
        id: 'custom_' + Date.now(),
        nome: metadata.nome,
        descricao: metadata.descricao || '',
        url: metadata.url,
        tipo: 'TILES',
        bounds: metadata.bounds || null,
        opacidade: metadata.opacidade ?? 0.75,
        ativo: true,
        tenant_id: tenantId,
        created_at: new Date().toISOString()
    };

    try {
        const rawCustom = localStorage.getItem(customKey);
        const list = rawCustom ? JSON.parse(rawCustom) : [];
        list.push(newLayer);
        localStorage.setItem(customKey, JSON.stringify(list));
        window.dispatchEvent(new CustomEvent('orthofotos-updated'));
    } catch (e) {
        console.error('Erro ao salvar camada personalizada:', e);
    }

    return newLayer;
};

/**
 * Upload de arquivo no Supabase (mantido para retrocompatibilidade)
 */
export const uploadOrthofoto = async (file, metadata = {}) => {
    return registerTilesLayer({
        nome: metadata.nome || file.name,
        descricao: metadata.descricao || '',
        url: '',
        bounds: metadata.bounds,
        opacidade: metadata.opacidade
    });
};

export const uploadFileToStorage = async (file) => {
    const { storagePrefix } = getTenantScopedKeys();
    const fileName = `${storagePrefix}${Date.now()}_${file.name.replace(/\s+/g, '_')}`;
    try {
        const { error } = await supabase.storage.from(BUCKET).upload(fileName, file, { cacheControl: '3600', upsert: false });
        if (error) throw error;
        const { data } = supabase.storage.from(BUCKET).getPublicUrl(fileName);
        return { publicUrl: data.publicUrl, storagePath: fileName };
    } catch {
        return { publicUrl: '', storagePath: fileName };
    }
};

export const deleteFileFromStorage = async (storagePath) => {
    if (!storagePath) return;
    try {
        await supabase.storage.from(BUCKET).remove([storagePath]);
    } catch {}
};
