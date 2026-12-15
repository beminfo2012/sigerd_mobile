import { describe, it, expect } from 'vitest';
import { calcularValoracao } from '../motorCalculo.js';
import { totalizarPorNatureza } from '../totalizador.js';
import { isComposicaoCalculavel, mapearItemParaComposicao } from '../catalogoService.js';
import { conferirItensImportacao } from '../importacaoValidator.js';
import { consolidarValoracoesRedap } from '../../redap/integracoes/refprecos/refprecosAdapter.js';
import apiHandler from '../../../../api/refprecos.js';

describe('Homologação REDAP — Valoração de Custos e Danos', () => {
    const compEst001 = {
        id: 'est-001-id',
        codigo: 'EST-001',
        versao: 1,
        grupo: 'EST',
        descricao: 'Recuperação de ponte de madeira',
        unidade_medicao: 'm²',
        tipo_calculo: 'composto_itens',
        modo_composicao: 'padronizada',
        calculavel: true,
        situacao: 'ativa',
        itens: [
            { id: 'i1', descricao_item: 'Pranchão / madeira serrada estrutural', unidade: 'm²', coeficiente: '1.100000', variavel_quantidade: 'area' },
            { id: 'i2', descricao_item: 'Vigas e longarinas de madeira de lei', unidade: 'm³', coeficiente: '0.080000', variavel_quantidade: 'area' },
            { id: 'i3', descricao_item: 'Fixações (pregos, parafusos e chapas)', unidade: 'kg', coeficiente: '1.500000', variavel_quantidade: 'area' },
            { id: 'i4', descricao_item: 'Mão de obra — carpinteiro e ajudante', unidade: 'h', coeficiente: '1.600000', variavel_quantidade: 'area' },
            { id: 'i5', descricao_item: 'Transporte local de madeira e materiais', unidade: 'm³.km', coeficiente: '1.200000', variavel_quantidade: 'area' },
        ],
    };

    const precosEst001 = {
        i1: { valor: '120.00', fonte: 'SINAPI-ES', competencia: '2026-11', unidade: 'm²' },
        i2: { valor: '2500.00', fonte: 'SINAPI-ES', competencia: '2026-11', unidade: 'm³' },
        i3: { valor: '18.00', fonte: 'SINAPI-ES', competencia: '2026-11', unidade: 'kg' },
        i4: { valor: '35.00', fonte: 'SINAPI-ES', competencia: '2026-11', unidade: 'h' },
        i5: { valor: '8.50', fonte: 'DER-ES', competencia: '2026-11', unidade: 'm³.km' },
    };

    it('Cenário 1: Ponte de madeira (10m x 3m = 30m²) — DANO confere linha a linha com cálculo manual', () => {
        const mem = calcularValoracao({
            composicao: compEst001,
            itens: compEst001.itens,
            quantitativos: { comprimento: '10', largura: '3' },
            precosPorItem: precosEst001,
            natureza: 'DANO',
        });

        expect(mem.variaveis.area).toBe('30.0000');
        expect(mem.apto_para_validacao).toBe(true);
        expect(mem.linhas).toHaveLength(5);

        // Conferência manual:
        // 33.00 * 120.00 = 3960.00
        // 2.40 * 2500.00 = 6000.00
        // 45.00 * 18.00 = 810.00
        // 48.00 * 35.00 = 1680.00
        // 36.00 * 8.50 = 306.00
        // Total = 12756.00
        expect(mem.linhas[0].quantidade).toBe('33.00');
        expect(mem.linhas[0].subtotal).toBe('3960.00');
        expect(mem.linhas[1].quantidade).toBe('2.40');
        expect(mem.linhas[1].subtotal).toBe('6000.00');
        expect(mem.linhas[2].quantidade).toBe('45.00');
        expect(mem.linhas[2].subtotal).toBe('810.00');
        expect(mem.linhas[3].quantidade).toBe('48.00');
        expect(mem.linhas[3].subtotal).toBe('1680.00');
        expect(mem.linhas[4].quantidade).toBe('36.00');
        expect(mem.linhas[4].subtotal).toBe('306.00');
        expect(mem.total).toBe('12756.00');
    });

    it('Cenário 2: Limpeza de via — RESP (30 servidores x 4h @ R$25, retro 4h @ R$180, caminhão 4h @ R$140 = R$4.280,00)', () => {
        const compLim001 = {
            id: 'lim-001-id',
            codigo: 'LIM-001',
            versao: 1,
            grupo: 'LIM',
            descricao: 'Limpeza manual de vias públicas após inundação',
            unidade_medicao: 'm²',
            tipo_calculo: 'composto_itens',
            modo_composicao: 'recursos_medidos',
            calculavel: true,
            situacao: 'ativa',
        };

        const mem = calcularValoracao({
            composicao: compLim001,
            quantitativos: { area: '100', horas: '4' },
            natureza: 'RESP',
            modoComposicao: 'recursos_medidos',
            recursosMedidos: [
                {
                    id: 'r1',
                    descricao: 'Equipe operacional (servidores)',
                    unidade: 'h',
                    quantidade_unitaria: '30',
                    horas: '4',
                    preco_unitario: '25.00',
                    fonte: 'Folha Municipal (homologação)',
                    competencia: '2026-12',
                },
                {
                    id: 'r2',
                    descricao: 'Retroescavadeira',
                    unidade: 'h',
                    quantidade_unitaria: '1',
                    horas: '4',
                    preco_unitario: '180.00',
                    fonte: 'Tabela Municipal (homologação)',
                    competencia: '2026-12',
                },
                {
                    id: 'r3',
                    descricao: 'Caminhão caçamba',
                    unidade: 'h',
                    quantidade_unitaria: '1',
                    horas: '4',
                    preco_unitario: '140.00',
                    fonte: 'Tabela Municipal (homologação)',
                    competencia: '2026-12',
                },
            ],
        });

        expect(mem.linhas).toHaveLength(3);
        expect(mem.linhas[0].quantidade).toBe('120.00');
        expect(mem.linhas[0].subtotal).toBe('3000.00');
        expect(mem.linhas[1].subtotal).toBe('720.00');
        expect(mem.linhas[2].subtotal).toBe('560.00');
        expect(mem.total).toBe('4280.00');
    });

    it('Cenário 3: Despesa vinculada à limpeza (RESP x DESP sem dupla contagem)', () => {
        const totais = totalizarPorNatureza([
            {
                id: 'v-resp',
                natureza: 'RESP',
                maturidade: 'validado',
                status_ciclo: 'validada',
                recurso_id: 'OP-LIM-01',
                valor_total: '4280.00',
            },
            {
                id: 'v-desp',
                natureza: 'DESP',
                maturidade: 'validado',
                status_ciclo: 'validada',
                recurso_id: 'OP-LIM-01',
                valor_total: '720.00',
            },
        ]);

        expect(totais.DESP.validado).toBe('720.00');
        expect(totais.RESP.validado).toBe('3560.00');
        expect(totais.RESP.sobreposicao_abatida).toBe('720.00');
    });

    it('Cenário 4: Preço ausente permite rascunho com pendência e bloqueia validação', () => {
        const precosIncompletos = { ...precosEst001 };
        delete precosIncompletos.i5;

        const rascunho = calcularValoracao({
            composicao: compEst001,
            itens: compEst001.itens,
            quantitativos: { area: '30' },
            precosPorItem: precosIncompletos,
            natureza: 'DANO',
            permitirPendencias: true,
        });

        expect(rascunho.pendencias_preco).toHaveLength(1);
        expect(rascunho.pendencias_preco[0].item).toContain('Transporte');
        expect(rascunho.apto_para_validacao).toBe(false);

        expect(() =>
            calcularValoracao({
                composicao: compEst001,
                itens: compEst001.itens,
                quantitativos: { area: '30' },
                precosPorItem: precosIncompletos,
                natureza: 'DANO',
                permitirPendencias: false,
            })
        ).toThrow(/sem preço informado/);
    });

    it('Cenário 5: API Neon retorna JSON estruturado com correlation_id mesmo sem configuração', async () => {
        const prevUrl = process.env.NEON_SINAPI_URL;
        delete process.env.NEON_SINAPI_URL;

        let statusCode = 0;
        let payload = null;
        const mockRes = {
            setHeader() {},
            status(code) {
                statusCode = code;
                return {
                    json(data) {
                        payload = data;
                    },
                    end() {},
                };
            },
        };

        await apiHandler({ method: 'GET', query: { endpoint: 'neon-consulta', banco: 'SINAPI', busca: 'cimento' } }, mockRes);

        if (prevUrl) process.env.NEON_SINAPI_URL = prevUrl;

        expect(statusCode).toBe(503);
        expect(payload.error_code).toBe('MISSING_CONFIG');
        expect(payload.correlation_id).toMatch(/^ref-/);
    });

    it('Cenário 5b: Conferência de importação detecta linha inválida e registro duplicado', () => {
        const conf = conferirItensImportacao(
            [
                { linha_numero: 1, codigo: 'INS-1', descricao: 'Cimento CP-II', unidade: 'sc', valor: '38,50', competencia: '2026-12', fonte: 'SINAPI' },
                { linha_numero: 2, codigo: 'INS-1', descricao: 'Cimento CP-II', unidade: 'sc', valor: '39,00', competencia: '2026-12', fonte: 'SINAPI' },
                { linha_numero: 3, codigo: '', descricao: 'Item inválido', unidade: 'un', valor: '-10', competencia: '2026-12', fonte: 'SINAPI' },
            ],
            { escopo: 'central' }
        );

        expect(conf.resumo.itens_ok).toBe(1);
        expect(conf.resumo.itens_revisar).toBe(1);
        expect(conf.resumo.itens_erro).toBe(1);
        expect(conf.resumo.apto_para_publicar).toBe(false);
    });

    it('Cenário 7: Consolidado REDAP exclui rascunhos/preliminares, evita duplicação e sinaliza conflito manual', () => {
        const cons = consolidarValoracoesRedap(
            [
                { id: 'v1', natureza: 'DANO', status_ciclo: 'validada', maturidade: 'validado', valor_total: '12756.00', item_origem_id: 'dano-1', valor_manual_prevalece: false },
                { id: 'v1', natureza: 'DANO', status_ciclo: 'validada', maturidade: 'validado', valor_total: '12756.00', item_origem_id: 'dano-1', valor_manual_prevalece: false },
                { id: 'v2', natureza: 'DANO', status_ciclo: 'rascunho', maturidade: 'estimado', valor_total: '500.00' },
                { id: 'v3', natureza: 'PREJ', status_ciclo: 'rascunho', maturidade: 'preliminar', valor_total: '900.00' },
                { id: 'v4', natureza: 'DANO', status_ciclo: 'validada', maturidade: 'validado', valor_total: '2000.00', item_origem_id: 'dano-conflito', valor_manual_prevalece: null },
            ],
            { 'dano-1': 5000, 'dano-conflito': 1500 }
        );

        expect(cons.validadas).toHaveLength(1);
        expect(cons.conflitos_manuais).toHaveLength(1);
        expect(cons.totais.DANO.validado).toBe('12756.00');
        expect(cons.totais.DANO.nao_validado).toBe('500.00');
        expect(cons.totais.PREJ.nao_validado).toBe('900.00');
    });

    it('Elegibilidade compartilhada bloqueia composições incompletas ou grupo SER', () => {
        expect(isComposicaoCalculavel({ situacao: 'ativa', calculavel: true, grupo: 'EST', itens: [] }).elegivel).toBe(false);
        expect(isComposicaoCalculavel({ situacao: 'ativa', calculavel: false, grupo: 'SER', itens: [] }).elegivel).toBe(false);
        expect(isComposicaoCalculavel(compEst001).elegivel).toBe(true);
    });

    it('Cenário 8: Queda de barreira (DES-001) calcula horas de máquinas e empolamento automaticamente', () => {
        const compDes001 = {
            id: 'des-001-id',
            codigo: 'DES-001',
            versao: 1,
            grupo: 'DES',
            descricao: 'Remoção de barreira em estrada',
            unidade_medicao: 'm³',
            tipo_volume: 'corte',
            tipo_calculo: 'volume_empolado',
            calculavel: true,
            situacao: 'ativa',
            itens: [
                { id: 'd1', descricao_item: 'Escavadeira hidráulica (h)', unidade: 'h', coeficiente: '1.000000', variavel_quantidade: 'horas_escavadeira' },
                { id: 'd2', descricao_item: 'Caminhão caçamba (h)', unidade: 'h', coeficiente: '1.000000', variavel_quantidade: 'horas_caminhao' },
                { id: 'd3', descricao_item: 'Destinação de resíduos (m³)', unidade: 'm³', coeficiente: '1.000000', variavel_quantidade: 'volume_empolado' },
            ],
        };
        const precosDes001 = {
            d1: { valor: '250.00', fonte: 'SICRO-ES', competencia: '2026-11', unidade: 'h' },
            d2: { valor: '150.00', fonte: 'SICRO-ES', competencia: '2026-11', unidade: 'h' },
            d3: { valor: '20.00', fonte: 'Tabela Municipal', competencia: '2026-11', unidade: 'm³' },
        };

        // Com horas + volume no corte (empolamento 1.25 -> 100 * 1.25 = 125 m³)
        const memCompleta = calcularValoracao({
            composicao: compDes001,
            itens: compDes001.itens,
            quantitativos: { horas_escavadeira: '8', horas_caminhao: '10', volume_corte: '100', fator_empolamento: '1.25' },
            precosPorItem: precosDes001,
            natureza: 'RESP',
        });
        expect(memCompleta.variaveis.volume_empolado).toBe('125.0000');
        expect(memCompleta.linhas[0].subtotal).toBe('2000.00'); // 8 * 250
        expect(memCompleta.linhas[1].subtotal).toBe('1500.00'); // 10 * 150
        expect(memCompleta.linhas[2].subtotal).toBe('2500.00'); // 125 * 20
        expect(memCompleta.total).toBe('6000.00');

        // Prévia apenas com horas de máquinas informadas (sem volume_corte ainda)
        const memSoMaquinas = calcularValoracao({
            composicao: compDes001,
            itens: compDes001.itens,
            quantitativos: { horas_escavadeira: '8', horas_caminhao: '10' },
            precosPorItem: precosDes001,
            natureza: 'RESP',
            permitirPendencias: true,
        });
        expect(memSoMaquinas.total).toBe('3500.00');
    });

    it('Mapeador automático identifica composição pelo nome do item REDAP', () => {
        const catalogoMock = [
            { ...compEst001, codigo: 'EST-001' },
            { id: 'des1', codigo: 'DES-001', situacao: 'ativa', calculavel: true, grupo: 'DES', itens: [{ id: 'x' }] },
            { id: 'est5', codigo: 'EST-005', situacao: 'ativa', calculavel: true, grupo: 'EST', itens: [{ id: 'y' }] },
        ];
        expect(mapearItemParaComposicao('Pontes de madeira', catalogoMock)?.codigo).toBe('EST-001');
        expect(mapearItemParaComposicao('Queda de barreira na estrada', catalogoMock)?.codigo).toBe('DES-001');
        expect(mapearItemParaComposicao('Escola Municipal danificada', catalogoMock)?.codigo).toBe('EST-005');
    });

    it('Danificada (parcial 40%) calcula proporcionalmente menor que Destruída (perda total 100%)', () => {
        const memDestruida = calcularValoracao({
            composicao: compEst001,
            itens: compEst001.itens,
            quantitativos: { area: '30' },
            precosPorItem: precosEst001,
            natureza: 'DANO',
            fatorComprometimento: '1',
        });
        const memDanificada = calcularValoracao({
            composicao: compEst001,
            itens: compEst001.itens,
            quantitativos: { area: '30' },
            precosPorItem: precosEst001,
            natureza: 'DANO',
            fatorComprometimento: '0.40',
        });
        expect(memDestruida.total).toBe('12756.00');
        expect(memDanificada.total).toBe('5102.40');
        expect(memDanificada.parametros_aplicados.fator_comprometimento).toBe('0.40');
        expect(memDanificada.linhas[0].formula).toContain('40%');
    });
});
