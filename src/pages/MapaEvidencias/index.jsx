import React, { useEffect, useState, useMemo, useRef } from 'react';
import { MapContainer, TileLayer, Marker, useMap } from 'react-leaflet';
import L from 'leaflet';
import {
    Camera,
    MapPin,
    Search,
    Layers,
    ExternalLink,
    RefreshCw,
    X,
    AlertTriangle,
    ChevronLeft,
    ChevronRight,
    PanelRightOpen,
    PanelRightClose,
} from 'lucide-react';
import { supabase } from '../../services/supabase';
import { getAllVistoriasLocal, getAllInterdicoesLocal } from '../../services/db';
import { getOcorrenciasLocal } from '../../services/ocorrenciasDb';
import { useTenant } from '../../contexts/TenantContext';
import {
    isValidCoordinate,
    formatCoordinate,
    LOCATION_SOURCE,
    LOCATION_SOURCE_LABELS,
} from '../../services/evidencias/evidenceTypes';
import { formatCaptureDateTime } from '../../services/evidencias/exifExtractor';
import { normalizeEvidenceList } from '../../services/evidencias/evidenceService';
import { groupCoincidentPoints } from '../../components/Evidencias/EvidenceMap';

function createGroupMarkerIcon(count, isReference = false, highlightState = 'none') {
    // highlightState:
    //   'active_photo' -> pino da foto atualmente aberta (laranja vibrante)
    //   'clicked_origin' -> pino originalmente clicado quando navegando para outra foto (laranja claro)
    //   'related' -> demais pinos do mesmo registro (azul escuro)
    //   'none' -> padrão
    const bg =
        highlightState === 'active_photo'
            ? '#ea580c'
            : highlightState === 'clicked_origin'
                ? '#fb923c'
                : highlightState === 'related'
                    ? '#1e3a8a'
                    : isReference
                        ? '#64748b'
                        : '#2563eb';
    const isMulti = count > 1;
    const text = isReference ? (isMulti ? `R (${count})` : 'R') : isMulti ? `${count}` : '1';
    const size =
        highlightState === 'active_photo'
            ? 38
            : highlightState === 'clicked_origin'
                ? 34
                : highlightState === 'related'
                    ? 32
                    : isMulti
                        ? 30
                        : 26;
    const ring =
        highlightState === 'active_photo'
            ? '0 0 0 4px rgba(234,88,12,0.35),'
            : highlightState === 'clicked_origin'
                ? '0 0 0 3px rgba(251,146,60,0.4),'
                : highlightState === 'related'
                    ? '0 0 0 3px rgba(30,58,138,0.3),'
                    : '';
    return L.divIcon({
        className: 'custom-evidence-pin',
        html: `<div style="
            min-width:${size}px;height:${size}px;padding:0 6px;border-radius:9999px;
            background:${bg};color:#fff;border:2.5px solid #fff;
            box-shadow:${ring}0 3px 10px rgba(15,23,42,0.45);
            display:flex;align-items:center;justify-content:center;gap:3px;
            font-weight:800;font-size:11px;font-family:Inter,sans-serif;
            transition:all 0.2s ease;
        ">${text}</div>`,
        iconSize: [size, size],
        iconAnchor: [size / 2, size / 2],
    });
}

function getParentKey(ev) {
    if (!ev) return '';
    return `${ev.module}_${String(ev.parent_codigo || ev.parent_id || '').trim()}`;
}

