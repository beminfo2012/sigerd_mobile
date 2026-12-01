import { supabase } from './supabase';

const BAIRROS_CACHE_KEY = 'sigerd_cache_bairros_v1';
const LOGRADOUROS_CACHE_KEY = 'sigerd_cache_logradouros_v1';

let memoryBairros = null;
let memoryLogradouros = null;

const notifyLocalidadesUpdated = () => {
    memoryBairros = null;
    memoryLogradouros = null;
    if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('localidades-updated'));
    }
};

const readLocalCache = (key) => {
    try {
        const raw = localStorage.getItem(key);
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed : null;
    } catch {
        return null;
    }
};

const writeLocalCache = (key, data) => {
    try {
        if (Array.isArray(data)) {
            localStorage.setItem(key, JSON.stringify(data));
        }
    } catch {
        // ignore quota errors
    }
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

export const getCachedBairrosSync = () => {
    if (memoryBairros) return memoryBairros;
    return readLocalCache(BAIRROS_CACHE_KEY) || [];
};

export const getCachedLogradourosSync = () => {
    if (memoryLogradouros) return memoryLogradouros;
    return readLocalCache(LOGRADOUROS_CACHE_KEY) || [];
};

// ======================== BAIRROS ========================

export const listBairros = async ({ forceRefresh = false } = {}) => {
    if (!forceRefresh && memoryBairros && memoryBairros.length > 0) {
        return { data: memoryBairros, source: 'database', tableMissing: false };
    }

    try {
        const { data, error } = await supabase
            .from('bairros')
            .select('*')
            .order('nome', { ascending: true })
            .limit(2000);

        if (error) {
            if (isTableMissingError(error)) {
                return {
                    data: readLocalCache(BAIRROS_CACHE_KEY) || [],
                    source: 'fallback',
                    tableMissing: true,
                };
            }
            throw error;
        }

        const normalized = (data || [])
            .map((row) => ({
                ...row,
                nome: String(row.nome || row.name || '').trim(),
            }))
            .filter((r) => r.nome);

        memoryBairros = normalized;
        writeLocalCache(BAIRROS_CACHE_KEY, normalized);

        return {
            data: normalized,
            source: 'database',
            tableMissing: false,
        };
    } catch (err) {
        console.error('[localidadesService] Erro ao listar bairros:', err);
        return {
            data: readLocalCache(BAIRROS_CACHE_KEY) || [],
            source: 'fallback',
            tableMissing: isTableMissingError(err),
            error: err,
        };
    }
};

export const listBairrosNames = async () => {
    const res = await listBairros();
    const set = new Set();
    (res.data || []).forEach((b) => {
        if (b?.nome) set.add(b.nome.trim());
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'pt-BR'));
};

export const createBairro = async (nome) => {
    const clean = String(nome || '').trim();
    if (!clean) throw new Error('Informe o nome do bairro.');

    const { data, error } = await supabase
        .from('bairros')
        .insert({ nome: clean, ativo: true })
        .select()
        .single();

    if (error) throw error;
    notifyLocalidadesUpdated();
    return data;
};

export const updateBairro = async (id, nome) => {
    const clean = String(nome || '').trim();
    if (!clean) throw new Error('Informe o nome do bairro.');

    const { data, error } = await supabase
        .from('bairros')
        .update({ nome: clean, updated_at: new Date().toISOString() })
        .eq('id', id)
        .select()
        .single();

    if (error) throw error;
    notifyLocalidadesUpdated();
    return data;
};

export const deleteBairro = async (id) => {
    const { error } = await supabase
        .from('bairros')
        .delete()
        .eq('id', id);

    if (error) throw error;
    notifyLocalidadesUpdated();
    return true;
};

// ======================== LOGRADOUROS (RUAS) ========================

export const listLogradouros = async ({ forceRefresh = false } = {}) => {
    if (!forceRefresh && memoryLogradouros && memoryLogradouros.length > 0) {
        return { data: memoryLogradouros, source: 'database', tableMissing: false };
    }

    try {
        const { data, error } = await supabase
            .from('logradouros')
            .select('*')
            .order('nome', { ascending: true })
            .limit(5000);

        if (error) {
            if (isTableMissingError(error)) {
                return {
                    data: readLocalCache(LOGRADOUROS_CACHE_KEY) || [],
                    source: 'fallback',
                    tableMissing: true,
                };
            }
            throw error;
        }

        const normalized = (data || [])
            .map((row) => ({
                ...row,
                nome: String(row.nome || '').trim(),
                bairro: String(row.bairro || '').trim(),
            }))
            .filter((r) => r.nome);

        memoryLogradouros = normalized;
        writeLocalCache(LOGRADOUROS_CACHE_KEY, normalized);

        return {
            data: normalized,
            source: 'database',
            tableMissing: false,
        };
    } catch (err) {
        console.error('[localidadesService] Erro ao listar logradouros:', err);
        return {
            data: readLocalCache(LOGRADOUROS_CACHE_KEY) || [],
            source: 'fallback',
            tableMissing: isTableMissingError(err),
            error: err,
        };
    }
};

export const createLogradouro = async ({ nome, bairro }) => {
    const cleanNome = String(nome || '').trim();
    const cleanBairro = String(bairro || '').trim();
    if (!cleanNome) throw new Error('Informe o nome da rua / logradouro.');
    if (!cleanBairro) throw new Error('Informe o bairro.');

    const { data, error } = await supabase
        .from('logradouros')
        .insert({ nome: cleanNome, bairro: cleanBairro, ativo: true })
        .select()
        .single();

    if (error) throw error;
    notifyLocalidadesUpdated();
    return data;
};

export const updateLogradouro = async (id, { nome, bairro }) => {
    const cleanNome = String(nome || '').trim();
    const cleanBairro = String(bairro || '').trim();
    if (!cleanNome) throw new Error('Informe o nome da rua / logradouro.');
    if (!cleanBairro) throw new Error('Informe o bairro.');

    const { data, error } = await supabase
        .from('logradouros')
        .update({
            nome: cleanNome,
            bairro: cleanBairro,
            updated_at: new Date().toISOString(),
        })
        .eq('id', id)
        .select()
        .single();

    if (error) throw error;
    notifyLocalidadesUpdated();
    return data;
};

export const deleteLogradouro = async (id) => {
    const { error } = await supabase
        .from('logradouros')
        .delete()
        .eq('id', id);

    if (error) throw error;
    notifyLocalidadesUpdated();
    return true;
};
