import React, { useState, useEffect } from 'react';
import { X, Edit2, Printer, ZoomIn, ZoomOut, RotateCcw, ArrowRightCircle, Building2, Calendar } from 'lucide-react';
import OcorrenciasPrint from './OcorrenciasPrint';
import { getOcorrenciaById } from '../../services/ocorrenciasDb';
import { resolverProximaAcao } from '../../utils/ocorrenciaProximaAcao';

const OcorrenciaDrawer = ({ ocorrencia, onClose, onEdit }) => {
    const [fullData, setFullData] = useState(null);
    const [loading, setLoading] = useState(false);
    const [zoom, setZoom] = useState(1.0);

    useEffect(() => {
        if (!ocorrencia) return;

        let cancelled = false;

        const loadFullData = async () => {
            setLoading(true);
            try {
                const targetId = ocorrencia.ocorrencia_id || ocorrencia.id || ocorrencia.ocorrencia_id_format;
                const data = targetId ? await getOcorrenciaById(targetId) : null;
                if (!cancelled) {
                    setFullData(data || ocorrencia);
                }
            } catch (e) {
                console.error(e);
                if (!cancelled) {
                    setFullData(ocorrencia);
                }
            } finally {
                if (!cancelled) {
                    setLoading(false);
                }
            }
        };

        loadFullData();

        return () => {
            cancelled = true;
        };
    }, [ocorrencia]);

    if (!ocorrencia) return null;

    const handleZoomIn = () => setZoom(prev => Math.min(1.5, Number((prev + 0.1).toFixed(2))));
    const handleZoomOut = () => setZoom(prev => Math.max(0.5, Number((prev - 0.1).toFixed(2))));
    const handleResetZoom = () => setZoom(1.0);

    const handlePrint = () => {
        const targetUuid =
            ocorrencia.ocorrencia_id ||
            (typeof ocorrencia.id === 'string' && ocorrencia.id.includes('-')
                ? ocorrencia.id
                : (ocorrencia.ocorrencia_id_format || ocorrencia.id));

        if (targetUuid) {
            window.open(`/ocorrencias/imprimir/${encodeURIComponent(targetUuid)}`, '_blank');
        } else {
            window.dispatchEvent(new Event('trigger-map-print-resize'));
            setTimeout(() => window.print(), 600);
        }
    };

    const handleEdit = () => {
        if (onEdit) onEdit(ocorrencia);
        onClose();
    };

    const solicitanteLabel =
        !ocorrencia.solicitante || ocorrencia.solicitante === 'Solicitante não informado'
            ? 'Coordenadoria Municipal de Proteção e Defesa Civil'
            : ocorrencia.solicitante;

    return (
        <div className="fixed md:static inset-0 md:inset-y-0 right-0 z-[4000] flex-1 w-full min-w-0 md:min-w-[320px] flex flex-col bg-white dark:bg-slate-900 shadow-xl border-l border-slate-200 dark:border-slate-700 h-[100dvh] md:h-[calc(100vh-40px)] pb-[env(safe-area-inset-bottom)] md:pb-0 transition-all overflow-hidden">
            {/* Toolbar */}
            <div className="flex items-center justify-between gap-2 px-3 sm:px-4 pt-[calc(12px+env(safe-area-inset-top))] md:pt-3 pb-3 bg-white dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700 shrink-0 shadow-sm print:hidden">
                <div className="flex items-center gap-3 min-w-0">
                    <button onClick={onClose} className="p-2 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-full transition-colors text-slate-500 shrink-0">
                        <X size={20} />
                    </button>
                    <div className="min-w-0">
                        <h3 className="font-black text-slate-800 dark:text-slate-100 text-sm">Visualização do Relatório</h3>
                        <p className="text-xs text-slate-500 truncate">#{ocorrencia.ocorrencia_id_format || '---'} • {solicitanteLabel}</p>
                    </div>
                </div>

                {/* Controles centrais de Zoom */}
                <div className="hidden sm:flex items-center bg-slate-100 dark:bg-slate-700/50 p-1 rounded-xl gap-1 border border-slate-200/60 dark:border-slate-600 shrink-0">
                    <button
                        onClick={handleZoomOut}
                        disabled={zoom <= 0.5}
                        className="w-7 h-7 rounded-lg hover:bg-white dark:hover:bg-slate-600 flex items-center justify-center text-slate-600 dark:text-slate-200 disabled:opacity-30 transition-all"
                        title="Diminuir Zoom"
                    >
                        <ZoomOut size={15} />
                    </button>
                    <span className="text-[11px] font-black text-slate-600 dark:text-slate-200 px-2 min-w-[42px] text-center">
                        {Math.round(zoom * 100)}%
                    </span>
                    <button
                        onClick={handleZoomIn}
                        disabled={zoom >= 1.5}
                        className="w-7 h-7 rounded-lg hover:bg-white dark:hover:bg-slate-600 flex items-center justify-center text-slate-600 dark:text-slate-200 disabled:opacity-30 transition-all"
                        title="Aumentar Zoom"
                    >
                        <ZoomIn size={15} />
                    </button>
                    <button
                        onClick={handleResetZoom}
                        disabled={zoom === 1.0}
                        className="w-7 h-7 rounded-lg hover:bg-white dark:hover:bg-slate-600 flex items-center justify-center text-slate-600 dark:text-slate-200 disabled:opacity-30 transition-all ml-0.5 border-l border-slate-200 dark:border-slate-600 pl-1"
                        title="Restaurar Zoom 100%"
                    >
                        <RotateCcw size={14} />
                    </button>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                    <button onClick={handleEdit} className="flex items-center gap-1.5 px-3 py-1.5 bg-blue-600 text-white hover:bg-blue-700 rounded-lg text-xs font-bold transition-colors shadow-sm">
                        <Edit2 size={14} />
                        <span>Editar</span>
                    </button>
                    <button onClick={handlePrint} className="flex items-center gap-1.5 px-3 py-1.5 bg-slate-800 text-white hover:bg-slate-900 rounded-lg text-xs font-bold transition-colors shadow-sm">
                        <Printer size={14} />
                        <span>Imprimir</span>
                    </button>
                </div>
            </div>

            {/* Bloco compacto: Próxima ação (antes do relatório) */}
            {(() => {
                const ref = fullData || ocorrencia;
                const proxima = resolverProximaAcao(ref, ref?.despachos || []);
                return (
                    <div className="px-4 py-3 bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-700 shrink-0 print:hidden">
                        <div className="flex items-center gap-1.5 mb-1.5">
                            <ArrowRightCircle size={14} className="text-[#122e65] dark:text-blue-400 shrink-0" />
                            <span className="text-[11px] font-black uppercase tracking-wider text-slate-700 dark:text-slate-200">
                                Próxima ação
                            </span>
                        </div>
                        {proxima.providencia ? (
                            <div className="space-y-1 text-xs">
                                <p className="font-bold text-slate-900 dark:text-white leading-snug break-words">
                                    {proxima.providencia}
                                </p>
                                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-600 dark:text-slate-300">
                                    <span className="inline-flex items-center gap-1">
                                        <Building2 size={12} className="text-slate-400 shrink-0" />
                                        <strong className="font-semibold">Unidade responsável:</strong>{' '}
                                        {proxima.unidade || 'Unidade não informada'}
                                    </span>
                                    {proxima.prazo && (
                                        <span className="inline-flex items-center gap-1">
                                            <Calendar size={12} className="text-slate-400 shrink-0" />
                                            <strong className="font-semibold">Prazo:</strong> {proxima.prazo}
                                        </span>
                                    )}
                                </div>
                            </div>
                        ) : (
                            <p className="text-xs text-slate-500 dark:text-slate-400 italic">
                                Nenhuma providência registrada
                            </p>
                        )}
                    </div>
                );
            })()}

            {/* Report content (scrollable) */}
            <div className="flex-1 overflow-y-auto overflow-x-auto">
                {loading ? (
                    <div className="flex items-center justify-center h-full">
                        <div className="w-8 h-8 border-4 border-blue-600 border-t-transparent rounded-full animate-spin"></div>
                    </div>
                ) : (
                    fullData && <OcorrenciasPrint initialData={fullData} isDrawerMode={true} externalZoom={zoom} />
                )}
            </div>
        </div>
    );
};

export default OcorrenciaDrawer;
