import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Search, X, ExternalLink, ArrowLeft, Check, BookOpen, Loader2 } from 'lucide-react';
import { toast } from './ToastNotification';
import { nortisContextualService } from '../services/nortisContextualService';
import { NORTIS_SITUACOES, NORTIS_NIVEIS_CONFIANCA } from '../utils/nortisDocumentProcessor';

export default function NortisQuickSearch({
    onClose,
    onApplyReference,
    modulo = 'vistoria',
    resumoCaso = '',
    metadados = {},
}) {
    const [searchTerm, setSearchTerm] = useState(resumoCaso || '');
    const [results, setResults] = useState([]);
    const [loading, setLoading] = useState(false);

    // Painel de revisão antes de incorporar
    const [reviewItem, setReviewItem] = useState(null);
    const [tipoCitacao, setTipoCitacao] = useState('literal'); // 'literal' | 'resumida'
    const [textoRevisado, setTextoRevisado] = useState('');

    useEffect(() => {
        runContextualSearch(resumoCaso || '');
    }, []);

    const runContextualSearch = async (term) => {
        try {
            setLoading(true);
            const suggestions = await nortisContextualService.sugerirReferenciasParaContexto({
                modulo,
                resumoCaso: term,
                metadados,
            });
            setResults(suggestions);
        } catch (error) {
            console.error(error);
            toast.error('Erro', 'Falha ao consultar o NORTIS Contextual.');
        } finally {
            setLoading(false);
        }
    };

    const handleSearch = (e) => {
        e.preventDefault();
        runContextualSearch(searchTerm);
    };

    const openReview = (item) => {
        setReviewItem(item);
        setTipoCitacao('literal');
        setTextoRevisado(item.trecho || item.norma?.ementa || '');
    };

    const handleConfirmInsert = () => {
        if (!reviewItem) return;
        const bloco = nortisContextualService.construirBlocoFundamentacao({
            norma: reviewItem.norma,
            dispositivo: reviewItem.dispositivo,
            pagina: reviewItem.pagina,
            trecho: textoRevisado,
            tipoCitacao,
            notaContextual: textoRevisado,
        });
        onApplyReference(bloco);
        toast.success('Referência incorporada', 'Fundamentação adicionada com versão e página preservadas.');
        setReviewItem(null);
    };

    return createPortal(
        <div className="fixed inset-0 z-[9999] bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-700 w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden">
                {/* Header */}
                <div className="bg-indigo-700 text-white px-5 py-4 flex items-center justify-between">
                    <div className="flex items-center gap-2.5">
                        <BookOpen size={20} />
                        <div>
                            <h2 className="text-sm font-black uppercase tracking-wide">NORTIS Contextual — Fundamentação</h2>
                            <p className="text-[11px] text-indigo-100">
                                Selecione dispositivos e trechos verificáveis para incorporar ao relatório ({modulo})
                            </p>
                        </div>
                    </div>
                    <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-white/15 transition-colors">
                        <X size={18} />
                    </button>
                </div>

                {reviewItem ? (
                    /* Tela de Revisão antes da Inclusão */
                    <div className="p-5 overflow-y-auto space-y-4 flex-1">
                        <button
                            type="button"
                            onClick={() => setReviewItem(null)}
                            className="text-xs font-bold text-indigo-600 flex items-center gap-1"
                        >
                            <ArrowLeft size={14} /> Voltar aos resultados
                        </button>

                        <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 space-y-1">
                            <div className="font-black text-sm text-slate-900 dark:text-white">
                                {reviewItem.norma.titulo_oficial || `${reviewItem.norma.tipo?.toUpperCase()} ${reviewItem.norma.numero}/${reviewItem.norma.ano}`}
                            </div>
                            <div className="text-xs text-slate-500">
                                Dispositivo: <strong>{reviewItem.dispositivo}</strong> • Página: <strong>{reviewItem.pagina}</strong> • Versão: <strong>v{reviewItem.norma.versao_atual || 1}</strong>
                            </div>
                        </div>

                        <div className="flex gap-3">
                            <label className="flex items-center gap-2 text-xs font-bold cursor-pointer">
                                <input
                                    type="radio"
                                    name="tipoCitacao"
                                    checked={tipoCitacao === 'literal'}
                                    onChange={() => setTipoCitacao('literal')}
                                />
                                Citação Literal
                            </label>
                            <label className="flex items-center gap-2 text-xs font-bold cursor-pointer">
                                <input
                                    type="radio"
                                    name="tipoCitacao"
                                    checked={tipoCitacao === 'resumida'}
                                    onChange={() => setTipoCitacao('resumida')}
                                />
                                Referência Resumida
                            </label>
                        </div>

                        <div>
                            <label className="block text-xs font-bold mb-1">
                                Revisar texto da fundamentação que será preservado no relatório:
                            </label>
                            <textarea
                                rows={5}
                                value={textoRevisado}
                                onChange={(e) => setTextoRevisado(e.target.value)}
                                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-xs"
                            />
                            <p className="text-[10px] text-slate-400 mt-1">
                                O texto e a versão consultada ficarão preservados neste relatório mesmo que o documento seja atualizado futuramente.
                            </p>
                        </div>

                        <div className="flex justify-end gap-2">
                            <button
                                type="button"
                                onClick={() => setReviewItem(null)}
                                className="px-4 py-2 rounded-xl text-xs font-bold bg-slate-100 dark:bg-slate-800"
                            >
                                Cancelar
                            </button>
                            <button
                                type="button"
                                onClick={handleConfirmInsert}
                                className="px-5 py-2 rounded-xl text-xs font-black bg-emerald-600 hover:bg-emerald-700 text-white flex items-center gap-1.5"
                            >
                                <Check size={14} /> Incorporar ao Relatório
                            </button>
                        </div>
                    </div>
                ) : (
                    /* Lista de Busca Contextual */
                    <>
                        <form onSubmit={handleSearch} className="p-4 border-b border-slate-200 dark:border-slate-700 flex gap-2">
                            <div className="relative flex-1">
                                <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                                <input
                                    type="text"
                                    value={searchTerm}
                                    onChange={(e) => setSearchTerm(e.target.value)}
                                    placeholder="Descreva a situação ou busque norma, artigo, assunto..."
                                    className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-xs"
                                />
                            </div>
                            <button
                                type="submit"
                                className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black"
                            >
                                Buscar
                            </button>
                        </form>

                        <div className="p-4 overflow-y-auto flex-1 space-y-3">
                            {loading ? (
                                <div className="flex items-center justify-center py-12 gap-2 text-xs text-slate-500">
                                    <Loader2 size={18} className="animate-spin text-indigo-600" /> Buscando referências...
                                </div>
                            ) : results.length === 0 ? (
                                <div className="text-center py-12 text-xs text-slate-400">
                                    Nenhuma referência localizada para este termo no acervo.
                                </div>
                            ) : (
                                results.map((item, idx) => {
                                    const sit = NORTIS_SITUACOES[item.norma?.situacao] || NORTIS_SITUACOES.nao_verificado;
                                    const conf = NORTIS_NIVEIS_CONFIANCA[item.norma?.nivel_confianca] || NORTIS_NIVEIS_CONFIANCA.origem_nao_confirmada;
                                    const titulo = item.norma?.titulo_oficial || `${item.norma?.tipo?.toUpperCase()} Nº ${item.norma?.numero || 'S/N'}/${item.norma?.ano || ''}`;
                                    return (
                                        <div
                                            key={`${item.norma?.id}-${idx}`}
                                            className="p-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 space-y-2"
                                        >
                                            <div className="flex items-start justify-between gap-2">
                                                <div>
                                                    <h4 className="font-black text-xs text-slate-900 dark:text-white">{titulo}</h4>
                                                    <div className="flex flex-wrap gap-1.5 mt-1 text-[10px]">
                                                        <span className="px-2 py-0.5 rounded-full bg-white dark:bg-slate-700 font-bold">{sit.label}</span>
                                                        <span className={`px-2 py-0.5 rounded-full border font-bold ${conf.badge}`}>{conf.label}</span>
                                                        <span className="px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-700 font-bold">
                                                            {item.dispositivo} • Pág. {item.pagina}
                                                        </span>
                                                    </div>
                                                </div>

                                                <button
                                                    type="button"
                                                    onClick={() => openReview(item)}
                                                    className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-bold shrink-0"
                                                >
                                                    Selecionar
                                                </button>
                                            </div>

                                            <p className="text-xs text-slate-600 dark:text-slate-300 line-clamp-3">{item.trecho}</p>
                                            <div className="flex items-center justify-between text-[10px] text-slate-400">
                                                <span>{item.motivo}</span>
                                                {item.norma?.url_fonte_oficial && (
                                                    <a
                                                        href={item.norma.url_fonte_oficial}
                                                        target="_blank"
                                                        rel="noreferrer"
                                                        className="text-indigo-600 flex items-center gap-1 font-bold"
                                                    >
                                                        <ExternalLink size={10} /> Fonte
                                                    </a>
                                                )}
                                            </div>
                                        </div>
                                    );
                                })
                            )}
                        </div>
                    </>
                )}
            </div>
        </div>,
        document.body
    );
}
