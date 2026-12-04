import { describe, it, expect } from 'vitest';
import { totalizarPorNatureza } from '../valoracoesService.js';
import { gerarMemoriaCalculoPDF } from '../memoriaPdfGenerator.js';

describe('Fase 3 — Totalização por Natureza e Maturidade', () => {
    it('exibe totais separados por natureza (DANO, PREJ, RESP, DESP), sem total geral e sem somar RESP com DESP', () => {
        const valoracoes = [
            { natureza: 'DANO', maturidade: 'validado', status_ciclo: 'validada', valor_total: '5000.00' },
            { natureza: 'RESP', maturidade: 'validado', status_ciclo: 'validada', valor_total: '12160.00' },
            { natureza: 'DESP', maturidade: 'validado', status_ciclo: 'validada', valor_total: '800.00' },
            { natureza: 'PREJ', maturidade: 'preliminar', status_ciclo: 'rascunho', valor_total: '3000.00' },
            { natureza: 'RESP', maturidade: 'estimado', status_ciclo: 'rascunho', valor_total: '1500.00' },
            { natureza: 'DANO', maturidade: 'validado', status_ciclo: 'revogada', valor_total: '9999.00' },
        ];

        const totais = totalizarPorNatureza(valoracoes);

        expect(totais.DANO.validado).toBe('5000.00');
        expect(totais.RESP.validado).toBe('12160.00');
        expect(totais.RESP.nao_validado).toBe('1500.00');
        expect(totais.DESP.validado).toBe('800.00');
        expect(totais.PREJ.validado).toBe('0.00');
        expect(totais.PREJ.nao_validado).toBe('3000.00');
        expect(totais).not.toHaveProperty('total_geral');
    });
});

describe('Fase 3 — Geração de Memória de Cálculo em PDF', () => {
    it('gera documento jsPDF válido para valoração estimada/validada e preliminar', () => {
        const doc = gerarMemoriaCalculoPDF({
            valoracao: {
                natureza: 'RESP',
                maturidade: 'validado',
                composicao_codigo: 'DES-001',
                composicao_versao: 2,
                evento_nome: 'Chuvas de Dezembro',
                origem_sistema: 'REDAP',
                origem_tipo: 'relatorio',
                origem_id: '0000/2026',
                documento_comprobatorio: 'OS-0000/2026',
                criado_por_nome: 'Agente Teste',
                validado_por_nome: 'Engenheiro Teste',
                validado_em: '2026-12-04T10:00:00Z',
                valor_total: '12160.00',
            },
            memoria: {
                linhas: [
                    {
                        item: 'Escavadeira hidráulica',
                        fonte: 'SICRO',
                        competencia: '07/2026',
                        quantidade: '16.00',
                        unidade: 'h',
                        preco_unitario: '410.00',
                        bdi_aplicado: '0.00',
                        subtotal: '6560.00',
                    },
                ],
                parametros_aplicados: { empolamento: '1.25', bdi_percentual: '0.00' },
                total: '12160.00',
            },
            municipioNome: 'Santa Maria de Jetibá',
            download: false,
        });

        expect(doc).toBeDefined();
        expect(typeof doc.output).toBe('function');
    });
});
