import { getActiveTenantSync } from '../services/tenantService';

export const LOGO_DEFESA_CIVIL = '/logo_defesa_civil.png';
export const LOGO_SIGERD = '/logo_prefeitura.png';

/**
 * Resolve as logos configuradas para o cliente (tenant) ativo.
 * 1ª logo (esquerda): Defesa Civil (`logo_defesa_civil_url`)
 * 2ª logo (direita): Município (`logo_prefeitura_url`)
 * Quando não houver logo cadastrada, retorna null para que o relatório exiba apenas o texto padrão.
 */
export const resolveTenantLogos = (tenant = null) => {
    const active = tenant || getActiveTenantSync();
    const logoDefesaCivilUrl = active?.logo_defesa_civil_url ? String(active.logo_defesa_civil_url).trim() : null;
    const logoMunicipioUrl = active?.logo_prefeitura_url ? String(active.logo_prefeitura_url).trim() : null;
    return {
        logoDefesaCivilUrl: logoDefesaCivilUrl || null,
        logoMunicipioUrl: logoMunicipioUrl || null,
    };
};

export const buildHtmlLogoTag = (url, slot = 'defesa', style = 'height: 85px; object-fit: contain;') => {
    if (url) {
        return `<img src="${url}" style="${style}" />`;
    }
    const label = slot === 'municipio' ? '(Logo Município)' : '(Logo Defesa)';
    return `<span style="display:inline-flex;align-items:center;justify-content:center;padding:6px 10px;font-size:11px;font-weight:700;color:#64748b;border:1px dashed #cbd5e1;border-radius:6px;">${label}</span>`;
};
