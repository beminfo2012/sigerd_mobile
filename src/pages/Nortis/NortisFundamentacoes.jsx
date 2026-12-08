import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, BookOpen, ExternalLink, Loader2 } from 'lucide-react';
import { nortisService } from '../../services/nortisService';

export default function NortisFundamentacoes() {
    const navigate = useNavigate();
    const [loading, setLoading] = useState(true);
    const [items, setItems] = useState([]);

    useEffect(() => {
        const load = async () => {
            setLoading(true);
            try {
                const res = await nortisService.getAllFundamentacoes();
                setItems(res);
            } finally {
                setLoading(false);
            }
        };
        load();
    }, []);

    return (
        <div className="min-h-screen bg-slate-50 dark:bg-slate-900 text-slate-800 dark:text-slate-100 pb-20">
            <header className="bg-white dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700 p-4 sticky top-0 z-10 shadow-sm">
                <div className="max-w-6xl mx-auto flex items-center gap-3">
                    <button onClick={() => navigate('/nortis')} className="p-2 -ml-2 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-full">
                        <ArrowLeft size={20} />
                    </button>
                    <div>
                        <h1 className="text-lg font-black">Fundamentações Utilizadas em Relatórios</h1>
                        <p className="text-xs text-slate-500">
                            Registro auditável das referências incorporadas com preservação de versão e trecho consultado
                        </p>
                    </div>
                </div>
            </header>

            <div className="max-w-6xl mx-auto p-4 md:p-6">
                {loading ? (
                    <div className="flex justify-center py-16"><Loader2 className="animate-spin text-indigo-600" size={28} /></div>
                ) : items.length === 0 ? (
                    <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-12 text-center space-y-2">
                        <BookOpen size={32} className="mx-auto text-slate-300" />
                        <p className="text-sm font-bold text-slate-600 dark:text-slate-300">Nenhuma fundamentação incorporada ainda.</p>
                        <p className="text-xs text-slate-400">Ao selecionar referências via NORTIS Contextual em Vistorias ou Relatórios, elas aparecerão aqui.</p>
                    </div>
                ) : (
                    <div className="space-y-3">
                        {items.map((c) => (
                            <div key={c.id} className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 p-4 space-y-1.5">
                                <div className="flex items-center justify-between gap-2 flex-wrap">
                                    <button
                                        onClick={() => c.norma?.id && navigate(`/nortis/visualizar/${c.norma.id}`)}
                                        className="font-black text-sm text-indigo-700 dark:text-indigo-300 hover:underline text-left"
                                    >
                                        {c.norma?.titulo_oficial || `${c.norma?.tipo?.toUpperCase() || 'Doc'} ${c.norma?.numero || ''}/${c.norma?.ano || ''}`}
                                    </button>
                                    <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-700">
                                        Módulo: {c.modulo_origem} • v{c.versao_citada || 1} {c.pagina_citada ? `• Pág. ${c.pagina_citada}` : ''}
                                    </span>
                                </div>
                                {c.dispositivo_citado && (
                                    <div className="text-xs font-bold text-slate-600 dark:text-slate-300">{c.dispositivo_citado}</div>
                                )}
                                {c.trecho_snapshot && (
                                    <p className="text-xs text-slate-500 dark:text-slate-400 italic">"{c.trecho_snapshot}"</p>
                                )}
                                <div className="flex items-center justify-between text-[11px] text-slate-400 pt-1">
                                    <span>Incorporado em {new Date(c.criado_em).toLocaleString('pt-BR')}</span>
                                    {c.url_fonte && (
                                        <a href={c.url_fonte} target="_blank" rel="noreferrer" className="text-indigo-600 flex items-center gap-1 font-bold">
                                            <ExternalLink size={11} /> Fonte
                                        </a>
                                    )}
                                </div>
                            </div>
                        ))}
                    </div>
                )}
            </div>
        </div>
    );
}