function MapBoundsController({ groups, focusedPoint, shiftRightForLeftPanel, sidebarOpen }) {
    const map = useMap();

    useEffect(() => {
        if (focusedPoint && isValidCoordinate(focusedPoint.latitude, focusedPoint.longitude)) {
            const targetLatLng = L.latLng(Number(focusedPoint.latitude), Number(focusedPoint.longitude));
            const targetZoom = Math.max(map.getZoom(), 17);
            if (shiftRightForLeftPanel && typeof window !== 'undefined' && window.innerWidth >= 1024) {
                const mapWidth = map.getSize().x || 900;
                const offsetPx = Math.round(mapWidth * 0.25);
                const point = map.project(targetLatLng, targetZoom).subtract([offsetPx, 0]);
                const shiftedLatLng = map.unproject(point, targetZoom);
                map.setView(shiftedLatLng, targetZoom, { animate: true });
            } else {
                map.setView(targetLatLng, targetZoom, { animate: true });
            }
        }
    }, [focusedPoint, shiftRightForLeftPanel, map]);

    useEffect(() => {
        // Recalcula área do mapa quando a barra lateral retrai/expande
        const t = setTimeout(() => map.invalidateSize(), 220);
        return () => clearTimeout(t);
    }, [sidebarOpen, map]);

    useEffect(() => {
        if (!focusedPoint && groups.length > 0) {
            const coords = groups.map((g) => [g.lat, g.lng]);
            if (coords.length === 1) {
                map.setView(coords[0], 17);
            } else {
                const bounds = L.latLngBounds(coords);
                map.fitBounds(bounds, { padding: [40, 40], maxZoom: 17 });
            }
        }
    }, [groups.length, map]);

    return null;
}

const MODULE_LABELS = {
    all: 'Todos os Módulos',
    vistoria: 'Vistorias',
    ocorrencia: 'Ocorrências',
    interdicao: 'Interdições',
};

