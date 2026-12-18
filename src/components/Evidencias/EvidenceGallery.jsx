import React, { useState, useMemo } from 'react';
import {
    Camera,
    MapPin,
    Clock,
    AlertTriangle,
    ArrowUp,
    ArrowDown,
    Star,
    Trash2,
    Archive,
    Sparkles,
    Check,
    X,
    Maximize2,
    Copy,
    Map as MapIcon,
    Edit3,
    FileText,
    RefreshCw,
} from 'lucide-react';
import FileInput from '../FileInput';
import EvidenceMap from './EvidenceMap';
import {
    EVIDENCE_STATUS_LABELS,
    LOCATION_SOURCE,
    LOCATION_SOURCE_LABELS,
    CAPTION_SOURCE,
    CAPTION_STATUS,
    GPS_ACCURACY_WARNING_THRESHOLD_M,
    formatCoordinate,
    isValidCoordinate,
} from '../../services/evidencias/evidenceTypes';
import { formatCaptureDateTime } from '../../services/evidencias/exifExtractor';
import {
    createLocalEvidence,
    reorderEvidences,
    updateEvidenceCaption,
    updateEvidenceLocationManual,
    formatCrossReference,
    normalizeEvidenceList,
    syncEvidenceToServer,
} from '../../services/evidencias/evidenceService';
import { suggestTechnicalCaption, suggestBatchTechnicalCaptions } from '../../services/evidencias/aiCaptionService';

/**
 * Componente compartilhado de Evidências Fotográficas Georreferenciadas (Seção 5).
 * Reutilizável em Vistorias, Ocorrências, Interdições/Desinterdições, NOPRER e REDAP.
 */
