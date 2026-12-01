import React, { useState, useEffect, useMemo } from 'react';
import {
    MapPin, Signpost, Plus, Search, Pencil, Trash2, X,
    Loader2, Database, AlertTriangle, RefreshCw, Building2, CheckCircle2, Filter
} from 'lucide-react';
import { toast } from '../../components/ToastNotification';
import {
    listBairros,
    createBairro,
    updateBairro,
    deleteBairro,
    listLogradouros,
    createLogradouro,
    updateLogradouro,
    deleteLogradouro,
} from '../../services/localidadesService';

const PAGE_SIZE = 50;

const LocalidadesTab = () => {
    const [subTab, setSubTab] = useState('bairros'); // 'bairros' | 'ruas'
    const [loading, setLoading] = useState(true);

    // Dados do banco
    const [bairros, setBairros] = useState([]);
    const [bairrosTableMissing, setBairrosTableMissing] = useState(false);
    const [ruas, setRuas] = useState([]);
    const [ruasTableMissing, setRuasTableMissing] = useState(false);

    // Filtros
    const [bairroSearch, setBairroSearch] = useState('');
    const [ruaSearch, setRuaSearch] = useState('');
    const [ruaBairroFilter, setRuaBairroFilter] = useState('');
    const [ruasVisibleCount, setRuasVisibleCount] = useState(PAGE_SIZE);

    // Modal de Bairro (criar / editar)
    const [bairroModal, setBairroModal] = useState({ open: false, editing: null, nome: '' });
    const [savingBairro, setSavingBairro] = useState(false);

    // Modal de Rua (criar / editar)
    const [ruaModal, setRuaModal] = useState({ open: false, editing: null, nome: '', bairro: '' });
    const [savingRua, setSavingRua] = useState(false);

    // Modal de confirmação de exclusão
    const [deleteTarget, setDeleteTarget] = useState(null); // { type: 'bairro' | 'rua', item }
    const [deleting, setDeleting] = useState(false);

    const loadAll = async () => {
        setLoading(true);
        const [bRes, rRes] = await Promise.all([
            listBairros({ forceRefresh: true }),
            listLogradouros({ forceRefresh: true }),
        ]);

        setBairros(bRes.data || []);
        setBairrosTableMissing(Boolean(bRes.tableMissing));
        setRuas(rRes.data || []);
        setRuasTableMissing(Boolean(rRes.tableMissing));
        setLoading(false);
    };

    useEffect(() => {
        loadAll();
    }, []);

    const isTableMissing = bairrosTableMissing || ruasTableMissing;

    // Contagem de ruas por bairro (case-insensitive)
    const ruasCountByBairro = useMemo(() => {
        const counts = {};
        ruas.forEach((r) => {
            const key = (r.bairro || '').trim().toLowerCase();
            if (key) counts[key] = (counts[key] || 0) + 1;
        });
        return counts;
    }, [ruas]);

    const bairrosNamesList = useMemo(() => {
        const set = new Set();
        bairros.forEach((b) => {
            if (b.nome) set.add(b.nome.trim());
        });
        ruas.forEach((r) => {
            if (r.bairro) set.add(r.bairro.trim());
        });
        return Array.from(set).sort((a, b) => a.localeCompare(b, 'pt-BR'));
    }, [bairros, ruas]);

    const filteredBairros = useMemo(() => {
        const q = bairroSearch.trim().toLowerCase();
        if (!q) return bairros;
        return bairros.filter((b) => (b.nome || '').toLowerCase().includes(q));
    }, [bairros, bairroSearch]);

    const filteredRuas = useMemo(() => {
        const q = ruaSearch.trim().toLowerCase();
        const bf = ruaBairroFilter.trim().toLowerCase();
        return ruas.filter((r) => {
            if (bf && (r.bairro || '').toLowerCase() !== bf) return false;
            if (q) {
                return (
                    (r.nome || '').toLowerCase().includes(q) ||
                    (r.bairro || '').toLowerCase().includes(q)
                );
            }
            return true;
        });
    }, [ruas, ruaSearch, ruaBairroFilter]);

    useEffect(() => {
        setRuasVisibleCount(PAGE_SIZE);
    }, [ruaSearch, ruaBairroFilter]);

    // ======================== HANDLERS MODAL BAIRRO ========================

    const openNewBairroModal = () => {
        setBairroModal({ open: true, editing: null, nome: '' });
    };

    const openEditBairroModal = (bairro) => {
        setBairroModal({ open: true, editing: bairro, nome: bairro.nome || '' });
    };

    const closeBairroModal = () => {
        if (savingBairro) return;
        setBairroModal({ open: false, editing: null, nome: '' });
    };

    const handleSubmitBairro = async (e) => {
        e.preventDefault();
        const nome = bairroModal.nome.trim();
        if (!nome) {
            toast.error('Informe o nome do bairro.');
            return;
        }
        setSavingBairro(true);
        try {
            if (bairroModal.editing) {
                const updated = await updateBairro(bairroModal.editing.id, nome);
                setBairros((prev) =>
                    prev
                        .map((b) => (b.id === bairroModal.editing.id ? updated : b))
                        .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'))
                );
                toast.success(`Bairro atualizado para "${updated.nome}"!`);
            } else {
                const created = await createBairro(nome);
                setBairros((prev) =>
                    [...prev, created].sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'))
                );
                toast.success(`Bairro "${created.nome}" cadastrado com sucesso!`);
            }
            setBairroModal({ open: false, editing: null, nome: '' });
        } catch (err) {
            toast.error(
                err.message?.includes('duplicate')
                    ? 'Este bairro já está cadastrado.'
                    : (err.message || 'Erro ao salvar bairro.')
            );
        } finally {
            setSavingBairro(false);
        }
    };

    // ======================== HANDLERS MODAL RUA ========================

    const openNewRuaModal = () => {
        setRuaModal({
            open: true,
            editing: null,
            nome: '',
            bairro: ruaBairroFilter || '',
        });
    };

    const openEditRuaModal = (rua) => {
        setRuaModal({
            open: true,
            editing: rua,
            nome: rua.nome || '',
            bairro: rua.bairro || '',
        });
    };

    const closeRuaModal = () => {
        if (savingRua) return;
        setRuaModal({ open: false, editing: null, nome: '', bairro: '' });
    };

    const handleSubmitRua = async (e) => {
        e.preventDefault();
        const nome = ruaModal.nome.trim();
        const bairro = ruaModal.bairro.trim();
        if (!nome) {
            toast.error('Informe o nome da rua / logradouro.');
            return;
        }
        if (!bairro) {
            toast.error('Selecione ou informe o bairro.');
            return;
        }

        setSavingRua(true);
        try {
            if (ruaModal.editing) {
                const updated = await updateLogradouro(ruaModal.editing.id, { nome, bairro });
                setRuas((prev) =>
                    prev
                        .map((r) => (r.id === ruaModal.editing.id ? updated : r))
                        .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'))
                );
                toast.success(`Logradouro "${updated.nome}" atualizado!`);
            } else {
                const created = await createLogradouro({ nome, bairro });
                setRuas((prev) =>
                    [...prev, created].sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'))
                );
                toast.success(`Logradouro "${created.nome}" cadastrado com sucesso!`);
            }
            setRuaModal({ open: false, editing: null, nome: '', bairro: '' });
        } catch (err) {
            toast.error(
                err.message?.includes('duplicate')
                    ? 'Esta rua já está cadastrada neste bairro.'
                    : (err.message || 'Erro ao salvar logradouro.')
            );
        } finally {
            setSavingRua(false);
        }
    };

    // ======================== EXCLUSÃO ========================

    const handleConfirmDelete = async () => {
        if (!deleteTarget) return;
        setDeleting(true);
        try {
            if (deleteTarget.type === 'bairro') {
                await deleteBairro(deleteTarget.item.id);
                setBairros((prev) => prev.filter((b) => b.id !== deleteTarget.item.id));
                toast.success(`Bairro "${deleteTarget.item.nome}" removido.`);
            } else {
                await deleteLogradouro(deleteTarget.item.id);
                setRuas((prev) => prev.filter((r) => r.id !== deleteTarget.item.id));
                toast.success(`Logradouro "${deleteTarget.item.nome}" removido.`);
            }
            setDeleteTarget(null);
        } catch (err) {
            toast.error(err.message || 'Erro ao remover registro.');
        } finally {
            setDeleting(false);
        }
    };

    const handleJumpToBairroRuas = (bairroNome) => {
        setRuaBairroFilter(bairroNome);
        setRuaSearch('');
        setSubTab('ruas');
    };

    return (
        <div className="space-y-6">
            {/* KPI Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 shadow-sm flex items-center gap-4">
                    <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-teal-500 to-emerald-600 text-white flex items-center justify-center shadow-md shadow-teal-500/20 shrink-0">
                        <MapPin size={22} />
                    </div>
                    <div>
                        <p className="text-[10px] font-black uppercase tracking-widest text-slate-400">
                            Bairros / Localidades
                        </p>
                        <p className="text-2xl font-black text-slate-800 dark:text-slate-100 leading-tight">
                            {loading ? '—' : bairros.length}
                        </p>
                    </div>
                </div>

                <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 shadow-sm flex items-center gap-4">
                    <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-blue-500 to-indigo-600 text-white flex items-center justify-center shadow-md shadow-blue-500/20 shrink-0">
                        <Signpost size={22} />
                    </div>
                    <div>
                        <p className="text-[10px] font-black uppercase tracking-widest text-slate-400">
                            Ruas / Logradouros
                        </p>
                        <p className="text-2xl font-black text-slate-800 dark:text-slate-100 leading-tight">
                            {loading ? '—' : ruas.length}
                        </p>
                    </div>
                </div>

                <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 shadow-sm flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3.5 min-w-0">
                        <div className={`w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 ${
                            isTableMissing
                                ? 'bg-amber-100 dark:bg-amber-900/30 text-amber-600'
                                : 'bg-emerald-50 dark:bg-emerald-900/30 text-emerald-600'
                        }`}>
                            {isTableMissing ? <AlertTriangle size={22} /> : <CheckCircle2 size={22} />}
                        </div>
                        <div className="min-w-0">
                            <p className="text-[10px] font-black uppercase tracking-widest text-slate-400">
                                Sincronização
                            </p>
                            <p className="text-xs font-black text-slate-700 dark:text-slate-200 truncate">
                                {isTableMissing ? 'Tabela pendente' : 'Base central ativa'}
                            </p>
                        </div>
                    </div>
                    <button
                        type="button"
                        onClick={loadAll}
                        disabled={loading}
                        className="p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-blue-600 hover:bg-blue-50 dark:hover:bg-slate-800 transition-colors shrink-0"
                        title="Atualizar dados do banco"
                    >
                        <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
                    </button>
                </div>
            </div>

            {/* Aviso caso as tabelas ainda não tenham sido criadas no Supabase */}
            {isTableMissing && (
                <div className="bg-amber-50 dark:bg-amber-900/20 border border-amber-300 dark:border-amber-700 rounded-2xl p-4 flex items-start gap-3">
                    <AlertTriangle size={18} className="text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                    <div className="text-xs text-amber-900 dark:text-amber-200 space-y-1">
                        <p className="font-black uppercase">Tabelas ainda não encontradas no banco de dados</p>
                        <p>
                            Execute o script SQL{' '}
                            <code className="px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-900/50 font-mono text-[11px]">
                                supabase/migrations/20261201_bairros_logradouros.sql
                            </code>{' '}
                            no SQL Editor do Supabase e clique no botão de atualizar acima.
                        </p>
                    </div>
                </div>
            )}

            {/* Barra de Abas + Botão Principal de Inclusão */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-1.5 bg-white dark:bg-slate-900 p-1.5 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm w-fit">
                    <button
                        type="button"
                        onClick={() => setSubTab('bairros')}
                        className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-black transition-all ${
                            subTab === 'bairros'
                                ? 'bg-teal-600 text-white shadow-sm shadow-teal-600/25'
                                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                        }`}
                    >
                        <MapPin size={15} />
                        Bairros
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                            subTab === 'bairros'
                                ? 'bg-white/20 text-white'
                                : 'bg-slate-100 dark:bg-slate-800 text-slate-500'
                        }`}>
                            {bairros.length}
                        </span>
                    </button>

                    <button
                        type="button"
                        onClick={() => setSubTab('ruas')}
                        className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-black transition-all ${
                            subTab === 'ruas'
                                ? 'bg-blue-600 text-white shadow-sm shadow-blue-600/25'
                                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                        }`}
                    >
                        <Signpost size={15} />
                        Ruas / Logradouros
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                            subTab === 'ruas'
                                ? 'bg-white/20 text-white'
                                : 'bg-slate-100 dark:bg-slate-800 text-slate-500'
                        }`}>
                            {ruas.length}
                        </span>
                    </button>
                </div>

                {subTab === 'bairros' ? (
                    <button
                        type="button"
                        onClick={openNewBairroModal}
                        disabled={isTableMissing}
                        className="px-5 py-3 rounded-2xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-black uppercase tracking-wider flex items-center justify-center gap-2 shadow-md shadow-teal-600/20 transition-all disabled:opacity-50"
                    >
                        <Plus size={16} /> Novo Bairro
                    </button>
                ) : (
                    <button
                        type="button"
                        onClick={openNewRuaModal}
                        disabled={isTableMissing}
                        className="px-5 py-3 rounded-2xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-black uppercase tracking-wider flex items-center justify-center gap-2 shadow-md shadow-blue-600/20 transition-all disabled:opacity-50"
                    >
                        <Plus size={16} /> Nova Rua
                    </button>
                )}
            </div>

            {/* Conteúdo Principal */}
            {loading ? (
                <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-14 flex flex-col items-center justify-center text-slate-400 gap-3 shadow-sm">
                    <Loader2 size={28} className="animate-spin text-teal-600" />
                    <span className="text-xs font-bold uppercase tracking-wider">Carregando base de localidades...</span>
                </div>
            ) : subTab === 'bairros' ? (
                /* ======================== LISTAGEM BAIRROS ======================== */
                <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden">
                    <div className="p-4 sm:p-5 border-b border-slate-100 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-slate-50/70 dark:bg-slate-900/50">
                        <div className="relative flex-1">
                            <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                            <input
                                type="text"
                                value={bairroSearch}
                                onChange={(e) => setBairroSearch(e.target.value)}
                                placeholder="Pesquisar bairro ou comunidade..."
                                className="w-full pl-10 pr-9 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-semibold outline-none focus:border-teal-500 focus:ring-2 focus:ring-teal-500/15 transition-all"
                            />
                            {bairroSearch && (
                                <button
                                    type="button"
                                    onClick={() => setBairroSearch('')}
                                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                                >
                                    <X size={14} />
                                </button>
                            )}
                        </div>
                        <div className="text-[11px] font-bold text-slate-400 shrink-0">
                            {filteredBairros.length} de {bairros.length} bairro(s)
                        </div>
                    </div>

                    {filteredBairros.length === 0 ? (
                        <div className="py-14 px-6 text-center space-y-3">
                            <div className="w-12 h-12 rounded-2xl bg-slate-100 dark:bg-slate-800 text-slate-400 flex items-center justify-center mx-auto">
                                <Database size={22} />
                            </div>
                            <p className="text-xs font-bold text-slate-500">
                                {bairros.length === 0
                                    ? 'Nenhum bairro cadastrado ainda. Clique em "Novo Bairro" para incluir.'
                                    : 'Nenhum bairro encontrado para a pesquisa informada.'}
                            </p>
                        </div>
                    ) : (
                        <div className="divide-y divide-slate-100 dark:divide-slate-800/80 max-h-[540px] overflow-y-auto">
                            {filteredBairros.map((b) => {
                                const qtdRuas = ruasCountByBairro[(b.nome || '').trim().toLowerCase()] || 0;
                                return (
                                    <div
                                        key={b.id}
                                        className="px-4 sm:px-5 py-3.5 flex items-center justify-between gap-3 hover:bg-teal-50/40 dark:hover:bg-slate-800/40 transition-colors group"
                                    >
                                        <div className="flex items-center gap-3.5 min-w-0">
                                            <div className="w-9 h-9 rounded-xl bg-teal-50 dark:bg-teal-900/30 text-teal-600 dark:text-teal-400 flex items-center justify-center shrink-0">
                                                <Building2 size={16} />
                                            </div>
                                            <div className="min-w-0">
                                                <p className="text-sm font-bold text-slate-800 dark:text-slate-100 truncate">
                                                    {b.nome}
                                                </p>
                                                <button
                                                    type="button"
                                                    onClick={() => handleJumpToBairroRuas(b.nome)}
                                                    className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-400 hover:text-blue-600 transition-colors"
                                                    title="Ver ruas deste bairro"
                                                >
                                                    <Signpost size={11} />
                                                    {qtdRuas === 0
                                                        ? 'Nenhuma rua vinculada'
                                                        : `${qtdRuas} ${qtdRuas === 1 ? 'rua cadastrada' : 'ruas cadastradas'}`}
                                                </button>
                                            </div>
                                        </div>

                                        <div className="flex items-center gap-1.5 shrink-0">
                                            <button
                                                type="button"
                                                onClick={() => openEditBairroModal(b)}
                                                className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700 dark:hover:bg-blue-900/30 text-[11px] font-bold flex items-center gap-1.5 transition-colors"
                                                title="Editar bairro"
                                            >
                                                <Pencil size={13} />
                                                <span className="hidden sm:inline">Editar</span>
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => setDeleteTarget({ type: 'bairro', item: b })}
                                                className="p-2 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-400 hover:border-rose-300 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-900/30 transition-colors"
                                                title="Excluir bairro"
                                            >
                                                <Trash2 size={14} />
                                            </button>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </div>
            ) : (
                /* ======================== LISTAGEM RUAS / LOGRADOUROS ======================== */
                <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden">
                    <div className="p-4 sm:p-5 border-b border-slate-100 dark:border-slate-800 space-y-3 bg-slate-50/70 dark:bg-slate-900/50">
                        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                            <div className="relative sm:col-span-7">
                                <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                                <input
                                    type="text"
                                    value={ruaSearch}
                                    onChange={(e) => setRuaSearch(e.target.value)}
                                    placeholder="Pesquisar por nome da rua, avenida ou bairro..."
                                    className="w-full pl-10 pr-9 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-semibold outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15 transition-all"
                                />
                                {ruaSearch && (
                                    <button
                                        type="button"
                                        onClick={() => setRuaSearch('')}
                                        className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                                    >
                                        <X size={14} />
                                    </button>
                                )}
                            </div>
                            <div className="relative sm:col-span-5">
                                <Filter size={14} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                                <select
                                    value={ruaBairroFilter}
                                    onChange={(e) => setRuaBairroFilter(e.target.value)}
                                    className="w-full pl-9 pr-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-bold text-slate-700 dark:text-slate-200 outline-none focus:border-blue-500"
                                >
                                    <option value="">Todos os bairros ({bairrosNamesList.length})</option>
                                    {bairrosNamesList.map((nome) => (
                                        <option key={nome} value={nome}>
                                            {nome}
                                        </option>
                                    ))}
                                </select>
                            </div>
                        </div>

                        <div className="flex items-center justify-between text-[11px] font-bold text-slate-400">
                            <span>
                                Exibindo {Math.min(ruasVisibleCount, filteredRuas.length)} de {filteredRuas.length} logradouro(s)
                            </span>
                            {ruaBairroFilter && (
                                <button
                                    type="button"
                                    onClick={() => setRuaBairroFilter('')}
                                    className="text-blue-600 hover:underline flex items-center gap-1"
                                >
                                    <X size={12} /> Limpar filtro de bairro
                                </button>
                            )}
                        </div>
                    </div>

                    {filteredRuas.length === 0 ? (
                        <div className="py-14 px-6 text-center space-y-3">
                            <div className="w-12 h-12 rounded-2xl bg-slate-100 dark:bg-slate-800 text-slate-400 flex items-center justify-center mx-auto">
                                <Signpost size={22} />
                            </div>
                            <p className="text-xs font-bold text-slate-500">
                                {ruas.length === 0
                                    ? 'Nenhuma rua cadastrada ainda. Clique em "Nova Rua" para incluir.'
                                    : 'Nenhuma rua encontrada para o filtro informado.'}
                            </p>
                        </div>
                    ) : (
                        <>
                            <div className="divide-y divide-slate-100 dark:divide-slate-800/80 max-h-[540px] overflow-y-auto">
                                {filteredRuas.slice(0, ruasVisibleCount).map((r) => (
                                    <div
                                        key={r.id}
                                        className="px-4 sm:px-5 py-3.5 flex items-center justify-between gap-3 hover:bg-blue-50/40 dark:hover:bg-slate-800/40 transition-colors"
                                    >
                                        <div className="flex items-center gap-3.5 min-w-0">
                                            <div className="w-9 h-9 rounded-xl bg-blue-50 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
                                                <Signpost size={16} />
                                            </div>
                                            <div className="min-w-0">
                                                <p className="text-sm font-bold text-slate-800 dark:text-slate-100 truncate">
                                                    {r.nome}
                                                </p>
                                                <span className="inline-flex items-center gap-1 mt-0.5 px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-[10px] font-bold text-slate-500 dark:text-slate-300">
                                                    <MapPin size={10} className="text-teal-600" />
                                                    {r.bairro || 'Sem bairro'}
                                                </span>
                                            </div>
                                        </div>

                                        <div className="flex items-center gap-1.5 shrink-0">
                                            <button
                                                type="button"
                                                onClick={() => openEditRuaModal(r)}
                                                className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700 dark:hover:bg-blue-900/30 text-[11px] font-bold flex items-center gap-1.5 transition-colors"
                                                title="Editar logradouro"
                                            >
                                                <Pencil size={13} />
                                                <span className="hidden sm:inline">Editar</span>
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => setDeleteTarget({ type: 'rua', item: r })}
                                                className="p-2 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-400 hover:border-rose-300 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-900/30 transition-colors"
                                                title="Excluir logradouro"
                                            >
                                                <Trash2 size={14} />
                                            </button>
                                        </div>
                                    </div>
                                ))}
                            </div>

                            {filteredRuas.length > ruasVisibleCount && (
                                <div className="p-4 border-t border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/40">
                                    <button
                                        type="button"
                                        onClick={() => setRuasVisibleCount((c) => c + PAGE_SIZE)}
                                        className="w-full py-2.5 rounded-xl border border-blue-200 dark:border-blue-800 bg-white dark:bg-slate-900 text-xs font-black text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-900/20 transition-colors"
                                    >
                                        Carregar mais ({filteredRuas.length - ruasVisibleCount} restantes)
                                    </button>
                                </div>
                            )}
                        </>
                    )}
                </div>
            )}

            {/* ======================== MODAL: NOVO / EDITAR BAIRRO ======================== */}
            {bairroModal.open && (
                <div
                    className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-150"
                    onClick={closeBairroModal}
                >
                    <div
                        className="bg-white dark:bg-slate-900 w-full max-w-md rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden animate-in zoom-in-95 duration-150"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <div className="px-6 py-5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between bg-gradient-to-r from-teal-50/80 to-white dark:from-teal-950/30 dark:to-slate-900">
                            <div className="flex items-center gap-3">
                                <div className="w-10 h-10 rounded-2xl bg-teal-600 text-white flex items-center justify-center shadow-sm">
                                    <MapPin size={18} />
                                </div>
                                <div>
                                    <h3 className="text-sm font-black uppercase tracking-wide text-slate-800 dark:text-slate-100">
                                        {bairroModal.editing ? 'Editar Bairro' : 'Novo Bairro / Localidade'}
                                    </h3>
                                    <p className="text-[11px] font-medium text-slate-500">
                                        {bairroModal.editing
                                            ? 'Atualize o nome oficial do bairro na base.'
                                            : 'Cadastre um novo bairro para uso em todo o SIGERD.'}
                                    </p>
                                </div>
                            </div>
                            <button
                                type="button"
                                onClick={closeBairroModal}
                                className="p-2 rounded-xl text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                            >
                                <X size={18} />
                            </button>
                        </div>

                        <form onSubmit={handleSubmitBairro} className="p-6 space-y-5">
                            <div>
                                <label className="block text-[11px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-2">
                                    Nome do Bairro / Comunidade *
                                </label>
                                <input
                                    type="text"
                                    autoFocus
                                    required
                                    value={bairroModal.nome}
                                    onChange={(e) => setBairroModal((prev) => ({ ...prev, nome: e.target.value }))}
                                    placeholder="Ex: Centro, Alto Santa Maria, São Luís..."
                                    className="w-full px-4 py-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm font-bold text-slate-800 dark:text-slate-100 outline-none focus:border-teal-500 focus:ring-2 focus:ring-teal-500/20"
                                />
                            </div>

                            <div className="flex items-center justify-end gap-2 pt-2">
                                <button
                                    type="button"
                                    onClick={closeBairroModal}
                                    disabled={savingBairro}
                                    className="px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                                >
                                    Cancelar
                                </button>
                                <button
                                    type="submit"
                                    disabled={savingBairro || !bairroModal.nome.trim()}
                                    className="px-5 py-2.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-black uppercase tracking-wider flex items-center gap-2 shadow-sm disabled:opacity-50"
                                >
                                    {savingBairro && <Loader2 size={14} className="animate-spin" />}
                                    {bairroModal.editing ? 'Salvar Alterações' : 'Cadastrar Bairro'}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* ======================== MODAL: NOVA / EDITAR RUA ======================== */}
            {ruaModal.open && (
                <div
                    className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-150"
                    onClick={closeRuaModal}
                >
                    <div
                        className="bg-white dark:bg-slate-900 w-full max-w-md rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden animate-in zoom-in-95 duration-150"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <div className="px-6 py-5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between bg-gradient-to-r from-blue-50/80 to-white dark:from-blue-950/30 dark:to-slate-900">
                            <div className="flex items-center gap-3">
                                <div className="w-10 h-10 rounded-2xl bg-blue-600 text-white flex items-center justify-center shadow-sm">
                                    <Signpost size={18} />
                                </div>
                                <div>
                                    <h3 className="text-sm font-black uppercase tracking-wide text-slate-800 dark:text-slate-100">
                                        {ruaModal.editing ? 'Editar Logradouro' : 'Nova Rua / Logradouro'}
                                    </h3>
                                    <p className="text-[11px] font-medium text-slate-500">
                                        Informe o nome da via e vincule ao bairro correspondente.
                                    </p>
                                </div>
                            </div>
                            <button
                                type="button"
                                onClick={closeRuaModal}
                                className="p-2 rounded-xl text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                            >
                                <X size={18} />
                            </button>
                        </div>

                        <form onSubmit={handleSubmitRua} className="p-6 space-y-4">
                            <div>
                                <label className="block text-[11px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-2">
                                    Nome da Rua / Logradouro *
                                </label>
                                <input
                                    type="text"
                                    autoFocus
                                    required
                                    value={ruaModal.nome}
                                    onChange={(e) => setRuaModal((prev) => ({ ...prev, nome: e.target.value }))}
                                    placeholder="Ex: Rua Henrique Potratz, Av. Frederico Grulke..."
                                    className="w-full px-4 py-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm font-bold text-slate-800 dark:text-slate-100 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20"
                                />
                            </div>

                            <div>
                                <label className="block text-[11px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-2">
                                    Bairro / Localidade *
                                </label>
                                <select
                                    required
                                    value={ruaModal.bairro}
                                    onChange={(e) => setRuaModal((prev) => ({ ...prev, bairro: e.target.value }))}
                                    className="w-full px-4 py-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm font-bold text-slate-800 dark:text-slate-100 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20"
                                >
                                    <option value="">Selecione o bairro...</option>
                                    {bairrosNamesList.map((nome) => (
                                        <option key={nome} value={nome}>
                                            {nome}
                                        </option>
                                    ))}
                                </select>
                                <p className="text-[11px] text-slate-400 mt-1.5">
                                    Não encontrou o bairro? Cadastre-o primeiro na aba <strong>Bairros</strong>.
                                </p>
                            </div>

                            <div className="flex items-center justify-end gap-2 pt-3">
                                <button
                                    type="button"
                                    onClick={closeRuaModal}
                                    disabled={savingRua}
                                    className="px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                                >
                                    Cancelar
                                </button>
                                <button
                                    type="submit"
                                    disabled={savingRua || !ruaModal.nome.trim() || !ruaModal.bairro.trim()}
                                    className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-black uppercase tracking-wider flex items-center gap-2 shadow-sm disabled:opacity-50"
                                >
                                    {savingRua && <Loader2 size={14} className="animate-spin" />}
                                    {ruaModal.editing ? 'Salvar Alterações' : 'Cadastrar Rua'}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* ======================== MODAL: CONFIRMAR EXCLUSÃO ======================== */}
            {deleteTarget && (
                <div
                    className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-150"
                    onClick={() => !deleting && setDeleteTarget(null)}
                >
                    <div
                        className="bg-white dark:bg-slate-900 w-full max-w-sm rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xl p-6 space-y-4 animate-in zoom-in-95 duration-150"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <div className="w-12 h-12 rounded-2xl bg-rose-50 dark:bg-rose-900/30 text-rose-600 flex items-center justify-center mx-auto">
                            <Trash2 size={22} />
                        </div>
                        <div className="text-center space-y-1">
                            <h3 className="text-sm font-black uppercase text-slate-800 dark:text-slate-100">
                                Confirmar Exclusão
                            </h3>
                            <p className="text-xs text-slate-500 dark:text-slate-400">
                                Deseja remover{' '}
                                <strong className="text-slate-700 dark:text-slate-200">
                                    {deleteTarget.item.nome}
                                </strong>
                                {deleteTarget.type === 'rua' && deleteTarget.item.bairro
                                    ? ` (${deleteTarget.item.bairro})`
                                    : ''}{' '}
                                da base de dados?
                            </p>
                        </div>
                        <div className="flex items-center justify-center gap-2 pt-2">
                            <button
                                type="button"
                                onClick={() => setDeleteTarget(null)}
                                disabled={deleting}
                                className="flex-1 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                            >
                                Cancelar
                            </button>
                            <button
                                type="button"
                                onClick={handleConfirmDelete}
                                disabled={deleting}
                                className="flex-1 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-black uppercase tracking-wider flex items-center justify-center gap-1.5 disabled:opacity-50"
                            >
                                {deleting && <Loader2 size={14} className="animate-spin" />}
                                Excluir
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

export default LocalidadesTab;
