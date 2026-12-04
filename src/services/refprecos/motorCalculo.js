import {
    parseDecimalToScaled,
    roundScaledHalfUp,
    formatScaled,
    multiplyDecimal,
    sumDecimals,
} from './decimalMath.js';
import { normalizarUnidade } from './importacaoValidator.js';

const NATUREZAS_VALIDAS = new Set(['DANO', 'PREJ', 'RESP', 'DESP']);

const UNIDADES_HORA = new Set(['h', 'hora', 'horas', 'hora-maquina', 'hora-máquina', 'hora-veiculo', 'hora-veículo']);

function unidadesCompativeis(u1, u2) {
    if (!u1 || !u2) return true;
    const n1 = normalizarUnidade(u1);
    const n2 = normalizarUnidade(u2);
    if (n1 === n2) return true;
    if (UNIDADES_HORA.has(n1) && UNIDADES_HORA.has(n2)) return true;
    return false;
}

/**
 * Calcula defasagem em meses entre competência ("MM/YYYY" ou "YYYY-MM") e dataCalculo ("YYYY-MM-DD").
 */
function calcularDefasagemMeses(competencia, dataCalculo) {
    if (!competencia || !dataCalculo) return 0;
    let compYear;
    let compMonth;
    const brMatch = String(competencia).trim().match(/^(\d{2})\/(\d{4})$/);
    const isoMatch = String(competencia).trim().match(/^(\d{4})-(\d{2})/);
    if (brMatch) {
        compMonth = Number(brMatch[1]);
        compYear = Number(brMatch[2]);
    } else if (isoMatch) {
        compYear = Number(isoMatch[1]);
        compMonth = Number(isoMatch[2]);
    } else {
        return 0;
    }

    const calcMatch = String(dataCalculo).trim().match(/^(\d{4})-(\d{2})/);
    if (!calcMatch) return 0;
    const calcYear = Number(calcMatch[1]);
    const calcMonth = Number(calcMatch[2]);

    const diff = (calcYear - compYear) * 12 + (calcMonth - compMonth);
    return diff > 0 ? diff : 0;
}

/**
 * Motor de cálculo puro e determinístico (sem acesso a banco ou rede).
 *
 * @param {Object} input
 * @param {Object} input.composicao - Registro da composição (codigo, versao, grupo, calculavel, tipo_calculo, tipo_volume, variaveis_entrada)
 * @param {Array}  input.itens - Itens da composição
 * @param {Object} input.quantitativos - Mapa de variáveis informadas pelo usuário (ex: { volume_corte: 120, fator_empolamento: 1.25, horas_escavadeira: 16 })
 * @param {Object} input.precosPorItem - Mapa { [itemId ou insumo_codigo_ref]: { valor, custo_horario_produtivo, custo_horario_improdutivo, fonte, competencia, regime, unidade, ...flags } }
 * @param {Object} [input.parametros] - { empolamento, encargosBdi, custoHoraServidor }
 * @param {string} input.natureza - 'DANO' | 'PREJ' | 'RESP' | 'DESP'
 * @param {string} [input.dataCalculo] - 'YYYY-MM-DD'
 * @param {Object} [input.reajuste] - Reajuste explícito { nome, periodo, variacao_percentual, fonte }
 * @param {string} [input.justificativaBdiResp] - Justificativa explícita caso BDI seja aplicado em RESP
 * @param {Array}  [input.lancamentosRelacionados] - Outros lançamentos do mesmo recurso_id/ocorrência para alerta de duplicidade
 * @param {number} [input.maxDefasagemMeses=3]
 */
