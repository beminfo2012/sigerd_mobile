import { supabase } from '../supabase.js';
import { detalharComposicao } from './catalogoService.js';
import { registrarAuditoria } from './referenciaisService.js';

export const PERFIS_REFPRECOS = {
    CONSULTA: 'consulta',
    LANCAMENTO: 'lancamento',
    VALIDACAO_TECNICA: 'validacao_tecnica',
    ADMIN_MUNICIPIO: 'admin_municipio',
    ADMIN_PLATAFORMA: 'admin_plataforma',
};

const MATRIZ_PERMISSOES = {
    consulta: new Set(['ver_catalogo', 'ver_precos', 'ver_valoracoes', 'exportar_pdf']),
    lancamento: new Set([
        'ver_catalogo', 'ver_precos', 'ver_valoracoes', 'exportar_pdf',
        'criar_valoracao', 'copiar_adaptar', 'criar_composicao_municipal',
    ]),
    validacao_tecnica: new Set([
        'ver_catalogo', 'ver_precos', 'ver_valoracoes', 'exportar_pdf',
        'criar_valoracao', 'copiar_adaptar', 'criar_composicao_municipal',
        'validar_valoracao', 'revogar_valoracao', 'propor_promocao',
    ]),
    admin_municipio: new Set([
        'ver_catalogo', 'ver_precos', 'ver_valoracoes', 'exportar_pdf',
        'criar_valoracao', 'copiar_adaptar', 'criar_composicao_municipal',
        'validar_valoracao', 'revogar_valoracao', 'propor_promocao',
        'gerenciar_parametros_municipais', 'publicar_precos_municipais', 'gerenciar_perfis_municipio',
    ]),
    admin_plataforma: new Set([
        'ver_catalogo', 'ver_precos', 'ver_valoracoes', 'exportar_pdf',
        'criar_valoracao', 'copiar_adaptar', 'criar_composicao_municipal',
        'validar_valoracao', 'revogar_valoracao', 'propor_promocao',
        'gerenciar_parametros_municipais', 'publicar_precos_municipais', 'gerenciar_perfis_municipio',
        'gerenciar_catalogo_central', 'publicar_referenciais_centrais', 'analisar_promocao', 'aprovar_promocao',
    ]),
};

/**
 * Resolve o perfil efetivo no módulo refprecos aplicando princípio do mínimo privilégio.
 */
export function resolverPerfilRefprecos(userProfile, perfilExplicito = null) {
    if (perfilExplicito && MATRIZ_PERMISSOES[perfilExplicito]) {
        return perfilExplicito;
    }
    if (!userProfile) return PERFIS_REFPRECOS.CONSULTA;
    if (userProfile.is_super_admin === true) return PERFIS_REFPRECOS.ADMIN_PLATAFORMA;

    const role = String(userProfile.role || '').trim().toLowerCase();
    if (role === 'superadmin' || role === 'super_admin') return PERFIS_REFPRECOS.ADMIN_PLATAFORMA;
    if (['admin', 'administrador', 'coordenador', 'coordenador de proteção e defesa civil'].includes(role)) {
        return PERFIS_REFPRECOS.ADMIN_MUNICIPIO;
    }
    if (role.includes('engenheiro') || role.includes('validador') || role.includes('tecnico')) {
        return PERFIS_REFPRECOS.VALIDACAO_TECNICA;
    }
    if (role.includes('agente') || role.startsWith('redap_')) {
        return PERFIS_REFPRECOS.LANCAMENTO;
    }
    return PERFIS_REFPRECOS.CONSULTA;
}

export function podeExecutarAcaoRefprecos(perfil, acao) {
    const permSet = MATRIZ_PERMISSOES[perfil];
    if (!permSet) return false;
    return permSet.has(acao);
}

/**
 * Copia uma composição do catálogo central e cria uma adaptação municipal.
 * Composições centrais nunca são editadas diretamente pelo município.
 */
