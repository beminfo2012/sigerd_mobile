import React, { useState, useEffect } from 'react';
import { X, Edit2, Printer, ZoomIn, ZoomOut, RotateCcw } from 'lucide-react';
import InterdicaoPrint from './InterdicaoPrint';
import { getInterdicaoFull } from '../../services/db';
import { supabase } from '../../services/supabase';

const InterdicaoDrawer = ({ interdicao, onClose, onEdit }) => {
    const [fullData, setFullData] = useState(null);
    const [loading, setLoading] = useState(false);
    const [zoom, setZoom] = useState(1.0);

    useEffect(() => {
        if (!interdicao) return;

        const loadFullData = async () => {
            setLoading(true);
            try {
                let data = await getInterdicaoFull(interdicao.id);
                if (!data && (interdicao.supabase_id || interdicao.id)) {
                    const targetId = interdicao.supabase_id || interdicao.id;
                    const { data: remoteData } = await supabase
                        .from('interdicoes')
                        .select('*')
                        .eq('id', targetId)
                        .maybeSingle();
                    if (remoteData) data = remoteData;
                }
                const base = data || interdicao;
                setFullData({
                    ...base,
                    desinterdicoes: interdicao.desinterdicoes || base.desinterdicoes || [],
                });
            } catch (e) {
                console.error(e);
                setFullData(interdicao);
            } finally {
                setLoading(false);
            }
        };

        loadFullData();
    }, [interdicao]);

    if (!interdicao) return null;

    const handleZoomIn = () => setZoom((prev) => Math.min(1.5, prev + 0.1));
    const handleZoomOut = () => setZoom((prev) => Math.max(0.5, prev - 0.1));
    const handleResetZoom = () => setZoom(1.0);

    const isUuidStr = (val) => typeof val === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val);

    const handlePrint = async () => {
        let targetId =
            (isUuidStr(interdicao?.supabase_id) && interdicao.supabase_id) ||
            (isUuidStr(fullData?.supabase_id) && fullData.supabase_id) ||
            (isUuidStr(interdicao?.id) && interdicao.id) ||
            (isUuidStr(fullData?.id) && fullData.id) ||
            null;

        if (!targetId && typeof navigator !== 'undefined' && navigator.onLine) {
            const code = interdicao?.interdicao_id || interdicao?.interdicaoId || fullData?.interdicao_id;
            if (code) {
                const { data: cloudRow } = await supabase
                    .from('interdicoes')
                    .select('id')
                    .eq('interdicao_id', String(code))
                    .limit(1)
                    .maybeSingle();
                if (cloudRow?.id) targetId = cloudRow.id;
            }
        }

        const finalId = targetId || interdicao?.id || interdicao?.interdicao_id;
        if (finalId) {
            window.open(`/interdicao/imprimir/${encodeURIComponent(finalId)}`, '_blank');
        } else {
            window.dispatchEvent(new Event('trigger-map-print-resize'));
            setTimeout(() => window.print(), 600);
        }
    };

    const handleEdit = () => {
        if (onEdit) onEdit(fullData || interdicao);
        onClose();
    };

    return (
        <div className="fixed md:static inset-0 md:inset-y-0 right-0 z-[4000] flex-1 w-full min-w-0 md:min-w-[320px] flex flex-col bg-white dark:bg-slate-900 shadow-xl border-l border-slate-200 dark:border-slate-700 h-[100dvh] md:h-[calc(100vh-40px)] pb-[env(safe-area-inset-bottom)] md:pb-0 transition-all overflow-hidden">
            {/* Toolbar */}
            <div className="flex items-center justify-between gap-2 px-3 sm:px-4 pt-[calc(12px+env(safe-area-inset-top))] md:pt-3 pb-3 bg-white dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700 shrink-0 shadow-sm print:hidden">
                <div className="flex items-center gap-2 sm:gap-3 min-w-0">
                    <button
                        onClick={onClose}
                        className="p-2 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-full transition-colors text-slate-500 shrink-0"
                    >
                        <X size={20} />
                    </button>
                    <div className="min-w-0">
                        <h3 className="font-black text-slate-800 dark:text-slate-100 text-sm truncate">
                            Visualização da Interdição
                        </h3>
                        <p className="text-xs text-slate-500 truncate">
                            #{interdicao.interdicao_id || interdicao.interdicaoId || '---'} •{' '}
                            {interdicao.responsavel_nome || interdicao.responsavelNome || 'Proprietário'}
                        </p>
                    </div>
                </div>

                {/* Controles centrais de Zoom */}
                <div className="hidden sm:flex items-center bg-slate-100 dark:bg-slate-700/50 p-1 rounded-xl gap-1 border border-slate-200/60 dark:border-slate-600">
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

                <div className="flex items-center gap-2">
                    <button
                        onClick={handleEdit}
                        className="flex items-center gap-1.5 px-3 py-1.5 bg-blue-600 text-white hover:bg-blue-700 rounded-lg text-xs font-bold transition-colors shadow-sm"
                    >
                        <Edit2 size={14} />
                        <span>Editar</span>
                    </button>
                    <button
                        onClick={handlePrint}
                        className="flex items-center gap-1.5 px-3 py-1.5 bg-slate-800 text-white hover:bg-slate-900 rounded-lg text-xs font-bold transition-colors shadow-sm"
                    >
                        <Printer size={14} />
                        <span>Imprimir</span>
                    </button>
                </div>
            </div>

            {/* Report content (scrollable) */}
            <div className="flex-1 overflow-y-auto overflow-x-auto">
                {loading ? (
                    <div className="flex items-center justify-center h-full">
                        <div className="w-8 h-8 border-4 border-red-600 border-t-transparent rounded-full animate-spin"></div>
                    </div>
                ) : (
                    fullData && (
                        <InterdicaoPrint
                            initialData={fullData}
                            isDrawerMode={true}
                            externalZoom={zoom}
                        />
                    )
                )}
            </div>
        </div>
    );
};

export default InterdicaoDrawer;
