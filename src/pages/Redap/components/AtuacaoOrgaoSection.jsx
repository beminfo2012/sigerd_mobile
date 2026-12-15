import React, { useState, useEffect } from 'react';
import {
    Users, Wrench, DollarSign, Plus, Trash2, Info, MapPin,
    ClipboardList, X, ChevronDown, ChevronUp, Calculator
} from 'lucide-react';
import { SITUACAO_INFORMACAO, formatBRL } from '../../../utils/redapModelsConfig';
import BairrosMultiSelectModal from './BairrosMultiSelectModal';
import CurrencyInput from './CurrencyInput';

/**
 * Converte a lista estruturada de Ações em projeções planas para as tabelas filhas
 * (redap_equipes, redap_recursos, redap_despesas), mantendo 100% de compatibilidade
 * com consolidação, IA, indicadores e revisão da Defesa Civil.
 */
export const projectAcoesToLegacyTables = (acoes = []) => {
    const equipes = [];
    const recursos = [];
    const despesas = [];

    (acoes || []).forEach((acao) => {
        const localStr = Array.isArray(acao.localidades) && acao.localidades.length > 0
            ? acao.localidades.join(', ')
            : '';
        const titulo = (acao.titulo || '').trim() || 'Ação Operacional';

        const pessoas = Array.isArray(acao.pessoas) ? acao.pessoas : [];
        if (pessoas.length > 0) {
            pessoas.forEach((p) => {
                equipes.push({
                    id: p.id || crypto.randomUUID(),
                    tipo_acao: p.descricao ? `${titulo} — ${p.descricao}` : titulo,
                    quantidade_servidores: Math.max(0, parseInt(p.quantidade, 10) || 0),
                    descricao_atividade: acao.descricao_atividade || '',
                    local: localStr,
                    data_inicio: acao.data_inicio || '',
                    data_fim: acao.data_fim || '',
                    status_acao: acao.status_acao || 'REALIZADA',
                });
            });
        } else {
            // Garante ao menos o registro da ação em equipes mesmo se não houver servidores vinculados
            equipes.push({
                id: acao.id || crypto.randomUUID(),
                tipo_acao: titulo,
                quantidade_servidores: 0,
                descricao_atividade: acao.descricao_atividade || '',
                local: localStr,
                data_inicio: acao.data_inicio || '',
                data_fim: acao.data_fim || '',
                status_acao: acao.status_acao || 'REALIZADA',
            });
        }

        (acao.equipamentos || []).forEach((eq) => {
            recursos.push({
                id: eq.id || crypto.randomUUID(),
                tipo: eq.tipo || 'Equipamento',
                nome: eq.nome || 'Equipamento',
                quantidade: Number(eq.quantidade) || 0,
                unidade: eq.unidade || 'un.',
                local: localStr,
                finalidade: titulo,
                periodo: acao.data_inicio
                    ? `${acao.data_inicio}${acao.data_fim ? ` a ${acao.data_fim}` : ''}`
                    : '',
            });
        });

        (acao.valores || []).forEach((v) => {
            despesas.push({
                id: v.id || crypto.randomUUID(),
                fonte: v.fonte || 'Recursos Próprios Municipais',
                tipo_despesa: v.tipo_despesa || titulo,
                valor: Number(v.valor) || 0,
                descricao: v.descricao || titulo,
                documento_ref: v.documento_ref || '',
            });
        });
    });

    return { equipes, recursos, despesas };
};

/**
 * Hidrata ações a partir de registros legados (equipes/recursos/despesas) caso o relatório
 * tenha sido criado antes do modelo baseado em Ações.
 */
