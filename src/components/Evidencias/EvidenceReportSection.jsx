import React, { useMemo } from 'react';
import {
    formatCoordinate,
    isValidCoordinate,
    LOCATION_SOURCE,
    LOCATION_SOURCE_LABELS,
} from '../../services/evidencias/evidenceTypes';
import { formatCaptureDateTime } from '../../services/evidencias/exifExtractor';
import { normalizeEvidenceList } from '../../services/evidencias/evidenceService';
import { renderStaticEvidenceMapDataUrl } from './EvidenceMap';

/**
 * Seção visual padronizada "Relatório de Evidências Fotográficas Georreferenciadas" (Seção 6 e 7).
 * Utilizada no preview/impressão de Vistorias, Ocorrências, Interdições, NOPRER e REDAP.
 */
export default function EvidenceReportSection({
    sectionNumber = '8',
    module = 'vistoria',
    parentId = '',
    parentCodigo = '',
    tenantId = null,
    fotos = [],
    referenceLat = null,
    referenceLng = null,
    agentName = null,
    allowExternalMapLink = true,
    showMap = true,
}) {
    const evidences = useMemo(
        () =>
            normalizeEvidenceList(fotos, { module, parentId, parentCodigo, tenantId }).filter(
                (e) =>
                    e.included_in_report !== false &&
                    e.status !== 'removida_rascunho' &&
                    e.status !== 'arquivada' &&
                    !e.isPdf
            ),
        [fotos, module, parentId, parentCodigo, tenantId]
    );

    const staticMapUrl = useMemo(() => {
        if (!showMap || evidences.length === 0) return null;
        return renderStaticEvidenceMapDataUrl({ evidences, referenceLat, referenceLng });
    }, [showMap, evidences, referenceLat, referenceLng]);

    if (evidences.length === 0) {
        return null;
    }

    const formatUploadTime = (iso) => {
        if (!iso) return 'Não registrado';
        try {
            return new Date(iso).toLocaleString('pt-BR', {
                day: '2-digit',
                month: '2-digit',
                year: 'numeric',
                hour: '2-digit',
                minute: '2-digit',
                second: '2-digit',
            });
        } catch {
            return String(iso);
        }
    };

    return (
        <section className="mb-6">
            <div className="section-header">
                <span className="section-header-title">
                    {sectionNumber}. Relatório de Evidências Fotográficas Georreferenciadas
                </span>
                <div className="section-header-line"></div>
            </div>

            <p className="text-[10px] text-slate-500 mb-3 uppercase tracking-wide font-semibold">
                Total de evidências: {evidences.length} registro(s) • Referencial geodésico: WGS 84 (EPSG:4326)
            </p>

            {/* Mapa estático de distribuição fotográfica */}
            {staticMapUrl && (
                <div className="mb-4 border border-slate-300 rounded-lg p-2.5 bg-white avoid-break">
                    <div className="text-[10px] font-bold text-slate-700 uppercase tracking-wide mb-1.5">
                        Mapa de Distribuição Espacial das Evidências
                    </div>
                    <img
                        src={staticMapUrl}
                        alt="Mapa de distribuição fotográfica"
                        className="w-full max-h-[210px] object-contain rounded border border-slate-200"
                    />
                    <div className="mt-1.5 flex flex-wrap gap-4 text-[9px] text-slate-600">
                        <span>● Azul (01, 02…): Posição individual da captura</span>
                        <span>● Cinza (R): Localização geral de referência</span>
                        <span>▲ Norte geográfico • Fonte: SIGERD Geo / WGS 84</span>
                    </div>
                </div>
            )}

            {/* Fichas fotográficas no padrão do wireframe (Seção 6) */}
            <div className="space-y-4">
                {evidences.map((ev, idx) => {
                    const numStr = String(idx + 1).padStart(2, '0');
                    const hasCoords = isValidCoordinate(ev.latitude, ev.longitude);
                    const isRef = ev.location_source === LOCATION_SOURCE.INSPECTION_REFERENCE;
                    const origemPrecisao = hasCoords
                        ? `${LOCATION_SOURCE_LABELS[ev.location_source] || 'Informada'}${
                              ev.horizontal_accuracy_m ? `; ± ${ev.horizontal_accuracy_m} m (GPS)` : ''
                          }`
                        : LOCATION_SOURCE_LABELS[ev.location_source] || 'Não disponível';

                    const referencialPosicao = hasCoords
                        ? `${ev.crs || 'WGS 84 (EPSG:4326)'}; ${isRef ? 'referência geral do registro' : 'posição da captura'}`
                        : 'Não aplicável (sem coordenadas)';

                    const agenteEnvio = `${ev.captured_by_name || ev.created_by_name || agentName || 'Agente não identificado'}; ${formatUploadTime(
                        ev.uploaded_at || ev.created_at
                    )}`;

                    return (
                        <div
                            key={ev.id || idx}
                            className="border border-slate-300 rounded-lg bg-white overflow-hidden avoid-break"
                        >
                            {/* Cabeçalho da ficha */}
                            <div className="px-3 py-1.5 bg-slate-100 border-b border-slate-300 flex items-center justify-between">
                                <span className="text-[11px] font-black text-[#0B1F3A] uppercase tracking-wide">
                                    REGISTRO FOTOGRÁFICO {numStr}
                                </span>
                                <span className="font-mono text-[11px] font-bold text-slate-700">
                                    {ev.display_code || `RF-${numStr}`}
                                </span>
                            </div>

                            {/* Imagem integral sem tarjas artificiais, proporção preservada */}
                            <div className="p-2.5 bg-white flex items-center justify-center border-b border-slate-200 min-h-[190px] max-h-[300px]">
                                <img
                                    src={ev.data || ev.url}
                                    alt={`Registro Fotográfico ${numStr}`}
                                    className="max-w-full max-h-[280px] object-contain"
                                />
                            </div>

                            {/* Descrição técnica logo abaixo da foto */}
                            <div className="px-3 py-2 border-b border-slate-200 bg-slate-50/60">
                                <div className="text-[9px] font-bold uppercase text-slate-500 tracking-wide">
                                    Descrição técnica
                                </div>
                                <p className="text-[11px] font-semibold text-slate-900 leading-snug mt-0.5">
                                    {ev.caption || ev.legenda || 'Sem descrição técnica registrada.'}
                                </p>
                            </div>

                            {/* Metadados em duas colunas */}
                            <div className="px-3 py-2 grid grid-cols-2 gap-x-4 gap-y-1.5 text-[9.5px] bg-white">
                                <div>
                                    <span className="font-bold text-slate-500 block uppercase text-[8.5px]">
                                        Data e hora da captura
                                    </span>
                                    <span className="text-slate-900 font-medium">
                                        {formatCaptureDateTime(ev)}
                                        {ev.clock_divergent ? ' (relógio divergente)' : ''}
                                    </span>
                                </div>

                                <div>
                                    <span className="font-bold text-slate-500 block uppercase text-[8.5px]">
                                        Latitude / longitude
                                    </span>
                                    <span className="text-slate-900 font-mono font-medium">
                                        {hasCoords
                                            ? `${formatCoordinate(ev.latitude)}° / ${formatCoordinate(ev.longitude)}°`
                                            : 'Não disponível'}
                                    </span>
                                </div>

                                <div>
                                    <span className="font-bold text-slate-500 block uppercase text-[8.5px]">
                                        Origem / precisão horizontal
                                    </span>
                                    <span className="text-slate-900">{origemPrecisao}</span>
                                </div>

                                <div>
                                    <span className="font-bold text-slate-500 block uppercase text-[8.5px]">
                                        Referencial / posição
                                    </span>
                                    <span className="text-slate-900">{referencialPosicao}</span>
                                </div>

                                <div>
                                    <span className="font-bold text-slate-500 block uppercase text-[8.5px]">
                                        Agente / envio ao sistema
                                    </span>
                                    <span className="text-slate-900">{agenteEnvio}</span>
                                </div>

                                <div>
                                    <span className="font-bold text-slate-500 block uppercase text-[8.5px]">
                                        Localização
                                    </span>
                                    {hasCoords && allowExternalMapLink ? (
                                        <a
                                            href={`https://www.openstreetmap.org/?mlat=${ev.latitude}&mlon=${ev.longitude}#map=18/${ev.latitude}/${ev.longitude}`}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="text-blue-700 font-semibold underline"
                                        >
                                            Abrir mapa ({formatCoordinate(ev.latitude)}, {formatCoordinate(ev.longitude)})
                                        </a>
                                    ) : (
                                        <span className="text-slate-500">
                                            {hasCoords ? 'Link restrito neste documento' : 'Não disponível'}
                                        </span>
                                    )}
                                </div>
                            </div>
                        </div>
                    );
                })}
            </div>
        </section>
    );
}
