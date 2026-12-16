import { describe, it, expect } from 'vitest';
import {
    agruparOcorrenciasPorLocalidade,
    resolverProximaAcao,
    formatarPrazoBR,
} from '../ocorrenciaProximaAcao.js';

describe('Ocorrências — Fila de atendimento e Próxima ação', () => {
    it('Agrupa por localidade em ordem alfabética com "Localidade não informada" ao final e preserva ordem interna', () => {
        const entrada = [
            { id: '1', bairro: 'São Luís', status: 'Pendente' },
            { id: '2', bairro: '', status: 'Pendente' },
            { id: '3', bairro: 'Centro', status: 'Atendido' },
            { id: '4', bairro: 'São Luís', status: 'Finalizada' },
            { id: '5', bairro: null, status: 'Pendente' },
        ];

        const grupos = agruparOcorrenciasPorLocalidade(entrada);
        expect(grupos.map((g) => g.localidade)).toEqual([
            'Centro',
            'São Luís',
            'Localidade não informada',
        ]);
        expect(grupos[0].itens.map((i) => i.id)).toEqual(['3']);
        expect(grupos[1].itens.map((i) => i.id)).toEqual(['1', '4']);
        expect(grupos[2].itens.map((i) => i.id)).toEqual(['2', '5']);
    });

    it('Resolve Próxima ação explícita com providência, unidade e prazo formatado', () => {
        const res = resolverProximaAcao({
            proxima_acao_providencia: 'Verificar a obstrução do bueiro',
            proxima_acao_unidade: 'Secretaria de Obras',
            proxima_acao_prazo: '2026-12-18',
        });
        expect(res.providencia).toBe('Verificar a obstrução do bueiro');
        expect(res.unidade).toBe('Secretaria de Obras');
        expect(res.prazo).toBe('18/12/2026');
    });

    it('Omite prazo quando vazio e retorna unidade null quando não informada', () => {
        const res = resolverProximaAcao({
            proxima_acao_providencia: 'Realizar vistoria complementar',
            proxima_acao_unidade: '',
            proxima_acao_prazo: '',
        });
        expect(res.providencia).toBe('Realizar vistoria complementar');
        expect(res.unidade).toBeNull();
        expect(res.prazo).toBeNull();
    });

    it('Retorna providencia null para registro antigo sem providência ou despacho', () => {
        const res = resolverProximaAcao({ id: 'legado-1', medidas_adotadas: 'Isolamento da área' }, []);
        expect(res.providencia).toBeNull();
    });

    it('Usa despacho mais recente como fallback quando não há providência explícita', () => {
        const res = resolverProximaAcao(
            { id: 'oc-2' },
            [
                { id: 'd1', conteudo: 'Despacho antigo', destino: ['Saúde'], createdAt: '2026-12-01T10:00:00Z' },
                { id: 'd2', conteudo: 'Desobstruir via municipal', destino: ['Secretaria de Obras'], createdAt: '2026-12-10T10:00:00Z' },
            ]
        );
        expect(res.providencia).toBe('Desobstruir via municipal');
        expect(res.unidade).toBe('Secretaria de Obras');
        expect(res.origem).toBe('despacho');
    });

    it('Formata prazo ISO para DD/MM/AAAA', () => {
        expect(formatarPrazoBR('2026-12-18')).toBe('18/12/2026');
        expect(formatarPrazoBR('')).toBeNull();
    });
});