export async function copiarEAdaptarComposicao({
    composicaoCentralId,
    tenantId,
    novoCodigo = null,
    novaDescricao = null,
    justificativa,
    documentoOrigem = null,
    itensAdaptados = null,
    situacao = 'rascunho',
    usuarioId = null,
    usuarioNome = null,
}) {
    if (!tenantId) throw new Error('tenantId obrigatório para composição municipal.');
    if (situacao !== 'rascunho' && (!justificativa || !String(justificativa).trim())) {
        throw new Error('Justificativa obrigatória para publicar composição municipal.');
    }

    const origem = await detalharComposicao(composicaoCentralId);
    if (!origem) throw new Error('Composição de origem não encontrada.');

    const codigoMunicipal = novoCodigo || (origem.codigo.startsWith('MUN-') ? origem.codigo : `MUN-${origem.codigo}`);

    const { data: novaComp, error: compErr } = await supabase
        .from('refprecos_composicoes')
        .insert({
            tenant_id: tenantId,
            escopo: 'municipal',
            codigo: codigoMunicipal,
            grupo: origem.grupo,
            descricao: novaDescricao || `${origem.descricao} (adaptada)`,
            unidade_medicao: origem.unidade_medicao,
            tipo_volume: origem.tipo_volume,
            tipo_calculo: origem.tipo_calculo,
            calculavel: origem.calculavel,
            formula_declarativa: origem.formula_declarativa,
            variaveis_entrada: origem.variaveis_entrada,
            versao: 1,
            situacao,
            composicao_origem_id: origem.id,
            composicao_origem_versao: origem.versao,
            justificativa: justificativa || 'Adaptação municipal em rascunho',
            documento_origem: documentoOrigem,
            created_by: usuarioId,
            created_by_nome: usuarioNome,
        })
        .select()
        .single();

    if (compErr) throw compErr;

    const itensBase = itensAdaptados || origem.itens || [];
    if (itensBase.length > 0) {
        const rows = itensBase.map((it, idx) => ({
            composicao_id: novaComp.id,
            tenant_id: tenantId,
            escopo: 'municipal',
            ordem: it.ordem ?? idx + 1,
            insumo_id: it.insumo_id || null,
            insumo_codigo_ref: it.insumo_codigo_ref || null,
            descricao_item: it.descricao_item,
            unidade: it.unidade,
            coeficiente: it.coeficiente ?? 1,
            variavel_quantidade: it.variavel_quantidade || null,
            papel: it.papel || 'principal',
            inclui_operador: Boolean(it.inclui_operador),
            inclui_motorista: Boolean(it.inclui_motorista),
            inclui_combustivel: Boolean(it.inclui_combustivel),
            inclui_lubrificantes: Boolean(it.inclui_lubrificantes),
            inclui_manutencao: Boolean(it.inclui_manutencao),
            inclui_depreciacao: Boolean(it.inclui_depreciacao),
            inclui_encargos_sociais: Boolean(it.inclui_encargos_sociais),
            inclui_bdi: Boolean(it.inclui_bdi),
            inclui_outros: it.inclui_outros || null,
        }));
        const { error: iErr } = await supabase.from('refprecos_composicao_itens').insert(rows);
        if (iErr) throw iErr;
    }

    await registrarAuditoria({
        tenantId,
        entidade: 'refprecos_composicoes',
        entidadeId: novaComp.id,
        acao: 'COPIAR_ADAPTAR',
        usuarioId,
        usuarioNome,
        dadosNovos: { codigo: codigoMunicipal, origemId: origem.id, origemVersao: origem.versao },
    });

    return detalharComposicao(novaComp.id);
}

const ETAPAS_NOMES = {
    1: 'proposta_municipio',
    2: 'analise_tecnica',
    3: 'validacao_fontes',
    4: 'aprovacao_publicacao',
};

/**
 * Etapa 1 -> 2: Município propõe promoção de composição municipal a padrão da plataforma.
 */
export async function proporPromocao({
    tenantId,
    composicaoMunicipalId,
    justificativaProposta,
    usuarioId,
    usuarioNome,
}) {
    if (!justificativaProposta || !String(justificativaProposta).trim()) {
        throw new Error('Justificativa obrigatória ao propor promoção a padrão.');
    }

    const comp = await detalharComposicao(composicaoMunicipalId);
    if (!comp || comp.escopo !== 'municipal') {
        throw new Error('Apenas composições municipais podem ser propostas para promoção.');
    }

    const agora = new Date().toISOString();
    const historicoInicial = [
        {
            etapa: 1,
            etapa_nome: 'proposta_municipio',
            acao: 'propor',
            responsavel_id: usuarioId,
            responsavel_nome: usuarioNome,
            data: agora,
            parecer: justificativaProposta,
        },
    ];

    const { data: promo, error } = await supabase
        .from('refprecos_promocoes_composicao')
        .insert({
            tenant_id: tenantId,
            composicao_municipal_id: comp.id,
            composicao_origem_central_id: comp.composicao_origem_id || null,
            etapa_atual: 2,
            etapa_nome: 'analise_tecnica',
            status: 'em_andamento',
            justificativa_proposta: justificativaProposta,
            etapas_historico: historicoInicial,
            proposto_por: usuarioId,
            proposto_por_nome: usuarioNome,
        })
        .select()
        .single();

    if (error) throw error;

    await supabase
        .from('refprecos_composicoes')
        .update({ situacao: 'em_analise' })
        .eq('id', comp.id);

    await registrarAuditoria({
        tenantId,
        entidade: 'refprecos_promocoes_composicao',
        entidadeId: promo.id,
        acao: 'PROPOR_PROMOCAO',
        usuarioId,
        usuarioNome,
        dadosNovos: { composicaoMunicipalId: comp.id, codigo: comp.codigo },
    });

    return promo;
}

