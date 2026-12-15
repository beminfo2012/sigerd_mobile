import { supabase } from '../supabase.js';
import { calcularValoracao } from './motorCalculo.js';
import { registrarAuditoria } from './referenciaisService.js';
import { formatScaled, sumDecimals, toNumericString } from './decimalMath.js';
import { totalizarPorNatureza } from './totalizador.js';

export { totalizarPorNatureza };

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
    recursoVinculadoDescricao = null,
    origemSistema = 'AVULSA',
    origemTipo = null,
    origemId = null,
    relatorioId = null,
    itemOrigemId = null,
    itemOrigemTipo = null,
    eventoNome = null,
    descricao = null,
    documentoComprobatorio = null,
    pagamentoConfirmado = false,
    pagamentoDocumento = null,
    pagamentoData = null,
    usuarioId = null,
    usuarioNome = null,
    dataCalculo = new Date().toISOString().slice(0, 10),
    permitirPendencias = true,
    modoComposicao = null,
    recursosMedidos = null,
    justificativaAjuste = null,
    versao = 1,
    valoracaoAnteriorId = null,
    convertidaDePreliminarId = null,
    valorManualPrevalece = null,
    fatorComprometimento = '1',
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
        permitirPendencias,
        modoComposicao,
        recursosMedidos,
        fatorComprometimento,
    });

    const { data: valoracao, error: valErr } = await supabase
        .from('refprecos_valoracoes')
        .insert({
            tenant_id: tenantId,
            chave_idempotencia: chaveIdempotencia,
            natureza,
            maturidade: 'estimado',
            status_ciclo: 'rascunho',
            versao,
            valoracao_anterior_id: valoracaoAnteriorId,
            convertida_de_preliminar_id: convertidaDePreliminarId,
            recurso_id: recursoId,
            recurso_vinculado_descricao: recursoVinculadoDescricao,
            composicao_id: composicao.id || null,
            composicao_codigo: composicao.codigo,
            composicao_versao: composicao.versao || 1,
            modo_composicao: memoria.modo_composicao || 'padronizada',
            justificativa_ajuste: justificativaAjuste,
            origem_sistema: origemSistema,
            origem_tipo: origemTipo,
            origem_id: origemId,
            relatorio_id: relatorioId,
            item_origem_id: itemOrigemId,
            item_origem_tipo: itemOrigemTipo,
            evento_nome: eventoNome,
            descricao: descricao || composicao.descricao,
            valor_total: memoria.total,
            documento_comprobatorio: documentoComprobatorio,
            pagamento_confirmado: natureza === 'DESP' ? Boolean(pagamentoConfirmado) : false,
            pagamento_documento: natureza === 'DESP' ? pagamentoDocumento : null,
            pagamento_data: natureza === 'DESP' ? pagamentoData : null,
            valor_manual_prevalece: valorManualPrevalece,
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
            precos_snapshot: recursosMedidos
                ? recursosMedidos.map((r) => ({ item: r.descricao, ...r }))
                : Object.entries(precosPorItem).map(([k, p]) => ({ item: k, ...p })),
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
    relatorioId = null,
    itemOrigemId = null,
    itemOrigemTipo = null,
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
            relatorio_id: relatorioId,
            item_origem_id: itemOrigemId,
            item_origem_tipo: itemOrigemTipo,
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

    // Buscar valoração e memória atual para impedir validação com pendências ou duplicidade
    const { data: atual, error: fetchErr } = await supabase
        .from('refprecos_valoracoes')
        .select('*, memoria:refprecos_valoracao_memorias(memoria_json)')
        .eq('id', valoracaoId)
        .single();

    if (fetchErr) throw fetchErr;
    if (atual.status_ciclo === 'revogada') {
        throw new Error('Valoração revogada não pode ser validada.');
    }
    if (atual.status_ciclo === 'validada' && atual.maturidade === 'validado') {
        // Idempotente: já validada, não duplica outbox nem evento
        return atual;
    }

    const memJson = Array.isArray(atual.memoria) ? atual.memoria[0]?.memoria_json : atual.memoria?.memoria_json;
    if (atual.maturidade !== 'preliminar' && memJson) {
        if (memJson.apto_para_validacao === false || (Array.isArray(memJson.pendencias_preco) && memJson.pendencias_preco.length > 0)) {
            throw new Error('Validação bloqueada: existem insumos com preço pendente na memória de cálculo.');
        }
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
        .neq('status_ciclo', 'validada')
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

    // Propagação automática para o item do relatório setorial REDAP vinculado (quando aplicável)
    if (
        valoracao.origem_sistema === 'REDAP' &&
        valoracao.item_origem_id &&
        valoracao.valor_manual_prevalece !== true &&
        /^[0-9a-f-]{36}$/i.test(String(valoracao.item_origem_id))
    ) {
        try {
            const valNum = Number(valoracao.valor_total || 0);
            if (valoracao.item_origem_tipo === 'dano') {
                await supabase.from('redap_danos').update({ valor_estimado: valNum }).eq('id', valoracao.item_origem_id);
            } else if (valoracao.item_origem_tipo === 'prejuizo') {
                await supabase.from('redap_prejuizos').update({ valor_estimado: valNum }).eq('id', valoracao.item_origem_id);
            } else if (valoracao.item_origem_tipo === 'despesa') {
                await supabase.from('redap_despesas').update({ valor: valNum }).eq('id', valoracao.item_origem_id);
            }
        } catch (propErr) {
            console.warn('[refprecos] Falha não-bloqueante ao propagar valor para item REDAP:', propErr.message);
        }
    }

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

/**
 * Envia uma valoração (rascunho ou devolvida) para revisão técnica.
 */
export async function enviarParaRevisao({ valoracaoId, usuarioId, usuarioNome }) {
    if (!usuarioId || !usuarioNome) {
        throw new Error('Informe usuário responsável pelo envio para revisão.');
    }
    const { data: atual, error: fetchErr } = await supabase
        .from('refprecos_valoracoes')
        .select('*, memoria:refprecos_valoracao_memorias(memoria_json)')
        .eq('id', valoracaoId)
        .single();
    if (fetchErr) throw fetchErr;
    if (atual.status_ciclo === 'revogada' || atual.status_ciclo === 'validada') {
        throw new Error(`Valoração no estado "${atual.status_ciclo}" não pode ser enviada para revisão.`);
    }
    const memJson = Array.isArray(atual.memoria) ? atual.memoria[0]?.memoria_json : atual.memoria?.memoria_json;
    if (atual.maturidade !== 'preliminar' && memJson && (memJson.apto_para_validacao === false || memJson.pendencias_preco?.length > 0)) {
        throw new Error('Envio bloqueado: vincule todos os preços pendentes antes de enviar para revisão.');
    }

    const agora = new Date().toISOString();
    const { data: valoracao, error } = await supabase
        .from('refprecos_valoracoes')
        .update({
            status_ciclo: 'em_validacao',
            enviado_revisao_por: usuarioId,
            enviado_revisao_por_nome: usuarioNome,
            enviado_revisao_em: agora,
        })
        .eq('id', valoracaoId)
        .select()
        .single();
    if (error) throw error;

    await registrarAuditoria({
        tenantId: valoracao.tenant_id,
        entidade: 'refprecos_valoracoes',
        entidadeId: valoracao.id,
        acao: 'ENVIAR_REVISAO',
        usuarioId,
        usuarioNome,
        dadosNovos: { status_ciclo: 'em_validacao', enviado_revisao_em: agora },
    });

    return valoracao;
}

/**
 * Devolve uma valoração em revisão para correção, registrando responsável, data e motivo.
 */
export async function devolverValoracao({ valoracaoId, devolvidoPor, devolvidoPorNome, motivoDevolucao }) {
    if (!devolvidoPor || !devolvidoPorNome) {
        throw new Error('Devolução exige identificação do responsável.');
    }
    if (!motivoDevolucao || !String(motivoDevolucao).trim()) {
        throw new Error('Motivo da devolução é obrigatório.');
    }
    const agora = new Date().toISOString();
    const { data: valoracao, error } = await supabase
        .from('refprecos_valoracoes')
        .update({
            status_ciclo: 'devolvida',
            devolvido_por: devolvidoPor,
            devolvido_por_nome: devolvidoPorNome,
            devolvido_em: agora,
            motivo_devolucao: motivoDevolucao.trim(),
        })
        .eq('id', valoracaoId)
        .neq('status_ciclo', 'revogada')
        .select()
        .single();
    if (error) throw error;

    await registrarAuditoria({
        tenantId: valoracao.tenant_id,
        entidade: 'refprecos_valoracoes',
        entidadeId: valoracao.id,
        acao: 'DEVOLVER',
        usuarioId: devolvidoPor,
        usuarioNome: devolvidoPorNome,
        detalhes: motivoDevolucao.trim(),
        dadosNovos: { status_ciclo: 'devolvida', devolvido_em: agora },
    });

    return valoracao;
}

/**
 * Converte uma estimativa preliminar em cálculo completo no mesmo vínculo de origem,
 * revogando a preliminar para manter histórico e evitar dupla contagem.
 */
export async function converterPreliminarEmCalculo({
    preliminarId,
    usuarioId,
    usuarioNome,
    ...dadosCalculo
}) {
    const { data: prelim, error: pErr } = await supabase
        .from('refprecos_valoracoes')
        .select('*')
        .eq('id', preliminarId)
        .single();
    if (pErr) throw pErr;
    if (prelim.maturidade !== 'preliminar') {
        throw new Error('Apenas estimativas preliminares podem ser convertidas por esta ação.');
    }

    const res = await criarValoracaoComCalculo({
        ...dadosCalculo,
        tenantId: prelim.tenant_id,
        origemSistema: prelim.origem_sistema,
        origemTipo: prelim.origem_tipo,
        origemId: prelim.origem_id,
        relatorioId: prelim.relatorio_id,
        itemOrigemId: prelim.item_origem_id,
        itemOrigemTipo: prelim.item_origem_tipo,
        eventoNome: prelim.evento_nome,
        versao: (prelim.versao || 1) + 1,
        valoracaoAnteriorId: prelim.id,
        convertidaDePreliminarId: prelim.id,
        usuarioId,
        usuarioNome,
    });

    await revogarValoracao({
        valoracaoId: prelim.id,
        revogadoPor: usuarioId || prelim.criado_por,
        revogadoPorNome: usuarioNome || prelim.criado_por_nome || 'Sistema',
        motivo: `Convertida em cálculo completo (valoração ${res.valoracao.id})`,
    });

    return res;
}

/**
 * Define qual valor prevalece quando um item do relatório setorial já possui valor manual.
 */
export async function definirPrevalenciaManual({ valoracaoId, valorManualPrevalece, usuarioId, usuarioNome }) {
    const { data: valoracao, error } = await supabase
        .from('refprecos_valoracoes')
        .update({ valor_manual_prevalece: Boolean(valorManualPrevalece) })
        .eq('id', valoracaoId)
        .select()
        .single();
    if (error) throw error;

    await registrarAuditoria({
        tenantId: valoracao.tenant_id,
        entidade: 'refprecos_valoracoes',
        entidadeId: valoracao.id,
        acao: 'DEFINIR_PREVALENCIA_MANUAL',
        usuarioId,
        usuarioNome,
        dadosNovos: { valor_manual_prevalece: Boolean(valorManualPrevalece) },
    });

    return valoracao;
}
