import React, { useState, useEffect, useMemo } from 'react';
import { X, Search, MapPin, Check, Trash2 } from 'lucide-react';
import { supabase } from '../../../services/supabase';
import bairrosJson from '../../../data/Bairros.json';

/**
 * Modal de seleção múltipla de Bairros / Localidades.
 * Carrega da tabela de bairros do banco (quando disponível) mesclado com o cadastro oficial do município.
 * Impede digitação livre no campo de localidade.
 */
const BairrosMultiSelectModal = ({
    isOpen,
    onClose,
    selected = [],
    onConfirm,
    title = 'Selecionar Bairros / Localidades',
}) => {
    const [search, setSearch] = useState('');
    const [bairrosList, setBairrosList] = useState([]);
    const [loading, setLoading] = useState(false);
    const [draft, setDraft] = useState([]);

    useEffect(() => {
        if (isOpen) {
            setDraft(Array.isArray(selected) ? [...selected] : []);
            setSearch('');
        }
    }, [isOpen, selected]);

    useEffect(() => {
        if (!isOpen) return;
        let active = true;

        const loadBairros = async () => {
            setLoading(true);
            const names = new Set();

            // 1. Base oficial local (Bairros.json)
            (bairrosJson || []).forEach(b => {
                const nome = typeof b === 'string' ? b : (b?.nome || b?.Bairro || b?.name || '');
                if (nome && nome.trim()) names.add(nome.trim());
            });

            // 2. Tenta puxar da tabela de bairros / localidades cadastradas no banco
            if (navigator.onLine) {
                try {
                    const { data, error } = await supabase.from('bairros').select('*').limit(500);
                    if (!error && Array.isArray(data)) {
                        data.forEach(row => {
                            const nome = row?.nome || row?.bairro || row?.name || row?.localidade || '';
                            if (nome && String(nome).trim()) names.add(String(nome).trim());
                        });
                    }
                } catch {
                    // Fallback silencioso caso tabela 'bairros' não exista no schema
                }

                // Também inclui bairros já lançados em ocorrências / vistorias se existirem
                try {
                    const { data: occBairros } = await supabase
                        .from('ocorrencias_operacionais')
                        .select('bairro')
                        .not('bairro', 'is', null)
                        .limit(300);
                    if (Array.isArray(occBairros)) {
                        occBairros.forEach(row => {
                            if (row?.bairro && String(row.bairro).trim()) {
                                names.add(String(row.bairro).trim());
                            }
                        });
                    }
                } catch {
                    // Fallback silencioso
                }
            }

            if (active) {
                setBairrosList(Array.from(names).sort((a, b) => a.localeCompare(b, 'pt-BR')));
                setLoading(false);
            }
        };

        loadBairros();
        return () => { active = false; };
    }, [isOpen]);

    const filtered = useMemo(() => {
        const q = search.trim().toLowerCase();
        if (!q) return bairrosList;
        return bairrosList.filter(b => b.toLowerCase().includes(q));
    }, [bairrosList, search]);

    if (!isOpen) return null;

    const toggleItem = (nome) => {
        setDraft(prev =>
            prev.includes(nome) ? prev.filter(item => item !== nome) : [...prev, nome]
        );
    };

    const handleConfirm = () => {
        onConfirm(draft);
        onClose();
    };

    return (
        <div className="fixed inset-0 z-[120] bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-150">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl shadow-2xl w-full max-w-xl max-h-[85vh] flex flex-col overflow-hidden">
                {/* Header */}
                <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5">
                        <div className="w-9 h-9 rounded-xl bg-blue-50 dark:bg-blue-900/30 text-blue-600 flex items-center justify-center">
                            <MapPin size={18} />
                        </div>
                        <div>
                            <h3 className="text-sm font-black uppercase tracking-tight text-slate-900 dark:text-white">
                                {title}
                            </h3>
                            <p className="text-[11px] font-semibold text-slate-400">
                                {draft.length} localidade(s) selecionada(s)
                            </p>
                        </div>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        className="p-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400"
                    >
                        <X size={18} />
                    </button>
                </div>

                {/* Busca */}
                <div className="p-4 border-b border-slate-100 dark:border-slate-800 space-y-3">
                    <div className="relative">
                        <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                        <input
                            type="text"
                            autoFocus
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                            placeholder="Buscar bairro ou localidade..."
                            className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-semibold outline-none focus:ring-2 focus:ring-blue-500"
                        />
                    </div>

                    {draft.length > 0 && (
                        <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto">
                            {draft.map(b => (
                                <span
                                    key={b}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-blue-50 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300 text-[11px] font-bold border border-blue-200 dark:border-blue-800"
                                >
                                    {b}
                                    <button
                                        type="button"
                                        onClick={() => toggleItem(b)}
                                        className="hover:text-rose-600"
                                    >
                                        <X size={12} />
                                    </button>
                                </span>
                            ))}
                        </div>
                    )}
                </div>

                {/* Lista */}
                <div className="flex-1 overflow-y-auto p-3 space-y-1">
                    {loading && bairrosList.length === 0 ? (
                        <div className="py-12 text-center text-xs font-bold text-slate-400">
                            Carregando localidades...
                        </div>
                    ) : filtered.length === 0 ? (
                        <div className="py-12 text-center text-xs font-bold text-slate-400">
                            Nenhuma localidade encontrada para "{search}".
                        </div>
                    ) : (
                        filtered.map(nome => {
                            const checked = draft.includes(nome);
                            return (
                                <button
                                    key={nome}
                                    type="button"
                                    onClick={() => toggleItem(nome)}
                                    className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-left text-xs font-bold transition-all border ${
                                        checked
                                            ? 'bg-blue-50 dark:bg-blue-900/30 border-blue-300 dark:border-blue-700 text-blue-800 dark:text-blue-200'
                                            : 'bg-white dark:bg-slate-900 border-transparent hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200'
                                    }`}
                                >
                                    <span>{nome}</span>
                                    <span
                                        className={`w-5 h-5 rounded-md flex items-center justify-center border transition-all ${
                                            checked
                                                ? 'bg-blue-600 border-blue-600 text-white'
                                                : 'border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800'
                                        }`}
                                    >
                                        {checked && <Check size={13} />}
                                    </span>
                                </button>
                            );
                        })
                    )}
                </div>

                {/* Footer */}
                <div className="px-5 py-3.5 border-t border-slate-100 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/80 flex items-center justify-between gap-2">
                    <button
                        type="button"
                        onClick={() => setDraft([])}
                        disabled={draft.length === 0}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold text-slate-500 hover:text-rose-600 disabled:opacity-40"
                    >
                        <Trash2 size={14} /> Limpar
                    </button>
                    <div className="flex items-center gap-2">
                        <button
                            type="button"
                            onClick={onClose}
                            className="px-4 py-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-600 dark:text-slate-300"
                        >
                            Cancelar
                        </button>
                        <button
                            type="button"
                            onClick={handleConfirm}
                            className="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-black uppercase tracking-wider shadow"
                        >
                            Confirmar ({draft.length})
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
};

export default BairrosMultiSelectModal;
