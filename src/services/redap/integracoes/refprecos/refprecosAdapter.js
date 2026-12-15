import { supabase } from '../../../supabase.js';
import { totalizarPorNatureza } from '../../../refprecos/totalizador.js';

/**
 * Camada Anticorrupção (único ponto do REDAP que conhece o módulo refprecos).
 * - Consome /api/refprecos/v1/valoracoes (ou consulta direta autenticada em refprecos_valoracoes)
 *   e sincroniza snapshots locais em redap_refprecos_snapshots.
 * - Garante degradação graciosa se o módulo refprecos estiver indisponível ou desabilitado.
 */

export async function buscarValoracoesParaRedap({
    tenantId,
    eventoId,
    origemTipo = 'evento',
    accessToken = null,
    moduloHabilitado = true,
}) {
    if (!moduloHabilitado) {
        return {
            disponivel: false,
            motivo: 'Módulo de Referenciais de Preços desabilitado para este município.',
            valoracoes: [],
            snapshots: [],
            totais: totalizarPorNatureza([]),
        };
    }

    try {
        let valoracoes = null;
        let token = accessToken;
        if (!token && supabase?.auth?.getSession) {
            const { data: sessData } = await supabase.auth.getSession();
            token = sessData?.session?.access_token || null;
        }

        if (token) {
            try {
                const params = new URLSearchParams({
                    origem_sistema: 'REDAP',
                    origem_tipo: origemTipo,
                    origem_id: String(eventoId),
                });
                const resp = await fetch(`/api/refprecos/v1/valoracoes?${params.toString()}`, {
                    headers: { Authorization: `Bearer ${token}` },
                });
                const raw = await resp.text();
                if (resp.ok) {
                    const json = JSON.parse(raw);
                    if (Array.isArray(json.valoracoes) && json.valoracoes.length > 0) {
                        valoracoes = json.valoracoes;
                    }
                }
            } catch {
                valoracoes = null;
            }
        }

        if (valoracoes === null) {
            const { data, error } = await supabase
                .from('refprecos_valoracoes')
                .select('*')
                .eq('origem_sistema', 'REDAP')
                .eq('origem_id', String(eventoId))
                .order('created_at', { ascending: false });
            if (error) throw error;
            valoracoes = data || [];
        }

        // Sincroniza snapshots das valorações validadas no lado do REDAP
        for (const v of valoracoes) {
            if (v.status_ciclo === 'validada' && v.maturidade === 'validado') {
                await supabase.from('redap_refprecos_snapshots').upsert(
                    {
                        tenant_id: tenantId || v.tenant_id,
                        evento_id: eventoId,
                        relatorio_id: v.relatorio_id || null,
                        item_origem_id: v.item_origem_id || null,
                        item_origem_tipo: v.item_origem_tipo || null,
                        valoracao_id: v.id,
                        versao: v.versao || 1,
                        natureza: v.natureza,
                        maturidade: v.maturidade,
                        status_ciclo: v.status_ciclo,
                        recurso_id: v.recurso_id || null,
                        valor_manual_prevalece: v.valor_manual_prevalece ?? null,
                        valor_total: v.valor_total,
                        composicao_codigo: v.composicao_codigo,
                        descricao: v.descricao,
                        validado_por_nome: v.validado_por_nome,
                        validado_em: v.validado_em,
                        memoria_url: `/api/refprecos/v1/valoracoes-memoria?id=${v.id}`,
                        snapshot_json: v,
                        reconciliado: true,
                    },
                    { onConflict: 'tenant_id,valoracao_id,versao' }
                );
            }
        }

        return {
            disponivel: true,
            valoracoes,
            totais: totalizarPorNatureza(valoracoes),
        };
    } catch (err) {
        // Degradação graciosa: lê snapshots locais já importados no REDAP
        const { data: locais } = await supabase
            .from('redap_refprecos_snapshots')
            .select('*')
            .eq('evento_id', eventoId)
            .order('importado_em', { ascending: false });

        const snapshots = locais || [];
        return {
            disponivel: false,
            motivo: `Valoração indisponível no momento (${err.message}). Exibindo snapshots locais salvos.`,
            valoracoes: [],
            snapshots,
            totais: totalizarPorNatureza(
                snapshots.map((s) => ({
                    natureza: s.natureza,
                    maturidade: s.maturidade,
                    status_ciclo: s.status_ciclo || (s.maturidade === 'validado' ? 'validada' : 'rascunho'),
                    recurso_id: s.recurso_id,
                    valor_total: s.valor_total,
                }))
            ),
        };
    }
}

/**
 * Consolida valorações validadas com itens do relatório, respeitando:
 * - Inclusão única por valoração validada (exclui rascunhos, devolvidas, revogadas e preliminares do total oficial)
 * - Regra de conflito quando o item já possui valor manual (exige decisão `valor_manual_prevalece`)
 * - Regra de sobreposição RESP × DESP via totalizarPorNatureza
 */
export function consolidarValoracoesRedap(valoracoes = [], itensManuaisPorId = {}) {
    const ativas = valoracoes.filter((v) => v && v.status_ciclo !== 'revogada');
    const validadasUnicas = [];
    const idsVistos = new Set();
    const conflitosManuais = [];
    const naoValidadas = [];

    for (const v of ativas) {
        if (v.status_ciclo === 'validada' && v.maturidade === 'validado') {
            if (idsVistos.has(v.id)) continue;
            idsVistos.add(v.id);

            const valorManual = v.item_origem_id ? itensManuaisPorId[v.item_origem_id] : undefined;
            if (valorManual !== undefined && Number(valorManual) > 0 && v.valor_manual_prevalece === null) {
                conflitosManuais.push({
                    valoracao_id: v.id,
                    item_origem_id: v.item_origem_id,
                    valor_manual: valorManual,
                    valor_valoracao: v.valor_total,
                    motivo: 'Item possui valor manual anterior; gestor deve definir qual prevalece.',
                });
                continue;
            }
            if (v.valor_manual_prevalece === true) {
                continue;
            }
            validadasUnicas.push(v);
        } else {
            naoValidadas.push(v);
        }
    }

    return {
        validadas: validadasUnicas,
        nao_validadas: naoValidadas,
        conflitos_manuais: conflitosManuais,
        totais: totalizarPorNatureza([...validadasUnicas, ...naoValidadas]),
    };
}

/**
 * Registro manual de estimativa preliminar no REDAP quando o módulo refprecos está indisponível.
 * Marcado para reconciliação posterior.
 */
export async function registrarEstimativaContingenciaRedap({
    tenantId,
    eventoId,
    natureza,
    valorTotal,
    descricao,
    metodologia,
    justificativa,
    usuarioNome,
}) {
    const fallbackId = `contingencia-${Date.now()}`;
    const { data, error } = await supabase
        .from('redap_refprecos_snapshots')
        .insert({
            tenant_id: tenantId,
            evento_id: eventoId,
            valoracao_id: fallbackId,
            versao: 1,
            natureza,
            maturidade: 'preliminar',
            status_ciclo: 'rascunho',
            valor_total: valorTotal,
            descricao,
            validado_por_nome: usuarioNome,
            snapshot_json: { metodologia, justificativa, contingencia: true },
            estimativa_manual_fallback: true,
            reconciliado: false,
        })
        .select()
        .single();

    if (error) throw error;
    return data;
}
