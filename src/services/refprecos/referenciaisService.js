import { supabase } from '../supabase.js';
import { conferirItensImportacao } from './importacaoValidator.js';
import { toNumericString } from './decimalMath.js';

/**
 * Registra evento na trilha de auditoria do módulo refprecos.
 */
export async function registrarAuditoria({
    tenantId = null,
    entidade,
    entidadeId = null,
    acao,
    usuarioId = null,
    usuarioNome = null,
    dadosAnteriores = null,
    dadosNovos = null,
    detalhes = null,
}) {
    const { error } = await supabase.from('refprecos_auditoria').insert({
        tenant_id: tenantId,
        entidade,
        entidade_id: entidadeId,
        acao,
        usuario_id: usuarioId,
        usuario_nome: usuarioNome,
        dados_anteriores: dadosAnteriores,
        dados_novos: dadosNovos,
        detalhes,
    });
    if (error) {
        console.warn('[refprecos] Falha ao registrar auditoria:', error.message);
    }
}

/**
 * Lista referenciais ativos/históricos visíveis ao tenant atual (central + municipal).
 */
export async function listarReferenciais({ situacao = null, escopo = null } = {}) {
    let query = supabase
        .from('refprecos_referenciais')
        .select('*')
        .order('competencia', { ascending: false })
        .order('nome', { ascending: true });

    if (situacao) query = query.eq('situacao', situacao);
    if (escopo) query = query.eq('escopo', escopo);

    const { data, error } = await query;
    if (error) throw error;
    return data || [];
}

/**
 * Lista insumos com seus preços ativos mais recentes.
 */
export async function listarInsumos({ busca = '', tipo = '', escopo = '' } = {}) {
    let query = supabase
        .from('refprecos_insumos')
        .select(`
            *,
            precos:refprecos_precos(
                id, valor, custo_horario_produtivo, custo_horario_improdutivo,
                competencia, regime, situacao, inclui_operador, inclui_motorista,
                inclui_combustivel, inclui_lubrificantes, inclui_manutencao,
                inclui_depreciacao, inclui_encargos_sociais, inclui_bdi,
                justificativa, documento_origem,
                referencial:refprecos_referenciais(id, nome, orgao_responsavel, uf, competencia)
            )
        `)
        .eq('ativo', true)
        .order('codigo', { ascending: true })
        .limit(200);

    if (tipo) query = query.eq('tipo', tipo);
    if (escopo) query = query.eq('escopo', escopo);
    if (busca) {
        query = query.or(`codigo.ilike.%${busca}%,descricao.ilike.%${busca}%`);
    }

    const { data, error } = await query;
    if (error) throw error;
    return data || [];
}

/**
 * Cria um lote de importação em staging e executa a conferência automática.
 * Nada é publicado nesta etapa.
 */
export async function criarImportacaoStaging({
    tenantId = null,
    escopo = 'municipal',
    fonteTipo = 'planilha',
    nomeReferencial,
    orgaoResponsavel,
    uf = 'ES',
    competencia,
    regime = 'nao_aplicavel',
    arquivoNome = null,
    arquivoHash = null,
    justificativa = null,
    documentoOrigem = null,
    mapeamentoColunas = {},
    itens = [],
    usuarioId = null,
    usuarioNome = null,
}) {
    const { itens: conferidos, resumo } = conferirItensImportacao(itens, {
        escopo,
        competenciaPadrao: competencia,
        fontePadrao: nomeReferencial,
    });

    const { data: imp, error: impErr } = await supabase
        .from('refprecos_importacoes')
        .insert({
            tenant_id: escopo === 'central' ? null : tenantId,
            escopo,
            fonte_tipo: fonteTipo,
            nome_referencial: nomeReferencial,
            orgao_responsavel: orgaoResponsavel,
            uf,
            competencia,
            regime,
            arquivo_nome: arquivoNome,
            arquivo_hash: arquivoHash,
            justificativa,
            documento_origem: documentoOrigem,
            status: resumo.itens_erro === 0 ? 'conferida' : 'staging',
            total_itens: resumo.total_itens,
            itens_ok: resumo.itens_ok,
            itens_revisar: resumo.itens_revisar,
            itens_erro: resumo.itens_erro,
            mapeamento_colunas: mapeamentoColunas,
            resumo_conferencia: resumo,
            criado_por: usuarioId,
            criado_por_nome: usuarioNome,
        })
        .select()
        .single();

    if (impErr) throw impErr;

    if (conferidos.length > 0) {
        const rowsToInsert = conferidos.map((item) => ({
            importacao_id: imp.id,
            tenant_id: escopo === 'central' ? null : tenantId,
            escopo,
            linha_numero: item.linha_numero,
            codigo: item.codigo,
            descricao: item.descricao,
            unidade: item.unidade,
            tipo_insumo: item.tipo_insumo || 'material',
            valor: item.valor,
            custo_horario_produtivo: item.custo_horario_produtivo ? toNumericString(item.custo_horario_produtivo, 4) : null,
            custo_horario_improdutivo: item.custo_horario_improdutivo ? toNumericString(item.custo_horario_improdutivo, 4) : null,
            competencia: item.competencia,
            fonte: item.fonte,
            documento_origem: item.documento_origem,
            justificativa: item.justificativa,
            flags_inclusao: item.flags_inclusao || {},
            status_conferencia: item.status_conferencia,
            mensagens_validacao: item.mensagens_validacao,
        }));

        const { error: itemsErr } = await supabase
            .from('refprecos_importacao_itens')
            .insert(rowsToInsert);

        if (itemsErr) throw itemsErr;
    }

    await registrarAuditoria({
        tenantId: escopo === 'central' ? null : tenantId,
        entidade: 'refprecos_importacoes',
        entidadeId: imp.id,
        acao: 'IMPORTAR_STAGING',
        usuarioId,
        usuarioNome,
        dadosNovos: { nomeReferencial, competencia, resumo },
    });

    return { importacao: imp, itens: conferidos, resumo };
}

