/**
 * Helpers puros para fila de atendimento, agrupamento por localidade
 * e resolução da "Próxima ação" no módulo de Ocorrências.
 */

export function formatarPrazoBR(prazo) {
    if (!prazo) return null;
    const str = String(prazo).trim();
    if (!str) return null;
    const iso = str.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (iso) return `${iso[3]}/${iso[2]}/${iso[1]}`;
    const br = str.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
    if (br) return str;
    const d = new Date(str);
    if (!Number.isNaN(d.getTime())) {
        return d.toLocaleDateString('pt-BR');
    }
    return str;
}

/**
 * Agrupa ocorrências por localidade (`bairro`), ordenando os grupos alfabeticamente
 * e colocando registros sem localidade em "Localidade não informada" ao final.
 * Preserva a ordem relativa das ocorrências dentro de cada grupo.
 */
export function agruparOcorrenciasPorLocalidade(lista = []) {
    const SEM_LOCALIDADE = 'Localidade não informada';
    const gruposMap = new Map();

    for (const item of lista) {
        const loc = item?.bairro ? String(item.bairro).trim() : '';
        const chave = loc || SEM_LOCALIDADE;
        if (!gruposMap.has(chave)) {
            gruposMap.set(chave, []);
        }
        gruposMap.get(chave).push(item);
    }

    const chavesOrdenadas = Array.from(gruposMap.keys()).sort((a, b) => {
        if (a === SEM_LOCALIDADE) return 1;
        if (b === SEM_LOCALIDADE) return -1;
        return a.localeCompare(b, 'pt-BR', { sensitivity: 'base' });
    });

    return chavesOrdenadas.map((localidade) => ({
        localidade,
        itens: gruposMap.get(localidade),
    }));
}

/**
 * Resolve a providência vigente ("Próxima ação") a partir dos campos estruturados
 * da ocorrência e/ou encaminhamentos/despachos existentes.
 */
export function resolverProximaAcao(ocorrencia = {}, despachos = []) {
    if (!ocorrencia) {
        return { providencia: null, unidade: null, prazo: null, origem: null };
    }

    const provExplicita = ocorrencia.proxima_acao_providencia
        ? String(ocorrencia.proxima_acao_providencia).trim()
        : '';

    if (provExplicita) {
        const unidadeExplicita = ocorrencia.proxima_acao_unidade
            ? String(ocorrencia.proxima_acao_unidade).trim()
            : '';
        const fallbackUnidade = ocorrencia.orgao_destino
            ? String(ocorrencia.orgao_destino).trim()
            : '';
        const prazoFormatado = formatarPrazoBR(ocorrencia.proxima_acao_prazo);
        return {
            providencia: provExplicita,
            unidade: unidadeExplicita || fallbackUnidade || null,
            prazo: prazoFormatado,
            origem: 'explicita',
        };
    }

    // Fallback para encaminhamento estruturado (despacho mais recente ou encaminhamento da ocorrência)
    const listaDesp = Array.isArray(despachos) ? despachos : [];
    if (listaDesp.length > 0) {
        const maisRecente = [...listaDesp].sort((a, b) => {
            const da = new Date(a.createdAt || a.created_at || a.dataEmissao || 0).getTime();
            const db = new Date(b.createdAt || b.created_at || b.dataEmissao || 0).getTime();
            return db - da;
        })[0];
        const provDesp = String(maisRecente.conteudo || maisRecente.assunto || maisRecente.tipoDespacho || '').trim();
        if (provDesp) {
            const dest = Array.isArray(maisRecente.destino)
                ? maisRecente.destino.filter(Boolean).join(', ')
                : String(maisRecente.destino || '').trim();
            return {
                providencia: provDesp,
                unidade: dest || null,
                prazo: formatarPrazoBR(maisRecente.prazo || ocorrencia.proxima_acao_prazo),
                origem: 'despacho',
            };
        }
    }

    if (ocorrencia.encaminhada && ocorrencia.observacao_encaminhamento) {
        return {
            providencia: String(ocorrencia.observacao_encaminhamento).trim(),
            unidade: String(ocorrencia.orgao_solicitado || ocorrencia.orgao_destino || '').trim() || null,
            prazo: formatarPrazoBR(ocorrencia.proxima_acao_prazo),
            origem: 'encaminhamento',
        };
    }

    return { providencia: null, unidade: null, prazo: null, origem: null };
}
