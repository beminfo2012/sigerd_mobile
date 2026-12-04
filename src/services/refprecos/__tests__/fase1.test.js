import { describe, it, expect } from 'vitest';
import {
    parseDecimalToScaled,
    roundScaledHalfUp,
    formatScaled,
    multiplyDecimal,
    sumDecimals,
    toNumericString,
} from '../decimalMath.js';
import {
    conferirItensImportacao,
    mapearPlanilhaGenerica,
    normalizarUnidade,
} from '../importacaoValidator.js';
import { NEON_BANKS } from '../../../../api/refprecos/v1/_neonClient.js';

describe('Fase 1 — Aritmética Monetária (decimalMath)', () => {
    it('evita imprecisão de ponto flutuante (0.1 + 0.2 = 0.30)', () => {
        const sum = sumDecimals(['0.1', '0.2']);
        expect(formatScaled(sum, 2)).toBe('0.30');
    });

    it('aceita formato brasileiro com vírgula e ponto de milhar', () => {
        const val = parseDecimalToScaled('1.234,565');
        expect(formatScaled(val, 2)).toBe('1234.57'); // ROUND_HALF_UP
    });

    it('executa multiplicação exata e arredondamento meio para cima', () => {
        const prod = multiplyDecimal('16', '410,00');
        expect(formatScaled(prod, 2)).toBe('6560.00');

        const halfUp = parseDecimalToScaled('10.005');
        expect(formatScaled(roundScaledHalfUp(halfUp, 2), 2)).toBe('10.01');
    });

    it('rejeita valores inválidos ou vazios', () => {
        expect(() => parseDecimalToScaled('')).toThrow();
        expect(() => parseDecimalToScaled('abc')).toThrow();
    });

    it('formata NUMERIC(14,4) para persistência', () => {
        expect(toNumericString('12,3456', 4)).toBe('12.3456');
    });
});

describe('Fase 1 — Validação e Conferência de Importação', () => {
    it('bloqueia publicação quando falta fonte, competência ou preço', () => {
        const { itens, resumo } = conferirItensImportacao(
            [
                { codigo: 'INS-1', descricao: 'Brita', unidade: 'm³', valor: '95,00', competencia: '07/2026', fonte: '' },
                { codigo: 'INS-2', descricao: 'Areia', unidade: 'm³', valor: '', competencia: '07/2026', fonte: 'SINAPI' },
            ],
            { escopo: 'central' }
        );

        expect(resumo.total_itens).toBe(2);
        expect(resumo.itens_erro).toBe(2);
        expect(resumo.apto_para_publicar).toBe(false);
        expect(itens[0].mensagens_validacao.some((m) => m.mensagem.includes('Fonte'))).toBe(true);
        expect(itens[1].mensagens_validacao.some((m) => m.mensagem.includes('Preço unitário obrigatório'))).toBe(true);
    });

    it('exige documento_origem e justificativa para escopo municipal', () => {
        const { resumo } = conferirItensImportacao(
            [
                { codigo: 'MUN-01', descricao: 'Caminhão Pipa', unidade: 'h', valor: '180,00', competencia: '07/2026', fonte: 'Ata 01/2026' },
            ],
            { escopo: 'municipal' }
        );

        expect(resumo.itens_erro).toBe(1);
        expect(resumo.apto_para_publicar).toBe(false);
    });

    it('detecta duplicidades e unidades incomuns como itens a revisar sem bloquear', () => {
        const { itens, resumo } = conferirItensImportacao(
            [
                { codigo: '001', descricao: 'Escavadeira', unidade: 'h', valor: '410,00', competencia: '07/2026', fonte: 'SICRO' },
                { codigo: '001', descricao: 'Escavadeira dup', unidade: 'h', valor: '410,00', competencia: '07/2026', fonte: 'SICRO' },
                { codigo: '002', descricao: 'Item especial', unidade: 'caixa_grande', valor: '50,00', competencia: '07/2026', fonte: 'SICRO' },
            ],
            { escopo: 'central' }
        );

        expect(resumo.itens_ok).toBe(1);
        expect(resumo.itens_revisar).toBe(2);
        expect(resumo.itens_erro).toBe(0);
        expect(resumo.apto_para_publicar).toBe(true);
        expect(itens[1].duplicado_de_linha).toBe(1);
    });

    it('mapeia planilha genérica com colunas personalizadas e normaliza unidades', () => {
        const mapped = mapearPlanilhaGenerica(
            [{ COD_ITEM: '99', DESC_ITEM: 'Cesta básica', UNID: 'un', PRECO: '120,00' }],
            { codigo: 'COD_ITEM', descricao: 'DESC_ITEM', unidade: 'UNID', valor: 'PRECO' }
        );
        expect(mapped[0].codigo).toBe('99');
        expect(normalizarUnidade('m3')).toBe('m³');
    });
});

describe('Fase 1 — Configuração dos Bancos Neon', () => {
    it('contém os 5 bancos referenciais configurados sem credenciais hardcoded', () => {
        expect(Object.keys(NEON_BANKS)).toEqual([
            'SINAPI',
            'DER_ES_ROD',
            'DER_ES_EDIF',
            'SICRO',
            'ORSE',
        ]);
        for (const bank of Object.values(NEON_BANKS)) {
            expect(bank.envKey).toMatch(/^NEON_/);
        }
    });
});
