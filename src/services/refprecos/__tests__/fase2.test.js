import { describe, it, expect } from 'vitest';
import { calcularValoracao } from '../motorCalculo.js';

describe('Fase 2 — Motor de Cálculo Determinístico', () => {
    it('calcula o exemplo oficial DES-001 (120 m³ corte, empolamento 1.25 -> R$ 12.160,00)', () => {
        const composicao = {
            codigo: 'DES-001',
            versao: 2,
            grupo: 'DES',
            descricao: 'Remoção de barreira em estrada',
            unidade_medicao: 'm³',
            tipo_calculo: 'volume_empolado',
            calculavel: true,
        };

        const itens = [
            {
                id: 'it-esc',
                descricao_item: 'Escavadeira hidráulica',
                unidade: 'h',
                coeficiente: 1,
                variavel_quantidade: 'horas_escavadeira',
                inclui_operador: true,
                inclui_combustivel: true,
                inclui_manutencao: true,
            },
            {
                id: 'it-cam',
                descricao_item: 'Caminhão caçamba',
                unidade: 'h',
                coeficiente: 1,
                variavel_quantidade: 'horas_caminhao',
                inclui_motorista: true,
                inclui_combustivel: true,
            },
            {
                id: 'it-dest',
                descricao_item: 'Destinação de resíduos',
                unidade: 'm³',
                coeficiente: 1,
                variavel_quantidade: 'volume_empolado',
            },
        ];

        const precosPorItem = {
            'it-esc': { valor: '410.00', fonte: 'SICRO', competencia: '07/2026', unidade: 'h' },
            'it-cam': { valor: '190.00', fonte: 'SICRO', competencia: '07/2026', unidade: 'h' },
            'it-dest': { valor: '12.00', fonte: 'Municipal - Ata 00/2026', competencia: '05/2026', unidade: 'm³' },
        };

        const memoria = calcularValoracao({
            composicao,
            itens,
            quantitativos: {
                volume_corte: 120,
                fator_empolamento: 1.25,
                horas_escavadeira: 16,
                horas_caminhao: 20,
            },
            precosPorItem,
            natureza: 'RESP',
            dataCalculo: '2026-12-04',
        });

        expect(memoria.variaveis.volume_empolado).toBe('150.0000');
        expect(memoria.linhas[0].subtotal).toBe('6560.00');
        expect(memoria.linhas[1].subtotal).toBe('3800.00');
        expect(memoria.linhas[2].subtotal).toBe('1800.00');
        expect(memoria.total).toBe('12160.00');
        // Deve alertar defasagem de competência sem aplicar reajuste automático
        expect(memoria.alertas.some((a) => a.tipo === 'DEFASAGEM_COMPETENCIA')).toBe(true);
        expect(memoria.parametros_aplicados.reajuste).toBeNull();
    });

    it('calcula MAQ-002 separando horas produtivas (CHP) e improdutivas (CHI)', () => {
        const composicao = {
            codigo: 'MAQ-002',
            versao: 1,
            grupo: 'MAQ',
            descricao: 'Escavadeira hidráulica (custo horário)',
            unidade_medicao: 'hora-máquina',
            tipo_calculo: 'hora_maquina',
            calculavel: true,
        };
        const itens = [
            { id: 'it-maq', descricao_item: 'Escavadeira hidráulica', unidade: 'h', inclui_operador: true },
        ];
        const precosPorItem = {
            'it-maq': {
                valor: '400.00',
                custo_horario_produtivo: '400.00',
                custo_horario_improdutivo: '150.00',
                fonte: 'SICRO',
                competencia: '11/2026',
                unidade: 'h',
            },
        };

        const memoria = calcularValoracao({
            composicao,
            itens,
            quantitativos: { horas_produtivas: 12, horas_improdutivas: 4 },
            precosPorItem,
            natureza: 'RESP',
            dataCalculo: '2026-12-04',
        });

        expect(memoria.linhas).toHaveLength(2);
        expect(memoria.linhas[0].subtotal).toBe('4800.00');
        expect(memoria.linhas[1].subtotal).toBe('600.00');
        expect(memoria.total).toBe('5400.00');
    });

    it('aplica BDI somente em DESP e bloqueia dupla incidência quando preço já inclui BDI', () => {
        const composicao = { codigo: 'LIM-001', versao: 1, grupo: 'LIM', descricao: 'Limpeza', unidade_medicao: 'm²', calculavel: true };
        const itens = [
            { id: 'it-1', descricao_item: 'Serviço A', unidade: 'm²', variavel_quantidade: 'area' },
            { id: 'it-2', descricao_item: 'Serviço B (já com BDI)', unidade: 'm²', variavel_quantidade: 'area' },
        ];
        const precosPorItem = {
            'it-1': { valor: '100.00', fonte: 'SINAPI', competencia: '12/2026', unidade: 'm²', inclui_bdi: false },
            'it-2': { valor: '100.00', fonte: 'Contrato', competencia: '12/2026', unidade: 'm²', inclui_bdi: true },
        };

        const memoriaDesp = calcularValoracao({
            composicao,
            itens,
            quantitativos: { area: 10 },
            precosPorItem,
            parametros: { encargosBdi: { regime_encargos: 'nao_desonerado', bdi_percentual: 20 } },
            natureza: 'DESP',
            dataCalculo: '2026-12-04',
        });

        expect(memoriaDesp.linhas[0].subtotal).toBe('1200.00'); // +20% BDI
        expect(memoriaDesp.linhas[1].subtotal).toBe('1000.00'); // sem dupla incidência
        expect(memoriaDesp.total).toBe('2200.00');
        expect(memoriaDesp.alertas.some((a) => a.tipo === 'BDI_NAO_REINCIDENTE')).toBe(true);

        const memoriaResp = calcularValoracao({
            composicao,
            itens,
            quantitativos: { area: 10 },
            precosPorItem,
            parametros: { encargosBdi: { regime_encargos: 'nao_desonerado', bdi_percentual: 20 } },
            natureza: 'RESP',
            dataCalculo: '2026-12-04',
        });
        expect(memoriaResp.total).toBe('2000.00');
        expect(memoriaResp.alertas.some((a) => a.tipo === 'BDI_BLOQUEADO_RESP')).toBe(true);
    });

    it('alerta possível duplicidade quando componente incluso em RESP aparece como DESP', () => {
        const composicao = { codigo: 'MAQ-001', versao: 1, grupo: 'MAQ', descricao: 'Retroescavadeira', unidade_medicao: 'h', calculavel: true };
        const itens = [
            { id: 'it-1', descricao_item: 'Retroescavadeira', unidade: 'h', variavel_quantidade: 'horas', inclui_combustivel: true },
        ];
        const precosPorItem = {
            'it-1': { valor: '250.00', fonte: 'SICRO', competencia: '12/2026', unidade: 'h' },
        };

        const memoria = calcularValoracao({
            composicao,
            itens,
            quantitativos: { horas: 4 },
            precosPorItem,
            natureza: 'RESP',
            lancamentosRelacionados: [
                { natureza: 'DESP', descricao: 'Compra de combustivel diesel para maquina' },
            ],
        });

        expect(memoria.linhas[0].vinculado_nao_somado).toBe(true);
        expect(memoria.alertas.some((a) => a.tipo === 'POSSIVEL_DUPLICIDADE')).toBe(true);
    });

    it('aplica reajuste explícito quando informado e exige fonte/período', () => {
        const composicao = { codigo: 'TRA-004', versao: 1, grupo: 'TRA', descricao: 'Destinação', unidade_medicao: 'm³', calculavel: true };
        const itens = [{ id: 'it-1', descricao_item: 'Destinação', unidade: 'm³', variavel_quantidade: 'vol' }];
        const precosPorItem = { 'it-1': { valor: '100.00', fonte: 'Ata', competencia: '01/2026', unidade: 'm³' } };

        const memoria = calcularValoracao({
            composicao,
            itens,
            quantitativos: { vol: 2 },
            precosPorItem,
            natureza: 'DESP',
            reajuste: { nome: 'IPCA', periodo: '01/2026 a 11/2026', variacao_percentual: 5, fonte: 'IBGE' },
        });
        expect(memoria.total).toBe('210.00');
    });

    it('falha em unidade incompatível, insumo sem preço, preço sem fonte, grupo SER e natureza PREJ na v1', () => {
        const compOk = { codigo: 'DES-001', versao: 1, grupo: 'DES', descricao: 'Teste', unidade_medicao: 'm³', calculavel: true };
        const itens = [{ id: 'it-1', descricao_item: 'Item', unidade: 'm³', variavel_quantidade: 'q' }];

        // Sem preço
        expect(() => calcularValoracao({ composicao: compOk, itens, quantitativos: { q: 1 }, precosPorItem: {}, natureza: 'RESP' })).toThrow(/sem preço/);

        // Sem fonte
        expect(() => calcularValoracao({ composicao: compOk, itens, quantitativos: { q: 1 }, precosPorItem: { 'it-1': { valor: 10, competencia: '12/2026' } }, natureza: 'RESP' })).toThrow(/sem fonte/);

        // Unidade incompatível
        expect(() => calcularValoracao({ composicao: compOk, itens, quantitativos: { q: 1 }, precosPorItem: { 'it-1': { valor: 10, fonte: 'SINAPI', competencia: '12/2026', unidade: 'kg' } }, natureza: 'RESP' })).toThrow(/Unidade incompatível/);

        // Grupo SER fora da v1
        const compSer = { codigo: 'SER-001', versao: 1, grupo: 'SER', descricao: 'Interrupção', unidade_medicao: 'dia', calculavel: false };
        expect(() => calcularValoracao({ composicao: compSer, itens: [], quantitativos: {}, precosPorItem: {}, natureza: 'RESP' })).toThrow(/versão 1/);

        // PREJ fora da v1 para composições
        expect(() => calcularValoracao({ composicao: compOk, itens, quantitativos: { q: 1 }, precosPorItem: { 'it-1': { valor: 10, fonte: 'SINAPI', competencia: '12/2026', unidade: 'm³' } }, natureza: 'PREJ' })).toThrow(/estimativa preliminar/);
    });
});
