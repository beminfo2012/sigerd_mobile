import React, { useState, useEffect, useMemo } from 'react';
import {
    MapPin, Signpost, Plus, Search, Pencil, Trash2, Check, X,
    Loader2, Database, AlertTriangle, RefreshCw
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

    // Bairros state
    const [bairros, setBairros] = useState([]);
    const [bairrosTableMissing, setBairrosTableMissing] = useState(false);
    const [bairroSearch, setBairroSearch] = useState('');
    const [newBairroNome, setNewBairroNome] = useState('');
    const [editingBairroId, setEditingBairroId] = useState(null);
    const [editingBairroNome, setEditingBairroNome] = useState('');
    const [savingBairro, setSavingBairro] = useState(false);

    // Logradouros (Ruas) state
    const [ruas, setRuas] = useState([]);
    const [ruasTableMissing, setRuasTableMissing] = useState(false);
    const [ruaSearch, setRuaSearch] = useState('');
    const [ruaBairroFilter, setRuaBairroFilter] = useState('');
    const [newRuaNome, setNewRuaNome] = useState('');
    const [newRuaBairro, setNewRuaBairro] = useState('');
    const [editingRuaId, setEditingRuaId] = useState(null);
    const [editingRuaNome, setEditingRuaNome] = useState('');
    const [editingRuaBairro, setEditingRuaBairro] = useState('');
    const [savingRua, setSavingRua] = useState(false);
    const [ruasVisibleCount, setRuasVisibleCount] = useState(PAGE_SIZE);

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

    const bairrosNamesList = useMemo(() => {
        const set = new Set();
        bairros.forEach((b) => {
            if (b.nome) set.add(b.nome);
        });
        ruas.forEach((r) => {
            if (r.bairro) set.add(r.bairro);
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

    // ======================== CRUD BAIRROS ========================

    const handleAddBairro = async (e) => {
        e.preventDefault();
        if (!newBairroNome.trim()) return;
        setSavingBairro(true);
        try {
            const created = await createBairro(newBairroNome);
            setBairros((prev) =>
                [...prev, created].sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'))
            );
            setNewBairroNome('');
            toast.success(`Bairro "${created.nome}" adicionado!`);
        } catch (err) {
            toast.error(err.message?.includes('duplicate') ? 'Este bairro já está cadastrado.' : (err.message || 'Erro ao adicionar bairro.'));
        } finally {
            setSavingBairro(false);
        }
    };

    const handleSaveEditBairro = async (id) => {
        if (!editingBairroNome.trim()) return;
        setSavingBairro(true);
        try {
            const updated = await updateBairro(id, editingBairroNome);
            setBairros((prev) =>
                prev
                    .map((b) => (b.id === id ? updated : b))
                    .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'))
            );
            setEditingBairroId(null);
            setEditingBairroNome('');
            toast.success('Bairro atualizado!');
        } catch (err) {
            toast.error(err.message || 'Erro ao atualizar bairro.');
        } finally {
            setSavingBairro(false);
        }
    };

    const handleDeleteBairro = async (bairro) => {
        if (!window.confirm(`Remover o bairro "${bairro.nome}" do cadastro?`)) return;
        try {
            await deleteBairro(bairro.id);
            setBairros((prev) => prev.filter((b) => b.id !== bairro.id));
            toast.success('Bairro removido.');
        } catch (err) {
            toast.error(err.message || 'Erro ao remover bairro.');
        }
    };

    // ======================== CRUD RUAS ========================

    const handleAddRua = async (e) => {
        e.preventDefault();
        if (!newRuaNome.trim() || !newRuaBairro.trim()) {
            toast.error('Informe o nome da rua e o bairro.');
            return;
        }
        setSavingRua(true);
        try {
            const created = await createLogradouro({ nome: newRuaNome, bairro: newRuaBairro });
            setRuas((prev) =>
                [...prev, created].sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'))
            );
            setNewRuaNome('');
            toast.success(`Logradouro "${created.nome}" adicionado!`);
        } catch (err) {
            toast.error(err.message?.includes('duplicate') ? 'Esta rua já está cadastrada neste bairro.' : (err.message || 'Erro ao adicionar rua.'));
        } finally {
            setSavingRua(false);
        }
    };

    const handleSaveEditRua = async (id) => {
        if (!editingRuaNome.trim() || !editingRuaBairro.trim()) {
            toast.error('Informe o nome da rua e o bairro.');
            return;
        }
        setSavingRua(true);
        try {
            const updated = await updateLogradouro(id, {
                nome: editingRuaNome,
                bairro: editingRuaBairro,
            });
            setRuas((prev) =>
                prev
                    .map((r) => (r.id === id ? updated : r))
                    .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'))
            );
            setEditingRuaId(null);
            setEditingRuaNome('');
            setEditingRuaBairro('');
            toast.success('Logradouro atualizado!');
        } catch (err) {
            toast.error(err.message || 'Erro ao atualizar logradouro.');
        } finally {
            setSavingRua(false);
        }
    };

    const handleDeleteRua = async (rua) => {
        if (!window.confirm(`Remover "${rua.nome}" (${rua.bairro}) do cadastro?`)) return;
        try {
            await deleteLogradouro(rua.id);
            setRuas((prev) => prev.filter((r) => r.id !== rua.id));
            toast.success('Logradouro removido.');
        } catch (err) {
            toast.error(err.message || 'Erro ao remover logradouro.');
        }
    };

    return (
        <div className="space-y-5">
            {/* Cabeçalho / Resumo */}
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-sm">
                <div className="flex items-start gap-3">
                    <div className="w-10 h-10 rounded-xl bg-emerald-50 dark:bg-emerald-900/30 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                        <MapPin size={20} />
                    </div>
                    <div>
                        <h2 className="text-sm font-black text-slate-800 dark:text-slate-100 uppercase tracking-wide">
                            Base de Bairros e Ruas (Logradouros)
                        </h2>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                            Gerencie os bairros e logradouros utilizados no REDAP e nos demais formulários do SIGERD.
                        </p>
                    </div>
                </div>

                <div className="flex items-center gap-2 shrink-0 flex-wrap">
                    <button
                        type="button"
                        onClick={loadAll}
                        disabled={loading}
                        className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-1.5"
                    >
                        <RefreshCw size={14} className={loading ? 'animate-spin' : ''} /> Atualizar
                    </button>
                </div>
            </div>

            {/* Aviso caso as tabelas ainda não tenham sido criadas no Supabase */}
            {isTableMissing && (
                <div className="bg-amber-50 dark:bg-amber-900/20 border border-amber-300 dark:border-amber-700 rounded-2xl p-4 flex items-start gap-3">
                    <AlertTriangle size={18} className="text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                    <div className="text-xs text-amber-900 dark:text-amber-200 space-y-1">
                        <p className="font-black uppercase">Tabelas ainda não criadas no banco de dados</p>
                        <p>
                            Exibindo a base local padrão em modo somente leitura. Para incluir, editar ou excluir bairros e ruas diretamente pela tela, execute o script SQL{' '}
                            <code className="px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-900/50 font-mono text-[11px]">
                                supabase/migrations/20261201_bairros_logradouros.sql
                            </code>{' '}
                            no SQL Editor do Supabase e clique em <strong>Atualizar</strong>.
                        </p>
                    </div>
                </div>
            )}

            {/* Sub-abas Bairros / Ruas */}
            <div className="flex items-center gap-2 bg-slate-100 dark:bg-slate-900 p-1.5 rounded-2xl border border-slate-200 dark:border-slate-800 w-fit">
                <button
                    type="button"
                    onClick={() => setSubTab('bairros')}
                    className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-black transition-all ${
                        subTab === 'bairros'
                            ? 'bg-white dark:bg-slate-800 text-blue-700 dark:text-blue-400 shadow-sm'
                            : 'text-slate-500 hover:text-slate-700 dark:hover:text-slate-200'
                    }`}
                >
                    <MapPin size={14} /> Bairros ({bairros.length})
                </button>
                <button
                    type="button"
                    onClick={() => setSubTab('ruas')}
                    className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-black transition-all ${
                        subTab === 'ruas'
                            ? 'bg-white dark:bg-slate-800 text-blue-700 dark:text-blue-400 shadow-sm'
                            : 'text-slate-500 hover:text-slate-700 dark:hover:text-slate-200'
                    }`}
                >
                    <Signpost size={14} /> Ruas / Logradouros ({ruas.length})
                </button>
            </div>

            {loading ? (
                <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-12 flex flex-col items-center justify-center text-slate-400 gap-2">
                    <Loader2 size={24} className="animate-spin text-blue-600" />
                    <span className="text-xs font-bold">Carregando base de localidades...</span>
                </div>
            ) : subTab === 'bairros' ? (
                /* ======================== ABA BAIRROS ======================== */
                <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 space-y-4 shadow-sm">
                    {/* Formulário de inclusão */}
                    <form onSubmit={handleAddBairro} className="flex flex-col sm:flex-row gap-2">
                        <input
                            type="text"
                            value={newBairroNome}
                            onChange={(e) => setNewBairroNome(e.target.value)}
                            disabled={isTableMissing || savingBairro}
                            placeholder="Nome do novo bairro / comunidade..."
                            className="flex-1 px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-semibold outline-none focus:border-blue-500 disabled:opacity-60"
                        />
                        <button
                            type="submit"
                            disabled={isTableMissing || savingBairro || !newBairroNome.trim()}
                            className="px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-black flex items-center justify-center gap-1.5 disabled:opacity-50"
                        >
                            {savingBairro ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />}
                            Incluir Bairro
                        </button>
                    </form>

                    {/* Busca */}
                    <div className="relative">
                        <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                        <input
                            type="text"
                            value={bairroSearch}
                            onChange={(e) => setBairroSearch(e.target.value)}
                            placeholder="Filtrar bairros cadastrados..."
                            className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-medium outline-none focus:border-blue-500"
                        />
                    </div>

                    {/* Lista */}
                    {filteredBairros.length === 0 ? (
                        <div className="py-10 text-center text-xs text-slate-400 space-y-2">
                            <Database size={24} className="mx-auto text-slate-300" />
                            <p className="font-bold">
                                {bairros.length === 0
                                    ? 'Nenhum bairro cadastrado no banco. Clique em "Importar Base Inicial" acima ou inclua manualmente.'
                                    : 'Nenhum bairro encontrado para o filtro informado.'}
                            </p>
                        </div>
                    ) : (
                        <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden max-h-[520px] overflow-y-auto">
                            {filteredBairros.map((b) => {
                                const isEditing = editingBairroId === b.id;
                                return (
                                    <div
                                        key={b.id}
                                        className="px-3.5 py-2.5 flex items-center justify-between gap-2 hover:bg-slate-50 dark:hover:bg-slate-800/40"
                                    >
                                        {isEditing ? (
                                            <input
                                                type="text"
                                                value={editingBairroNome}
                                                onChange={(e) => setEditingBairroNome(e.target.value)}
                                                onKeyDown={(e) => {
                                                    if (e.key === 'Enter') handleSaveEditBairro(b.id);
                                                    if (e.key === 'Escape') {
                                                        setEditingBairroId(null);
                                                        setEditingBairroNome('');
                                                    }
                                                }}
                                                autoFocus
                                                className="flex-1 px-2.5 py-1.5 rounded-lg border border-blue-400 bg-white dark:bg-slate-950 text-xs font-bold outline-none"
                                            />
                                        ) : (
                                            <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
                                                {b.nome}
                                            </span>
                                        )}

                                        {!b.isLocalFallback && (
                                            <div className="flex items-center gap-1 shrink-0">
                                                {isEditing ? (
                                                    <>
                                                        <button
                                                            type="button"
                                                            onClick={() => handleSaveEditBairro(b.id)}
                                                            disabled={savingBairro}
                                                            className="p-1.5 rounded-lg bg-emerald-600 text-white hover:bg-emerald-700"
                                                            title="Salvar"
                                                        >
                                                            <Check size={14} />
                                                        </button>
                                                        <button
                                                            type="button"
                                                            onClick={() => {
                                                                setEditingBairroId(null);
                                                                setEditingBairroNome('');
                                                            }}
                                                            className="p-1.5 rounded-lg bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-200"
                                                            title="Cancelar"
                                                        >
                                                            <X size={14} />
                                                        </button>
                                                    </>
                                                ) : (
                                                    <>
                                                        <button
                                                            type="button"
                                                            onClick={() => {
                                                                setEditingBairroId(b.id);
                                                                setEditingBairroNome(b.nome);
                                                            }}
                                                            className="p-1.5 rounded-lg text-slate-500 hover:bg-blue-50 hover:text-blue-600 dark:hover:bg-blue-900/30"
                                                            title="Editar bairro"
                                                        >
                                                            <Pencil size={14} />
                                                        </button>
                                                        <button
                                                            type="button"
                                                            onClick={() => handleDeleteBairro(b)}
                                                            className="p-1.5 rounded-lg text-slate-500 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-900/30"
                                                            title="Excluir bairro"
                                                        >
                                                            <Trash2 size={14} />
                                                        </button>
                                                    </>
                                                )}
                                            </div>
                                        )}
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </div>
            ) : (
                /* ======================== ABA RUAS / LOGRADOUROS ======================== */
                <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 space-y-4 shadow-sm">
                    {/* Formulário de inclusão de Rua */}
                    <form onSubmit={handleAddRua} className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                        <input
                            type="text"
                            value={newRuaNome}
                            onChange={(e) => setNewRuaNome(e.target.value)}
                            disabled={isTableMissing || savingRua}
                            placeholder="Nome da rua, avenida, estrada..."
                            className="sm:col-span-5 px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-semibold outline-none focus:border-blue-500 disabled:opacity-60"
                        />
                        <input
                            type="text"
                            list="config-bairros-datalist"
                            value={newRuaBairro}
                            onChange={(e) => setNewRuaBairro(e.target.value)}
                            disabled={isTableMissing || savingRua}
                            placeholder="Bairro / Localidade..."
                            className="sm:col-span-4 px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-semibold outline-none focus:border-blue-500 disabled:opacity-60"
                        />
                        <button
                            type="submit"
                            disabled={isTableMissing || savingRua || !newRuaNome.trim() || !newRuaBairro.trim()}
                            className="sm:col-span-3 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-black flex items-center justify-center gap-1.5 disabled:opacity-50"
                        >
                            {savingRua ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />}
                            Incluir Rua
                        </button>
                    </form>

                    <datalist id="config-bairros-datalist">
                        {bairrosNamesList.map((nome) => (
                            <option key={nome} value={nome} />
                        ))}
                    </datalist>

                    {/* Filtros de busca */}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        <div className="relative sm:col-span-2">
                            <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                            <input
                                type="text"
                                value={ruaSearch}
                                onChange={(e) => setRuaSearch(e.target.value)}
                                placeholder="Buscar por nome da rua ou bairro..."
                                className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-medium outline-none focus:border-blue-500"
                            />
                        </div>
                        <select
                            value={ruaBairroFilter}
                            onChange={(e) => setRuaBairroFilter(e.target.value)}
                            className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-semibold outline-none focus:border-blue-500"
                        >
                            <option value="">Todos os bairros</option>
                            {bairrosNamesList.map((nome) => (
                                <option key={nome} value={nome}>
                                    {nome}
                                </option>
                            ))}
                        </select>
                    </div>

                    {/* Lista de Ruas */}
                    {filteredRuas.length === 0 ? (
                        <div className="py-10 text-center text-xs text-slate-400 space-y-2">
                            <Database size={24} className="mx-auto text-slate-300" />
                            <p className="font-bold">
                                {ruas.length === 0
                                    ? 'Nenhuma rua cadastrada no banco. Clique em "Importar Base Inicial" acima ou inclua manualmente.'
                                    : 'Nenhuma rua encontrada para o filtro informado.'}
                            </p>
                        </div>
                    ) : (
                        <div className="space-y-3">
                            <div className="text-[11px] font-bold text-slate-400">
                                Exibindo {Math.min(ruasVisibleCount, filteredRuas.length)} de {filteredRuas.length} logradouro(s)
                            </div>
                            <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden max-h-[520px] overflow-y-auto">
                                {filteredRuas.slice(0, ruasVisibleCount).map((r) => {
                                    const isEditing = editingRuaId === r.id;
                                    return (
                                        <div
                                            key={r.id}
                                            className="px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 hover:bg-slate-50 dark:hover:bg-slate-800/40"
                                        >
                                            {isEditing ? (
                                                <div className="flex-1 grid grid-cols-1 sm:grid-cols-2 gap-2">
                                                    <input
                                                        type="text"
                                                        value={editingRuaNome}
                                                        onChange={(e) => setEditingRuaNome(e.target.value)}
                                                        placeholder="Nome da rua"
                                                        autoFocus
                                                        className="px-2.5 py-1.5 rounded-lg border border-blue-400 bg-white dark:bg-slate-950 text-xs font-bold outline-none"
                                                    />
                                                    <input
                                                        type="text"
                                                        list="config-bairros-datalist"
                                                        value={editingRuaBairro}
                                                        onChange={(e) => setEditingRuaBairro(e.target.value)}
                                                        placeholder="Bairro"
                                                        className="px-2.5 py-1.5 rounded-lg border border-blue-400 bg-white dark:bg-slate-950 text-xs font-semibold outline-none"
                                                    />
                                                </div>
                                            ) : (
                                                <div className="flex-1 min-w-0">
                                                    <div className="text-xs font-bold text-slate-700 dark:text-slate-200 truncate">
                                                        {r.nome}
                                                    </div>
                                                    <div className="text-[11px] font-semibold text-slate-400">
                                                        {r.bairro || 'Sem bairro'}
                                                    </div>
                                                </div>
                                            )}

                                            {!r.isLocalFallback && (
                                                <div className="flex items-center gap-1 shrink-0 self-end sm:self-center">
                                                    {isEditing ? (
                                                        <>
                                                            <button
                                                                type="button"
                                                                onClick={() => handleSaveEditRua(r.id)}
                                                                disabled={savingRua}
                                                                className="p-1.5 rounded-lg bg-emerald-600 text-white hover:bg-emerald-700"
                                                                title="Salvar"
                                                            >
                                                                <Check size={14} />
                                                            </button>
                                                            <button
                                                                type="button"
                                                                onClick={() => {
                                                                    setEditingRuaId(null);
                                                                    setEditingRuaNome('');
                                                                    setEditingRuaBairro('');
                                                                }}
                                                                className="p-1.5 rounded-lg bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-200"
                                                                title="Cancelar"
                                                            >
                                                                <X size={14} />
                                                            </button>
                                                        </>
                                                    ) : (
                                                        <>
                                                            <button
                                                                type="button"
                                                                onClick={() => {
                                                                    setEditingRuaId(r.id);
                                                                    setEditingRuaNome(r.nome);
                                                                    setEditingRuaBairro(r.bairro || '');
                                                                }}
                                                                className="p-1.5 rounded-lg text-slate-500 hover:bg-blue-50 hover:text-blue-600 dark:hover:bg-blue-900/30"
                                                                title="Editar logradouro"
                                                            >
                                                                <Pencil size={14} />
                                                            </button>
                                                            <button
                                                                type="button"
                                                                onClick={() => handleDeleteRua(r)}
                                                                className="p-1.5 rounded-lg text-slate-500 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-900/30"
                                                                title="Excluir logradouro"
                                                            >
                                                                <Trash2 size={14} />
                                                            </button>
                                                        </>
                                                    )}
                                                </div>
                                            )}
                                        </div>
                                    );
                                })}
                            </div>

                            {filteredRuas.length > ruasVisibleCount && (
                                <button
                                    type="button"
                                    onClick={() => setRuasVisibleCount((c) => c + PAGE_SIZE)}
                                    className="w-full py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-black text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-900/20"
                                >
                                    Carregar mais ({filteredRuas.length - ruasVisibleCount} restantes)
                                </button>
                            )}
                        </div>
                    )}
                </div>
            )}
        </div>
    );
};

export default LocalidadesTab;