/**
 * Avança etapa da promoção (ex.: 2 Análise técnica -> 3 Validação das fontes -> 4 Aprovação).
 */
export async function avancarEtapaPromocao({
    promocaoId,
    parecer,
    checklistAnalise = null,
    usuarioId,
    usuarioNome,
}) {
    if (!parecer || !String(parecer).trim()) {
        throw new Error('Parecer obrigatório para avançar etapa.');
    }

    const { data: promo, error: getErr } = await supabase
        .from('refprecos_promocoes_composicao')
        .select('*')
        .eq('id', promocaoId)
        .single();

    if (getErr) throw getErr;
    if (promo.status !== 'em_andamento') {
        throw new Error(`Promoção no status "${promo.status}" não pode avançar.`);
    }
    if (promo.etapa_atual >= 4) {
        throw new Error('Promoção já está na etapa 4. Use aprovarPromocao para publicar.');
    }

    const proximaEtapa = promo.etapa_atual + 1;
    const agora = new Date().toISOString();
    const novoHist = [
        ...(promo.etapas_historico || []),
        {
            etapa: promo.etapa_atual,
            etapa_nome: promo.etapa_nome,
            acao: 'avancar',
            responsavel_id: usuarioId,
            responsavel_nome: usuarioNome,
            data: agora,
            parecer,
        },
    ];

    const { data: atualizada, error } = await supabase
        .from('refprecos_promocoes_composicao')
        .update({
            etapa_atual: proximaEtapa,
            etapa_nome: ETAPAS_NOMES[proximaEtapa],
            parecer_atual: parecer,
            checklist_analise: checklistAnalise || promo.checklist_analise,
            etapas_historico: novoHist,
        })
        .eq('id', promocaoId)
        .select()
        .single();

    if (error) throw error;
    return atualizada;
}

/**
 * Devolve a promoção ao município com parecer registrado.
 */
export async function devolverPromocao({ promocaoId, parecer, usuarioId, usuarioNome }) {
    if (!parecer || !String(parecer).trim()) {
        throw new Error('Parecer obrigatório ao devolver promoção ao município.');
    }

    const { data: promo, error: getErr } = await supabase
        .from('refprecos_promocoes_composicao')
        .select('*')
        .eq('id', promocaoId)
        .single();

    if (getErr) throw getErr;

    const agora = new Date().toISOString();
    const novoHist = [
        ...(promo.etapas_historico || []),
        {
            etapa: promo.etapa_atual,
            etapa_nome: promo.etapa_nome,
            acao: 'devolver',
            responsavel_id: usuarioId,
            responsavel_nome: usuarioNome,
            data: agora,
            parecer,
        },
    ];

    const { data: devolvida, error } = await supabase
        .from('refprecos_promocoes_composicao')
        .update({
            status: 'devolvida',
            parecer_atual: parecer,
            etapas_historico: novoHist,
        })
        .eq('id', promocaoId)
        .select()
        .single();

    if (error) throw error;

    await registrarAuditoria({
        tenantId: promo.tenant_id,
        entidade: 'refprecos_promocoes_composicao',
        entidadeId: promocaoId,
        acao: 'DEVOLVER_PROMOCAO',
        usuarioId,
        usuarioNome,
        detalhes: parecer,
    });

    return devolvida;
}

/**
 * Etapa 4: Aprova e publica no catálogo central, criando nova versão da composição central
 * e preservando o vínculo das valorações antigas com a versão anterior.
 */
