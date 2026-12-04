import { supabase } from '../supabase.js';
import { calcularValoracao } from './motorCalculo.js';
import { registrarAuditoria } from './referenciaisService.js';
import { formatScaled, sumDecimals, toNumericString } from './decimalMath.js';

/**
 * Totaliza valorações estritamente por natureza (DANO, PREJ, RESP, DESP),
 * SEM total geral e separando valores validados (oficiais) de não validados.
 */
export function totalizarPorNatureza(valoracoes = []) {
    const initBucket = () => ({
        validado: '0.00',
        nao_validado: '0.00',
        itens_validados: 0,
        itens_nao_validados: 0,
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

    for (const v of valoracoes) {
        if (!v || v.status_ciclo === 'revogada') continue;
        if (!buckets[v.natureza]) continue;
        if (v.maturidade === 'validado' && v.status_ciclo === 'validada') {
            acc[v.natureza].validado.push(v.valor_total ?? '0');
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

    return buckets;
}

/**
 * Cria uma valoração calculada por composição com snapshot imutável e memória JSON.
 * Suporta idempotência por `chaveIdempotencia`.
 */
export async function criarValoracaoComCalculo({
    tenantId,
    chaveIdempotencia = null,
    natureza,
    composicao,
    itens = [],
    quantitativos = {},
    precosPorItem = {},
    parametros = {},
    reajuste = null,
    justificativaBdiResp = '',
    lancamentosRelacionados = [],
    recursoId = null,
    origemSistema = 'AVULSA',
    origemTipo = null,
    origemId = null,
    eventoNome = null,
    descricao = null,
    documentoComprobatorio = null,
    pagamentoConfirmado = false,
    pagamentoDocumento = null,
    pagamentoData = null,
    usuarioId = null,
    usuarioNome = null,
    dataCalculo = new Date().toISOString().slice(0, 10),
}) {
    if (chaveIdempotencia) {
        const { data: existente } = await supabase
            .from('refprecos_valoracoes')
            .select('*, memoria:refprecos_valoracao_memorias(*), snapshot:refprecos_valoracao_snapshots(*)')
            .eq('tenant_id', tenantId)
            .eq('chave_idempotencia', chaveIdempotencia)
            .maybeSingle();

        if (existente) {
            return { valoracao: existente, idempotente: true };
        }
    }

    const memoria = calcularValoracao({
        composicao,
        itens,
        quantitativos,
        precosPorItem,
        parametros,
        natureza,
        dataCalculo,
        reajuste,
        justificativaBdiResp,
        lancamentosRelacionados,
    });

    const { data: valoracao, error: valErr } = await supabase
        .from('refprecos_valoracoes')
        .insert({
            tenant_id: tenantId,
            chave_idempotencia: chaveIdempotencia,
            natureza,
            maturidade: 'estimado',
            status_ciclo: 'rascunho',
            versao: 1,
            recurso_id: recursoId,
            composicao_id: composicao.id || null,
            composicao_codigo: composicao.codigo,
            composicao_versao: composicao.versao || 1,
            origem_sistema: origemSistema,
            origem_tipo: origemTipo,
            origem_id: origemId,
            evento_nome: eventoNome,
            descricao: descricao || composicao.descricao,
            valor_total: memoria.total,
            documento_comprobatorio: documentoComprobatorio,
            pagamento_confirmado: natureza === 'DESP' ? Boolean(pagamentoConfirmado) : false,
            pagamento_documento: natureza === 'DESP' ? pagamentoDocumento : null,
            pagamento_data: natureza === 'DESP' ? pagamentoData : null,
            criado_por: usuarioId,
            criado_por_nome: usuarioNome,
        })
        .select()
        .single();

    if (valErr) throw valErr;

    const quantRows = Object.entries(quantitativos)
        .filter(([, v]) => v !== null && v !== undefined && v !== '')
        .map(([variavel, valor]) => ({
            valoracao_id: valoracao.id,
            tenant_id: tenantId,
            variavel,
            valor: toNumericString(valor, 4),
        }));

    if (quantRows.length > 0) {
        const { error: qErr } = await supabase
            .from('refprecos_valoracao_quantitativos')
            .insert(quantRows);
        if (qErr) throw qErr;
    }

    const { error: snapErr } = await supabase
        .from('refprecos_valoracao_snapshots')
        .insert({
            valoracao_id: valoracao.id,
            tenant_id: tenantId,
            composicao_snapshot: composicao,
            precos_snapshot: Object.entries(precosPorItem).map(([k, p]) => ({ item: k, ...p })),
            parametros_snapshot: memoria.parametros_aplicados,
        });
    if (snapErr) throw snapErr;

    const { error: memErr } = await supabase
        .from('refprecos_valoracao_memorias')
        .insert({
            valoracao_id: valoracao.id,
            tenant_id: tenantId,
            memoria_json: memoria,
            alertas_json: memoria.alertas || [],
        });
    if (memErr) throw memErr;

    await registrarAuditoria({
        tenantId,
        entidade: 'refprecos_valoracoes',
        entidadeId: valoracao.id,
        acao: 'CRIAR',
        usuarioId,
        usuarioNome,
        dadosNovos: { natureza, composicao: composicao.codigo, valor_total: memoria.total },
    });

    return { valoracao, memoria, idempotente: false };
}

/**
 * Cria uma estimativa preliminar (sem composição do catálogo; obrigatória para PREJ na v1).
 */
export async function criarEstimativaPreliminar({
    tenantId,
    chaveIdempotencia = null,
    natureza,
    metodologia,
    quantitativosTexto = '',
    justificativa,
    valorEstimado,
    origemSistema = 'AVULSA',
    origemTipo = null,
    origemId = null,
    eventoNome = null,
    descricao = null,
    documentoComprobatorio = null,
    usuarioId = null,
    usuarioNome = null,
}) {
    if (!metodologia || !String(metodologia).trim()) {
        throw new Error('Metodologia obrigatória para estimativa preliminar.');
    }
    if (!justificativa || !String(justificativa).trim()) {
        throw new Error('Justificativa obrigatória para estimativa preliminar.');
    }

    if (chaveIdempotencia) {
        const { data: existente } = await supabase
            .from('refprecos_valoracoes')
            .select('*')
            .eq('tenant_id', tenantId)
            .eq('chave_idempotencia', chaveIdempotencia)
            .maybeSingle();
        if (existente) return { valoracao: existente, idempotente: true };
    }

    const valorFormatado = toNumericString(valorEstimado, 2);

    const { data: valoracao, error: valErr } = await supabase
        .from('refprecos_valoracoes')
        .insert({
            tenant_id: tenantId,
            chave_idempotencia: chaveIdempotencia,
            natureza,
            maturidade: 'preliminar',
            status_ciclo: 'rascunho',
            versao: 1,
            origem_sistema: origemSistema,
            origem_tipo: origemTipo,
            origem_id: origemId,
            evento_nome: eventoNome,
            descricao: descricao || 'Estimativa preliminar',
            valor_total: valorFormatado,
            documento_comprobatorio: documentoComprobatorio,
            criado_por: usuarioId,
            criado_por_nome: usuarioNome,
        })
        .select()
        .single();

    if (valErr) throw valErr;

    const { error: estErr } = await supabase
        .from('refprecos_valoracao_estimativas_preliminares')
        .insert({
            valoracao_id: valoracao.id,
            tenant_id: tenantId,
            metodologia,
            quantitativos_texto: quantitativosTexto,
            justificativa,
            valor_estimado: valorFormatado,
        });
    if (estErr) throw estErr;

    const memoriaPreliminar = {
        natureza,
        maturidade: 'preliminar',
        estimativa_preliminar: { metodologia, quantitativos_texto: quantitativosTexto, justificativa },
        total: valorFormatado,
        linhas: [],
        alertas: [{ tipo: 'ESTIMATIVA_PRELIMINAR', nivel: 'info', mensagem: 'Estimativa preliminar: não compõe relatório oficial até validação técnica.' }],
    };

    await supabase.from('refprecos_valoracao_memorias').insert({
        valoracao_id: valoracao.id,
        tenant_id: tenantId,
        memoria_json: memoriaPreliminar,
        alertas_json: memoriaPreliminar.alertas,
    });

    await registrarAuditoria({
        tenantId,
        entidade: 'refprecos_valoracoes',
        entidadeId: valoracao.id,
        acao: 'CRIAR_PRELIMINAR',
        usuarioId,
        usuarioNome,
        dadosNovos: { natureza, valor_total: valorFormatado },
    });

    return { valoracao, memoria: memoriaPreliminar, idempotente: false };
}

/**
 * Validação humana obrigatória: preenche validado_por, validado_em,
 * promove maturidade para 'validado' e grava evento no outbox transacional.
 */
export async function validarValoracao({ valoracaoId, validadoPor, validadoPorNome }) {
    if (!validadoPor || !validadoPorNome) {
        throw new Error('Validação humana obrigatória: informe validadoPor e validadoPorNome.');
    }

    const agora = new Date().toISOString();
    const { data: valoracao, error: updErr } = await supabase
        .from('refprecos_valoracoes')
        .update({
            maturidade: 'validado',
            status_ciclo: 'validada',
            validado_por: validadoPor,
            validado_por_nome: validadoPorNome,
            validado_em: agora,
        })
        .eq('id', valoracaoId)
        .neq('status_ciclo', 'revogada')
        .select()
        .single();

    if (updErr) throw updErr;

    // Outbox transacional (falha na entrega posterior nunca reverte a validação)
    const payload = {
        schema_version: '1.0.0',
        evento: 'valoracao.validada',
        valoracao_id: valoracao.id,
        tenant_id: valoracao.tenant_id,
        versao: valoracao.versao,
        natureza: valoracao.natureza,
        maturidade: valoracao.maturidade,
        valor_total: valoracao.valor_total,
        origem_sistema: valoracao.origem_sistema,
        origem_tipo: valoracao.origem_tipo,
        origem_id: valoracao.origem_id,
        validado_por: valoracao.validado_por,
        validado_por_nome: valoracao.validado_por_nome,
        validado_em: valoracao.validado_em,
    };

    await supabase.from('refprecos_outbox_eventos').insert({
        tenant_id: valoracao.tenant_id,
        evento_tipo: 'valoracao.validada',
        agregado_id: valoracao.id,
        payload,
        status: 'pendente',
    });

    await registrarAuditoria({
        tenantId: valoracao.tenant_id,
        entidade: 'refprecos_valoracoes',
        entidadeId: valoracao.id,
        acao: 'VALIDAR',
        usuarioId: validadoPor,
        usuarioNome: validadoPorNome,
        dadosNovos: { status_ciclo: 'validada', validado_em: agora },
    });

    return valoracao;
}

/**
 * Revoga uma valoração (ex.: antes de emitir versão corrigida) e publica evento no outbox.
 */
export async function revogarValoracao({ valoracaoId, revogadoPor, revogadoPorNome, motivo }) {
    if (!revogadoPor || !motivo) {
        throw new Error('Revogação exige responsável e motivo.');
    }
    const agora = new Date().toISOString();
    const { data: valoracao, error } = await supabase
        .from('refprecos_valoracoes')
        .update({
            status_ciclo: 'revogada',
            revogado_por: revogadoPor,
            revogado_por_nome: revogadoPorNome,
            revogado_em: agora,
            motivo_revogacao: motivo,
        })
        .eq('id', valoracaoId)
        .select()
        .single();

    if (error) throw error;

    await supabase.from('refprecos_outbox_eventos').insert({
        tenant_id: valoracao.tenant_id,
        evento_tipo: 'valoracao.revogada',
        agregado_id: valoracao.id,
        payload: {
            schema_version: '1.0.0',
            evento: 'valoracao.revogada',
            valoracao_id: valoracao.id,
            tenant_id: valoracao.tenant_id,
            versao: valoracao.versao,
            origem_sistema: valoracao.origem_sistema,
            origem_tipo: valoracao.origem_tipo,
            origem_id: valoracao.origem_id,
            motivo_revogacao: motivo,
            revogado_em: agora,
        },
        status: 'pendente',
    });

    await registrarAuditoria({
        tenantId: valoracao.tenant_id,
        entidade: 'refprecos_valoracoes',
        entidadeId: valoracao.id,
        acao: 'REVOGAR',
        usuarioId: revogadoPor,
        usuarioNome: revogadoPorNome,
        detalhes: motivo,
    });

    return valoracao;
}

/**
 * Processa eventos pendentes do outbox com retry exponencial e dead-letter.
 * @param {Function} entregarFn - async (evento) => void
 */
export async function processarOutboxEventos(entregarFn) {
    const agora = new Date().toISOString();
    const { data: pendentes, error } = await supabase
        .from('refprecos_outbox_eventos')
        .select('*')
        .eq('status', 'pendente')
        .lte('proxima_tentativa_em', agora)
        .order('created_at', { ascending: true })
        .limit(50);

    if (error) throw error;

    const resultados = { entregues: 0, retentativas: 0, dead_letter: 0 };

    for (const ev of pendentes || []) {
        try {
            await entregarFn(ev);
            await supabase
                .from('refprecos_outbox_eventos')
                .update({ status: 'entregue', entregue_em: new Date().toISOString() })
                .eq('id', ev.id);
            resultados.entregues += 1;
        } catch (err) {
            const novasTentativas = (ev.tentativas || 0) + 1;
            const dead = novasTentativas >= (ev.max_tentativas || 5);
            const backoffMs = Math.min(60000 * Math.pow(2, novasTentativas), 3600000);
            await supabase
                .from('refprecos_outbox_eventos')
                .update({
                    tentativas: novasTentativas,
                    status: dead ? 'dead_letter' : 'pendente',
                    proxima_tentativa_em: new Date(Date.now() + backoffMs).toISOString(),
                    ultimo_erro: err.message,
                })
                .eq('id', ev.id);
            if (dead) resultados.dead_letter += 1;
            else resultados.retentativas += 1;
        }
    }

    return resultados;
}
