import { describe, it, expect } from 'vitest';
import {
    PERFIS_REFPRECOS,
    resolverPerfilRefprecos,
    podeExecutarAcaoRefprecos,
} from '../governancaService.js';

describe('Fase 4 — Governança e Mínimo Privilégio', () => {
    it('resolve perfis respeitando o mínimo privilégio', () => {
        expect(resolverPerfilRefprecos({ is_super_admin: true })).toBe(PERFIS_REFPRECOS.ADMIN_PLATAFORMA);
        expect(resolverPerfilRefprecos({ role: 'Coordenador' })).toBe(PERFIS_REFPRECOS.ADMIN_MUNICIPIO);
        expect(resolverPerfilRefprecos({ role: 'Engenheiro Civil' })).toBe(PERFIS_REFPRECOS.VALIDACAO_TECNICA);
        expect(resolverPerfilRefprecos({ role: 'Agente de Defesa Civil' })).toBe(PERFIS_REFPRECOS.LANCAMENTO);
        expect(resolverPerfilRefprecos({ role: 'Visitante' })).toBe(PERFIS_REFPRECOS.CONSULTA);
    });

    it('bloqueia ações administrativas e de validação para perfis inferiores', () => {
        expect(podeExecutarAcaoRefprecos('consulta', 'ver_catalogo')).toBe(true);
        expect(podeExecutarAcaoRefprecos('consulta', 'criar_valoracao')).toBe(false);
        expect(podeExecutarAcaoRefprecos('lancamento', 'copiar_adaptar')).toBe(true);
        expect(podeExecutarAcaoRefprecos('lancamento', 'validar_valoracao')).toBe(false);
        expect(podeExecutarAcaoRefprecos('validacao_tecnica', 'validar_valoracao')).toBe(true);
        expect(podeExecutarAcaoRefprecos('admin_municipio', 'aprovar_promocao')).toBe(false);
        expect(podeExecutarAcaoRefprecos('admin_plataforma', 'aprovar_promocao')).toBe(true);
    });
});