export function calcularValoracao({
    composicao,
    itens = [],
    quantitativos = {},
    precosPorItem = {},
    parametros = {},
    natureza,
    dataCalculo = null,
    reajuste = null,
    justificativaBdiResp = '',
    lancamentosRelacionados = [],
    maxDefasagemMeses = 3,
}) {
    if (!NATUREZAS_VALIDAS.has(natureza)) {
        throw new Error(`Natureza inválida: "${natureza}". Use DANO, PREJ, RESP ou DESP.`);
    }
    if (!composicao) {
        throw new Error('Composição obrigatória para o cálculo.');
    }
    if (composicao.grupo === 'SER' || composicao.calculavel === false || composicao.tipo_calculo === 'nao_calculavel') {
        throw new Error('Composição fora do escopo calculável da versão 1 (grupo SER ou não calculável).');
    }
    if (natureza === 'PREJ') {
        throw new Error('Na versão 1, prejuízos econômicos (PREJ) devem ser registrados apenas como estimativa preliminar, sem composição do catálogo.');
    }

    // Validar variáveis de entrada obrigatórias e não-negatividade
    const variaveisResolvidas = { ...quantitativos };
    for (const [key, val] of Object.entries(variaveisResolvidas)) {
        if (val !== null && val !== undefined && val !== '' && typeof val !== 'string') {
            const scaled = parseDecimalToScaled(val);
            if (scaled < 0n) {
                throw new Error(`Quantitativo "${key}" não pode ser negativo.`);
            }
        } else if (typeof val === 'string' && /^-?\d/.test(val.trim())) {
            const scaled = parseDecimalToScaled(val);
            if (scaled < 0n) {
                throw new Error(`Quantitativo "${key}" não pode ser negativo.`);
            }
        }
    }

    // Conversão volume no corte -> volume empolado
    const fatorEmp = variaveisResolvidas.fator_empolamento ?? parametros?.empolamento?.fator ?? null;
    if (variaveisResolvidas.volume_corte !== undefined && variaveisResolvidas.volume_corte !== '' && fatorEmp !== null) {
        const volEmpScaled = multiplyDecimal(variaveisResolvidas.volume_corte, fatorEmp);
        variaveisResolvidas.volume_empolado = formatScaled(volEmpScaled, 4);
    }

    const alertas = [];
    const linhasMemoria = [];
    const subtotaisScaled = [];

    // Reajuste explícito (nunca automático)
    let fatorReajusteScaled = parseDecimalToScaled('1');
    if (reajuste && reajuste.variacao_percentual !== undefined && reajuste.variacao_percentual !== null) {
        if (!reajuste.fonte || !reajuste.periodo) {
            throw new Error('Reajuste explícito exige fonte e período informados.');
        }
        const pctScaled = parseDecimalToScaled(reajuste.variacao_percentual);
        // 1 + pct / 100
        const cem = 100n;
        fatorReajusteScaled = fatorReajusteScaled + (pctScaled / cem);
    }

    // BDI: só incide em DESP (contratado), ou em RESP apenas com justificativa explícita
    const bdiCfg = parametros?.encargosBdi || null;
    const bdiPct = bdiCfg && bdiCfg.bdi_percentual !== undefined ? parseDecimalToScaled(bdiCfg.bdi_percentual) : 0n;
    const bdiPermitidoNaNatureza =
        natureza === 'DESP' || (natureza === 'RESP' && Boolean(String(justificativaBdiResp || '').trim()));

    if (bdiPct > 0n && natureza === 'RESP' && !String(justificativaBdiResp || '').trim()) {
        alertas.push({
            tipo: 'BDI_BLOQUEADO_RESP',
            nivel: 'info',
            mensagem: 'BDI não aplicado ao RESP porque recursos próprios não recebem BDI sem justificativa explícita.',
        });
    }

    for (const item of itens) {
        const lookupKey = item.id || item.insumo_codigo_ref || item.descricao_item;
        const preco = precosPorItem[lookupKey] || precosPorItem[item.insumo_id] || precosPorItem[item.insumo_codigo_ref];

        if (!preco) {
            throw new Error(`Insumo "${item.descricao_item}" sem preço informado.`);
        }
        if (!preco.fonte || !String(preco.fonte).trim()) {
            throw new Error(`Preço do insumo "${item.descricao_item}" sem fonte/origem informada.`);
        }
        if (!preco.competencia || !String(preco.competencia).trim()) {
            throw new Error(`Preço do insumo "${item.descricao_item}" sem competência informada.`);
        }
        if (preco.unidade && !unidadesCompativeis(item.unidade, preco.unidade)) {
            throw new Error(
                `Unidade incompatível para "${item.descricao_item}": composição usa "${item.unidade}", preço está em "${preco.unidade}".`
            );
        }

        // Verificar defasagem de competência
        if (dataCalculo) {
            const defasagem = calcularDefasagemMeses(preco.competencia, dataCalculo);
            if (defasagem > maxDefasagemMeses && !reajuste) {
                alertas.push({
                    tipo: 'DEFASAGEM_COMPETENCIA',
                    nivel: 'alerta',
                    item: item.descricao_item,
                    meses: defasagem,
                    mensagem: `O preço de "${item.descricao_item}" (${preco.competencia}) está com ${defasagem} meses de defasagem. Nenhum reajuste automático foi aplicado.`,
                });
            }
        }

        // Verificar possível duplicidade RESP x DESP para recursos vinculados
        const componentesInclusos = [];
        if (item.inclui_operador || preco.inclui_operador) componentesInclusos.push('operador');
        if (item.inclui_motorista || preco.inclui_motorista) componentesInclusos.push('motorista');
        if (item.inclui_combustivel || preco.inclui_combustivel) componentesInclusos.push('combustivel');
        if (item.inclui_lubrificantes || preco.inclui_lubrificantes) componentesInclusos.push('lubrificantes');
        if (item.inclui_manutencao || preco.inclui_manutencao) componentesInclusos.push('manutencao');
        if (item.inclui_depreciacao || preco.inclui_depreciacao) componentesInclusos.push('depreciacao');

        let vinculadoNaoSomado = false;
        if (lancamentosRelacionados.length > 0 && componentesInclusos.length > 0) {
            const conflito = lancamentosRelacionados.find((rel) => {
                if (rel.natureza === natureza) return false;
                const descRel = String(rel.descricao || '').toLowerCase();
                return componentesInclusos.some((comp) => descRel.includes(comp));
            });
            if (conflito) {
                vinculadoNaoSomado = true;
                alertas.push({
                    tipo: 'POSSIVEL_DUPLICIDADE',
                    nivel: 'alerta',
                    item: item.descricao_item,
                    mensagem: `Possível duplicidade: "${item.descricao_item}" já inclui (${componentesInclusos.join(', ')}), e há lançamento ${conflito.natureza} relacionado ("${conflito.descricao}"). Exibido como vinculado, nunca somado.`,
                });
            }
        }

        const coef = item.coeficiente !== undefined && item.coeficiente !== null ? item.coeficiente : 1;

        // Caso especial: hora-máquina com distinção Produtivo / Improdutivo (ex: MAQ-002)
        if (
            composicao.tipo_calculo === 'hora_maquina' &&
            preco.custo_horario_produtivo !== undefined &&
            preco.custo_horario_produtivo !== null &&
            (variaveisResolvidas.horas_produtivas !== undefined || variaveisResolvidas.horas_improdutivas !== undefined)
        ) {
            const hp = variaveisResolvidas.horas_produtivas ?? 0;
            const hi = variaveisResolvidas.horas_improdutivas ?? 0;

            const chpReaj = multiplyDecimal(preco.custo_horario_produtivo, fatorReajusteScaled);
            const subProd = roundScaledHalfUp(multiplyDecimal(hp, chpReaj), 2);
            subtotaisScaled.push(subProd);
            linhasMemoria.push({
                item: `${item.descricao_item} (Horas produtivas)`,
                unidade: 'h',
                fonte: preco.fonte,
                competencia: preco.competencia,
                regime: preco.regime || 'nao_aplicavel',
                quantidade: formatScaled(parseDecimalToScaled(hp), 2),
                coeficiente: '1.0000',
                preco_unitario: formatScaled(chpReaj, 2),
                bdi_aplicado: '0.00',
                subtotal: formatScaled(subProd, 2),
                componentes_inclusos: componentesInclusos,
                vinculado_nao_somado: vinculadoNaoSomado,
            });

            if (parseDecimalToScaled(hi) > 0n) {
                const chiVal = preco.custo_horario_improdutivo ?? preco.custo_horario_produtivo;
                const chiReaj = multiplyDecimal(chiVal, fatorReajusteScaled);
                const subImprod = roundScaledHalfUp(multiplyDecimal(hi, chiReaj), 2);
                subtotaisScaled.push(subImprod);
                linhasMemoria.push({
                    item: `${item.descricao_item} (Horas improdutivas)`,
                    unidade: 'h',
                    fonte: preco.fonte,
                    competencia: preco.competencia,
                    regime: preco.regime || 'nao_aplicavel',
                    quantidade: formatScaled(parseDecimalToScaled(hi), 2),
                    coeficiente: '1.0000',
                    preco_unitario: formatScaled(chiReaj, 2),
                    bdi_aplicado: '0.00',
                    subtotal: formatScaled(subImprod, 2),
                    componentes_inclusos: componentesInclusos,
                    vinculado_nao_somado: vinculadoNaoSomado,
                });
            }
            continue;
        }

        // Cálculo padrão por variável de quantidade + coeficiente
        const varName = item.variavel_quantidade || 'quantidade';
        const rawQty = variaveisResolvidas[varName];
        if (rawQty === undefined || rawQty === null || rawQty === '') {
            throw new Error(`Variável obrigatória "${varName}" não informada para o item "${item.descricao_item}".`);
        }

        const qtdEfetiva = multiplyDecimal(rawQty, coef);
        let precoUnitReaj = multiplyDecimal(preco.valor, fatorReajusteScaled);

        // Aplicar BDI apenas se permitido e não incluso
        let bdiAplicadoStr = '0.00';
        const jaIncluiBdi = Boolean(item.inclui_bdi || preco.inclui_bdi);
        if (bdiPct > 0n && bdiPermitidoNaNatureza) {
            if (jaIncluiBdi) {
                alertas.push({
                    tipo: 'BDI_NAO_REINCIDENTE',
                    nivel: 'info',
                    item: item.descricao_item,
                    mensagem: `BDI não aplicado em "${item.descricao_item}" porque o preço já inclui BDI.`,
                });
            } else {
                const fatorBdi = parseDecimalToScaled('1') + (bdiPct / 100n);
                precoUnitReaj = multiplyDecimal(precoUnitReaj, fatorBdi);
                bdiAplicadoStr = formatScaled(bdiPct, 2);
            }
        }

        const subtotalLinha = roundScaledHalfUp(multiplyDecimal(qtdEfetiva, precoUnitReaj), 2);
        subtotaisScaled.push(subtotalLinha);

        linhasMemoria.push({
            item: item.descricao_item,
            unidade: item.unidade,
            fonte: preco.fonte,
            competencia: preco.competencia,
            regime: preco.regime || 'nao_aplicavel',
            quantidade: formatScaled(qtdEfetiva, 2),
            coeficiente: formatScaled(parseDecimalToScaled(coef), 4),
            preco_unitario: formatScaled(precoUnitReaj, 2),
            bdi_aplicado: bdiAplicadoStr,
            subtotal: formatScaled(subtotalLinha, 2),
            componentes_inclusos: componentesInclusos,
            vinculado_nao_somado: vinculadoNaoSomado,
        });
    }

    const totalScaled = roundScaledHalfUp(sumDecimals(subtotaisScaled), 2);

    return {
        natureza,
        composicao: {
            codigo: composicao.codigo,
            versao: composicao.versao || 1,
            descricao: composicao.descricao,
            unidade_medicao: composicao.unidade_medicao,
            grupo: composicao.grupo,
        },
        variaveis: variaveisResolvidas,
        parametros_aplicados: {
            empolamento: fatorEmp ? String(fatorEmp) : null,
            regime_encargos: bdiCfg?.regime_encargos || null,
            bdi_percentual: bdiPermitidoNaNatureza ? formatScaled(bdiPct, 2) : '0.00',
            reajuste: reajuste ? { ...reajuste } : null,
        },
        linhas: linhasMemoria,
        total: formatScaled(totalScaled, 2),
        alertas,
        arredondamento: '2 casas decimais por linha e no total (ROUND_HALF_UP)',
    };
}