export default function EvidenceGallery({
    module = 'vistoria',
    parentId = '',
    parentCodigo = '',
    tenantId = null,
    userProfile = null,
    fotos = [],
    onChange,
    referenceLat = null,
    referenceLng = null,
    onInsertCrossRef = null,
    aiEnabled = true,
    allowExternalMapLink = true,
    readOnly = false,
}) {
    const [isProcessing, setIsProcessing] = useState(false);
    const [uploadError, setUploadError] = useState(null);
    const [showMap, setShowMap] = useState(false);
    const [focusedEvidenceId, setFocusedEvidenceId] = useState(null);
    const [zoomedEvidence, setZoomedEvidence] = useState(null);
    const [showOriginalInZoom, setShowOriginalInZoom] = useState(false);
    const [syncingPending, setSyncingPending] = useState(false);
    const [aiDrafts, setAiDrafts] = useState({}); // { [id]: { text, modelVersion, loading, error } }
    const [selectedForAiIds, setSelectedForAiIds] = useState([]);
    const [batchAiProgress, setBatchAiProgress] = useState(null); // { current, total } | null
    const [locationEditTarget, setLocationEditTarget] = useState(null);
    const [manualLat, setManualLat] = useState('');
    const [manualLng, setManualLng] = useState('');
    const [manualReason, setManualReason] = useState('');

    const evidences = useMemo(
        () => normalizeEvidenceList(fotos, { module, parentId, parentCodigo, tenantId }),
        [fotos, module, parentId, parentCodigo, tenantId]
    );

    const activeEvidences = useMemo(
        () => evidences.filter((e) => e.status !== 'removida_rascunho' && e.status !== 'arquivada'),
        [evidences]
    );

    const pendingCount = useMemo(
        () =>
            activeEvidences.filter((e) =>
                ['rascunho', 'aguardando_envio', 'falha_recuperavel'].includes(e.status)
            ).length,
        [activeEvidences]
    );

    const handleRetrySync = async () => {
        if (!parentId || !tenantId || syncingPending) return;
        setSyncingPending(true);
        setUploadError(null);
        try {
            const updatedList = [...evidences];
            for (let i = 0; i < updatedList.length; i++) {
                const ev = updatedList[i];
                if (['rascunho', 'aguardando_envio', 'falha_recuperavel'].includes(ev.status)) {
                    try {
                        const synced = await syncEvidenceToServer(ev, {
                            tenantId,
                            parentId,
                            parentCodigo,
                            module,
                        });
                        updatedList[i] = synced;
                    } catch (err) {
                        updatedList[i] = { ...ev, status: 'falha_recuperavel', sync_error: err.message };
                    }
                }
            }
            onChange(updatedList);
        } finally {
            setSyncingPending(false);
        }
    };

    const handleFileSelect = async (files, source) => {
        if (!files || files.length === 0) return;
        setIsProcessing(true);
        setUploadError(null);

        try {
            const created = [];
            for (let i = 0; i < files.length; i++) {
                const ev = await createLocalEvidence(files[i], {
                    module,
                    parentId,
                    parentCodigo,
                    tenantId,
                    sequence: evidences.length + created.length + 1,
                    source: source === 'camera' ? 'camera' : 'gallery',
                    capturedBy: userProfile?.id || null,
                    capturedByName: userProfile?.full_name || userProfile?.nome || null,
                });
                created.push(ev);
            }
            onChange([...evidences, ...created]);
        } catch (err) {
            setUploadError(err?.message || 'Erro ao processar arquivo de evidência.');
        } finally {
            setIsProcessing(false);
        }
    };

    const handleMove = (index, direction) => {
        const targetIndex = index + direction;
        if (targetIndex < 0 || targetIndex >= evidences.length) return;
        onChange(reorderEvidences(evidences, index, targetIndex));
    };

    const handleCaptionChange = (ev, newText) => {
        const updated = updateEvidenceCaption(evidences, ev.id, {
            caption: newText,
            captionSource: CAPTION_SOURCE.MANUAL,
            captionStatus: CAPTION_STATUS.APPROVED,
            reviewerId: userProfile?.id || null,
            reviewerName: userProfile?.full_name || userProfile?.nome || null,
            expectedRevision: ev.revision || 1,
        });
        onChange(updated);
    };

    const handleToggleFeatured = (evId) => {
        onChange(
            evidences.map((e) => ({
                ...e,
                is_featured: String(e.id) === String(evId) ? !e.is_featured : false,
            }))
        );
    };

    const handleRemoveFromDraft = (evId, archive = false) => {
        onChange(
            evidences.map((e) =>
                String(e.id) === String(evId)
                    ? {
                          ...e,
                          status: archive ? 'arquivada' : 'removida_rascunho',
                          included_in_report: false,
                          deleted_at: new Date().toISOString(),
                      }
                    : e
            )
        );
    };

    const handleSuggestAiCaption = async (ev) => {
        const imgSrc = ev.data || ev.url;
        if (!imgSrc || ev.isPdf) return;

        setAiDrafts((prev) => ({
            ...prev,
            [ev.id]: { loading: true, text: '', error: null },
        }));

        const res = await suggestTechnicalCaption({
            imageBase64: imgSrc,
            module,
            aiEnabled,
        });

        if (res.ok) {
            setAiDrafts((prev) => ({
                ...prev,
                [ev.id]: {
                    loading: false,
                    text: res.suggestion,
                    modelVersion: res.modelVersion,
                    error: null,
                },
            }));
        } else {
            setAiDrafts((prev) => ({
                ...prev,
                [ev.id]: {
                    loading: false,
                    text: '',
                    error: res.error,
                },
            }));
        }
    };

    const handleApproveAiDraft = (ev) => {
        const draft = aiDrafts[ev.id];
        if (!draft || !draft.text) return;

        const updated = updateEvidenceCaption(evidences, ev.id, {
            caption: draft.text,
            captionSource: CAPTION_SOURCE.AI_SUGGESTED,
            captionStatus: CAPTION_STATUS.APPROVED,
            reviewerId: userProfile?.id || null,
            reviewerName: userProfile?.full_name || userProfile?.nome || null,
            aiModelVersion: draft.modelVersion,
            expectedRevision: ev.revision || 1,
        });
        onChange(updated);
        setAiDrafts((prev) => {
            const copy = { ...prev };
            delete copy[ev.id];
            return copy;
        });
    };

    const imageEvidences = useMemo(
        () => activeEvidences.filter((e) => !e.isPdf && (e.data || e.url)),
        [activeEvidences]
    );

    const toggleSelectForAi = (id) => {
        setSelectedForAiIds((prev) =>
            prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
        );
    };

    const handleSelectAllForAi = () => {
        if (selectedForAiIds.length === imageEvidences.length) {
            setSelectedForAiIds([]);
        } else {
            setSelectedForAiIds(imageEvidences.map((e) => e.id));
        }
    };

    const handleBatchSuggestAiCaptions = async () => {
        const targets = imageEvidences.filter((e) => selectedForAiIds.includes(e.id));
        if (targets.length === 0 || !aiEnabled) return;

        setBatchAiProgress({ current: 0, total: targets.length });
        const loadingState = {};
        targets.forEach((t) => {
            loadingState[t.id] = { loading: true, text: '', error: null };
        });
        setAiDrafts((prev) => ({ ...prev, ...loadingState }));

        const results = await suggestBatchTechnicalCaptions({
            items: targets,
            module,
            aiEnabled,
            onProgress: (current, total) => setBatchAiProgress({ current, total }),
        });

        const nextDrafts = {};
        results.forEach((r) => {
            nextDrafts[r.id] = r.ok
                ? { loading: false, text: r.suggestion, modelVersion: r.modelVersion, error: null }
                : { loading: false, text: '', error: r.error };
        });
        setAiDrafts((prev) => ({ ...prev, ...nextDrafts }));
        setBatchAiProgress(null);
    };

    const pendingAiDraftIds = useMemo(
        () => Object.keys(aiDrafts).filter((id) => !aiDrafts[id]?.loading && aiDrafts[id]?.text),
        [aiDrafts]
    );

    const handleApproveAllAiDrafts = () => {
        if (pendingAiDraftIds.length === 0) return;
        let updated = [...evidences];
        pendingAiDraftIds.forEach((id) => {
            const ev = updated.find((item) => String(item.id) === String(id));
            const draft = aiDrafts[id];
            if (ev && draft?.text) {
                updated = updateEvidenceCaption(updated, ev.id, {
                    caption: draft.text,
                    captionSource: CAPTION_SOURCE.AI_SUGGESTED,
                    captionStatus: CAPTION_STATUS.APPROVED,
                    reviewerId: userProfile?.id || null,
                    reviewerName: userProfile?.full_name || userProfile?.nome || null,
                    aiModelVersion: draft.modelVersion,
                    expectedRevision: ev.revision || 1,
                });
            }
        });
        onChange(updated);
        setAiDrafts((prev) => {
            const copy = { ...prev };
            pendingAiDraftIds.forEach((id) => delete copy[id]);
            return copy;
        });
        setSelectedForAiIds([]);
    };

    const openManualLocationModal = (ev) => {
        setLocationEditTarget(ev);
        setManualLat(ev.latitude !== null && ev.latitude !== undefined ? String(ev.latitude) : '');
        setManualLng(ev.longitude !== null && ev.longitude !== undefined ? String(ev.longitude) : '');
        setManualReason('');
    };

    const handleSaveManualLocation = () => {
        if (!locationEditTarget) return;
        try {
            const updated = updateEvidenceLocationManual(evidences, locationEditTarget.id, {
                latitude: manualLat,
                longitude: manualLng,
                locationSource: LOCATION_SOURCE.MANUAL,
                reason: manualReason || 'Ajuste manual pelo agente',
                actorName: userProfile?.full_name || userProfile?.nome || null,
            });
            onChange(updated);
            setLocationEditTarget(null);
        } catch (err) {
            setUploadError(err.message);
        }
    };

    const handleUseInspectionReference = () => {
        if (!locationEditTarget || !isValidCoordinate(referenceLat, referenceLng)) return;
        const updated = updateEvidenceLocationManual(evidences, locationEditTarget.id, {
            latitude: referenceLat,
            longitude: referenceLng,
            locationSource: LOCATION_SOURCE.INSPECTION_REFERENCE,
            reason: 'Vinculada à localização geral do registro',
            actorName: userProfile?.full_name || userProfile?.nome || null,
        });
        onChange(updated);
        setLocationEditTarget(null);
    };

    return (
        <div className="space-y-4">
            {/* Barra superior de captura e ações */}
            {!readOnly && (
                <div className="space-y-2">
                    <FileInput onFileSelect={handleFileSelect} acceptAll={true} />
                    {isProcessing && (
                        <div className="text-xs font-semibold text-blue-700 bg-blue-50 border border-blue-200 rounded-lg px-3 py-2">
                            Processando evidência, calculando SHA-256 e extraindo metadados…
                        </div>
                    )}
                    {uploadError && (
                        <div className="text-xs font-semibold text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2 flex items-center justify-between gap-2">
                            <span>{uploadError}</span>
                            <button type="button" onClick={() => setUploadError(null)} className="p-1">
                                <X size={14} />
                            </button>
                        </div>
                    )}
                </div>
            )}

            {/* Resumo e botão de Mapa */}
            {activeEvidences.length > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5">
                    <div className="flex items-center gap-2 text-xs font-bold text-slate-700">
                        <Camera size={15} className="text-blue-700" />
                        <span>{activeEvidences.length} evidência(s) no acervo</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                        {!readOnly && aiEnabled && imageEvidences.length > 0 && (
                            <>
                                <button
                                    type="button"
                                    onClick={handleSelectAllForAi}
                                    className="inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-1.5 rounded-lg border border-indigo-200 bg-white text-indigo-700 hover:bg-indigo-50 min-h-[36px]"
                                >
                                    {selectedForAiIds.length === imageEvidences.length ? 'Desmarcar fotos' : 'Selecionar p/ IA'}
                                </button>
                                {selectedForAiIds.length > 0 && (
                                    <button
                                        type="button"
                                        onClick={handleBatchSuggestAiCaptions}
                                        disabled={Boolean(batchAiProgress)}
                                        className="inline-flex items-center gap-1.5 text-xs font-bold px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white min-h-[36px] disabled:opacity-60"
                                    >
                                        <Sparkles size={13} />
                                        {batchAiProgress
                                            ? `Analisando ${batchAiProgress.current}/${batchAiProgress.total}…`
                                            : `Gerar legendas IA (${selectedForAiIds.length})`}
                                    </button>
                                )}
                                {pendingAiDraftIds.length > 1 && (
                                    <button
                                        type="button"
                                        onClick={handleApproveAllAiDrafts}
                                        className="inline-flex items-center gap-1 text-xs font-bold px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white min-h-[36px]"
                                    >
                                        <Check size={13} />
                                        Aprovar todas ({pendingAiDraftIds.length})
                                    </button>
                                )}
                            </>
                        )}
                        {pendingCount > 0 && parentId && tenantId && !readOnly && (
                            <button
                                type="button"
                                onClick={handleRetrySync}
                                disabled={syncingPending}
                                className="inline-flex items-center gap-1.5 text-xs font-bold px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white min-h-[36px] disabled:opacity-60"
                            >
                                <RefreshCw size={13} className={syncingPending ? 'animate-spin' : ''} />
                                {syncingPending ? 'Enviando…' : `Reenviar pendentes (${pendingCount})`}
                            </button>
                        )}
                        <button
                            type="button"
                            onClick={() => setShowMap((v) => !v)}
                            className="inline-flex items-center gap-1.5 text-xs font-bold px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-100 min-h-[36px]"
                        >
                            <MapIcon size={14} />
                            {showMap ? 'Ocultar mapa de evidências' : 'Ver mapa de evidências'}
                        </button>
                    </div>
                </div>
            )}

            {showMap && activeEvidences.length > 0 && (
                <EvidenceMap
                    evidences={activeEvidences}
                    referenceLat={referenceLat}
                    referenceLng={referenceLng}
                    focusedEvidenceId={focusedEvidenceId}
                    onSelectEvidence={(id) => setFocusedEvidenceId(id)}
                    allowExternalLink={allowExternalMapLink}
                />
            )}

            {/* Grade de fichas de evidências */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {activeEvidences.map((ev, idx) => {
                    const hasCoords = isValidCoordinate(ev.latitude, ev.longitude);
                    const lowAccuracy =
                        ev.horizontal_accuracy_m && ev.horizontal_accuracy_m > GPS_ACCURACY_WARNING_THRESHOLD_M;
                    const aiDraft = aiDrafts[ev.id];
                    const imgSrc = ev.thumb || ev.data || ev.url;

                    return (
                        <div
                            key={ev.id}
                            className={`rounded-xl border bg-white shadow-sm overflow-hidden flex flex-col transition-all ${
                                String(focusedEvidenceId) === String(ev.id)
                                    ? 'border-blue-600 ring-2 ring-blue-100'
                                    : 'border-slate-200'
                            }`}
                        >
                            {/* Cabeçalho da ficha */}
                            <div className="px-3 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2">
                                <div className="flex items-center gap-2 min-w-0">
                                    {!readOnly && aiEnabled && !ev.isPdf && (
                                        <input
                                            type="checkbox"
                                            checked={selectedForAiIds.includes(ev.id)}
                                            onChange={() => toggleSelectForAi(ev.id)}
                                            aria-label={`Selecionar ${ev.display_code} para gerar legenda com IA`}
                                            className="w-4 h-4 rounded accent-indigo-600 cursor-pointer shrink-0"
                                        />
                                    )}
                                    <span className="text-[11px] font-black text-blue-800 uppercase tracking-wide">
                                        Foto {String(idx + 1).padStart(2, '0')}
                                    </span>
                                    <span className="font-mono text-[11px] font-bold text-slate-600 bg-white px-2 py-0.5 rounded border border-slate-200 truncate">
                                        {ev.display_code}
                                    </span>
                                    {ev.is_featured && (
                                        <span className="text-[10px] font-bold bg-amber-100 text-amber-800 px-1.5 py-0.5 rounded">
                                            Destaque
                                        </span>
                                    )}
                                </div>
                                <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-slate-200 text-slate-700 shrink-0">
                                    {EVIDENCE_STATUS_LABELS[ev.status] || ev.status}
                                </span>
                            </div>

                            {/* Área da imagem limpa (sem tarja preta, ajuste proporcional contain) */}
                            <div
                                className="relative bg-white flex items-center justify-center h-52 p-2 border-b border-slate-100 cursor-pointer group"
                                onClick={() => setZoomedEvidence(ev)}
                            >
                                {ev.isPdf ? (
                                    <div className="flex flex-col items-center gap-2 text-slate-600">
                                        <FileText size={36} className="text-red-600" />
                                        <span className="text-xs font-bold">{ev.name || 'Documento PDF'}</span>
                                    </div>
                                ) : (
                                    <img
                                        src={imgSrc}
                                        alt={ev.caption || ev.display_code}
                                        className="max-w-full max-h-full object-contain"
                                    />
                                )}
                                <span className="absolute bottom-2 right-2 bg-slate-900/75 text-white text-[10px] font-semibold px-2 py-1 rounded flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                                    <Maximize2 size={11} /> Ampliar
                                </span>
                            </div>

                            {/* Metadados externos à imagem */}
                            <div className="p-3 space-y-2.5 flex-1 flex flex-col justify-between text-xs">
                                <div className="space-y-1.5 text-[11px] text-slate-600">
                                    <div className="flex items-start gap-1.5">
                                        <Clock size={13} className="text-slate-400 shrink-0 mt-0.5" />
                                        <div>
                                            <span className="font-semibold text-slate-700">Captura: </span>
                                            <span>{formatCaptureDateTime(ev)}</span>
                                            {ev.clock_divergent && (
                                                <span className="ml-1 text-amber-700 font-bold">(Relógio divergente)</span>
                                            )}
                                        </div>
                                    </div>

                                    <div className="flex items-start gap-1.5">
                                        <MapPin size={13} className="text-slate-400 shrink-0 mt-0.5" />
                                        <div className="flex-1">
                                            <span className="font-semibold text-slate-700">Localização: </span>
                                            {hasCoords ? (
                                                <span className="font-mono">
                                                    {formatCoordinate(ev.latitude)}°, {formatCoordinate(ev.longitude)}°
                                                </span>
                                            ) : (
                                                <span className="text-slate-500">Não disponível</span>
                                            )}
                                            <div className="text-[10px] text-slate-500">
                                                Fonte: {LOCATION_SOURCE_LABELS[ev.location_source] || 'Desconhecido'}
                                                {ev.horizontal_accuracy_m ? ` • ± ${ev.horizontal_accuracy_m} m` : ''}
                                            </div>
                                            {lowAccuracy && (
                                                <div className="text-[10px] text-amber-700 font-semibold flex items-center gap-1 mt-0.5">
                                                    <AlertTriangle size={11} /> Precisão GPS acima de {GPS_ACCURACY_WARNING_THRESHOLD_M} m
                                                </div>
                                            )}
                                        </div>
                                        {!readOnly && (
                                            <button
                                                type="button"
                                                onClick={() => openManualLocationModal(ev)}
                                                className="text-[10px] font-bold text-blue-700 hover:underline shrink-0"
                                            >
                                                Ajustar
                                            </button>
                                        )}
                                    </div>
                                </div>

                                {/* Campo de legenda técnica */}
                                <div className="space-y-1.5">
                                    <div className="flex items-center justify-between gap-2">
                                        <label className="text-[11px] font-bold text-slate-700">
                                            Descrição técnica
                                        </label>
                                        {!readOnly && aiEnabled && !ev.isPdf && (
                                            <button
                                                type="button"
                                                onClick={() => handleSuggestAiCaption(ev)}
                                                disabled={aiDraft?.loading}
                                                className="inline-flex items-center gap-1 text-[10px] font-bold text-indigo-700 hover:text-indigo-900 bg-indigo-50 px-2 py-1 rounded border border-indigo-200"
                                            >
                                                <Sparkles size={11} />
                                                {aiDraft?.loading ? 'Analisando…' : 'Sugerir descrição técnica'}
                                            </button>
                                        )}
                                    </div>

                                    <textarea
                                        rows={2}
                                        disabled={readOnly}
                                        value={ev.caption || ev.legenda || ''}
                                        onChange={(e) => handleCaptionChange(ev, e.target.value)}
                                        placeholder="Descreva os elementos observados na fotografia…"
                                        className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs text-slate-800 focus:border-blue-600 focus:outline-none disabled:bg-slate-50"
                                    />

                                    {/* Rascunho editável de IA aguardando aprovação expressa (CA-10) */}
                                    {aiDraft && !aiDraft.loading && (
                                        <div className="rounded-lg border border-indigo-200 bg-indigo-50 p-2 space-y-1.5">
                                            {aiDraft.error ? (
                                                <p className="text-[11px] text-amber-800">{aiDraft.error}</p>
                                            ) : (
                                                <>
                                                    <div className="text-[10px] font-bold text-indigo-800 uppercase">
                                                        Sugestão assistida por IA (requer aprovação)
                                                    </div>
                                                    <textarea
                                                        rows={2}
                                                        value={aiDraft.text}
                                                        onChange={(e) =>
                                                            setAiDrafts((prev) => ({
                                                                ...prev,
                                                                [ev.id]: { ...prev[ev.id], text: e.target.value },
                                                            }))
                                                        }
                                                        className="w-full rounded border border-indigo-300 bg-white px-2 py-1 text-xs text-slate-800"
                                                    />
                                                    <div className="flex items-center gap-2">
                                                        <button
                                                            type="button"
                                                            onClick={() => handleApproveAiDraft(ev)}
                                                            className="inline-flex items-center gap-1 text-[11px] font-bold bg-indigo-700 text-white px-2.5 py-1 rounded hover:bg-indigo-800"
                                                        >
                                                            <Check size={12} /> Aprovar sugestão
                                                        </button>
                                                        <button
                                                            type="button"
                                                            onClick={() =>
                                                                setAiDrafts((prev) => {
                                                                    const copy = { ...prev };
                                                                    delete copy[ev.id];
                                                                    return copy;
                                                                })
                                                            }
                                                            className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-600 px-2 py-1"
                                                        >
                                                            <X size={12} /> Descartar
                                                        </button>
                                                    </div>
                                                </>
                                            )}
                                        </div>
                                    )}
                                </div>

                                {/* Ações da ficha */}
                                <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-1.5">
                                    <div className="flex items-center gap-1">
                                        {onInsertCrossRef && (
                                            <button
                                                type="button"
                                                onClick={() => onInsertCrossRef(formatCrossReference(ev, idx))}
                                                title="Inserir referência nas observações técnicas"
                                                className="inline-flex items-center gap-1 text-[10px] font-bold text-slate-700 bg-slate-100 hover:bg-slate-200 px-2 py-1.5 rounded min-h-[32px]"
                                            >
                                                <Copy size={11} /> Citar no texto
                                            </button>
                                        )}
                                    </div>

                                    {!readOnly && (
                                        <div className="flex items-center gap-1">
                                            <button
                                                type="button"
                                                onClick={() => handleMove(idx, -1)}
                                                disabled={idx === 0}
                                                aria-label="Mover foto para cima"
                                                className="p-1.5 rounded border border-slate-200 text-slate-600 hover:bg-slate-100 disabled:opacity-30 min-w-[32px] min-h-[32px] flex items-center justify-center"
                                            >
                                                <ArrowUp size={13} />
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => handleMove(idx, 1)}
                                                disabled={idx === activeEvidences.length - 1}
                                                aria-label="Mover foto para baixo"
                                                className="p-1.5 rounded border border-slate-200 text-slate-600 hover:bg-slate-100 disabled:opacity-30 min-w-[32px] min-h-[32px] flex items-center justify-center"
                                            >
                                                <ArrowDown size={13} />
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => handleToggleFeatured(ev.id)}
                                                aria-label="Marcar foto como destaque"
                                                className={`p-1.5 rounded border min-w-[32px] min-h-[32px] flex items-center justify-center ${
                                                    ev.is_featured
                                                        ? 'border-amber-300 bg-amber-50 text-amber-600'
                                                        : 'border-slate-200 text-slate-500 hover:bg-slate-100'
                                                }`}
                                            >
                                                <Star size={13} />
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => handleRemoveFromDraft(ev.id, true)}
                                                aria-label="Arquivar evidência"
                                                title="Arquivar evidência"
                                                className="p-1.5 rounded border border-slate-200 text-slate-500 hover:bg-slate-100 min-w-[32px] min-h-[32px] flex items-center justify-center"
                                            >
                                                <Archive size={13} />
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => handleRemoveFromDraft(ev.id, false)}
                                                aria-label="Remover do rascunho"
                                                title="Remover do rascunho"
                                                className="p-1.5 rounded border border-red-200 text-red-600 hover:bg-red-50 min-w-[32px] min-h-[32px] flex items-center justify-center"
                                            >
                                                <Trash2 size={13} />
                                            </button>
                                        </div>
                                    )}
                                </div>
                            </div>
                        </div>
                    );
                })}
            </div>

            {/* Modal de visualização ampliada (derivada e original mediante autorização) */}
            {zoomedEvidence && (
                <div
                    className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4"
                    onClick={() => {
                        setZoomedEvidence(null);
                        setShowOriginalInZoom(false);
                    }}
                >
                    <div
                        className="bg-white rounded-2xl max-w-4xl w-full max-h-[90vh] overflow-hidden flex flex-col"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between gap-2">
                            <div className="min-w-0">
                                <div className="flex items-center gap-2">
                                    <span className="font-mono text-xs font-bold text-blue-800">
                                        {zoomedEvidence.display_code}
                                    </span>
                                    <span className="text-[10px] font-semibold text-slate-500">
                                        rev.{zoomedEvidence.revision || 1}
                                    </span>
                                </div>
                                <p className="text-xs text-slate-600 truncate">{zoomedEvidence.caption || 'Sem descrição'}</p>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                                {zoomedEvidence.original_data_url && (
                                    <button
                                        type="button"
                                        onClick={() => setShowOriginalInZoom((v) => !v)}
                                        className="text-xs font-bold px-2.5 py-1 rounded-lg border border-slate-300 bg-slate-50 hover:bg-slate-100 text-slate-700"
                                    >
                                        {showOriginalInZoom ? 'Ver derivada' : 'Ver original'}
                                    </button>
                                )}
                                <button
                                    type="button"
                                    onClick={() => {
                                        setZoomedEvidence(null);
                                        setShowOriginalInZoom(false);
                                    }}
                                    className="p-2 rounded-lg hover:bg-slate-100"
                                >
                                    <X size={18} />
                                </button>
                            </div>
                        </div>
                        <div className="p-4 bg-slate-100 flex-1 flex items-center justify-center overflow-auto">
                            <img
                                src={
                                    showOriginalInZoom && zoomedEvidence.original_data_url
                                        ? zoomedEvidence.original_data_url
                                        : zoomedEvidence.data || zoomedEvidence.url
                                }
                                alt={zoomedEvidence.display_code}
                                className="max-w-full max-h-[65vh] object-contain"
                            />
                        </div>
                        {(zoomedEvidence.original_sha256 || zoomedEvidence.derivative_sha256) && (
                            <div className="px-4 py-2 bg-slate-50 border-t border-slate-200 text-[10px] font-mono text-slate-500 flex flex-wrap gap-x-4 gap-y-1">
                                {zoomedEvidence.original_sha256 && (
                                    <span>Original SHA-256: {zoomedEvidence.original_sha256.slice(0, 16)}…</span>
                                )}
                                {zoomedEvidence.derivative_sha256 && (
                                    <span>Derivada SHA-256: {zoomedEvidence.derivative_sha256.slice(0, 16)}…</span>
                                )}
                            </div>
                        )}
                    </div>
                </div>
            )}

            {/* Modal de ajuste manual de localização */}
            {locationEditTarget && (
                <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
                    <div className="bg-white rounded-2xl max-w-md w-full p-5 space-y-4 shadow-xl">
                        <div className="flex items-center justify-between">
                            <h3 className="text-sm font-bold text-slate-800 flex items-center gap-2">
                                <Edit3 size={15} className="text-blue-700" />
                                Ajustar localização — {locationEditTarget.display_code}
                            </h3>
                            <button type="button" onClick={() => setLocationEditTarget(null)}>
                                <X size={16} />
                            </button>
                        </div>

                        <div className="grid grid-cols-2 gap-3">
                            <div>
                                <label className="text-[11px] font-bold text-slate-600 block mb-1">Latitude (WGS 84)</label>
                                <input
                                    type="text"
                                    value={manualLat}
                                    onChange={(e) => setManualLat(e.target.value)}
                                    placeholder="-20.069321"
                                    className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-mono"
                                />
                            </div>
                            <div>
                                <label className="text-[11px] font-bold text-slate-600 block mb-1">Longitude (WGS 84)</label>
                                <input
                                    type="text"
                                    value={manualLng}
                                    onChange={(e) => setManualLng(e.target.value)}
                                    placeholder="-40.845674"
                                    className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-mono"
                                />
                            </div>
                        </div>

                        <div>
                            <label className="text-[11px] font-bold text-slate-600 block mb-1">Motivo da alteração (auditoria)</label>
                            <input
                                type="text"
                                value={manualReason}
                                onChange={(e) => setManualReason(e.target.value)}
                                placeholder="Ex.: GPS sem sinal sob cobertura, ponto conferido em campo"
                                className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                            />
                        </div>

                        {isValidCoordinate(referenceLat, referenceLng) && (
                            <button
                                type="button"
                                onClick={handleUseInspectionReference}
                                className="w-full text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg py-2 px-3"
                            >
                                Usar localização geral do registro (rotulada como Referência)
                            </button>
                        )}

                        <div className="flex justify-end gap-2 pt-2">
                            <button
                                type="button"
                                onClick={() => setLocationEditTarget(null)}
                                className="px-3 py-1.5 text-xs font-semibold text-slate-600"
                            >
                                Cancelar
                            </button>
                            <button
                                type="button"
                                onClick={handleSaveManualLocation}
                                className="px-4 py-1.5 text-xs font-bold bg-blue-700 text-white rounded-lg hover:bg-blue-800"
                            >
                                Salvar localização manual
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
