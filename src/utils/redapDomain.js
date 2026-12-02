/**
 * Utilitário de roteamento e detecção do subdomínio dedicado do REDAP (redap.<dominio>).
 * Mantém compatibilidade com desenvolvimento local (localhost / 127.0.0.1) e Vercel preview.
 */

const REDAP_PROBE_KEY = 'sigerd_redap_subdomain_ok';

export const isRedapSubdomain = () => {
    if (typeof window === 'undefined') return false;
    const host = (window.location.hostname || '').toLowerCase();
    return host.startsWith('redap.');
};

export const isRedapStandalonePath = (pathname = '') => {
    return isRedapSubdomain() || String(pathname || '').startsWith('/redap');
};

const getCandidateRedapSubdomainUrl = () => {
    if (typeof window === 'undefined') return null;
    const { protocol, hostname, port } = window.location;
    const hostLower = (hostname || '').toLowerCase();
    if (
        hostLower.startsWith('redap.') ||
        hostLower === 'localhost' ||
        hostLower === '127.0.0.1' ||
        /^\d{1,3}(\.\d{1,3}){3}$/.test(hostLower) ||
        hostLower.endsWith('.vercel.app')
    ) {
        return null;
    }
    let baseDomain = hostLower;
    if (baseDomain.startsWith('www.')) baseDomain = baseDomain.slice(4);
    if (baseDomain.startsWith('admin.')) baseDomain = baseDomain.slice(6);
    const portSuffix = port ? `:${port}` : '';
    return `${protocol}//redap.${baseDomain}${portSuffix}`;
};

/**
 * Verifica em segundo plano se o subdomínio `redap.<dominio>` está configurado e respondendo.
 */
export const probeRedapSubdomain = async () => {
    try {
        const base = getCandidateRedapSubdomainUrl();
        if (!base) return false;
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 1800);
        const res = await fetch(`${base}/manifest.webmanifest`, {
            method: 'GET',
            signal: controller.signal,
        });
        clearTimeout(timer);
        const ok = res.ok;
        sessionStorage.setItem(REDAP_PROBE_KEY, ok ? '1' : '0');
        return ok;
    } catch {
        try { sessionStorage.setItem(REDAP_PROBE_KEY, '0'); } catch { /* ignore */ }
        return false;
    }
};

/**
 * Calcula a URL do portal dedicado REDAP.
 * - Usa `VITE_REDAP_URL` se definido, ou `redap.<dominio>` se o subdomínio estiver ativo no DNS/Vercel.
 * - Caso contrário, navega diretamente para `/redap` na mesma origem (evitando erro de subdomínio inexistente).
 */
export const getRedapPortalUrl = (subpath = '/redap') => {
    const normalizedPath = subpath.startsWith('/') ? subpath : `/${subpath}`;

    const envUrl = import.meta.env.VITE_REDAP_URL;
    if (envUrl && typeof envUrl === 'string' && envUrl.trim()) {
        const base = envUrl.trim().replace(/\/+$/, '');
        return `${base}${normalizedPath}`;
    }

    if (typeof window === 'undefined') return normalizedPath;

    const hostLower = (window.location.hostname || '').toLowerCase();

    // Já está no subdomínio redap.*
    if (hostLower.startsWith('redap.')) {
        return normalizedPath;
    }

    const candidateBase = getCandidateRedapSubdomainUrl();
    const subdomainConfirmed = (() => {
        try { return sessionStorage.getItem(REDAP_PROBE_KEY) === '1'; } catch { return false; }
    })();

    if (candidateBase && subdomainConfirmed) {
        return `${candidateBase}${normalizedPath}`;
    }

    return normalizedPath;
};

/**
 * Calcula a URL do SIGERD principal a partir do subdomínio `redap.<dominio>`.
 */
export const getMainSigerdUrl = (subpath = '/') => {
    const normalizedPath = subpath.startsWith('/') ? subpath : `/${subpath}`;

    const envMain = import.meta.env.VITE_MAIN_SIGERD_URL;
    if (envMain && typeof envMain === 'string' && envMain.trim()) {
        const base = envMain.trim().replace(/\/+$/, '');
        return `${base}${normalizedPath}`;
    }

    if (typeof window === 'undefined') return normalizedPath;

    const { protocol, hostname, port } = window.location;
    const hostLower = (hostname || '').toLowerCase();

    if (hostLower.startsWith('redap.')) {
        const mainHost = hostLower.slice('redap.'.length);
        const portSuffix = port ? `:${port}` : '';
        return `${protocol}//${mainHost}${portSuffix}${normalizedPath}`;
    }

    return normalizedPath;
};

/**
 * Redireciona para o portal REDAP (externo se em domínio próprio, interno se local/já em redap.*).
 */
export const openRedapPortal = (navigate, subpath = '/redap') => {
    const target = getRedapPortalUrl(subpath);
    if (target.startsWith('http://') || target.startsWith('https://')) {
        window.location.href = target;
    } else if (typeof navigate === 'function') {
        navigate(target);
    } else {
        window.location.href = target;
    }
};
