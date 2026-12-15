import { supabase } from '../supabase.js';
import { registrarAuditoria } from './referenciaisService.js';

/**
 * Regra única de elegibilidade compartilhada entre Catálogo e Tela de Valoração.
 */
export function isComposicaoCalculavel(composicao) {
    if (!composicao) {
        return { elegivel: false, motivo: 'Composição não informada.' };
    }
    if (composicao.grupo === 'SER' || composicao.calculavel === false || composicao.tipo_calculo === 'nao_calculavel') {
        return {
            elegivel: false,
            motivo: 'Composição fora do cálculo padronizado na v1 (use Estimativa preliminar).',
        };
    }
    if (composicao.situacao && composicao.situacao !== 'ativa') {
        return {
            elegivel: false,
            motivo: `Composição com situação "${composicao.situacao}" (apenas composições ativas são elegíveis para cálculo completo).`,
        };
    }
    const itens = Array.isArray(composicao.itens) ? composicao.itens : [];
    if (itens.length === 0 && composicao.modo_composicao !== 'recursos_medidos') {
        return {
            elegivel: false,
            motivo: 'Ficha incompleta: sem linhas de insumos configuradas. Utilize Estimativa preliminar ou Recursos medidos.',
        };
    }
    return { elegivel: true, motivo: null };
}

/**
 * Mapeia automaticamente um item do REDAP (descrição/nome) para a composição correspondente do catálogo.
 */
export function mapearItemParaComposicao(texto, composicoes = []) {
    if (!texto || !Array.isArray(composicoes) || composicoes.length === 0) return null;
    const norm = String(texto)
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '');

    const regras = [
        { test: () => norm.includes('ponte') && norm.includes('madeira'), codigo: 'EST-001' },
        { test: () => norm.includes('ponte') || norm.includes('passarela') || norm.includes('viaduto'), codigo: 'EST-002' },
        { test: () => norm.includes('muro') || norm.includes('contencao') || norm.includes('arrimo') || norm.includes('gabiao'), codigo: 'EST-003' },
        { test: () => (norm.includes('bueiro') || norm.includes('galeria')) && norm.includes('limp'), codigo: 'DRE-002' },
        { test: () => norm.includes('bueiro') || norm.includes('galeria') || norm.includes('aduela'), codigo: 'EST-004' },
        { test: () => norm.includes('escola') || norm.includes('cmei') || norm.includes('hospital') || norm.includes('ubs') || norm.includes('cras') || norm.includes('creas') || norm.includes('edificac') || norm.includes('predio') || norm.includes('abrigo'), codigo: 'EST-005' },
        { test: () => norm.includes('paviment') || norm.includes('asfalto') || norm.includes('calcamento') || norm.includes('bloquete'), codigo: 'EST-006' },
        { test: () => norm.includes('barreira') || norm.includes('deslizamento') || norm.includes('escorregamento'), codigo: 'DES-001' },
        { test: () => norm.includes('estrada') && (norm.includes('desobstruc') || norm.includes('vicinal')), codigo: 'DES-002' },
        { test: () => norm.includes('estrada') || norm.includes('via nao pavimentada'), codigo: 'VIA-001' },
        { test: () => norm.includes('rocha') || norm.includes('bloco'), codigo: 'DES-003' },
        { test: () => norm.includes('encosta') || norm.includes('talude'), codigo: 'DES-004' },
        { test: () => norm.includes('lama') || norm.includes('sedimento'), codigo: 'LIM-003' },
        { test: () => norm.includes('arvore') || norm.includes('galho'), codigo: 'LIM-004' },
        { test: () => norm.includes('limpeza'), codigo: 'LIM-001' },
        { test: () => norm.includes('bombeamento'), codigo: 'DRE-001' },
        { test: () => norm.includes('cesta'), codigo: 'HUM-001' },
        { test: () => norm.includes('agua potavel'), codigo: 'HUM-002' },
        { test: () => norm.includes('higiene'), codigo: 'HUM-003' },
    ];

    for (const r of regras) {
        if (r.test()) {
            const found = composicoes.find((c) => c.codigo === r.codigo && isComposicaoCalculavel(c).elegivel);
            if (found) return found;
        }
    }
    return null;
}

/**
 * Lista composições ativas (central + municipal visíveis ao tenant).
 */
export async function listarComposicoes({ grupo = '', escopo = '', situacao = 'ativa', busca = '' } = {}) {
    let query = supabase
        .from('refprecos_composicoes')
        .select(`
            *,
            itens:refprecos_composicao_itens(*)
        `)
        .order('grupo', { ascending: true })
        .order('codigo', { ascending: true })
        .order('versao', { ascending: false });

    if (grupo) query = query.eq('grupo', grupo);
    if (escopo) query = query.eq('escopo', escopo);
    if (situacao) query = query.eq('situacao', situacao);
    if (busca) {
        query = query.or(`codigo.ilike.%${busca}%,descricao.ilike.%${busca}%`);
    }

    const { data, error } = await query;
    if (error) throw error;
    return data || [];
}