export default function MapaEvidencias() {
    const { tenant } = useTenant();
    const [evidences, setEvidences] = useState([]);
    const [loading, setLoading] = useState(true);
    const [moduleFilter, setModuleFilter] = useState('all');
    const [searchTerm, setSearchTerm] = useState('');
    const [onlyIndividualGps, setOnlyIndividualGps] = useState(false);
    const [baseLayer, setBaseLayer] = useState('satellite');
    const [selectedEvidence, setSelectedEvidence] = useState(null);
    const [selectedGroupKey, setSelectedGroupKey] = useState(null);
    const [activeParentKey, setActiveParentKey] = useState(null);
    const [previewPhoto, setPreviewPhoto] = useState(null);
    const [sidebarOpen, setSidebarOpen] = useState(false); // Retraída por padrão para dar foco ao mapa
    const listItemRefs = useRef({});

    const defaultCenter = [
        Number(tenant?.latitude_padrao) || -20.0246,
        Number(tenant?.longitude_padrao) || -40.7464,
    ];

    const loadAllEvidences = async () => {
        setLoading(true);
        try {
            const collected = [];
            const seenKeys = new Set();

            const pushEv = (ev, parentMeta = {}) => {
                if (!ev || ev.isPdf) return;
                if (!isValidCoordinate(ev.latitude, ev.longitude)) return;
                const parentRef = String(ev.parent_codigo || ev.parent_id || '').trim();
                const mediaRef =
                    ev.original_sha256 ||
                    ev.derivative_sha256 ||
                    (typeof (ev.url || ev.data) === 'string' ? (ev.url || ev.data).slice(-64) : ev.id);
                const keyByCode = `${ev.module}_${parentRef}_${ev.display_code}`;
                const keyByMedia = `${ev.module}_${parentRef}_${mediaRef}`;
                if (seenKeys.has(keyByCode) || seenKeys.has(keyByMedia)) return;
                seenKeys.add(keyByCode);
                seenKeys.add(keyByMedia);
                collected.push({
                    ...ev,
                    parent_title: parentMeta.title || ev.parent_codigo || ev.parent_id || '---',
                });
            };

            if (navigator.onLine) {
                const { data: v2Rows, error: v2Err } = await supabase
                    .from('evidencias_fotograficas')
                    .select('*')
                    .is('deleted_at', null)
                    .order('created_at', { ascending: false })
                    .limit(300);

                if (!v2Err && Array.isArray(v2Rows)) {
                    v2Rows.forEach((row) => pushEv(row, { title: row.parent_codigo || row.parent_id }));
                }
            }

            const localVistorias = await getAllVistoriasLocal().catch(() => []);
            let remoteVistorias = [];
            if (navigator.onLine) {
                const { data } = await supabase
                    .from('vistorias')
                    .select('id, vistoria_id, solicitante, endereco, latitude, longitude, fotos, created_at')
                    .order('created_at', { ascending: false })
                    .limit(120);
                remoteVistorias = data || [];
            }
            [...remoteVistorias, ...localVistorias].forEach((v) => {
                let fotos = v.fotos;
                if (typeof fotos === 'string') {
                    try { fotos = JSON.parse(fotos); } catch { fotos = []; }
                }
                const list = normalizeEvidenceList(Array.isArray(fotos) ? fotos : [], {
                    module: 'vistoria',
                    parentId: v.id || v.vistoria_id || '',
                    parentCodigo: v.vistoria_id || v.vistoriaId || '',
                    tenantId: tenant?.id || null,
                });
                list.forEach((ev) =>
                    pushEv(ev, { title: `Vistoria ${v.vistoria_id || v.vistoriaId || ''} • ${v.solicitante || v.endereco || ''}` })
                );
            });

            const localOcorrencias = await getOcorrenciasLocal().catch(() => []);
            let remoteOcorrencias = [];
            if (navigator.onLine) {
                const { data } = await supabase
                    .from('ocorrencias')
                    .select('id, ocorrencia_id_format, solicitante, endereco, lat, lng, fotos, created_at')
                    .order('created_at', { ascending: false })
                    .limit(120);
                remoteOcorrencias = data || [];
            }
            [...remoteOcorrencias, ...localOcorrencias].forEach((o) => {
                let fotos = o.fotos;
                if (typeof fotos === 'string') {
                    try { fotos = JSON.parse(fotos); } catch { fotos = []; }
                }
                const list = normalizeEvidenceList(Array.isArray(fotos) ? fotos : [], {
                    module: 'ocorrencia',
                    parentId: o.id || o.ocorrencia_id_format || '',
                    parentCodigo: o.ocorrencia_id_format || '',
                    tenantId: tenant?.id || null,
                });
                list.forEach((ev) =>
                    pushEv(ev, { title: `Ocorrência ${o.ocorrencia_id_format || ''} • ${o.solicitante || o.endereco || ''}` })
                );
            });

            const localInterdicoes = await getAllInterdicoesLocal().catch(() => []);
            let remoteInterdicoes = [];
            if (navigator.onLine) {
                const { data } = await supabase
                    .from('interdicoes')
                    .select('id, interdicao_id, responsavel_nome, endereco, latitude, longitude, fotos, created_at')
                    .order('created_at', { ascending: false })
                    .limit(100);
                remoteInterdicoes = data || [];
            }
            [...remoteInterdicoes, ...localInterdicoes].forEach((inter) => {
                let fotos = inter.fotos;
                if (typeof fotos === 'string') {
                    try { fotos = JSON.parse(fotos); } catch { fotos = []; }
                }
                const list = normalizeEvidenceList(Array.isArray(fotos) ? fotos : [], {
                    module: 'interdicao',
                    parentId: inter.id || inter.interdicao_id || '',
                    parentCodigo: inter.interdicao_id || '',
                    tenantId: tenant?.id || null,
                });
                list.forEach((ev) =>
                    pushEv(ev, { title: `Interdição ${inter.interdicao_id || ''} • ${inter.responsavel_nome || inter.endereco || ''}` })
                );
            });

            setEvidences(collected);
        } catch (err) {
            console.error('[MapaEvidencias] Erro ao carregar evidências:', err);
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        loadAllEvidences();
    }, []);

    const filteredEvidences = useMemo(() => {
        const q = searchTerm.trim().toLowerCase();
        return evidences.filter((ev) => {
            if (moduleFilter !== 'all' && ev.module !== moduleFilter) return false;
            if (onlyIndividualGps && ev.location_source === LOCATION_SOURCE.INSPECTION_REFERENCE) return false;
            if (q) {
                const haystack = `${ev.display_code || ''} ${ev.caption || ev.legenda || ''} ${ev.parent_title || ''}`.toLowerCase();
                if (!haystack.includes(q)) return false;
            }
            return true;
        });
    }, [evidences, moduleFilter, onlyIndividualGps, searchTerm]);

    const locationGroups = useMemo(() => groupCoincidentPoints(filteredEvidences), [filteredEvidences]);

    const selectedGroup = useMemo(
        () => locationGroups.find((g) => g.key === selectedGroupKey) || null,
        [locationGroups, selectedGroupKey]
    );

    // Lista inteligente: quando um registro pai está ativo, reúne TODAS as fotos daquele mesmo registro
    // (primeiro as do pino clicado, depois as demais do entorno do mesmo registro), ordenadas.
    const contextEvidences = useMemo(() => {
        if (activeParentKey) {
            const sameParent = filteredEvidences.filter((ev) => getParentKey(ev) === activeParentKey);
            if (sameParent.length > 0) {
                if (selectedGroup) {
                    const groupIds = new Set(selectedGroup.items.map((i) => `${i.display_code}_${i.id}`));
                    const inPin = sameParent.filter((e) => groupIds.has(`${e.display_code}_${e.id}`));
                    const nearby = sameParent.filter((e) => !groupIds.has(`${e.display_code}_${e.id}`));
                    return [...inPin, ...nearby];
                }
                return sameParent;
            }
        }
        if (selectedGroup) return selectedGroup.items;
        return filteredEvidences;
    }, [activeParentKey, selectedGroup, filteredEvidences]);

    const clearSelection = () => {
        setSelectedGroupKey(null);
        setActiveParentKey(null);
        setPreviewPhoto(null);
    };

    const openPhoto = (ev, groupKey = null) => {
        if (groupKey) setSelectedGroupKey(groupKey);
        setActiveParentKey(getParentKey(ev));
        setSelectedEvidence(ev);
        setPreviewPhoto(ev);
        const key = `${ev.module}_${ev.parent_id}_${ev.id}`;
        const el = listItemRefs.current[key];
        if (el && el.scrollIntoView) {
            el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
    };

    const currentPreviewIndex = useMemo(() => {
        if (!previewPhoto) return -1;
        return contextEvidences.findIndex(
            (e) => String(e.id) === String(previewPhoto.id) && e.display_code === previewPhoto.display_code
        );
    }, [previewPhoto, contextEvidences]);

    const handleStepPreview = (delta) => {
        if (currentPreviewIndex < 0 || contextEvidences.length === 0) return;
        const nextIdx = (currentPreviewIndex + delta + contextEvidences.length) % contextEvidences.length;
        const nextEv = contextEvidences[nextIdx];
        setSelectedEvidence(nextEv);
        setPreviewPhoto(nextEv);
    };

    return (
        <div className="flex flex-col h-full min-h-[calc(100dvh-110px)] bg-slate-50 dark:bg-slate-950">
            {/* Barra superior de filtros */}
            <div className="bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-4 py-3 flex flex-wrap items-center justify-between gap-3 shrink-0">
                <div className="flex items-center gap-2.5">
                    <div className="p-2 rounded-xl bg-blue-600 text-white">
                        <Camera size={18} />
                    </div>
                    <div>
                        <h1 className="text-sm sm:text-base font-black text-slate-900 dark:text-white tracking-tight">
                            Mapa de Evidências Fotográficas
                        </h1>
                        <p className="text-[11px] text-slate-500">
                            {filteredEvidences.length} foto(s) em {locationGroups.length} local(is) • Clique no pino para ver todas as fotos do registro no entorno
                        </p>
                    </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                    <div className="relative">
                        <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                        <input
                            type="text"
                            value={searchTerm}
                            onChange={(e) => {
                                setSearchTerm(e.target.value);
                                clearSelection();
                            }}
                            placeholder="Buscar código, legenda..."
                            className="pl-8 pr-3 py-1.5 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-slate-100 w-44 sm:w-56 focus:outline-none focus:border-blue-600"
                        />
                    </div>

                    <select
                        value={moduleFilter}
                        onChange={(e) => {
                            setModuleFilter(e.target.value);
                            clearSelection();
                        }}
                        className="text-xs font-semibold rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-slate-100 px-3 py-1.5"
                    >
                        {Object.entries(MODULE_LABELS).map(([k, label]) => (
                            <option key={k} value={k}>
                                {label}
                            </option>
                        ))}
                    </select>

                    <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-600 dark:text-slate-300 cursor-pointer px-2">
                        <input
                            type="checkbox"
                            checked={onlyIndividualGps}
                            onChange={(e) => setOnlyIndividualGps(e.target.checked)}
                            className="rounded accent-blue-600"
                        />
                        Só GPS individual
                    </label>

                    <button
                        type="button"
                        onClick={() => setBaseLayer((b) => (b === 'satellite' ? 'street' : 'satellite'))}
                        className="inline-flex items-center gap-1.5 text-xs font-bold px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100"
                    >
                        <Layers size={14} />
                        {baseLayer === 'satellite' ? 'Satélite' : 'Ruas'}
                    </button>

                    <button
                        type="button"
                        onClick={loadAllEvidences}
                        disabled={loading}
                        className="inline-flex items-center gap-1.5 text-xs font-bold px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white disabled:opacity-60"
                    >
                        <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
                        Atualizar
                    </button>
                </div>
            </div>

            {/* Área principal: Mapa em foco + Barra lateral direita retrátil (retraída por padrão) */}
            <div className="flex-1 flex flex-col lg:flex-row min-h-0 overflow-hidden relative">
                {/* Mapa interativo */}
                <div className="relative flex-1 min-h-[360px] lg:min-h-0">
                    <MapContainer center={defaultCenter} zoom={13} className="w-full h-full z-10">
                        {baseLayer === 'satellite' ? (
                            <TileLayer
                                url="https://mt1.google.com/vt/lyrs=y&x={x}&y={y}&z={z}"
                                attribution="&copy; Google"
                                maxZoom={20}
                            />
                        ) : (
                            <TileLayer
                                url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
                                attribution="&copy; OpenStreetMap"
                                maxZoom={19}
                            />
                        )}

                        <MapBoundsController
                            groups={locationGroups}
                            focusedPoint={selectedEvidence}
                            shiftRightForLeftPanel={Boolean(selectedGroup || previewPhoto)}
                            sidebarOpen={sidebarOpen}
                        />

                        {locationGroups.map((grp) => {
                            const hasActivePreview =
                                previewPhoto &&
                                grp.items.some(
                                    (i) => i.display_code === previewPhoto.display_code && String(i.id) === String(previewPhoto.id)
                                );
                            const isClickedOrigin = selectedGroupKey === grp.key;
                            const isRelated =
                                activeParentKey && grp.items.some((i) => getParentKey(i) === activeParentKey);

                            let highlightState = 'none';
                            if (hasActivePreview) highlightState = 'active_photo';
                            else if (isClickedOrigin) highlightState = 'clicked_origin';
                            else if (isRelated) highlightState = 'related';

                            return (
                                <Marker
                                    key={grp.key}
                                    position={[grp.lat, grp.lng]}
                                    icon={createGroupMarkerIcon(grp.items.length, grp.isReference, highlightState)}
                                    eventHandlers={{
                                        click: () => {
                                            setSelectedGroupKey(grp.key);
                                            if (grp.items[0]) {
                                                setActiveParentKey(getParentKey(grp.items[0]));
                                                setSelectedEvidence(grp.items[0]);
                                                setPreviewPhoto(grp.items[0]);
                                            }
                                        },
                                    }}
                                />
                            );
                        })}
                    </MapContainer>

                    {/* Painel esquerdo ao clicar no pino: Lista comprida (todas as fotos do mesmo registro no entorno) + Imagem ampliada colada */}
                    {(selectedGroup || previewPhoto) && (
                        <div className="fixed inset-0 lg:inset-auto lg:absolute lg:top-3 lg:bottom-3 lg:left-3 z-[450] bg-black/50 lg:bg-transparent flex items-center justify-center p-3 lg:p-0 pointer-events-none">
                            <div className="flex flex-col lg:flex-row gap-2.5 w-full max-w-4xl lg:w-auto h-[88dvh] lg:h-full pointer-events-auto">
                                {/* Lista comprida do mesmo registro (local + entorno) */}
                                {(selectedGroup || activeParentKey) && (
                                    <div className="w-full lg:w-[275px] max-h-[34dvh] lg:max-h-none lg:h-full bg-white/95 dark:bg-slate-900/95 backdrop-blur-xl rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-700 flex flex-col overflow-hidden shrink-0">
                                        <div className="px-3.5 py-2.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 bg-slate-50/90 dark:bg-slate-800/80">
                                            <div className="min-w-0">
                                                <div className="text-xs font-black text-slate-800 dark:text-white truncate">
                                                    {contextEvidences.length}{' '}
                                                    {contextEvidences.length === 1 ? 'foto do registro' : 'fotos do registro'}
                                                </div>
                                                <div className="text-[10px] text-slate-500 truncate">
                                                    {contextEvidences[0]?.parent_title || 'Entorno selecionado'}
                                                </div>
                                            </div>
                                            <button
                                                type="button"
                                                onClick={clearSelection}
                                                aria-label="Fechar lista"
                                                className="p-1.5 rounded-lg hover:bg-slate-200/70 dark:hover:bg-slate-700 text-slate-500"
                                            >
                                                <X size={16} />
                                            </button>
                                        </div>

                                        <div className="flex-1 overflow-y-auto p-2 space-y-1.5">
                                            {contextEvidences.map((ev, i) => {
                                                const imgSrc = ev.thumb || ev.data || ev.url;
                                                const isActive =
                                                    previewPhoto &&
                                                    String(previewPhoto.id) === String(ev.id) &&
                                                    previewPhoto.display_code === ev.display_code;
                                                const isSamePin =
                                                    selectedGroup &&
                                                    selectedGroup.items.some(
                                                        (gi) => gi.display_code === ev.display_code && String(gi.id) === String(ev.id)
                                                    );
                                                return (
                                                    <div
                                                        key={`${ev.id}_ctx_${i}`}
                                                        onClick={() => openPhoto(ev)}
                                                        className={`flex gap-2.5 p-1.5 rounded-xl border cursor-pointer transition-all ${
                                                            isActive
                                                                ? 'border-blue-600 bg-blue-50/90 dark:bg-blue-950/50 ring-1 ring-blue-300'
                                                                : 'border-slate-200/80 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                                                        }`}
                                                    >
                                                        {imgSrc && (
                                                            <img
                                                                src={imgSrc}
                                                                alt={ev.display_code}
                                                                className="w-12 h-12 object-cover rounded-lg border border-slate-200 shrink-0"
                                                            />
                                                        )}
                                                        <div className="min-w-0 flex-1">
                                                            <div className="flex items-center justify-between gap-1">
                                                                <span className="font-mono font-bold text-blue-700 dark:text-blue-400 text-[10.5px] truncate">
                                                                    {ev.display_code}
                                                                </span>
                                                                <span
                                                                    className={`text-[8.5px] font-bold uppercase px-1 rounded ${
                                                                        isSamePin
                                                                            ? 'bg-orange-100 text-orange-700'
                                                                            : 'bg-indigo-50 text-indigo-700'
                                                                    }`}
                                                                >
                                                                    {isSamePin ? 'Pino' : 'Entorno'}
                                                                </span>
                                                            </div>
                                                            <p className="text-[11px] font-semibold text-slate-800 dark:text-slate-100 line-clamp-2 leading-tight mt-0.5">
                                                                {ev.caption || ev.legenda || 'Sem descrição'}
                                                            </p>
                                                            <div className="text-[9.5px] text-slate-400 mt-0.5">
                                                                {formatCaptureDateTime(ev)}
                                                            </div>
                                                        </div>
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    </div>
                                )}

                                {/* Modal da imagem ampliada colado à lista */}
                                {previewPhoto && (
                                    <div className="flex-1 lg:w-[420px] lg:h-full bg-white/95 dark:bg-slate-900/95 backdrop-blur-xl rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-700 flex flex-col overflow-hidden">
                                        <div className="px-3.5 py-2.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 bg-slate-50/90 dark:bg-slate-800/80">
                                            <div className="min-w-0">
                                                <div className="flex items-center gap-2">
                                                    <span className="font-mono text-xs font-black text-blue-700 dark:text-blue-400">
                                                        {previewPhoto.display_code}
                                                    </span>
                                                    <span className="text-[9.5px] font-bold uppercase px-1.5 py-0.5 rounded bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200">
                                                        {previewPhoto.module}
                                                    </span>
                                                </div>
                                                <p className="text-[11px] text-slate-500 truncate mt-0.5">
                                                    {previewPhoto.parent_title}
                                                </p>
                                            </div>
                                            <div className="flex items-center gap-1 shrink-0">
                                                {contextEvidences.length > 1 && (
                                                    <>
                                                        <button
                                                            type="button"
                                                            onClick={() => handleStepPreview(-1)}
                                                            aria-label="Foto anterior"
                                                            className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                                                        >
                                                            <ChevronLeft size={15} />
                                                        </button>
                                                        <button
                                                            type="button"
                                                            onClick={() => handleStepPreview(1)}
                                                            aria-label="Próxima foto"
                                                            className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                                                        >
                                                            <ChevronRight size={15} />
                                                        </button>
                                                    </>
                                                )}
                                                <button
                                                    type="button"
                                                    onClick={() => setPreviewPhoto(null)}
                                                    aria-label="Fechar imagem"
                                                    className="p-1.5 rounded-lg hover:bg-slate-200/70 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300"
                                                >
                                                    <X size={17} />
                                                </button>
                                            </div>
                                        </div>

                                        <div className="flex-1 bg-slate-950 flex items-center justify-center p-2.5 overflow-hidden min-h-[200px]">
                                            <img
                                                src={previewPhoto.data || previewPhoto.url}
                                                alt={previewPhoto.display_code}
                                                className="max-w-full max-h-full object-contain rounded"
                                            />
                                        </div>

                                        <div className="p-3.5 border-t border-slate-200 dark:border-slate-800 space-y-1.5 text-xs bg-white dark:bg-slate-900">
                                            <div>
                                                <span className="text-[9.5px] font-bold uppercase text-slate-400 block">Descrição técnica</span>
                                                <p className="font-semibold text-slate-800 dark:text-slate-100 leading-snug text-[11.5px]">
                                                    {previewPhoto.caption || previewPhoto.legenda || 'Sem descrição registrada.'}
                                                </p>
                                            </div>
                                            <div className="grid grid-cols-2 gap-2 text-[10.5px] pt-1">
                                                <div>
                                                    <span className="text-[9px] font-bold uppercase text-slate-400 block">Captura</span>
                                                    <span className="text-slate-700 dark:text-slate-200">
                                                        {formatCaptureDateTime(previewPhoto)}
                                                    </span>
                                                </div>
                                                <div>
                                                    <span className="text-[9px] font-bold uppercase text-slate-400 block">Coordenadas (WGS 84)</span>
                                                    <span className="font-mono text-slate-700 dark:text-slate-200">
                                                        {formatCoordinate(previewPhoto.latitude)}, {formatCoordinate(previewPhoto.longitude)}
                                                    </span>
                                                </div>
                                            </div>
                                            <div className="flex items-center justify-between pt-1 border-t border-slate-100 dark:border-slate-800 text-[10.5px]">
                                                <span className="text-slate-500 truncate">
                                                    {LOCATION_SOURCE_LABELS[previewPhoto.location_source] || 'Desconhecido'}
                                                    {previewPhoto.horizontal_accuracy_m ? ` (± ${previewPhoto.horizontal_accuracy_m} m)` : ''}
                                                </span>
                                                <a
                                                    href={`https://www.openstreetmap.org/?mlat=${previewPhoto.latitude}&mlon=${previewPhoto.longitude}#map=18/${previewPhoto.latitude}/${previewPhoto.longitude}`}
                                                    target="_blank"
                                                    rel="noopener noreferrer"
                                                    className="font-bold text-blue-600 inline-flex items-center gap-1 hover:underline shrink-0"
                                                >
                                                    Abrir mapa <ExternalLink size={11} />
                                                </a>
                                            </div>
                                        </div>
                                    </div>
                                )}
                            </div>
                        </div>
                    )}

                    {!loading && filteredEvidences.length === 0 && (
                        <div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-[400] bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border border-slate-200 dark:border-slate-700 rounded-2xl px-4 py-2.5 shadow-lg flex items-center gap-2 text-xs text-slate-700 dark:text-slate-200">
                            <AlertTriangle size={15} className="text-amber-500 shrink-0" />
                            <span>Nenhuma fotografia com coordenadas GPS encontrada para os filtros atuais.</span>
                        </div>
                    )}
                </div>

                {/* Barra lateral direita completa: retraída (trilho vertical 'Registros') ou expandida */}
                {!sidebarOpen ? (
                    <button
                        type="button"
                        onClick={() => setSidebarOpen(true)}
                        title="Expandir painel de Registros"
                        className="w-full lg:w-[48px] py-2.5 lg:py-4 px-4 lg:px-0 border-t lg:border-t-0 lg:border-l border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/80 flex flex-row lg:flex-col items-center justify-between lg:justify-start gap-3 shrink-0 transition-colors cursor-pointer"
                    >
                        <div className="flex items-center gap-2 lg:flex-col">
                            <PanelRightOpen size={18} className="text-blue-600 shrink-0" />
                            <span className="text-[10px] font-black bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-400 px-1.5 py-0.5 rounded-full">
                                {contextEvidences.length}
                            </span>
                        </div>
                        <span
                            className="text-[11px] font-black uppercase tracking-[2px] text-slate-600 dark:text-slate-300 lg:[writing-mode:vertical-rl] lg:rotate-180 lg:mt-2 select-none"
                        >
                            Registros
                        </span>
                    </button>
                ) : (
                    <div className="w-full lg:w-[275px] max-h-[42vh] lg:max-h-none border-t lg:border-t-0 lg:border-l border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-y-auto p-2.5 space-y-1.5 shrink-0">
                        <div className="flex items-center justify-between gap-2 px-1 sticky top-0 bg-white/95 dark:bg-slate-900/95 py-1.5 z-10 border-b border-slate-100 dark:border-slate-800">
                            <span className="text-[10.5px] font-black uppercase tracking-wider text-slate-600 dark:text-slate-300 truncate">
                                Registros ({contextEvidences.length})
                            </span>
                            <div className="flex items-center gap-2 shrink-0">
                                {activeParentKey && (
                                    <button
                                        type="button"
                                        onClick={clearSelection}
                                        className="text-[10.5px] font-bold text-blue-600 hover:underline"
                                    >
                                        Ver todas
                                    </button>
                                )}
                                <button
                                    type="button"
                                    onClick={() => setSidebarOpen(false)}
                                    title="Retrair barra lateral"
                                    aria-label="Retrair barra lateral"
                                    className="p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500"
                                >
                                    <PanelRightClose size={15} />
                                </button>
                            </div>
                        </div>

                        {contextEvidences.map((ev, idx) => {
                            const imgSrc = ev.thumb || ev.data || ev.url;
                            const itemKey = `${ev.module}_${ev.parent_id}_${ev.id}`;
                            const isSelected =
                                previewPhoto &&
                                String(previewPhoto.id) === String(ev.id) &&
                                previewPhoto.display_code === ev.display_code;
                            return (
                                <div
                                    key={`${itemKey}_${idx}`}
                                    ref={(el) => { listItemRefs.current[itemKey] = el; }}
                                    onClick={() => openPhoto(ev)}
                                    className={`flex gap-2 p-1.5 rounded-xl border cursor-pointer transition-all ${
                                        isSelected
                                            ? 'border-blue-600 bg-blue-50/80 dark:bg-blue-950/40 ring-1 ring-blue-300'
                                            : 'border-slate-200/80 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                                    }`}
                                >
                                    <div className="relative w-11 h-11 rounded-lg overflow-hidden bg-slate-100 shrink-0 border border-slate-200">
                                        {imgSrc && (
                                            <img src={imgSrc} alt={ev.display_code} className="w-full h-full object-cover" />
                                        )}
                                    </div>

                                    <div className="min-w-0 flex-1">
                                        <div className="flex items-center justify-between gap-1">
                                            <span className="font-mono text-[10px] font-bold text-blue-800 dark:text-blue-400 truncate">
                                                {ev.display_code}
                                            </span>
                                            <span className="text-[8px] font-bold uppercase px-1 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 shrink-0">
                                                {ev.module}
                                            </span>
                                        </div>
                                        <p className="text-[11px] font-semibold text-slate-800 dark:text-slate-100 line-clamp-1 leading-tight">
                                            {ev.caption || ev.legenda || ev.parent_title}
                                        </p>
                                        <div className="flex items-center gap-1 text-[9px] text-slate-500 font-mono truncate mt-0.5">
                                            <MapPin size={9} className="shrink-0" />
                                            <span className="truncate">
                                                {formatCoordinate(ev.latitude)}, {formatCoordinate(ev.longitude)}
                                            </span>
                                        </div>
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                )}
            </div>
        </div>
    );
}
