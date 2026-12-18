import React, { useMemo, useEffect, useState } from 'react';
import { MapPin, Navigation, AlertTriangle, ExternalLink, WifiOff } from 'lucide-react';
import {
    isValidCoordinate,
    formatCoordinate,
    LOCATION_SOURCE,
    LOCATION_SOURCE_LABELS,
    isValidAzimuth,
} from '../../services/evidencias/evidenceTypes';

/**
 * Agrupa evidências com coordenadas coincidentes ou muito próximas (~1m)
 * sem deslocar suas coordenadas reais (CA-03, CA-12).
 */
export function groupCoincidentPoints(evidences = []) {
    const groups = [];
    const byKey = new Map();

    evidences.forEach((ev, idx) => {
        if (!isValidCoordinate(ev.latitude, ev.longitude)) return;
        const lat = Number(ev.latitude);
        const lng = Number(ev.longitude);
        const key = `${lat.toFixed(5)}_${lng.toFixed(5)}_${ev.location_source === LOCATION_SOURCE.INSPECTION_REFERENCE ? 'R' : 'P'}`;

        if (!byKey.has(key)) {
            const grp = {
                key,
                lat,
                lng,
                isReference: ev.location_source === LOCATION_SOURCE.INSPECTION_REFERENCE,
                items: [],
            };
            byKey.set(key, grp);
            groups.push(grp);
        }
        byKey.get(key).items.push({ ...ev, displayIndex: idx + 1 });
    });

    return groups;
}

/**
 * Gera snapshot cartográfico estático em Canvas (DataURL) para emissão do PDF A4 (Seção 8).
 * Funciona 100% offline/sem CORS taint, com norte, escala, legenda, marcadores numerados,
 * marcador R de referência geral e agrupamento de pontos coincidentes.
 */
