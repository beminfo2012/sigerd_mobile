import React, { useState, useEffect, useContext, useMemo } from 'react';
import {
    Users, Building2, Search, Save, Check, Shield, RefreshCw, X, Edit3
} from 'lucide-react';
import { UserContext } from '../../App';
import * as redapV3 from '../../services/redapV3Service';
import { SECRETARIA_CATALOG } from '../../utils/redapModelsConfig';
import { useToast } from '../../components/ToastNotification';

/**
 * Tela de Gestão de Vínculos: Usuários × Secretarias (REDAP).
 * Permite à Defesa Civil / Admin vincular ou editar em tela quais secretarias
 * cada usuário está autorizado a preencher (inclusive múltiplas secretarias,
 * ex: servidor da SECURB preenchendo dados da SECOBR).
 */
const RedapUserLinksPage = () => {
    const currentUser = useContext(UserContext);
    const { toast } = useToast();
    const isDC = redapV3.isDefesaCivilRole(currentUser?.role);

    const [loading, setLoading] = useState(true);
    const [users, setUsers] = useState([]);
    const [linksMap, setLinksMap] = useState({}); // { [userId]: string[] }
    const [secretariaCatalog, setSecretariaCatalog] = useState(SECRETARIA_CATALOG);
    const [searchTerm, setSearchTerm] = useState('');
    const [filterSec, setFilterSec] = useState('ALL');
    const [viewMode, setViewMode] = useState('users'); // 'users' | 'secretarias'

    // Edição por usuário (modal/inline)
    const [editingUserId, setEditingUserId] = useState(null);
    const [draftKeys, setDraftKeys] = useState([]);
    const [savingUserId, setSavingUserId] = useState(null);

    const loadAll = async () => {
        setLoading(true);
        try {
            const [uList, lMap, models] = await Promise.all([
                redapV3.listAllUsersForRedap(),
                redapV3.listRedapUserLinksMap(),
                redapV3.listRedapModels(),
            ]);
            setUsers(uList || []);
            setLinksMap(lMap || {});
            setSecretariaCatalog(redapV3.getDynamicSecretariaCatalog(models));
        } catch (err) {
            console.error(err);
            toast.error('Erro', 'Falha ao carregar usuários e vínculos.');
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        loadAll();
    }, []);

    // Retorna as secretarias efetivas do usuário (explícitas se cadastradas, ou fallback do role)
    const getEffectiveKeys = (u) => {
        const explicit = linksMap[u.id];
        if (Array.isArray(explicit) && explicit.length > 0) {
            return { keys: explicit, isExplicit: true };
        }
        const roleMatch = secretariaCatalog.find(s => s.key === u.role);
        return { keys: roleMatch ? [roleMatch.key] : [], isExplicit: false };
    };

    const startEditingUser = (u) => {
        const { keys } = getEffectiveKeys(u);
        setEditingUserId(u.id);
        setDraftKeys([...keys]);
    };

    const toggleDraftKey = (secKey) => {
        setDraftKeys(prev =>
            prev.includes(secKey) ? prev.filter(k => k !== secKey) : [...prev, secKey]
        );
    };

    const handleSaveUser = async (userId) => {
        setSavingUserId(userId);
        try {
            const saved = await redapV3.saveUserSecretariaLinks(userId, draftKeys, currentUser);
            setLinksMap(prev => ({ ...prev, [userId]: saved }));
            setEditingUserId(null);
            toast.success('Vínculo atualizado!', 'As secretarias autorizadas para este usuário foram salvas.');
        } catch (err) {
            console.error(err);
            toast.error('Erro ao salvar', 'Não foi possível salvar o vínculo.');
        } finally {
            setSavingUserId(null);
        }
    };

    // Toggle direto na visão "Por Secretaria"
    const handleToggleUserForSecretaria = async (u, secKey) => {
        const { keys } = getEffectiveKeys(u);
        const nextKeys = keys.includes(secKey)
            ? keys.filter(k => k !== secKey)
            : [...keys, secKey];
        setSavingUserId(`${u.id}:${secKey}`);
        try {
            const saved = await redapV3.saveUserSecretariaLinks(u.id, nextKeys, currentUser);
            setLinksMap(prev => ({ ...prev, [u.id]: saved }));
            toast.success('Vínculo salvo!');
        } catch {
            toast.error('Erro', 'Não foi possível atualizar o vínculo.');
        } finally {
            setSavingUserId(null);
        }
    };

    const filteredUsers = useMemo(() => {
        const q = searchTerm.trim().toLowerCase();
        return users.filter(u => {
            const { keys } = getEffectiveKeys(u);
            if (filterSec !== 'ALL' && !keys.includes(filterSec)) return false;
            if (!q) return true;
            return (
                (u.full_name || '').toLowerCase().includes(q) ||
                (u.email || '').toLowerCase().includes(q) ||
                (u.role || '').toLowerCase().includes(q) ||
                (u.cargo || '').toLowerCase().includes(q)
            );
        });
    }, [users, linksMap, searchTerm, filterSec]);

    if (!isDC) {
        return (
            <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-12 text-center space-y-2">
                <Shield size={32} className="mx-auto text-rose-500" />
                <h2 className="text-base font-black">Acesso Restrito</h2>
                <p className="text-xs text-slate-500">Somente a Defesa Civil / Administração pode gerenciar os vínculos entre usuários e secretarias.</p>
            </div>
        );
    }

    if (loading) {
        return (
            <div className="flex flex-col items-center justify-center py-24 gap-3">
                <div className="w-10 h-10 border-4 border-blue-600 border-t-transparent rounded-full animate-spin" />
                <span className="text-xs font-bold uppercase tracking-widest text-slate-400">Carregando vínculos...</span>
            </div>
        );
    }

    return (
        <div className="space-y-6 pb-12">
            {/* Cabeçalho */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                    <h1 className="text-2xl font-black text-slate-900 dark:text-white tracking-tight">
                        Vínculo de Usuários por Secretaria
                    </h1>
                    <p className="text-xs text-slate-500 dark:text-slate-400 font-medium mt-0.5">
                        Defina em tela quais secretarias cada servidor pode preencher no REDAP (permite vincular um usuário a uma ou mais secretarias).
                    </p>
                </div>
                <div className="flex items-center gap-2">
                    <div className="flex bg-white dark:bg-slate-900 p-1 rounded-xl border border-slate-200 dark:border-slate-800">
                        <button
                            type="button"
                            onClick={() => setViewMode('users')}
                            className={`px-3 py-1.5 rounded-lg text-xs font-black flex items-center gap-1.5 transition-all ${
                                viewMode === 'users'
                                    ? 'bg-blue-600 text-white shadow-sm'
                                    : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                            }`}
                        >
                            <Users size={14} /> Por Usuário
                        </button>
                        <button
                            type="button"
                            onClick={() => setViewMode('secretarias')}
                            className={`px-3 py-1.5 rounded-lg text-xs font-black flex items-center gap-1.5 transition-all ${
                                viewMode === 'secretarias'
                                    ? 'bg-blue-600 text-white shadow-sm'
                                    : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                            }`}
                        >
                            <Building2 size={14} /> Por Secretaria
                        </button>
                    </div>
                    <button
                        type="button"
                        onClick={loadAll}
                        className="p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100"
                        title="Atualizar"
                    >
                        <RefreshCw size={16} />
                    </button>
                </div>
            </div>

            {/* Filtros */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2 relative">
                    <Search size={16} className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" />
                    <input
                        type="text"
                        value={searchTerm}
                        onChange={(e) => setSearchTerm(e.target.value)}
                        placeholder="Buscar servidor por nome, e-mail, cargo ou perfil..."
                        className="w-full pl-11 pr-4 py-3 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-semibold outline-none focus:ring-2 focus:ring-blue-500/20"
                    />
                </div>
                {viewMode === 'users' && (
                    <select
                        value={filterSec}
                        onChange={(e) => setFilterSec(e.target.value)}
                        className="px-3.5 py-3 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-bold outline-none"
                    >
                        <option value="ALL">Todas as Secretarias</option>
                        {secretariaCatalog.map(s => (
                            <option key={s.key} value={s.key}>{s.nome}</option>
                        ))}
                    </select>
                )}
            </div>

            {/* VISÃO 1: POR USUÁRIO */}
            {viewMode === 'users' ? (
                <div className="space-y-3">
                    {filteredUsers.length === 0 ? (
                        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-12 text-center text-xs font-bold text-slate-400">
                            Nenhum usuário encontrado com os filtros aplicados.
                        </div>
                    ) : (
                        filteredUsers.map(u => {
                            const isUserDC = redapV3.isDefesaCivilRole(u.role);
                            const { keys, isExplicit } = getEffectiveKeys(u);
                            const isEditing = editingUserId === u.id;

                            return (
                                <div
                                    key={u.id}
                                    className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 shadow-sm space-y-3"
                                >
                                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                                        <div className="min-w-0">
                                            <div className="flex items-center gap-2 flex-wrap">
                                                <span className="text-sm font-black text-slate-900 dark:text-white">
                                                    {u.full_name || 'Sem nome'}
                                                </span>
                                                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                                                    Perfil: {u.role || '—'}
                                                </span>
                                                {isUserDC && (
                                                    <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded-full bg-blue-100 text-blue-700">
                                                        Gestor Defesa Civil (Acesso Total)
                                                    </span>
                                                )}
                                                {!isUserDC && isExplicit && (
                                                    <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700">
                                                        Vínculo Personalizado
                                                    </span>
                                                )}
                                            </div>
                                            <div className="text-[11px] text-slate-500 font-medium mt-0.5">
                                                {u.email || 'Sem e-mail'} {u.cargo ? `• ${u.cargo}` : ''}
                                            </div>
                                        </div>

                                        {!isUserDC && !isEditing && (
                                            <button
                                                type="button"
                                                onClick={() => startEditingUser(u)}
                                                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-blue-50 hover:bg-blue-100 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300 text-xs font-black uppercase shrink-0"
                                            >
                                                <Edit3 size={14} /> Editar Secretarias
                                            </button>
                                        )}
                                    </div>

                                    {/* Badges atuais (quando não está editando) */}
                                    {!isUserDC && !isEditing && (
                                        <div className="flex flex-wrap items-center gap-1.5 pt-1">
                                            <span className="text-[10px] font-black uppercase text-slate-400 mr-1">
                                                Secretarias vinculadas:
                                            </span>
                                            {keys.length === 0 ? (
                                                <span className="text-xs italic text-slate-400">Nenhuma secretaria vinculada</span>
                                            ) : (
                                                keys.map(k => {
                                                    const sec = secretariaCatalog.find(s => s.key === k);
                                                    return (
                                                        <span
                                                            key={k}
                                                            className="px-2.5 py-1 rounded-lg bg-indigo-50 dark:bg-indigo-900/30 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 text-[11px] font-bold"
                                                        >
                                                            {sec?.nome || k}
                                                        </span>
                                                    );
                                                })
                                            )}
                                        </div>
                                    )}

                                    {/* Painel de Edição Inline */}
                                    {isEditing && (
                                        <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-blue-200 dark:border-blue-800 space-y-3">
                                            <div className="flex items-center justify-between">
                                                <span className="text-xs font-black uppercase text-blue-700 dark:text-blue-300">
                                                    Marque as secretarias que {u.full_name} pode preencher:
                                                </span>
                                                <span className="text-[11px] font-bold text-slate-500">
                                                    {draftKeys.length} selecionada(s)
                                                </span>
                                            </div>
                                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                                                {secretariaCatalog.map(sec => {
                                                    const checked = draftKeys.includes(sec.key);
                                                    return (
                                                        <button
                                                            key={sec.key}
                                                            type="button"
                                                            onClick={() => toggleDraftKey(sec.key)}
                                                            className={`flex items-center justify-between gap-2 px-3 py-2 rounded-xl border text-left text-xs font-bold transition-all ${
                                                                checked
                                                                    ? 'bg-blue-600 text-white border-blue-600 shadow-sm'
                                                                    : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:border-blue-300'
                                                            }`}
                                                        >
                                                            <span className="truncate">{sec.nome}</span>
                                                            <span className={`w-4 h-4 rounded flex items-center justify-center shrink-0 ${
                                                                checked ? 'bg-white text-blue-600' : 'border border-slate-300'
                                                            }`}>
                                                                {checked && <Check size={12} />}
                                                            </span>
                                                        </button>
                                                    );
                                                })}
                                            </div>
                                            <div className="flex justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-700">
                                                <button
                                                    type="button"
                                                    onClick={() => setEditingUserId(null)}
                                                    className="inline-flex items-center gap-1 px-3.5 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-600 dark:text-slate-300"
                                                >
                                                    <X size={14} /> Cancelar
                                                </button>
                                                <button
                                                    type="button"
                                                    disabled={savingUserId === u.id}
                                                    onClick={() => handleSaveUser(u.id)}
                                                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black uppercase shadow disabled:opacity-50"
                                                >
                                                    <Save size={14} /> {savingUserId === u.id ? 'Salvando...' : 'Salvar Vínculo'}
                                                </button>
                                            </div>
                                        </div>
                                    )}
                                </div>
                            );
                        })
                    )}
                </div>
            ) : (
                /* VISÃO 2: POR SECRETARIA */
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                    {secretariaCatalog.map(sec => {
                        const nonDcUsers = users.filter(u => !redapV3.isDefesaCivilRole(u.role));
                        const linkedUsers = nonDcUsers.filter(u => getEffectiveKeys(u).keys.includes(sec.key));
                        const q = searchTerm.trim().toLowerCase();
                        const availableToAdd = nonDcUsers.filter(u => {
                            if (getEffectiveKeys(u).keys.includes(sec.key)) return false;
                            if (!q) return true;
                            return (
                                (u.full_name || '').toLowerCase().includes(q) ||
                                (u.email || '').toLowerCase().includes(q)
                            );
                        });

                        return (
                            <div
                                key={sec.key}
                                className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 shadow-sm space-y-3"
                            >
                                <div className="flex items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-2.5">
                                    <div>
                                        <h3 className="text-sm font-black text-slate-900 dark:text-white">{sec.nome}</h3>
                                        <span className="text-[10px] font-bold text-slate-400 uppercase">{sec.sigla} • {linkedUsers.length} servidor(es) vinculado(s)</span>
                                    </div>
                                </div>

                                <div className="space-y-1.5">
                                    {linkedUsers.length === 0 ? (
                                        <p className="text-xs italic text-slate-400 py-1">Nenhum usuário vinculado a esta secretaria.</p>
                                    ) : (
                                        linkedUsers.map(u => (
                                            <div
                                                key={u.id}
                                                className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-blue-50/70 dark:bg-blue-900/20 border border-blue-200/70 dark:border-blue-800"
                                            >
                                                <div className="min-w-0">
                                                    <div className="text-xs font-bold text-slate-800 dark:text-slate-100 truncate">{u.full_name}</div>
                                                    <div className="text-[10px] text-slate-500 truncate">{u.email || u.role}</div>
                                                </div>
                                                <button
                                                    type="button"
                                                    disabled={savingUserId === `${u.id}:${sec.key}`}
                                                    onClick={() => handleToggleUserForSecretaria(u, sec.key)}
                                                    className="px-2 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-600 text-[10px] font-black uppercase shrink-0"
                                                >
                                                    Remover
                                                </button>
                                            </div>
                                        ))
                                    )}
                                </div>

                                {/* Seletor rápido para adicionar usuário à secretaria */}
                                <div className="pt-1">
                                    <select
                                        defaultValue=""
                                        onChange={(e) => {
                                            const uid = e.target.value;
                                            if (!uid) return;
                                            const targetUser = nonDcUsers.find(u => u.id === uid);
                                            if (targetUser) handleToggleUserForSecretaria(targetUser, sec.key);
                                            e.target.value = '';
                                        }}
                                        className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-semibold outline-none"
                                    >
                                        <option value="">+ Vincular servidor a {sec.sigla}...</option>
                                        {availableToAdd.map(u => (
                                            <option key={u.id} value={u.id}>
                                                {u.full_name} ({u.role || u.email || 'Sem perfil'})
                                            </option>
                                        ))}
                                    </select>
                                </div>
                            </div>
                        );
                    })}
                </div>
            )}
        </div>
    );
};

export default RedapUserLinksPage;
