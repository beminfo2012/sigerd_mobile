import { criarValoracaoComCalculo, criarEstimativaPreliminar } from './valoracoesService.js';

const OFFLINE_DRAFTS_KEY = 'refprecos_offline_drafts_v1';
const CATALOGO_CACHE_KEY = 'refprecos_catalogo_cache_v1';

export function gerarChaveIdempotencia() {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
        return `refp-${crypto.randomUUID()}`;
    }
    return `refp-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function listarRascunhosOffline() {
    try {
        const raw = localStorage.getItem(OFFLINE_DRAFTS_KEY);
        return raw ? JSON.parse(raw) : [];
    } catch {
        return [];
    }
}

export function salvarRascunhoOffline(draft) {
    const lista = listarRascunhosOffline();
    const chave = draft.chaveIdempotencia || gerarChaveIdempotencia();
    const novo = {
        ...draft,
        chaveIdempotencia: chave,
        salvoOfflineEm: new Date().toISOString(),
        sincronizado: false,
    };
    const filtrada = lista.filter((d) => d.chaveIdempotencia !== chave);
    filtrada.unshift(novo);
    localStorage.setItem(OFFLINE_DRAFTS_KEY, JSON.stringify(filtrada));
    return novo;
}

export function removerRascunhoOffline(chaveIdempotencia) {
    const lista = listarRascunhosOffline().filter((d) => d.chaveIdempotencia !== chaveIdempotencia);
    localStorage.setItem(OFFLINE_DRAFTS_KEY, JSON.stringify(lista));
}

export async function sincronizarRascunhosOffline() {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
        return { sincronizados: 0, pendentes: listarRascunhosOffline().length };
    }
    const lista = listarRascunhosOffline();
    let sincronizados = 0;

    for (const draft of lista) {
        try {
            if (draft.modo === 'preliminar') {
                await criarEstimativaPreliminar(draft);
            } else {
                await criarValoracaoComCalculo(draft);
            }
            removerRascunhoOffline(draft.chaveIdempotencia);
            sincronizados += 1;
        } catch (err) {
            console.warn('[refprecos/offlineSync] Falha ao sincronizar rascunho:', err.message);
        }
    }

    return {
        sincronizados,
        pendentes: listarRascunhosOffline().length,
    };
}

export function cacheCatalogoLocal(dados) {
    try {
        localStorage.setItem(
            CATALOGO_CACHE_KEY,
            JSON.stringify({ updatedAt: new Date().toISOString(), ...dados })
        );
    } catch {
        // ignore quota errors
    }
}

export function lerCatalogoLocal() {
    try {
        const raw = localStorage.getItem(CATALOGO_CACHE_KEY);
        return raw ? JSON.parse(raw) : null;
    } catch {
        return null;
    }
}
