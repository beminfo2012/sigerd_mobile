import { supabase } from '../../../supabase.js';
import { totalizarPorNatureza } from '../../../refprecos/valoracoesService.js';

/**
 * Camada Anticorrupção (único ponto do REDAP que conhece o módulo refprecos).
 * - Consome /api/refprecos/v1/valoracoes ou grava/lê snapshots locais em redap_refprecos_snapshots.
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
            snapshots: [],
            totais: totalizarPorNatureza([]),
        };
    }

    try {
        const params = new URLSearchParams({
            origem_sistema: 'REDAP',
            origem_tipo: origemTipo,
            origem_id: String(eventoId),
        });
        const headers = {};
        if (accessToken) headers.Authorization = `Bearer ${accessToken}`;

        const resp = await fetch(`/api/refprecos/v1/valoracoes?${params.toString()}`, { headers });
        if (!resp.ok) {
            throw new Error(`HTTP ${resp.status}`);
        }
        const json = await resp.json();
        const valoracoes = json.valoracoes || [];

        // Sincroniza snapshots das valorações validadas no lado do REDAP
        for (const v of valoracoes) {
            if (v.status_ciclo === 'validada' && v.maturidade === 'validado') {
                await supabase.from('redap_refprecos_snapshots').upsert(
                    {
                        tenant_id: tenantId,
                        evento_id: eventoId,
                        valoracao_id: v.id,
                        versao: v.versao || 1,
                        natureza: v.natureza,
                        maturidade: v.maturidade,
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
            totais: json.totais_por_natureza || totalizarPorNatureza(valoracoes),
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
            snapshots,
            totais: totalizarPorNatureza(
                snapshots.map((s) => ({
                    natureza: s.natureza,
                    maturidade: s.maturidade,
                    status_ciclo: s.maturidade === 'validado' ? 'validada' : 'rascunho',
                    valor_total: s.valor_total,
                }))
            ),
        };
    }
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