const hydrateAcoesFromLegacy = (equipes = [], recursos = [], despesas = []) => {
    if (equipes.length === 0 && recursos.length === 0 && despesas.length === 0) return [];

    if (equipes.length > 0) {
        return equipes.map((eq, idx) => ({
            id: eq.id || crypto.randomUUID(),
            titulo: eq.tipo_acao || `Ação ${idx + 1}`,
            status_acao: eq.status_acao || 'REALIZADA',
            data_inicio: eq.data_inicio || '',
            data_fim: eq.data_fim || '',
            localidades: eq.local
                ? String(eq.local).split(',').map(s => s.trim()).filter(Boolean)
                : [],
            descricao_atividade: eq.descricao_atividade || '',
            pessoas: eq.quantidade_servidores > 0
                ? [{ id: crypto.randomUUID(), descricao: 'Equipe mobilizada', quantidade: eq.quantidade_servidores }]
                : [],
            equipamentos: idx === 0
                ? recursos.map(r => ({
                    id: r.id || crypto.randomUUID(),
                    tipo: r.tipo || 'Equipamento',
                    nome: r.nome || '',
                    quantidade: r.quantidade ?? 1,
                    unidade: r.unidade || 'un.',
                }))
                : [],
            valores: idx === 0
                ? despesas.map(d => ({
                    id: d.id || crypto.randomUUID(),
                    fonte: d.fonte || 'Recursos Próprios Municipais',
                    tipo_despesa: d.tipo_despesa || '',
                    valor: d.valor ?? 0,
                    documento_ref: d.documento_ref || '',
                    descricao: d.descricao || '',
                }))
                : [],
        }));
    }

    return [
        {
            id: crypto.randomUUID(),
            titulo: 'Atuação Operacional do Órgão',
            status_acao: 'REALIZADA',
            data_inicio: '',
            data_fim: '',
            localidades: [],
            descricao_atividade: '',
            pessoas: [],
            equipamentos: recursos.map(r => ({
                id: r.id || crypto.randomUUID(),
                tipo: r.tipo || 'Equipamento',
                nome: r.nome || '',
                quantidade: r.quantidade ?? 1,
                unidade: r.unidade || 'un.',
            })),
            valores: despesas.map(d => ({
                id: d.id || crypto.randomUUID(),
                fonte: d.fonte || 'Recursos Próprios Municipais',
                tipo_despesa: d.tipo_despesa || '',
                valor: d.valor ?? 0,
                documento_ref: d.documento_ref || '',
                descricao: d.descricao || '',
            })),
        },
    ];
};

/**
 * Componente compartilhado: Atuação do Órgão (Baseado em Ações com vínculo de Pessoas, Equipamentos e Valores).
 */
