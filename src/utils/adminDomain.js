/**
 * Utilitário de roteamento e detecção do subdomínio dedicado de Administração Multi-Tenant (admin.<dominio>).
 * Separa o painel de gestão de clientes/municípios e usuários globais do sistema operacional principal.
 */

const ADMIN_PROBE_KEY = 'sigerd_admin_subdomain_ok';

export const isAdminSubdomain = () => {
    if (typeof window === 'undefined') return false;
    const host = (window.location.hostname || '').toLowerCase();
    return host.startsWith('admin.');
};

export const isAdminStandalonePath = (pathname = '') => {
    return isAdminSubdomain() || String(pathname || '').startsWith('/admin');
};

const getCandidateAdminSubdomainUrl = () => {
    if (typeof window === 'undefined') return null;
    const { protocol, hostname, port } = window.location;
    const hostLower = (hostname || '').toLowerCase();
    if (
        hostLower.startsWith('admin.') ||
        hostLower === 'localhost' ||
        hostLower === '127.0.0.1' ||
        /^\d{1,3}(\.\d{1,3}){3}$/.test(hostLower) ||
        hostLower.endsWith('.vercel.app')
    ) {
        return null;
    }
    let baseDomain = hostLower;
    if (baseDomain.startsWith('www.')) baseDomain = baseDomain.slice(4);
    if (baseDomain.startsWith('redap.')) baseDomain = baseDomain.slice(6);
    const portSuffix = port ? `:${port}` : '';
    return `${protocol}//admin.${baseDomain}${portSuffix}`;
};

/**
 * Verifica em segundo plano se o subdomínio `admin.<dominio>` está configurado e respondendo.
 */
export const probeAdminSubdomain = async () => {
    try {
        const base = getCandidateAdminSubdomainUrl();
        if (!base) return false;
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 1800);
        const res = await fetch(`${base}/manifest.webmanifest`, {
            method: 'GET',
            signal: controller.signal,
        });
        clearTimeout(timer);
        const ok = res.ok;
        sessionStorage.setItem(ADMIN_PROBE_KEY, ok ? '1' : '0');
        return ok;
    } catch {
        try { sessionStorage.setItem(ADMIN_PROBE_KEY, '0'); } catch { /* ignore */ }
        return false;
    }
};

/**
 * Calcula a URL do portal dedicado Multi-Tenant Admin.
 * - Usa `VITE_ADMIN_URL` se definido, ou `admin.<dominio>` se o subdomínio estiver ativo no DNS/Vercel.
 * - Caso contrário, usa a rota standalone `/admin/clientes` na mesma origem (evitando erro de subdomínio inexistente).
 */
export const getAdminPortalUrl = (subpath = '/admin/clientes') => {
    const normalizedPath = subpath.startsWith('/') ? subpath : `/${subpath}`;

    const envUrl = import.meta.env.VITE_ADMIN_URL;
    if (envUrl && typeof envUrl === 'string' && envUrl.trim()) {
        const base = envUrl.trim().replace(/\/+$/, '');
        return `${base}${normalizedPath}`;
    }

    if (typeof window === 'undefined') return normalizedPath;

    const hostLower = (window.location.hostname || '').toLowerCase();
    if (hostLower.startsWith('admin.')) {
        return normalizedPath;
    }

    const candidateBase = getCandidateAdminSubdomainUrl();
    const subdomainConfirmed = (() => {
        try { return sessionStorage.getItem(ADMIN_PROBE_KEY) === '1'; } catch { return false; }
    })();

    if (candidateBase && subdomainConfirmed) {
        return `${candidateBase}${normalizedPath}`;
    }

    return normalizedPath;
};

/**
 * Abre o Portal Multi-Tenant Admin em uma nova aba/página (com subdomínio se ativo, ou rota standalone).
 */
export const openAdminPortal = (subpath = '/admin/clientes') => {
    const target = getAdminPortalUrl(subpath);
    window.open(target, '_blank', 'noopener,noreferrer');
};
