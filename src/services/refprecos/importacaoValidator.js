import { toNumericString, parseDecimalToScaled } from './decimalMath.js';

export const UNIDADES_CONHECIDAS = new Set([
    'un', 'und', 'unid', 'unidade',
    'm', 'm2', 'm²', 'm3', 'm³', 'm3.km', 'm³.km', 'km',
    'h', 'hora', 'hora-maquina', 'hora-máquina', 'hora-veiculo', 'hora-veículo',
    'dia', 'pessoa/dia', 'refeicao', 'refeição', 'viagem', 'operacao', 'operação',
    'l', 'litro', 'kg', 't', 'ton', 'tonelada', 'cj', 'conjunto', 'vb', 'verba',
    'mes', 'mês', 'ha', 'par', 'sc', 'saco'
]);

/**
 * Normaliza unidade para comparação de compatibilidade.
 */
export function normalizarUnidade(unidade) {
    if (!unidade) return '';
    return String(unidade)
        .trim()
        .toLowerCase()
        .replace(/m2/g, 'm²')
        .replace(/m3/g, 'm³');
}

/**
 * Mapeia linhas brutas de uma planilha (XLSX/CSV) usando um mapa de colunas.
 * @param {Array<Object>} rows
 * @param {Object} columnMap - ex: { codigo: 'Codigo', descricao: 'Descricao', unidade: 'Unid', valor: 'Preco', competencia: 'Competencia', fonte: 'Fonte' }
 */
export function mapearPlanilhaGenerica(rows, columnMap = {}) {
    const pick = (row, customKey, fallbacks) => {
        if (customKey && row[customKey] !== undefined) return row[customKey];
        for (const fb of fallbacks) {
            if (row[fb] !== undefined) return row[fb];
        }
        return undefined;
    };

    return rows.map((row, idx) => ({
        linha_numero: idx + 1,
        codigo: pick(row, columnMap.codigo, ['codigo', 'código', 'code', 'COD', 'CODIGO']),
        descricao: pick(row, columnMap.descricao, ['descricao', 'descrição', 'description', 'DESCRICAO', 'DESCRIÇÃO']),
        unidade: pick(row, columnMap.unidade, ['unidade', 'unid', 'unit', 'UN', 'UNIDADE']),
        tipo_insumo: pick(row, columnMap.tipo_insumo, ['tipo', 'tipo_insumo', 'type', 'TIPO']),
        valor: pick(row, columnMap.valor, ['valor', 'preco', 'preço', 'price', 'VALOR', 'PRECO']),
        custo_horario_produtivo: pick(row, columnMap.custo_horario_produtivo, ['chp', 'custo_horario_produtivo']),
        custo_horario_improdutivo: pick(row, columnMap.custo_horario_improdutivo, ['chi', 'custo_horario_improdutivo']),
        competencia: pick(row, columnMap.competencia, ['competencia', 'competência', 'base_date', 'COMPETENCIA']),
        fonte: pick(row, columnMap.fonte, ['fonte', 'origem', 'bank_name', 'FONTE']),
        documento_origem: pick(row, columnMap.documento_origem, ['documento_origem', 'documento', 'DOCUMENTO']),
        justificativa: pick(row, columnMap.justificativa, ['justificativa', 'JUSTIFICATIVA']),
    }));
}

/**
 * Executa conferência completa dos itens em staging antes da publicação.
 * Regras:
 * - Bloqueia (erro): código ausente, descrição ausente, unidade ausente, preço ausente/negativo/inválido,
 *   competência ausente, fonte ausente ("Nenhum preço é publicado sem identificação da origem"),
 *   ou escopo municipal sem documento_origem / justificativa.
 * - Alerta (revisar): duplicidade de código no mesmo lote ou unidade fora da lista padrão.
 */
export function conferirItensImportacao(itens, { escopo = 'central', competenciaPadrao = '', fontePadrao = '' } = {}) {
    const seenCodes = new Map();
    let ok = 0;
    let revisar = 0;
    let erro = 0;

    const conferidos = itens.map((item, idx) => {
        const erros = [];
        const alertas = [];
        const linha = item.linha_numero || idx + 1;

        const codigo = item.codigo ? String(item.codigo).trim() : '';
        const descricao = item.descricao ? String(item.descricao).trim() : '';
        const unidade = item.unidade ? String(item.unidade).trim() : '';
        const competencia = item.competencia ? String(item.competencia).trim() : String(competenciaPadrao || '').trim();
        const fonte = item.fonte ? String(item.fonte).trim() : String(fontePadrao || '').trim();
        const docOrigem = item.documento_origem ? String(item.documento_origem).trim() : '';
        const justificativa = item.justificativa ? String(item.justificativa).trim() : '';

        if (!codigo) erros.push('Código do insumo obrigatório.');
        if (!descricao) erros.push('Descrição do insumo obrigatória.');
        if (!unidade) erros.push('Unidade de medida obrigatória.');
        if (!competencia) erros.push('Competência (mês/ano) obrigatória.');
        if (!fonte) erros.push('Fonte/origem do preço obrigatória.');

        if (escopo === 'municipal') {
            if (!docOrigem) erros.push('Preço municipal exige documento de origem.');
            if (!justificativa) erros.push('Preço municipal exige justificativa.');
        }

        let valorFormatado = null;
        if (item.valor === null || item.valor === undefined || item.valor === '') {
            erros.push('Preço unitário obrigatório.');
        } else {
            try {
                const scaled = parseDecimalToScaled(item.valor);
                if (scaled < 0n) {
                    erros.push('Preço unitário não pode ser negativo.');
                } else {
                    valorFormatado = toNumericString(scaled, 4);
                }
            } catch (e) {
                erros.push(`Preço unitário inválido: ${e.message}`);
            }
        }

        // Compatibilidade de unidade
        const unNorm = normalizarUnidade(unidade);
        if (unidade && !UNIDADES_CONHECIDAS.has(unNorm)) {
            alertas.push(`Unidade "${unidade}" fora do padrão; verificar compatibilidade.`);
        }

        // Duplicidade no lote
        let duplicadoDeLinha = null;
        if (codigo) {
            const key = `${fonte.toUpperCase()}::${codigo.toUpperCase()}`;
            if (seenCodes.has(key)) {
                duplicadoDeLinha = seenCodes.get(key);
                alertas.push(`Código duplicado no lote (primeira ocorrência na linha ${duplicadoDeLinha}).`);
            } else {
                seenCodes.set(key, linha);
            }
        }

        let status = 'ok';
        if (erros.length > 0) {
            status = 'erro';
            erro += 1;
        } else if (alertas.length > 0) {
            status = 'revisar';
            revisar += 1;
        } else {
            ok += 1;
        }

        return {
            ...item,
            linha_numero: linha,
            codigo,
            descricao,
            unidade,
            competencia,
            fonte,
            documento_origem: docOrigem || null,
            justificativa: justificativa || null,
            valor: valorFormatado,
            status_conferencia: status,
            mensagens_validacao: [
                ...erros.map((m) => ({ nivel: 'erro', mensagem: m })),
                ...alertas.map((m) => ({ nivel: 'revisar', mensagem: m })),
            ],
            duplicado_de_linha: duplicadoDeLinha,
        };
    });

    return {
        itens: conferidos,
        resumo: {
            total_itens: conferidos.length,
            itens_ok: ok,
            itens_revisar: revisar,
            itens_erro: erro,
            apto_para_publicar: erro === 0 && conferidos.length > 0,
        },
    };
}
