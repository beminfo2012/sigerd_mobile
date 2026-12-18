import { APP_VERSION } from '../version.js';

/**
 * Compara duas versões semânticas (ex: '3.0.28' vs '3.0.29').
 * Retorna 1 se a > b, -1 se a < b, 0 se iguais.
 */
export function compareSemver(a, b) {
    const parse = (v) =>
        String(v || '0.0.0')
            .replace(/^v/i, '')
            .split('.')
            .map((n) => parseInt(n, 10) || 0);

    const pa = parse(a);
    const pb = parse(b);
    const len = Math.max(pa.length, pb.length);

    for (let i = 0; i < len; i++) {
        const na = pa[i] || 0;
        const nb = pb[i] || 0;
        if (na > nb) return 1;
        if (na < nb) return -1;
    }
    return 0;
}

/**
 * Consulta /version.json direto da rede (no-store) para detectar se há versão mais nova publicada.
 * Nunca dispara erro visível se o dispositivo estiver offline.
 */
export async function checkRemoteVersion({
    currentVersion = APP_VERSION,
    fetchFn = typeof fetch !== 'undefined' ? fetch : null,
} = {}) {
    if (!fetchFn) {
        return { hasUpdate: false, currentVersion, remoteVersion: null, offline: true };
    }

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        return { hasUpdate: false, currentVersion, remoteVersion: null, offline: true };
    }

    try {
        const res = await fetchFn(`/version.json?t=${Date.now()}`, {
            cache: 'no-store',
            headers: {
                'Cache-Control': 'no-cache, no-store, must-revalidate',
                Pragma: 'no-cache',
            },
        });

        if (!res.ok) {
            return { hasUpdate: false, currentVersion, remoteVersion: null };
        }

        const contentType = res.headers?.get?.('content-type') || '';
        if (contentType && !contentType.includes('application/json')) {
            return { hasUpdate: false, currentVersion, remoteVersion: null };
        }

        const data = await res.json();
        const remoteVersion = data?.version ? String(data.version).trim() : null;

        if (!remoteVersion) {
            return { hasUpdate: false, currentVersion, remoteVersion: null };
        }

        const hasUpdate = compareSemver(remoteVersion, currentVersion) > 0;
        return {
            hasUpdate,
            currentVersion,
            remoteVersion,
            builtAt: data?.builtAt || null,
        };
    } catch {
        return { hasUpdate: false, currentVersion, remoteVersion: null, offline: true };
    }
}

/**
 * Força atualização imediata do aplicativo (Web e Mobile PWA):
 * 1. Aciona skipWaiting no Service Worker se disponível.
 * 2. Limpa todos os caches locais do Cache Storage.
 * 3. Recarrega a página buscando os novos bundles.
 */
export async function forceHardUpdate(updateServiceWorker) {
    try {
        if (typeof updateServiceWorker === 'function') {
            await Promise.race([
                updateServiceWorker(true),
                new Promise((resolve) => setTimeout(resolve, 1500)),
            ]);
        }
    } catch {
        // segue para limpeza de cache e reload
    }

    try {
        if (typeof caches !== 'undefined') {
            const keys = await caches.keys();
            await Promise.all(keys.map((k) => caches.delete(k)));
        }
    } catch {
        // ignore
    }

    try {
        if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
            const regs = await navigator.serviceWorker.getRegistrations();
            await Promise.all(regs.map((r) => r.update().catch(() => null)));
        }
    } catch {
        // ignore
    }

    if (typeof window !== 'undefined' && window.location) {
        window.location.reload();
    }
}