const AtuacaoOrgaoSection = ({
    acoes = [],
    setAcoes,
    equipes = [],
    setEquipes,
    recursos = [],
    setRecursos,
    despesas = [],
    setDespesas,
    situacao,
    onChangeSituacao,
    readOnly = false,
    onValorarAcao = null,
}) => {
    const [bairrosModalAcaoId, setBairrosModalAcaoId] = useState(null);
    const [collapsedMap, setCollapsedMap] = useState({});

    // Se o relatório ainda não tiver acoes_atuacao mas tiver registros legados, hidrata uma vez
    useEffect(() => {
        if ((!acoes || acoes.length === 0) && (equipes.length > 0 || recursos.length > 0 || despesas.length > 0)) {
            const hydrated = hydrateAcoesFromLegacy(equipes, recursos, despesas);
            if (hydrated.length > 0 && setAcoes) {
                setAcoes(hydrated);
            }
        }
    }, []);

    const isAbsent =
        situacao === SITUACAO_INFORMACAO.NAO_HOUVE_OCORRENCIA ||
        situacao === SITUACAO_INFORMACAO.NAO_SE_APLICA;

    const commitAcoes = (nextAcoes) => {
        if (setAcoes) setAcoes(nextAcoes);
        const projected = projectAcoesToLegacyTables(nextAcoes);
        if (setEquipes) setEquipes(projected.equipes);
        if (setRecursos) setRecursos(projected.recursos);
        if (setDespesas) setDespesas(projected.despesas);
    };

    const addAcao = () => {
        if (readOnly) return;
        if (isAbsent && onChangeSituacao) onChangeSituacao(SITUACAO_INFORMACAO.INFORMADO);
        const nova = {
            id: crypto.randomUUID(),
            titulo: '',
            status_acao: 'REALIZADA',
            data_inicio: '',
            data_fim: '',
            localidades: [],
            descricao_atividade: '',
            pessoas: [],
            equipamentos: [],
            valores: [],
        };
        commitAcoes([...(acoes || []), nova]);
    };

    const updateAcao = (acaoId, field, value) => {
        const next = (acoes || []).map(a => (a.id === acaoId ? { ...a, [field]: value } : a));
        commitAcoes(next);
    };

    const removeAcao = (acaoId) => {
        const next = (acoes || []).filter(a => a.id !== acaoId);
        commitAcoes(next);
    };

    // Sub-itens: Pessoas
    const addPessoa = (acaoId) => {
        const next = (acoes || []).map(a =>
            a.id === acaoId
                ? {
                    ...a,
                    pessoas: [
                        ...(a.pessoas || []),
                        { id: crypto.randomUUID(), descricao: '', quantidade: 1 },
                    ],
                }
                : a
        );
        commitAcoes(next);
    };

    const updatePessoa = (acaoId, pId, field, value) => {
        const next = (acoes || []).map(a =>
            a.id === acaoId
                ? {
                    ...a,
                    pessoas: (a.pessoas || []).map(p => (p.id === pId ? { ...p, [field]: value } : p)),
                }
                : a
        );
        commitAcoes(next);
    };

    const removePessoa = (acaoId, pId) => {
        const next = (acoes || []).map(a =>
            a.id === acaoId
                ? { ...a, pessoas: (a.pessoas || []).filter(p => p.id !== pId) }
                : a
        );
        commitAcoes(next);
    };

    // Sub-itens: Equipamentos
    const addEquipamento = (acaoId) => {
        const next = (acoes || []).map(a =>
            a.id === acaoId
                ? {
                    ...a,
                    equipamentos: [
                        ...(a.equipamentos || []),
                        { id: crypto.randomUUID(), tipo: 'Equipamento', nome: '', quantidade: 1, unidade: 'un.' },
                    ],
                }
                : a
        );
        commitAcoes(next);
    };

    const updateEquipamento = (acaoId, eqId, field, value) => {
        const next = (acoes || []).map(a =>
            a.id === acaoId
                ? {
                    ...a,
                    equipamentos: (a.equipamentos || []).map(e => (e.id === eqId ? { ...e, [field]: value } : e)),
                }
                : a
        );
        commitAcoes(next);
    };

    const removeEquipamento = (acaoId, eqId) => {
        const next = (acoes || []).map(a =>
            a.id === acaoId
                ? { ...a, equipamentos: (a.equipamentos || []).filter(e => e.id !== eqId) }
                : a
        );
        commitAcoes(next);
    };

    // Sub-itens: Valores / Custos
    const addValor = (acaoId) => {
        const next = (acoes || []).map(a =>
            a.id === acaoId
                ? {
                    ...a,
                    valores: [
                        ...(a.valores || []),
                        {
                            id: crypto.randomUUID(),
                            fonte: 'Recursos Próprios Municipais',
                            tipo_despesa: '',
                            valor: 0,
                            documento_ref: '',
                        },
                    ],
                }
                : a
        );
        commitAcoes(next);
    };

    const updateValor = (acaoId, vId, field, value) => {
        const next = (acoes || []).map(a =>
            a.id === acaoId
                ? {
                    ...a,
                    valores: (a.valores || []).map(v => (v.id === vId ? { ...v, [field]: value } : v)),
                }
                : a
        );
        commitAcoes(next);
    };

    const removeValor = (acaoId, vId) => {
        const next = (acoes || []).map(a =>
            a.id === acaoId
                ? { ...a, valores: (a.valores || []).filter(v => v.id !== vId) }
                : a
        );
        commitAcoes(next);
    };

    const list = acoes || [];
    const totalServidores = list.reduce(
        (acc, a) => acc + (a.pessoas || []).reduce((s, p) => s + (parseInt(p.quantidade, 10) || 0), 0),
        0
    );
    const totalEquipamentos = list.reduce((acc, a) => acc + (a.equipamentos || []).length, 0);
    const totalDespesas = list.reduce(
        (acc, a) => acc + (a.valores || []).reduce((s, v) => s + (Number(v.valor) || 0), 0),
        0
    );

    const activeModalAcao = list.find(a => a.id === bairrosModalAcaoId) || null;

    return (
        <div className="space-y-6">
            {/* Orientação do Manual */}
            <div className="flex items-start gap-3 p-4 rounded-2xl bg-blue-50 dark:bg-blue-900/20 border border-blue-100 dark:border-blue-800/60 text-xs text-blue-900 dark:text-blue-200">
                <Info size={16} className="shrink-0 mt-0.5 text-blue-600 dark:text-blue-400" />
                <div>
                    <strong className="font-black uppercase text-[10px] tracking-wider block mb-0.5">
                        Orientação Técnica — Atuação do Órgão
                    </strong>
                    Cadastre cada <strong>ação realizada ou em andamento</strong> e vincule dentro dela as <strong>pessoas/equipes</strong>, os <strong>equipamentos/materiais</strong> e os <strong>valores/custos</strong> empregados. Selecione as localidades diretamente pela lista oficial de bairros.
                </div>
            </div>

            {/* Seletor explícito de situação */}
            {!readOnly && onChangeSituacao && (
                <div className="flex flex-wrap gap-2">
                    {[
                        { key: SITUACAO_INFORMACAO.INFORMADO, label: 'Registrar atuação do órgão' },
                        { key: SITUACAO_INFORMACAO.NAO_HOUVE_OCORRENCIA, label: 'Não houve atuação no evento' },
                        { key: SITUACAO_INFORMACAO.NAO_SE_APLICA, label: 'Não se aplica' },
                    ].map(opt => (
                        <button
                            key={opt.key}
                            type="button"
                            onClick={() => onChangeSituacao(opt.key)}
                            className={`px-3.5 py-2 rounded-xl text-xs font-bold border transition-all ${
                                (situacao || SITUACAO_INFORMACAO.INFORMADO) === opt.key
                                    ? 'bg-blue-600 text-white border-blue-600 shadow-sm'
                                    : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-blue-300'
                            }`}
                        >
                            {opt.label}
                        </button>
                    ))}
                </div>
            )}

            {isAbsent ? (
                <div className="p-6 rounded-2xl bg-slate-100 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-center text-xs font-bold text-slate-500">
                    {situacao === SITUACAO_INFORMACAO.NAO_SE_APLICA
                        ? 'Marcado explicitamente como "Não se aplica".'
                        : 'Marcado explicitamente como "Não houve atuação do órgão" neste evento.'}
                </div>
            ) : (
                <>
                    {/* Resumo e Botão Nova Ação */}
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-slate-50 dark:bg-slate-800/50 p-4 rounded-2xl border border-slate-200 dark:border-slate-700">
                        <div className="flex flex-wrap items-center gap-4 text-xs">
                            <span className="font-black text-slate-700 dark:text-slate-200">
                                {list.length} ação(ões)
                            </span>
                            <span className="text-slate-500 font-semibold">
                                • <strong>{totalServidores}</strong> servidor(es)
                            </span>
                            <span className="text-slate-500 font-semibold">
                                • <strong>{totalEquipamentos}</strong> equipamento(s)/material(is)
                            </span>
                            <span className="text-emerald-700 dark:text-emerald-400 font-bold">
                                • Total: {formatBRL(totalDespesas)}
                            </span>
                        </div>
                        {!readOnly && (
                            <button
                                type="button"
                                onClick={addAcao}
                                className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-black uppercase tracking-wider shadow-sm shrink-0"
                            >
                                <Plus size={15} /> Cadastrar Nova Ação
                            </button>
                        )}
                    </div>

                    {list.length === 0 ? (
                        <div className="p-8 rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 text-center space-y-3">
                            <ClipboardList size={28} className="mx-auto text-slate-300" />
                            <p className="text-xs text-slate-400 font-semibold">
                                Nenhuma ação cadastrada ainda. Clique em <strong>Cadastrar Nova Ação</strong> para começar.
                            </p>
                        </div>
                    ) : (
                        <div className="space-y-4">
                            {list.map((acao, idx) => {
                                const isCollapsed = Boolean(collapsedMap[acao.id]);
                                const acaoServ = (acao.pessoas || []).reduce((s, p) => s + (parseInt(p.quantidade, 10) || 0), 0);
                                const acaoVal = (acao.valores || []).reduce((s, v) => s + (Number(v.valor) || 0), 0);
                                const locs = Array.isArray(acao.localidades) ? acao.localidades : [];

                                return (
                                    <div
                                        key={acao.id || idx}
                                        className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-sm overflow-hidden"
                                    >
                                        {/* Cabeçalho da Ação */}
                                        <div className="px-4 py-3 bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-700 flex items-center justify-between gap-2">
                                            <button
                                                type="button"
                                                onClick={() => setCollapsedMap(prev => ({ ...prev, [acao.id]: !prev[acao.id] }))}
                                                className="flex items-center gap-2.5 text-left min-w-0 flex-1"
                                            >
                                                <span className="px-2.5 py-1 rounded-lg bg-blue-600 text-white text-[10px] font-black uppercase shrink-0">
                                                    Ação {idx + 1}
                                                </span>
                                                <span className="text-xs font-black text-slate-800 dark:text-slate-100 truncate">
                                                    {acao.titulo || 'Nova Ação sem título'}
                                                </span>
                                                <span className="hidden md:inline text-[10px] font-bold text-slate-400 shrink-0">
                                                    ({acaoServ} serv. • {(acao.equipamentos || []).length} equip. • {formatBRL(acaoVal)})
                                                </span>
                                            </button>
                                            <div className="flex items-center gap-1.5 shrink-0">
                                                <button
                                                    type="button"
                                                    onClick={() => setCollapsedMap(prev => ({ ...prev, [acao.id]: !prev[acao.id] }))}
                                                    className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-700"
                                                >
                                                    {isCollapsed ? <ChevronDown size={15} /> : <ChevronUp size={15} />}
                                                </button>
                                                {!readOnly && onValorarAcao && (
                                                    <button
                                                        type="button"
                                                        onClick={() => onValorarAcao(acao)}
                                                        className="px-2 py-1 rounded-lg bg-[#122e65] text-white text-[10px] font-bold hover:bg-[#193d82] inline-flex items-center gap-1"
                                                        title="Valorar recursos mobilizados desta ação"
                                                    >
                                                        <Calculator size={12} /> Valorar
                                                    </button>
                                                )}
                                                {!readOnly && (
                                                    <button
                                                        type="button"
                                                        onClick={() => removeAcao(acao.id)}
                                                        className="p-1.5 rounded-lg bg-rose-50 text-rose-600 hover:bg-rose-100"
                                                        title="Remover ação"
                                                    >
                                                        <Trash2 size={14} />
                                                    </button>
                                                )}
                                            </div>
                                        </div>

                                        {!isCollapsed && (
                                            <div className="p-4 space-y-5">
                                                {/* Dados Gerais da Ação */}
                                                <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                                                    <div className="sm:col-span-2">
                                                        <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">
                                                            Nome / Tipo da Ação *
                                                        </label>
                                                        <input
                                                            type="text"
                                                            disabled={readOnly}
                                                            value={acao.titulo || ''}
                                                            onChange={(e) => updateAcao(acao.id, 'titulo', e.target.value)}
                                                            placeholder="Ex: Desobstrução de vias / Atendimento médico emergencial"
                                                            className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-semibold outline-none"
                                                        />
                                                    </div>
                                                    <div>
                                                        <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">
                                                            Situação
                                                        </label>
                                                        <select
                                                            disabled={readOnly}
                                                            value={acao.status_acao || 'REALIZADA'}
                                                            onChange={(e) => updateAcao(acao.id, 'status_acao', e.target.value)}
                                                            className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-bold outline-none"
                                                        >
                                                            <option value="REALIZADA">Realizada</option>
                                                            <option value="EM_ANDAMENTO">Em andamento</option>
                                                        </select>
                                                    </div>
                                                    <div className="grid grid-cols-2 gap-2">
                                                        <div>
                                                            <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">Início</label>
                                                            <input
                                                                type="date"
                                                                disabled={readOnly}
                                                                value={acao.data_inicio || ''}
                                                                onChange={(e) => updateAcao(acao.id, 'data_inicio', e.target.value)}
                                                                className="w-full px-2 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-[11px] font-semibold outline-none"
                                                            />
                                                        </div>
                                                        <div>
                                                            <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">Fim</label>
                                                            <input
                                                                type="date"
                                                                disabled={readOnly}
                                                                value={acao.data_fim || ''}
                                                                onChange={(e) => updateAcao(acao.id, 'data_fim', e.target.value)}
                                                                className="w-full px-2 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-[11px] font-semibold outline-none"
                                                            />
                                                        </div>
                                                    </div>
                                                </div>

                                                {/* Localidades / Bairros (Modal Multi-Seleção - SEM digitação livre) */}
                                                <div className="space-y-1.5">
                                                    <div className="flex items-center justify-between gap-2">
                                                        <label className="block text-[10px] font-black uppercase text-slate-400">
                                                            Localidades / Bairros Atendidos (Seleção pelo Cadastro)
                                                        </label>
                                                        {!readOnly && (
                                                            <button
                                                                type="button"
                                                                onClick={() => setBairrosModalAcaoId(acao.id)}
                                                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-blue-50 hover:bg-blue-100 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300 text-[11px] font-black uppercase"
                                                            >
                                                                <MapPin size={12} /> Selecionar Bairros
                                                            </button>
                                                        )}
                                                    </div>
                                                    <div
                                                        onClick={() => !readOnly && setBairrosModalAcaoId(acao.id)}
                                                        className={`min-h-[42px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 flex flex-wrap items-center gap-1.5 ${
                                                            readOnly ? '' : 'cursor-pointer hover:border-blue-400 transition-colors'
                                                        }`}
                                                    >
                                                        {locs.length === 0 ? (
                                                            <span className="text-xs text-slate-400 font-medium flex items-center gap-1.5">
                                                                <MapPin size={13} /> Clique para selecionar um ou mais bairros...
                                                            </span>
                                                        ) : (
                                                            locs.map(b => (
                                                                <span
                                                                    key={b}
                                                                    onClick={(e) => e.stopPropagation()}
                                                                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-blue-100 dark:bg-blue-900/40 text-blue-800 dark:text-blue-200 text-[11px] font-bold"
                                                                >
                                                                    {b}
                                                                    {!readOnly && (
                                                                        <button
                                                                            type="button"
                                                                            onClick={() => updateAcao(acao.id, 'localidades', locs.filter(item => item !== b))}
                                                                            className="hover:text-rose-600"
                                                                        >
                                                                            <X size={11} />
                                                                        </button>
                                                                    )}
                                                                </span>
                                                            ))
                                                        )}
                                                    </div>
                                                </div>

                                                {/* Descrição da Ação */}
                                                <div>
                                                    <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">
                                                        Descrição objetiva do que foi executado
                                                    </label>
                                                    <textarea
                                                        rows={2}
                                                        disabled={readOnly}
                                                        value={acao.descricao_atividade || ''}
                                                        onChange={(e) => updateAcao(acao.id, 'descricao_atividade', e.target.value)}
                                                        placeholder="Descreva os serviços prestados e resultados alcançados..."
                                                        className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-medium outline-none"
                                                    />
                                                </div>

                                                {/* Sub-bloco 1: Pessoas / Equipes */}
                                                <div className="p-3.5 rounded-xl bg-slate-50/80 dark:bg-slate-800/40 border border-slate-200/80 dark:border-slate-700 space-y-2.5">
                                                    <div className="flex items-center justify-between gap-2">
                                                        <div className="flex items-center gap-2 text-xs font-black text-blue-700 dark:text-blue-400 uppercase">
                                                            <Users size={14} /> Pessoas / Equipes ({acaoServ} servidor(es))
                                                        </div>
                                                        {!readOnly && (
                                                            <button
                                                                type="button"
                                                                onClick={() => addPessoa(acao.id)}
                                                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-[10px] font-black uppercase"
                                                            >
                                                                <Plus size={12} /> Pessoa / Equipe
                                                            </button>
                                                        )}
                                                    </div>
                                                    {(acao.pessoas || []).length === 0 ? (
                                                        <p className="text-[11px] text-slate-400 italic">Nenhuma pessoa/equipe vinculada a esta ação.</p>
                                                    ) : (
                                                        <div className="space-y-2">
                                                            {(acao.pessoas || []).map(p => (
                                                                <div key={p.id} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                                                                    <div className="sm:col-span-8">
                                                                        <input
                                                                            type="text"
                                                                            disabled={readOnly}
                                                                            value={p.descricao || ''}
                                                                            onChange={(e) => updatePessoa(acao.id, p.id, 'descricao', e.target.value)}
                                                                            placeholder="Função / Equipe (Ex: Motoristas, Operadores, Enfermeiros)"
                                                                            className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold outline-none"
                                                                        />
                                                                    </div>
                                                                    <div className="sm:col-span-3">
                                                                        <input
                                                                            type="number"
                                                                            min="0"
                                                                            disabled={readOnly}
                                                                            value={p.quantidade ?? 0}
                                                                            onChange={(e) => updatePessoa(acao.id, p.id, 'quantidade', Math.max(0, parseInt(e.target.value, 10) || 0))}
                                                                            placeholder="Qtd."
                                                                            className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-black text-center outline-none"
                                                                        />
                                                                    </div>
                                                                    <div className="sm:col-span-1 flex justify-end">
                                                                        {!readOnly && (
                                                                            <button
                                                                                type="button"
                                                                                onClick={() => removePessoa(acao.id, p.id)}
                                                                                className="p-1.5 rounded-lg bg-rose-50 text-rose-600 hover:bg-rose-100"
                                                                            >
                                                                                <Trash2 size={13} />
                                                                            </button>
                                                                        )}
                                                                    </div>
                                                                </div>
                                                            ))}
                                                        </div>
                                                    )}
                                                </div>

                                                {/* Sub-bloco 2: Equipamentos / Materiais */}
                                                <div className="p-3.5 rounded-xl bg-slate-50/80 dark:bg-slate-800/40 border border-slate-200/80 dark:border-slate-700 space-y-2.5">
                                                    <div className="flex items-center justify-between gap-2">
                                                        <div className="flex items-center gap-2 text-xs font-black text-amber-700 dark:text-amber-400 uppercase">
                                                            <Wrench size={14} /> Equipamentos / Materiais ({(acao.equipamentos || []).length})
                                                        </div>
                                                        {!readOnly && (
                                                            <button
                                                                type="button"
                                                                onClick={() => addEquipamento(acao.id)}
                                                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[10px] font-black uppercase"
                                                            >
                                                                <Plus size={12} /> Equipamento / Material
                                                            </button>
                                                        )}
                                                    </div>
                                                    {(acao.equipamentos || []).length === 0 ? (
                                                        <p className="text-[11px] text-slate-400 italic">Nenhum equipamento ou material vinculado a esta ação.</p>
                                                    ) : (
                                                        <div className="space-y-2">
                                                            {(acao.equipamentos || []).map(eq => (
                                                                <div key={eq.id} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                                                                    <div className="sm:col-span-3">
                                                                        <select
                                                                            disabled={readOnly}
                                                                            value={eq.tipo || 'Equipamento'}
                                                                            onChange={(e) => updateEquipamento(acao.id, eq.id, 'tipo', e.target.value)}
                                                                            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold outline-none"
                                                                        >
                                                                            <option value="Equipamento">Equipamento</option>
                                                                            <option value="Veículo / Máquina">Veículo / Máquina</option>
                                                                            <option value="Insumo / Material">Insumo / Material</option>
                                                                            <option value="Outro">Outro</option>
                                                                        </select>
                                                                    </div>
                                                                    <div className="sm:col-span-4">
                                                                        <input
                                                                            type="text"
                                                                            disabled={readOnly}
                                                                            value={eq.nome || ''}
                                                                            onChange={(e) => updateEquipamento(acao.id, eq.id, 'nome', e.target.value)}
                                                                            placeholder="Ex: Retroescavadeira / Caminhão / Lona"
                                                                            className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold outline-none"
                                                                        />
                                                                    </div>
                                                                    <div className="sm:col-span-2">
                                                                        <input
                                                                            type="number"
                                                                            min="0"
                                                                            step="0.01"
                                                                            disabled={readOnly}
                                                                            value={eq.quantidade ?? 0}
                                                                            onChange={(e) => updateEquipamento(acao.id, eq.id, 'quantidade', Math.max(0, Number(e.target.value) || 0))}
                                                                            placeholder="Qtd."
                                                                            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-black text-center outline-none"
                                                                        />
                                                                    </div>
                                                                    <div className="sm:col-span-2">
                                                                        <input
                                                                            type="text"
                                                                            disabled={readOnly}
                                                                            value={eq.unidade || ''}
                                                                            onChange={(e) => updateEquipamento(acao.id, eq.id, 'unidade', e.target.value)}
                                                                            placeholder="un., h, L..."
                                                                            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold outline-none"
                                                                        />
                                                                    </div>
                                                                    <div className="sm:col-span-1 flex justify-end">
                                                                        {!readOnly && (
                                                                            <button
                                                                                type="button"
                                                                                onClick={() => removeEquipamento(acao.id, eq.id)}
                                                                                className="p-1.5 rounded-lg bg-rose-50 text-rose-600 hover:bg-rose-100"
                                                                            >
                                                                                <Trash2 size={13} />
                                                                            </button>
                                                                        )}
                                                                    </div>
                                                                </div>
                                                            ))}
                                                        </div>
                                                    )}
                                                </div>

                                                {/* Sub-bloco 3: Valores / Custos */}
                                                <div className="p-3.5 rounded-xl bg-slate-50/80 dark:bg-slate-800/40 border border-slate-200/80 dark:border-slate-700 space-y-2.5">
                                                    <div className="flex items-center justify-between gap-2">
                                                        <div className="flex items-center gap-2 text-xs font-black text-emerald-700 dark:text-emerald-400 uppercase">
                                                            <DollarSign size={14} /> Valores / Custos ({formatBRL(acaoVal)})
                                                        </div>
                                                        {!readOnly && (
                                                            <button
                                                                type="button"
                                                                onClick={() => addValor(acao.id)}
                                                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-black uppercase"
                                                            >
                                                                <Plus size={12} /> Valor / Custo
                                                            </button>
                                                        )}
                                                    </div>
                                                    {(acao.valores || []).length === 0 ? (
                                                        <p className="text-[11px] text-slate-400 italic">Nenhum valor ou custo vinculado a esta ação.</p>
                                                    ) : (
                                                        <div className="space-y-2">
                                                            {(acao.valores || []).map(v => (
                                                                <div key={v.id} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                                                                    <div className="sm:col-span-3">
                                                                        <select
                                                                            disabled={readOnly}
                                                                            value={v.fonte || 'Recursos Próprios Municipais'}
                                                                            onChange={(e) => updateValor(acao.id, v.id, 'fonte', e.target.value)}
                                                                            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold outline-none"
                                                                        >
                                                                            <option value="Recursos Próprios Municipais">Recursos Próprios</option>
                                                                            <option value="Recurso Estadual">Recurso Estadual</option>
                                                                            <option value="Recurso Federal">Recurso Federal</option>
                                                                            <option value="Doação / Parceria">Doação / Parceria</option>
                                                                            <option value="Outros">Outros</option>
                                                                        </select>
                                                                    </div>
                                                                    <div className="sm:col-span-4">
                                                                        <input
                                                                            type="text"
                                                                            disabled={readOnly}
                                                                            value={v.tipo_despesa || ''}
                                                                            onChange={(e) => updateValor(acao.id, v.id, 'tipo_despesa', e.target.value)}
                                                                            placeholder="Ex: Combustível / Locação / Insumos"
                                                                            className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold outline-none"
                                                                        />
                                                                    </div>
                                                                    <div className="sm:col-span-2">
                                                                        <CurrencyInput
                                                                            disabled={readOnly}
                                                                            value={v.valor ?? ''}
                                                                            onChange={(val) => updateValor(acao.id, v.id, 'valor', val === '' ? 0 : val)}
                                                                            placeholder="R$ 0,00"
                                                                            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-black text-right outline-none"
                                                                        />
                                                                    </div>
                                                                    <div className="sm:col-span-2">
                                                                        <input
                                                                            type="text"
                                                                            disabled={readOnly}
                                                                            value={v.documento_ref || ''}
                                                                            onChange={(e) => updateValor(acao.id, v.id, 'documento_ref', e.target.value)}
                                                                            placeholder="NF / Empenho"
                                                                            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs outline-none"
                                                                        />
                                                                    </div>
                                                                    <div className="sm:col-span-1 flex justify-end">
                                                                        {!readOnly && (
                                                                            <button
                                                                                type="button"
                                                                                onClick={() => removeValor(acao.id, v.id)}
                                                                                className="p-1.5 rounded-lg bg-rose-50 text-rose-600 hover:bg-rose-100"
                                                                            >
                                                                                <Trash2 size={13} />
                                                                            </button>
                                                                        )}
                                                                    </div>
                                                                </div>
                                                            ))}
                                                        </div>
                                                    )}
                                                </div>
                                            </div>
                                        )}
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </>
            )}

            {/* Modal Multi-Seleção de Bairros */}
            <BairrosMultiSelectModal
                isOpen={Boolean(bairrosModalAcaoId)}
                onClose={() => setBairrosModalAcaoId(null)}
                selected={activeModalAcao?.localidades || []}
                onConfirm={(selectedList) => {
                    if (bairrosModalAcaoId) {
                        updateAcao(bairrosModalAcaoId, 'localidades', selectedList);
                    }
                }}
            />
        </div>
    );
};

export default AtuacaoOrgaoSection;
