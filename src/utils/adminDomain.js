/**
 * Utilitário de roteamento e detecção do subdomínio dedicado de Administração Multi-Tenant (admin.<dominio>).
 * Separa o painel de gestão de clientes/municípios e usuários globais do sistema operacional principal.
 */

export const isAdminSubdomain = () => {
    if (typeof window === 'undefined') return false;
    const host = (window.location.hostname || '').toLowerCase();
    return host.startsWith('admin.');
};

export const isAdminStandalonePath = (pathname = '') => {
    return isAdminSubdomain() || String(pathname || '').startsWith('/admin');
};

/**
 * Calcula a URL do portal dedicado Multi-Tenant Admin (admin.<dominio>).
 * - Pode ser sobrescrito via `VITE_ADMIN_URL`.
 * - Em domínio próprio (ex: sigerd.smj.es.gov.br ou www.sigerd.com.br), aponta para `https://admin.<dominio>/admin/clientes`.
 * - Em localhost / IP / *.vercel.app, mantém mesma origem em `/admin/clientes` (aberto em nova aba em modo standalone).
 */
export const getAdminPortalUrl = (subpath = '/admin/clientes') => {
    const normalizedPath = subpath.startsWith('/') ? subpath : `/${subpath}`;

    const envUrl = import.meta.env.VITE_ADMIN_URL;
    if (envUrl && typeof envUrl === 'string' && envUrl.trim()) {
        const base = envUrl.trim().replace(/\/+$/, '');
        return `${base}${normalizedPath}`;
    }

    if (typeof window === 'undefined') return normalizedPath;

    const { protocol, hostname, port } = window.location;
    const hostLower = (hostname || '').toLowerCase();

    if (hostLower.startsWith('admin.')) {
        return normalizedPath;
    }

    const isLocal =
        hostLower === 'localhost' ||
        hostLower === '127.0.0.1' ||
        /^\d{1,3}(\.\d{1,3}){3}$/.test(hostLower) ||
        hostLower.endsWith('.vercel.app');

    if (isLocal) {
        return normalizedPath;
    }

    let baseDomain = hostLower;
    if (baseDomain.startsWith('www.')) baseDomain = baseDomain.slice(4);
    if (baseDomain.startsWith('redap.')) baseDomain = baseDomain.slice(6);

    const portSuffix = port ? `:${port}` : '';
    return `${protocol}//admin.${baseDomain}${portSuffix}${normalizedPath}`;
};

/**
 * Abre o Portal Multi-Tenant Admin em uma nova aba/página (com subdomínio dedicado em produção).
 */
export const openAdminPortal = (subpath = '/admin/clientes') => {
    const target = getAdminPortalUrl(subpath);
    window.open(target, '_blank', 'noopener,noreferrer');
};