/**
 * Detalha uma composição específica por ID (com seus itens ordenados).
 */
export async function detalharComposicao(composicaoId) {
    const { data, error } = await supabase
        .from('refprecos_composicoes')
        .select(`
            *,
            itens:refprecos_composicao_itens(*)
        `)
        .eq('id', composicaoId)
        .single();

    if (error) throw error;
    if (data?.itens) {
        data.itens.sort((a, b) => (a.ordem || 0) - (b.ordem || 0));
    }
    return data;
}

/**
 * Cria uma nova versão de composição (nunca sobrescreve versões anteriores).
 */
export async function versionarComposicao({
    composicaoId,
    alteracoes = {},
    itensNovos = null,
    usuarioId = null,
    usuarioNome = null,
}) {
    const atual = await detalharComposicao(composicaoId);
    if (!atual) throw new Error('Composição não encontrada.');

    // Marca versão anterior como histórica
    await supabase
        .from('refprecos_composicoes')
        .update({ situacao: 'historica' })
        .eq('id', atual.id);

    const novaVersao = (atual.versao || 1) + 1;

    const { data: novaComp, error: compErr } = await supabase
        .from('refprecos_composicoes')
        .insert({
            tenant_id: atual.tenant_id,
            escopo: atual.escopo,
            codigo: atual.codigo,
            grupo: alteracoes.grupo || atual.grupo,
            descricao: alteracoes.descricao || atual.descricao,
            unidade_medicao: alteracoes.unidade_medicao || atual.unidade_medicao,
            tipo_volume: alteracoes.tipo_volume || atual.tipo_volume,
            tipo_calculo: alteracoes.tipo_calculo || atual.tipo_calculo,
            calculavel: alteracoes.calculavel ?? atual.calculavel,
            formula_declarativa: alteracoes.formula_declarativa || atual.formula_declarativa,
            variaveis_entrada: alteracoes.variaveis_entrada || atual.variaveis_entrada,
            versao: novaVersao,
            situacao: 'ativa',
            composicao_origem_id: atual.id,
            composicao_origem_versao: atual.versao,
            justificativa: alteracoes.justificativa || atual.justificativa,
            documento_origem: alteracoes.documento_origem || atual.documento_origem,
            created_by: usuarioId,
            created_by_nome: usuarioNome,
        })
        .select()
        .single();

    if (compErr) throw compErr;

    const itensParaInserir = (itensNovos || atual.itens || []).map((it, idx) => ({
        composicao_id: novaComp.id,
        tenant_id: novaComp.tenant_id,
        escopo: novaComp.escopo,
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
        observacoes: it.observacoes || null,
    }));

    if (itensParaInserir.length > 0) {
        const { error: itensErr } = await supabase
            .from('refprecos_composicao_itens')
            .insert(itensParaInserir);
        if (itensErr) throw itensErr;
    }

    await registrarAuditoria({
        tenantId: novaComp.tenant_id,
        entidade: 'refprecos_composicoes',
        entidadeId: novaComp.id,
        acao: 'VERSIONAR',
        usuarioId,
        usuarioNome,
        dadosAnteriores: { id: atual.id, versao: atual.versao },
        dadosNovos: { id: novaComp.id, versao: novaComp.versao },
    });

    return detalharComposicao(novaComp.id);
}

/**
 * Carrega todos os parâmetros técnicos ativos visíveis ao tenant.
 */
export async function carregarParametrosTecnicos() {
    const [empolamento, encargosBdi, indicesReajuste, custoHoraServidor] = await Promise.all([
        supabase.from('refprecos_parametros_empolamento').select('*').order('material'),
        supabase.from('refprecos_parametros_encargos_bdi').select('*').order('created_at', { ascending: false }),
        supabase.from('refprecos_indices_reajuste').select('*').order('nome'),
        supabase.from('refprecos_parametros_custo_hora_servidor').select('*').order('created_at', { ascending: false }),
    ]);

    if (empolamento.error) throw empolamento.error;
    if (encargosBdi.error) throw encargosBdi.error;
    if (indicesReajuste.error) throw indicesReajuste.error;
    if (custoHoraServidor.error) throw custoHoraServidor.error;

    return {
        empolamento: empolamento.data || [],
        encargosBdi: encargosBdi.data || [],
        indicesReajuste: indicesReajuste.data || [],
        custoHoraServidor: custoHoraServidor.data || [],
    };
}
