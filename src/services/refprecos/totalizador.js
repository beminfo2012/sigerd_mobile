import { formatScaled, sumDecimals } from './decimalMath.js';

/**
 * Totaliza valorações estritamente por natureza (DANO, PREJ, RESP, DESP),
 * SEM total geral e separando valores validados (oficiais) de não validados.
 *
 * Também aplica a regra de sobreposição RESP × DESP quando ambos compartilham
 * o mesmo `recurso_id` (ou `recurso_vinculado_id`):
 * - RESP valora a mobilização de recursos; DESP valora o gasto efetivo comprovado.
 * - Quando há DESP validado vinculado ao mesmo recurso de um RESP, o valor de DESP
 *   já comprovado é abatido da consolidação de RESP (ou até o limite do RESP)
 *   para evitar dupla contagem, preservando o detalhamento de cada natureza.
 */
export function totalizarPorNatureza(valoracoes = []) {
    const initBucket = () => ({
        validado: '0.00',
        nao_validado: '0.00',
        itens_validados: 0,
        itens_nao_validados: 0,
        sobreposicao_abatida: '0.00',
    });

    const buckets = {
        DANO: initBucket(),
        PREJ: initBucket(),
        RESP: initBucket(),
        DESP: initBucket(),
    };

    const acc = {
        DANO: { validado: [], nao_validado: [] },
        PREJ: { validado: [], nao_validado: [] },
        RESP: { validado: [], nao_validado: [] },
        DESP: { validado: [], nao_validado: [] },
    };

    // Mapear DESP validado por recurso_id para evitar dupla contagem RESP x DESP
    const despPorRecurso = new Map();
    for (const v of valoracoes) {
        if (!v || v.status_ciclo === 'revogada') continue;
        if (v.natureza === 'DESP' && v.maturidade === 'validado' && v.status_ciclo === 'validada' && v.recurso_id) {
            const key = String(v.recurso_id).trim();
            if (!key) continue;
            const prev = despPorRecurso.get(key) || [];
            prev.push(v.valor_total ?? '0');
            despPorRecurso.set(key, prev);
        }
    }

    const despTotalPorRecurso = new Map();
    for (const [key, vals] of despPorRecurso.entries()) {
        despTotalPorRecurso.set(key, sumDecimals(vals));
    }

    const respAbatido = [];

    for (const v of valoracoes) {
        if (!v || v.status_ciclo === 'revogada') continue;
        if (!buckets[v.natureza]) continue;
        const isValidada = v.maturidade === 'validado' && v.status_ciclo === 'validada';
        if (isValidada) {
            let valorParaSomar = v.valor_total ?? '0';
            if (v.natureza === 'RESP' && v.recurso_id) {
                const key = String(v.recurso_id).trim();
                const despScaled = despTotalPorRecurso.get(key) || 0n;
                if (despScaled > 0n) {
                    const respScaled = sumDecimals([valorParaSomar]);
                    const abatimento = despScaled >= respScaled ? respScaled : despScaled;
                    const restante = respScaled - abatimento;
                    despTotalPorRecurso.set(key, despScaled - abatimento);
                    respAbatido.push(formatScaled(abatimento, 2));
                    valorParaSomar = formatScaled(restante, 2);
                }
            }
            acc[v.natureza].validado.push(valorParaSomar);
            buckets[v.natureza].itens_validados += 1;
        } else {
            acc[v.natureza].nao_validado.push(v.valor_total ?? '0');
            buckets[v.natureza].itens_nao_validados += 1;
        }
    }

    for (const nat of ['DANO', 'PREJ', 'RESP', 'DESP']) {
        buckets[nat].validado = formatScaled(sumDecimals(acc[nat].validado), 2);
        buckets[nat].nao_validado = formatScaled(sumDecimals(acc[nat].nao_validado), 2);
    }
    if (respAbatido.length > 0) {
        buckets.RESP.sobreposicao_abatida = formatScaled(sumDecimals(respAbatido), 2);
    }

    return buckets;
}