export async function aprovarPromocao({ promocaoId, parecer, novoCodigoCentral = null, usuarioId, usuarioNome }) {
    if (!parecer || !String(parecer).trim()) {
        throw new Error('Parecer obrigatório para aprovação e publicação.');
    }

    const { data: promo, error: getErr } = await supabase
        .from('refprecos_promocoes_composicao')
        .select('*')
        .eq('id', promocaoId)
        .single();

    if (getErr) throw getErr;
    const compMun = await detalharComposicao(promo.composicao_municipal_id);

    let codigoCentral = novoCodigoCentral || compMun.codigo.replace(/^MUN-/, '');
    let novaVersao = 1;

    if (promo.composicao_origem_central_id) {
        const origemCentral = await detalharComposicao(promo.composicao_origem_central_id);
        if (origemCentral) {
            codigoCentral = origemCentral.codigo;
            novaVersao = (origemCentral.versao || 1) + 1;
            await supabase
                .from('refprecos_composicoes')
                .update({ situacao: 'historica' })
                .eq('id', origemCentral.id);
        }
    }

    const { data: novaCentral, error: cErr } = await supabase
        .from('refprecos_composicoes')
        .insert({
            tenant_id: null,
            escopo: 'central',
            codigo: codigoCentral,
            grupo: compMun.grupo,
            descricao: compMun.descricao,
            unidade_medicao: compMun.unidade_medicao,
            tipo_volume: compMun.tipo_volume,
            tipo_calculo: compMun.tipo_calculo,
            calculavel: compMun.calculavel,
            formula_declarativa: compMun.formula_declarativa,
            variaveis_entrada: compMun.variaveis_entrada,
            versao: novaVersao,
            situacao: 'ativa',
            composicao_origem_id: promo.composicao_origem_central_id || null,
            composicao_origem_versao: promo.composicao_origem_central_id ? novaVersao - 1 : null,
            created_by: usuarioId,
            created_by_nome: usuarioNome,
        })
        .select()
        .single();

    if (cErr) throw cErr;

    if (compMun.itens && compMun.itens.length > 0) {
        const rows = compMun.itens.map((it, idx) => ({
            composicao_id: novaCentral.id,
            tenant_id: null,
            escopo: 'central',
            ordem: it.ordem ?? idx + 1,
            insumo_id: it.insumo_id || null,
            insumo_codigo_ref: it.insumo_codigo_ref || null,
            descricao_item: it.descricao_item,
            unidade: it.unidade,
            coeficiente: it.coeficiente ?? 1,
            variavel_quantidade: it.variavel_quantidade || null,
            papel: it.papel || 'principal',
            inclui_operador: Boolean(it.inclui_operador),
            inclui_motorista: Boolean(it.inclui_motorista),
            inclui_combustivel: Boolean(it.inclui_combustivel),
            inclui_lubrificantes: Boolean(it.inclui_lubrificantes),
            inclui_manutencao: Boolean(it.inclui_manutencao),
            inclui_depreciacao: Boolean(it.inclui_depreciacao),
            inclui_encargos_sociais: Boolean(it.inclui_encargos_sociais),
            inclui_bdi: Boolean(it.inclui_bdi),
            inclui_outros: it.inclui_outros || null,
        }));
        await supabase.from('refprecos_composicao_itens').insert(rows);
    }

    const agora = new Date().toISOString();
    const novoHist = [
        ...(promo.etapas_historico || []),
        {
            etapa: 4,
            etapa_nome: 'aprovacao_publicacao',
            acao: 'aprovar',
            responsavel_id: usuarioId,
            responsavel_nome: usuarioNome,
            data: agora,
            parecer,
        },
    ];

    const { data: aprovada, error: upErr } = await supabase
        .from('refprecos_promocoes_composicao')
        .update({
            etapa_atual: 4,
            etapa_nome: 'aprovacao_publicacao',
            status: 'aprovada',
            parecer_atual: parecer,
            composicao_central_gerada_id: novaCentral.id,
            etapas_historico: novoHist,
            aprovado_por: usuarioId,
            aprovado_por_nome: usuarioNome,
            aprovado_em: agora,
        })
        .eq('id', promocaoId)
        .select()
        .single();

    if (upErr) throw upErr;

    await registrarAuditoria({
        tenantId: null,
        entidade: 'refprecos_composicoes',
        entidadeId: novaCentral.id,
        acao: 'APROVAR_PROMOCAO',
        usuarioId,
        usuarioNome,
        dadosNovos: { promocaoId, codigoCentral, versao: novaVersao },
    });

    return { promocao: aprovada, composicaoCentral: novaCentral };
}