/**
 * Publica uma importação conferida (sem itens com status 'erro'):
 * 1. Arquiva versão anterior do referencial equivalente como 'historico' (sem alterar valorações antigas).
 * 2. Cria o novo referencial ativo.
 * 3. Faz upsert dos insumos necessários e cria novos registros em refprecos_precos (marcando preços anteriores do mesmo insumo+referencial como 'historico').
 */
export async function publicarImportacao({ importacaoId, usuarioId = null, usuarioNome = null }) {
    const { data: imp, error: impErr } = await supabase
        .from('refprecos_importacoes')
        .select('*')
        .eq('id', importacaoId)
        .single();

    if (impErr) throw impErr;
    if (imp.status === 'publicada') {
        throw new Error('Esta importação já foi publicada.');
    }

    const { data: itens, error: itensErr } = await supabase
        .from('refprecos_importacao_itens')
        .select('*')
        .eq('importacao_id', importacaoId)
        .neq('status_conferencia', 'ignorado')
        .order('linha_numero', { ascending: true });

    if (itensErr) throw itensErr;
    const itensComErro = (itens || []).filter((i) => i.status_conferencia === 'erro');
    if (itensComErro.length > 0) {
        throw new Error(`Existem ${itensComErro.length} item(ns) com erro de validação. Corrija ou ignore antes de publicar.`);
    }

    // Arquivar referencial ativo anterior com mesmo nome/escopo/tenant/uf/regime
    let prevQuery = supabase
        .from('refprecos_referenciais')
        .select('id, versao')
        .eq('escopo', imp.escopo)
        .eq('nome', imp.nome_referencial)
        .eq('uf', imp.uf)
        .eq('regime', imp.regime)
        .eq('situacao', 'ativo');

    if (imp.tenant_id) {
        prevQuery = prevQuery.eq('tenant_id', imp.tenant_id);
    } else {
        prevQuery = prevQuery.is('tenant_id', null);
    }

    const { data: prevRefs } = await prevQuery.limit(1);
    const prevRef = prevRefs && prevRefs.length > 0 ? prevRefs[0] : null;

    if (prevRef) {
        await supabase
            .from('refprecos_referenciais')
            .update({ situacao: 'historico' })
            .eq('id', prevRef.id);
    }

    const { data: novoRef, error: refErr } = await supabase
        .from('refprecos_referenciais')
        .insert({
            tenant_id: imp.tenant_id,
            escopo: imp.escopo,
            nome: imp.nome_referencial,
            orgao_responsavel: imp.orgao_responsavel,
            uf: imp.uf,
            competencia: imp.competencia,
            regime: imp.regime,
            fonte_externa_db: imp.fonte_tipo,
            arquivo_original_nome: imp.arquivo_nome,
            arquivo_original_hash: imp.arquivo_hash,
            responsavel_id: usuarioId,
            responsavel_nome: usuarioNome,
            situacao: 'ativo',
            versao: prevRef ? prevRef.versao + 1 : 1,
            referencial_anterior_id: prevRef ? prevRef.id : null,
            justificativa: imp.justificativa,
            documento_origem: imp.documento_origem,
        })
        .select()
        .single();

    if (refErr) throw refErr;

    let publicados = 0;
    for (const item of itens || []) {
        const fonteBanco = item.fonte || imp.nome_referencial;
        let insumoQuery = supabase
            .from('refprecos_insumos')
            .select('id')
            .eq('escopo', imp.escopo)
            .eq('fonte_banco', fonteBanco)
            .eq('codigo', item.codigo);

        if (imp.tenant_id) {
            insumoQuery = insumoQuery.eq('tenant_id', imp.tenant_id);
        } else {
            insumoQuery = insumoQuery.is('tenant_id', null);
        }

        const { data: insExist } = await insumoQuery.limit(1);
        let insumoId = insExist && insExist.length > 0 ? insExist[0].id : null;

        if (!insumoId) {
            const { data: novoIns, error: insErr } = await supabase
                .from('refprecos_insumos')
                .insert({
                    tenant_id: imp.tenant_id,
                    escopo: imp.escopo,
                    codigo: item.codigo,
                    descricao: item.descricao,
                    unidade: item.unidade,
                    tipo: item.tipo_insumo || 'material',
                    fonte_banco: fonteBanco,
                    codigo_externo: item.codigo,
                })
                .select('id')
                .single();
            if (insErr) throw insErr;
            insumoId = novoIns.id;
        }

        // Arquivar preços ativos anteriores deste insumo no mesmo escopo/tenant
        let oldPriceQuery = supabase
            .from('refprecos_precos')
            .update({ situacao: 'historico' })
            .eq('insumo_id', insumoId)
            .eq('escopo', imp.escopo)
            .eq('situacao', 'ativo');
        if (imp.tenant_id) {
            oldPriceQuery = oldPriceQuery.eq('tenant_id', imp.tenant_id);
        } else {
            oldPriceQuery = oldPriceQuery.is('tenant_id', null);
        }
        await oldPriceQuery;

        const flags = item.flags_inclusao || {};
        const { data: novoPreco, error: precoErr } = await supabase
            .from('refprecos_precos')
            .insert({
                tenant_id: imp.tenant_id,
                escopo: imp.escopo,
                insumo_id: insumoId,
                referencial_id: novoRef.id,
                valor: item.valor,
                custo_horario_produtivo: item.custo_horario_produtivo,
                custo_horario_improdutivo: item.custo_horario_improdutivo,
                competencia: item.competencia || imp.competencia,
                regime: imp.regime,
                inclui_operador: Boolean(flags.operador),
                inclui_motorista: Boolean(flags.motorista),
                inclui_combustivel: Boolean(flags.combustivel),
                inclui_lubrificantes: Boolean(flags.lubrificantes),
                inclui_manutencao: Boolean(flags.manutencao),
                inclui_depreciacao: Boolean(flags.depreciacao),
                inclui_encargos_sociais: Boolean(flags.encargos_sociais),
                inclui_bdi: Boolean(flags.bdi),
                inclui_outros: flags.outros || null,
                justificativa: item.justificativa || imp.justificativa,
                documento_origem: item.documento_origem || imp.documento_origem,
                situacao: 'ativo',
                created_by: usuarioId,
            })
            .select('id')
            .single();

        if (precoErr) throw precoErr;

        await supabase
            .from('refprecos_importacao_itens')
            .update({
                status_conferencia: 'publicado',
                insumo_id_destino: insumoId,
                preco_id_destino: novoPreco.id,
            })
            .eq('id', item.id);

        publicados += 1;
    }

    await supabase
        .from('refprecos_importacoes')
        .update({
            status: 'publicada',
            referencial_id: novoRef.id,
            publicado_por: usuarioId,
            publicado_em: new Date().toISOString(),
        })
        .eq('id', importacaoId);

    await registrarAuditoria({
        tenantId: imp.tenant_id,
        entidade: 'refprecos_referenciais',
        entidadeId: novoRef.id,
        acao: 'PUBLICAR',
        usuarioId,
        usuarioNome,
        dadosNovos: { importacaoId, referencialId: novoRef.id, publicados },
    });

    return { referencial: novoRef, publicados };
}