export function renderStaticEvidenceMapDataUrl({
    evidences = [],
    referenceLat = null,
    referenceLng = null,
    width = 960,
    height = 420,
}) {
    if (typeof document === 'undefined') return null;

    const validPoints = evidences
        .map((ev, idx) => ({ ...ev, displayIndex: idx + 1 }))
        .filter((ev) => isValidCoordinate(ev.latitude, ev.longitude) && ev.location_source !== LOCATION_SOURCE.INSPECTION_REFERENCE);

    const hasRef = isValidCoordinate(referenceLat, referenceLng);
    if (validPoints.length === 0 && !hasRef) return null;

    const allCoords = [
        ...validPoints.map((p) => ({ lat: Number(p.latitude), lng: Number(p.longitude) })),
        ...(hasRef ? [{ lat: Number(referenceLat), lng: Number(referenceLng) }] : []),
    ];

    let minLat = Math.min(...allCoords.map((c) => c.lat));
    let maxLat = Math.max(...allCoords.map((c) => c.lat));
    let minLng = Math.min(...allCoords.map((c) => c.lng));
    let maxLng = Math.max(...allCoords.map((c) => c.lng));

    // Garante span mínimo (~150m) quando todos os pontos são coincidentes
    const minSpan = 0.0014;
    if (maxLat - minLat < minSpan) {
        const mid = (minLat + maxLat) / 2;
        minLat = mid - minSpan / 2;
        maxLat = mid + minSpan / 2;
    }
    if (maxLng - minLng < minSpan) {
        const mid = (minLng + maxLng) / 2;
        minLng = mid - minSpan / 2;
        maxLng = mid + minSpan / 2;
    }

    const padLat = (maxLat - minLat) * 0.22;
    const padLng = (maxLng - minLng) * 0.22;
    minLat -= padLat;
    maxLat += padLat;
    minLng -= padLng;
    maxLng += padLng;

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');

    // Fundo cartográfico limpo de alto contraste (ideal para impressão P&B e colorida)
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(0, 0, width, height);

    // Grade de coordenadas sutil
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 1;
    const gridSteps = 6;
    for (let i = 1; i < gridSteps; i++) {
        const gx = (width / gridSteps) * i;
        const gy = (height / gridSteps) * i;
        ctx.beginPath();
        ctx.moveTo(gx, 0);
        ctx.lineTo(gx, height);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(0, gy);
        ctx.lineTo(width, gy);
        ctx.stroke();
    }

    const mapPadding = 48;
    const plotW = width - mapPadding * 2;
    const plotH = height - mapPadding * 2;

    const project = (lat, lng) => {
        const x = mapPadding + ((lng - minLng) / (maxLng - minLng)) * plotW;
        const y = mapPadding + ((maxLat - lat) / (maxLat - minLat)) * plotH;
        return { x, y };
    };

    // Marcador R (Referência geral)
    if (hasRef) {
        const { x, y } = project(Number(referenceLat), Number(referenceLng));
        ctx.fillStyle = '#64748b';
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(x, y, 14, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 12px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('R', x, y);
    }

    // Pontos individuais agrupados por coincidência
    const groups = groupCoincidentPoints(validPoints);
    groups.forEach((grp) => {
        const { x, y } = project(grp.lat, grp.lng);

        // Seta de azimute apenas quando conhecido e com norte de referência
        grp.items.forEach((item) => {
            if (isValidAzimuth(item.azimuth_deg) && item.azimuth_ref) {
                const rad = ((item.azimuth_deg - 90) * Math.PI) / 180;
                const arrowLen = 28;
                const ax = x + Math.cos(rad) * arrowLen;
                const ay = y + Math.sin(rad) * arrowLen;
                ctx.strokeStyle = '#0f172a';
                ctx.lineWidth = 2;
                ctx.beginPath();
                ctx.moveTo(x, y);
                ctx.lineTo(ax, ay);
                ctx.stroke();
            }
        });

        // Círculo azul numerado
        ctx.fillStyle = '#1d4ed8';
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(x, y, 15, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 11px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';

        if (grp.items.length > 1) {
            const label = `${grp.items.length}f`;
            ctx.fillText(label, x, y);
            ctx.fillStyle = '#0f172a';
            ctx.font = 'bold 10px sans-serif';
            ctx.fillText(
                `${String(grp.items.length).padStart(2, '0')} fotos (${grp.items.map((i) => String(i.displayIndex).padStart(2, '0')).join(',')})`,
                x,
                y + 24
            );
        } else {
            ctx.fillText(String(grp.items[0].displayIndex).padStart(2, '0'), x, y);
        }
    });

    // Rosa dos ventos (Norte)
    const nx = width - 40;
    const ny = 40;
    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.moveTo(nx, ny - 16);
    ctx.lineTo(nx - 7, ny + 6);
    ctx.lineTo(nx, ny + 1);
    ctx.lineTo(nx + 7, ny + 6);
    ctx.closePath();
    ctx.fill();
    ctx.font = 'bold 11px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('N', nx, ny - 22);

    // Barra de escala aproximada (1° lat ≈ 111.32 km)
    const spanMeters = (maxLat - minLat) * 111320;
    const barMeters = spanMeters > 1000 ? 500 : spanMeters > 300 ? 100 : 50;
    const barPx = Math.max(40, Math.min(180, (barMeters / spanMeters) * plotH));
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(24, height - 28, barPx, 4);
    ctx.font = 'bold 10px sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(`${barMeters} m`, 24, height - 36);

    // Borda externa e atribuição
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 2;
    ctx.strokeRect(1, 1, width - 2, height - 2);
    ctx.fillStyle = '#475569';
    ctx.font = '10px sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText('SIGERD Geo • WGS 84 (EPSG:4326)', width - 16, height - 14);

    return canvas.toDataURL('image/png');
}

/**
 * Componente interativo do Mapa de Distribuição Fotográfica (Seção 8).
 */
export default function EvidenceMap({
    evidences = [],
    referenceLat = null,
    referenceLng = null,
    focusedEvidenceId = null,
    onSelectEvidence = null,
    allowExternalLink = true,
}) {
    const [isOnline, setIsOnline] = useState(typeof navigator !== 'undefined' ? navigator.onLine : true);

    useEffect(() => {
        const on = () => setIsOnline(true);
        const off = () => setIsOnline(false);
        window.addEventListener('online', on);
        window.addEventListener('offline', off);
        return () => {
            window.removeEventListener('online', on);
            window.removeEventListener('offline', off);
        };
    }, []);

    const validEvidences = useMemo(
        () =>
            evidences
                .map((ev, idx) => ({ ...ev, displayIndex: idx + 1 }))
                .filter((ev) => isValidCoordinate(ev.latitude, ev.longitude)),
        [evidences]
    );

    const groups = useMemo(() => groupCoincidentPoints(validEvidences), [validEvidences]);
    const hasIndividualGps = validEvidences.some((ev) => ev.location_source !== LOCATION_SOURCE.INSPECTION_REFERENCE);
    const hasReference = isValidCoordinate(referenceLat, referenceLng);

    const staticPreviewUrl = useMemo(
        () => renderStaticEvidenceMapDataUrl({ evidences, referenceLat, referenceLng }),
        [evidences, referenceLat, referenceLng]
    );

    if (validEvidences.length === 0 && !hasReference) {
        return (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs text-slate-600 flex items-center gap-2">
                <AlertTriangle size={16} className="text-amber-500 shrink-0" />
                <span>Nenhuma coordenada geográfica disponível para exibir no mapa de evidências.</span>
            </div>
        );
    }

    return (
        <div className="rounded-xl border border-slate-200 bg-white overflow-hidden shadow-sm">
            <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                    <MapPin size={15} className="text-blue-700" />
                    <span className="text-xs font-bold text-slate-800 uppercase tracking-wide">
                        Mapa de Distribuição Fotográfica
                    </span>
                </div>
                {!isOnline && (
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-700 bg-amber-50 px-2 py-0.5 rounded border border-amber-200">
                        <WifiOff size={12} /> Mapa base offline — exibindo diagrama local
                    </span>
                )}
            </div>

            {!hasIndividualGps && hasReference && (
                <div className="px-4 py-2 bg-amber-50 border-b border-amber-200 text-[11px] text-amber-800 flex items-center gap-2">
                    <AlertTriangle size={14} className="shrink-0" />
                    <span>Sem GPS individual nas fotos. Exibindo apenas a localização geral de referência do registro (R).</span>
                </div>
            )}

            {staticPreviewUrl ? (
                <div className="p-3 bg-white">
                    <img
                        src={staticPreviewUrl}
                        alt="Diagrama de distribuição espacial das evidências"
                        className="w-full max-h-[280px] object-contain rounded border border-slate-200"
                    />
                </div>
            ) : (
                <div className="p-4 text-xs text-slate-500 text-center">Mapa indisponível</div>
            )}

            {/* Tabela de pontos e agrupamentos coincidentes (sem deslocamento artificial) */}
            <div className="border-t border-slate-200 divide-y divide-slate-100 max-h-56 overflow-y-auto">
                {groups.map((grp) => {
                    const isFocused = grp.items.some((i) => String(i.id) === String(focusedEvidenceId));
                    return (
                        <div
                            key={grp.key}
                            onClick={() => onSelectEvidence && grp.items[0] && onSelectEvidence(grp.items[0].id)}
                            className={`px-4 py-2 text-xs flex flex-wrap items-center justify-between gap-2 cursor-pointer transition-colors ${
                                isFocused ? 'bg-blue-50' : 'hover:bg-slate-50'
                            }`}
                        >
                            <div className="flex items-center gap-2">
                                <span
                                    className={`inline-flex items-center justify-center min-w-[26px] h-6 px-1.5 rounded-full text-[11px] font-bold text-white ${
                                        grp.isReference ? 'bg-slate-500' : 'bg-blue-700'
                                    }`}
                                >
                                    {grp.isReference
                                        ? 'R'
                                        : grp.items.length > 1
                                            ? `${String(grp.items.length).padStart(2, '0')} fotos`
                                            : String(grp.items[0].displayIndex).padStart(2, '0')}
                                </span>
                                <div>
                                    <div className="font-semibold text-slate-800">
                                        {grp.items.map((i) => i.display_code || `Foto ${i.displayIndex}`).join(', ')}
                                    </div>
                                    <div className="text-[11px] text-slate-500 font-mono">
                                        {formatCoordinate(grp.lat)}°, {formatCoordinate(grp.lng)}° •{' '}
                                        {LOCATION_SOURCE_LABELS[grp.items[0]?.location_source] || 'Desconhecido'}
                                        {grp.items[0]?.horizontal_accuracy_m ? ` (± ${grp.items[0].horizontal_accuracy_m} m)` : ''}
                                        {isValidAzimuth(grp.items[0]?.azimuth_deg) && grp.items[0]?.azimuth_ref
                                            ? ` • Azimute ${grp.items[0].azimuth_deg}°`
                                            : ''}
                                    </div>
                                </div>
                            </div>

                            {allowExternalLink && (
                                <a
                                    href={`https://www.openstreetmap.org/?mlat=${grp.lat}&mlon=${grp.lng}#map=18/${grp.lat}/${grp.lng}`}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    onClick={(e) => e.stopPropagation()}
                                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-700 hover:underline"
                                >
                                    Abrir mapa <ExternalLink size={11} />
                                </a>
                            )}
                        </div>
                    );
                })}
            </div>

            {/* Legenda do mapa */}
            <div className="px-4 py-2 bg-slate-50 border-t border-slate-200 flex flex-wrap gap-4 text-[10px] text-slate-600">
                <span className="inline-flex items-center gap-1.5">
                    <span className="w-3.5 h-3.5 rounded-full bg-blue-700 inline-block" /> Posição individual (01, 02…)
                </span>
                <span className="inline-flex items-center gap-1.5">
                    <span className="w-3.5 h-3.5 rounded-full bg-slate-500 inline-block" /> Referência geral (R)
                </span>
                <span className="inline-flex items-center gap-1.5">
                    <Navigation size={11} /> Azimute apenas quando verificado
                </span>
            </div>
        </div>
    );
}
