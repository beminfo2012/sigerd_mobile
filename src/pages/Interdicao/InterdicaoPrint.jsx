import React, { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { supabase } from '../../services/supabase';
import { MapContainer, TileLayer, Marker, useMap } from 'react-leaflet';
import L from 'leaflet';
import { LOGO_DEFESA_CIVIL, LOGO_SIGERD } from '../../utils/reportLogos';
import { getAllInterdicoesLocal, initDB } from '../../services/db';
import PrintLayout from '../../components/PrintLayout';
import { useTenant } from '../../contexts/TenantContext';
import EvidenceReportSection from '../../components/Evidencias/EvidenceReportSection';
import { isEvidenceV2Enabled } from '../../services/evidencias/evidenceTypes';

// Utility component to recalibrate map size and center
const MapController = ({ lat, lng }) => {
    const map = useMap();
    useEffect(() => {
        const handleResize = () => {
            map.invalidateSize();
            if (lat && lng) map.setView([lat, lng], 17);
        };
        handleResize();
        const timers = [100, 300, 500, 1000, 2000].map(t => setTimeout(handleResize, t));

        const onPrintTrigger = () => {
            handleResize();
            [50, 150, 300, 500].forEach(t => setTimeout(handleResize, t));
        };

        window.addEventListener('trigger-map-print-resize', onPrintTrigger);
        window.addEventListener('beforeprint', handleResize);

        return () => {
            timers.forEach(clearTimeout);
            window.removeEventListener('trigger-map-print-resize', onPrintTrigger);
            window.removeEventListener('beforeprint', handleResize);
        };
    }, [map, lat, lng]);
    return null;
};

// Fix Leaflet icon
delete L.Icon.Default.prototype._getIconUrl;
L.Icon.Default.mergeOptions({
    iconRetinaUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.3.1/images/marker-icon-2x.png',
    iconUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.3.1/images/marker-icon.png',
    shadowUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.3.1/images/marker-shadow.png',
});

const createCustomPin = (color) => {
    return L.divIcon({
        className: 'custom-pin-marker',
        html: `
            <div style="position: relative; width: 30px; height: 30px; display: flex; justify-content: center; align-items: center;">
                <svg viewBox="0 0 24 24" width="30" height="30" xmlns="http://www.w3.org/2000/svg" style="filter: drop-shadow(0px 2px 3px rgba(0,0,0,0.3));">
                    <path d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7z" fill="${color}" stroke="#ffffff" stroke-width="1.5"/>
                    <circle cx="12" cy="9" r="3.5" fill="#ffffff"/>
                </svg>
            </div>
        `,
        iconSize: [30, 30],
        iconAnchor: [15, 30],
        popupAnchor: [0, -30]
    });
};

const InterdicaoPrint = ({ initialData = null, isDrawerMode = false, externalZoom = null }) => {
    const params = useParams();
    const id = isDrawerMode ? null : (params?.id || null);
    const [data, setData] = useState(initialData || null);
    const [loading, setLoading] = useState(!initialData);
    const [desinterdicoes, setDesinterdicoes] = useState([]);
    const [incluirDesinterdicao, setIncluirDesinterdicao] = useState(true);

    useEffect(() => {
        if (initialData) {
            setData(initialData);
            setLoading(false);
            return;
        }
        const fetchData = async () => {
            if (!id) return;
            try {
                const decodedId = String(decodeURIComponent(id)).trim();
                const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(decodedId);

                // Se temos UUID e estamos online, busca direto da nuvem primeiro (evita cache local sem supabase_id)
                if (isUuid && typeof navigator !== 'undefined' && navigator.onLine) {
                    const { data: cloudFirst } = await supabase
                        .from('interdicoes')
                        .select('*')
                        .eq('id', decodedId)
                        .maybeSingle();
                    if (cloudFirst) {
                        setData(cloudFirst);
                        const docId = (cloudFirst.interdicaoId || cloudFirst.interdicao_id || decodedId).replace('/', '-');
                        document.title = `Interdição - ${docId} - ${cloudFirst.responsavel_nome || cloudFirst.responsavelNome || 'Proprietário'}`;
                        setLoading(false);
                        return;
                    }
                }

                // 1. Try to fetch from Local DB (support offline usage)
                const localInterdicoes = await getAllInterdicoesLocal().catch(() => []);
                const localMatch = localInterdicoes.find(v =>
                    String(v.id) === decodedId ||
                    String(v.interdicaoId) === decodedId ||
                    String(v.interdicao_id) === decodedId ||
                    String(v.supabase_id) === decodedId
                );

                if (localMatch) {
                    setData(localMatch);
                    const docId = (localMatch.interdicaoId || localMatch.interdicao_id || id).replace('/', '-');
                    const docTitle = `Interdição - ${docId} - ${localMatch.responsavel_nome || localMatch.responsavelNome || 'Proprietário'}`;
                    document.title = docTitle;
                    setLoading(false);
                    return;
                }

                // 2. Fetch from Supabase if not local
                const isNumeric = /^\d+$/.test(decodedId);

                let query = supabase.from('interdicoes').select('*');
                if (isUuid) {
                    query = query.eq('id', decodedId);
                } else if (isNumeric) {
                    query = query.or(`id.eq.${decodedId},interdicao_id.eq.${decodedId}`);
                } else {
                    query = query.or(`interdicao_id.eq.${decodedId},id.eq.${decodedId}`);
                }

                const { data: reportData, error } = await query.maybeSingle();

                if (reportData) {
                    setData(reportData);
                    const docId = (reportData.interdicaoId || reportData.interdicao_id || id).replace('/', '-');
                    const docTitle = `Interdição - ${docId} - ${reportData.responsavel_nome || reportData.responsavelNome || 'Proprietário'}`;
                    document.title = docTitle;
                } else {
                    console.warn("Interdição não encontrada:", error);
                }
            } catch (error) {
                console.error('Erro ao buscar relatório:', error);
            } finally {
                setLoading(false);
            }
        };
        fetchData();
    }, [id, initialData]);

    useEffect(() => {
        if (!data) return;
        const iid = data.interdicaoId || data.interdicao_id;
        const rawId = data.id;
        const supaId = data.supabase_id;
        const routeId = id ? String(decodeURIComponent(id)).trim() : null;
        const candidates = [iid, rawId, supaId, routeId].filter(Boolean).map(String);

        const loadDesinterdicoes = async () => {
            try {
                const list = [];
                if (Array.isArray(data.desinterdicoes) && data.desinterdicoes.length > 0) {
                    list.push(...data.desinterdicoes);
                }
                const db = await initDB().catch(() => null);
                if (db) {
                    const localAll = await db.getAll('desinterdicoes').catch(() => []);
                    localAll.forEach((d) => {
                        const ref = String(d.interdicao_id || d.interdicaoId || '');
                        if (ref && candidates.includes(ref)) {
                            list.push(d);
                        }
                    });
                }
                if (typeof navigator !== 'undefined' && navigator.onLine) {
                    const searchIds = new Set(candidates);
                    if (iid && !supaId) {
                        const { data: cloudParents } = await supabase
                            .from('interdicoes')
                            .select('id')
                            .eq('interdicao_id', String(iid))
                            .limit(10);
                        if (Array.isArray(cloudParents)) {
                            cloudParents.forEach((p) => { if (p?.id) searchIds.add(String(p.id)); });
                        }
                    }
                    const { data: cloudDesint } = await supabase
                        .from('desinterdicoes')
                        .select('*');
                    if (Array.isArray(cloudDesint)) {
                        cloudDesint.forEach((d) => {
                            const ref1 = d.interdicao_id ? String(d.interdicao_id) : '';
                            const ref2 = d.interdicaoId ? String(d.interdicaoId) : '';
                            if ((ref1 && searchIds.has(ref1)) || (ref2 && searchIds.has(ref2))) {
                                list.push(d);
                            }
                        });
                    }
                }
                const map = new Map();
                list.forEach((d) => {
                    const key = d.supabase_id || d.id || `${d.created_at || d.createdAt}-${d.tipo_desinterdicao}`;
                    if (!map.has(key)) map.set(key, d);
                });
                const unique = Array.from(map.values()).sort(
                    (a, b) => new Date(b.created_at || b.createdAt || 0) - new Date(a.created_at || a.createdAt || 0)
                );
                setDesinterdicoes(unique);
            } catch (e) {
                console.warn('Erro ao carregar desinterdições:', e);
                setDesinterdicoes(Array.isArray(data.desinterdicoes) ? data.desinterdicoes : []);
            }
        };
        loadDesinterdicoes();
    }, [data?.id, data?.interdicao_id, data?.interdicaoId, data?.supabase_id]);

    const { tenant } = useTenant();

    const handlePrint = () => {
        window.dispatchEvent(new Event('trigger-map-print-resize'));
        setTimeout(() => window.print(), 800);
    };



    if (loading) return <div className="flex items-center justify-center min-h-screen font-bold text-slate-400">Carregando Relatório...</div>;
    if (!data) return <div className="flex items-center justify-center min-h-screen font-bold text-slate-400">Relatório não encontrado.</div>;

    const lat = parseFloat(data.latitude || data.lat);
    const lng = parseFloat(data.longitude || data.lng || data.long);
    const hasMap = !isNaN(lat) && !isNaN(lng);

    const photos = (() => {
        let p = data.fotos || [];
        if (typeof p === 'string') {
            try { p = JSON.parse(p); } catch (e) { p = []; }
        }
        return Array.isArray(p) ? p : [];
    })();

    const apoioTecnico = (() => {
        let a = data.apoioTecnico || data.apoio_tecnico || null;
        if (typeof a === 'string') {
            try { a = JSON.parse(a); } catch (e) { a = null; }
        }
        return a;
    })();

    return (
        <PrintLayout
            hideHeader={isDrawerMode}
            documentTitle={`Interdição nº ${String(data.interdicaoId || data.interdicao_id || id || '---').replace('/', '-')} - ${data.responsavel_nome || data.responsavelNome || 'Proprietário'}`}
            reportTitle="Auto de Interdição"
            subtitle={
                <>
                    <span>Emissão: {new Date().toLocaleString('pt-BR')}</span>
                    <span>•</span>
                    <span>ID: {data.interdicaoId || data.interdicao_id || '---'}</span>
                </>
            }
            isLoading={loading}
            onPrint={handlePrint}
            toolbarExtras={desinterdicoes.length > 0 ? (
                <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs font-bold text-emerald-900 cursor-pointer select-none">
                    <input
                        type="checkbox"
                        checked={incluirDesinterdicao}
                        onChange={(e) => setIncluirDesinterdicao(e.target.checked)}
                        className="w-4 h-4 accent-emerald-600 rounded"
                    />
                    <span>Imprimir com Desinterdição ({desinterdicoes.length})</span>
                </label>
            ) : null}
        >
            <style>{`
                ${externalZoom !== null ? `
                @media screen and (min-width: 769px) {
                    .print-container {
                        transform: scale(${externalZoom}) !important;
                        transform-origin: top center !important;
                        margin-bottom: calc(-297mm * (1 - ${externalZoom}) + 20px) !important;
                    }
                }
                ` : ''}
                @media screen and (max-width: 768px) {
                    .print-preview-wrapper { 
                        overflow-x: auto; 
                        overflow-y: visible;
                        padding: 10px; 
                        display: block; 
                        width: 100%;
                        -webkit-overflow-scrolling: touch;
                    }
                    .print-container { 
                        min-width: 210mm; 
                        transform: scale(0.45); 
                        transform-origin: top center; 
                        margin-bottom: -150mm;
                    }
                }
                @media print {
                    @page { margin: 10mm; size: A4; }
                    body { -webkit-print-color-adjust: exact; print-color-adjust: exact; background-color: white !important; }
                    .no-print { display: none !important; }
                    .page-break { page-break-before: always; }
                    .avoid-break { break-inside: avoid; page-break-inside: avoid; }
                    .print-container { width: 100% !important; max-width: 100% !important; padding: 0 !important; margin: 0 !important; box-shadow: none !important; transform: none !important; }
                    .leaflet-container { width: 100% !important; height: 100% !important; z-index: 1 !important; }
                    .print-map-wrapper { display: block !important; height: 350px !important; min-height: 350px !important; position: relative !important; background-color: #f1f5f9; border: 1px solid #e2e8f0; break-inside: avoid; }
                }
            `}</style>

                    {/* 1. Identificação da Interdição */}
                    <section className="mb-8 avoid-break">
                        <div className="flex items-center gap-2 mb-3">
                            <div className="w-1 h-5 bg-red-600 rounded-full"></div>
                            <h2 className="text-sm font-black text-slate-800 uppercase tracking-widest">1. Identificação da Interdição</h2>
                        </div>
                        <div className="grid grid-cols-2 border border-slate-200 rounded-lg overflow-hidden text-xs">
                            <div className="p-3 border-b border-r border-slate-200 bg-slate-50">
                                <p className="text-[10px] font-bold text-slate-400 uppercase mb-1">Nº Interdição</p>
                                <p className="font-bold text-slate-800">{data.interdicaoId || data.interdicao_id || '---'}</p>
                            </div>
                            <div className="p-3 border-b border-slate-200 bg-white">
                                <p className="text-[10px] font-bold text-slate-400 uppercase mb-1">Data/Hora Registro</p>
                                <p className="font-bold text-slate-800">{new Date(data.createdAt || data.created_at).toLocaleString('pt-BR')}</p>
                            </div>
                            <div className="p-3 border-r border-slate-200 bg-white">
                                <p className="text-[10px] font-bold text-slate-400 uppercase mb-1">Agente Responsável</p>
                                <p className="font-bold text-slate-800">{data.agente || '---'}</p>
                            </div>
                            <div className="p-3 bg-slate-50 border-r border-slate-200">
                                <p className="text-[10px] font-bold text-slate-400 uppercase mb-1">Matrícula</p>
                                <p className="font-bold text-slate-800">{data.matricula || '---'}</p>
                            </div>
                            <div className="p-3 bg-white">
                                <p className="text-[10px] font-bold text-slate-400 uppercase mb-1">Cargo / Função</p>
                                <p className="font-bold text-slate-800 uppercase">{data.cargo || 'Agente de Defesa Civil'}</p>
                            </div>
                        </div>
                    </section>

                    {/* 2. Localização e Responsável */}
                    <section className="mb-8 avoid-break">
                        <div className="flex items-center gap-2 mb-3">
                            <div className="w-1 h-5 bg-blue-600 rounded-full"></div>
                            <h2 className="text-sm font-black text-slate-800 uppercase tracking-widest">2. Localização e Responsável</h2>
                        </div>

                        <div className="flex flex-col md:flex-row print:flex-row gap-4">
                            <div className="w-full md:w-7/12 print:w-7/12">
                                <div className="border border-slate-200 rounded-lg overflow-hidden text-xs h-full">
                                    <div className="p-3 border-b border-slate-200 bg-slate-50">
                                        <p className="text-[10px] font-bold text-slate-400 uppercase mb-1">Endereço</p>
                                        <p className="font-bold text-slate-800 line-clamp-2">{data.endereco || data.logradouro || '---'}</p>
                                    </div>
                                    <div className="grid grid-cols-2 border-b border-slate-200">
                                        <div className="p-3 border-r border-slate-200">
                                            <p className="text-[10px] font-bold text-slate-400 uppercase mb-1">Bairro</p>
                                            <p className="font-bold text-slate-800">{data.bairro || data.localidade || '---'}</p>
                                        </div>
                                        <div className="p-3">
                                            <p className="text-[10px] font-bold text-slate-400 uppercase mb-1">Município</p>
                                            <p className="font-bold text-slate-800">{data.municipio || 'Santa Maria de Jetibá'}</p>
                                        </div>
                                    </div>
                                    <div className="p-3 border-b border-slate-200 bg-slate-50">
                                        <p className="text-[10px] font-bold text-slate-400 uppercase mb-1">Informações Complementares</p>
                                        <p className="font-bold text-slate-800">{data.informacoes_complementares || data.informacoes_complementares || '---'}</p>
                                    </div>
                                    <div className="p-3 border-b border-slate-200">
                                        <p className="text-[10px] font-bold text-slate-400 uppercase mb-1">Nome do Responsável / Proprietário</p>
                                        <p className="font-bold text-slate-800 uppercase">{data.responsavel_nome || data.responsavelNome || '---'}</p>
                                    </div>
                                    <div className="grid grid-cols-2 border-b border-slate-200">
                                        <div className="p-3 border-r border-slate-200">
                                            <p className="text-[10px] font-bold text-slate-400 uppercase mb-1">Telefone</p>
                                            <p className="font-bold text-slate-800">{data.responsavel_telefone || data.responsavelTelefone || '---'}</p>
                                        </div>
                                        <div className="p-3">
                                            <p className="text-[10px] font-bold text-slate-400 uppercase mb-1">E-mail</p>
                                            <p className="font-bold text-slate-800 line-clamp-1">{data.responsavel_email || data.responsavelEmail || '---'}</p>
                                        </div>
                                    </div>
                                    <div className="p-3 bg-slate-50">
                                        <p className="text-[10px] font-bold text-slate-400 uppercase mb-1">CPF / CNPJ</p>
                                        <p className="font-bold text-slate-800">{data.responsavel_cpf || data.responsavelCpf || '---'}</p>
                                    </div>
                                </div>
                            </div>

                            <div className="w-full md:w-5/12 print:w-5/12">
                                <div className="border border-slate-200 rounded-xl bg-slate-100 relative overflow-hidden print-map-wrapper h-[185px] shadow-sm w-full">
                                    {hasMap ? (
                                        <MapContainer
                                            center={[lat, lng]}
                                            zoom={17}
                                            style={{ height: '100%', width: '100%' }}
                                            zoomControl={false}
                                            attributionControl={false}
                                            dragging={false}
                                            scrollWheelZoom={false}
                                            doubleClickZoom={false}
                                        >
                                            <TileLayer url="https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}" />
                                            <Marker 
                                                position={[lat, lng]} 
                                                icon={createCustomPin(
                                                    (data.risco_grau === 'Alto' || data.risco_grau === 'Iminente' || data.riscoGrau === 'Alto' || data.riscoGrau === 'Iminente') ? '#dc2626' : 
                                                    (data.risco_grau === 'Médio' || data.riscoGrau === 'Médio') ? '#ea580c' : '#3b82f6'
                                                )}
                                            />
                                            <MapController lat={lat} lng={lng} />
                                        </MapContainer>
                                    ) : (
                                        <div className="w-full h-full flex flex-col items-center justify-center text-center p-4">
                                            <span className="material-symbols-outlined text-4xl text-slate-300 mb-2">location_off</span>
                                            <p className="text-[10px] text-slate-400 font-bold uppercase">Mapa não disponível</p>
                                        </div>
                                    )}
                                </div>
                                <div className="mt-2 text-center flex flex-col gap-1 items-center">
                                    <p className="text-[9px] font-mono font-bold text-slate-500 bg-slate-50 rounded border border-slate-200 inline-block px-2 py-1 uppercase">
                                        TIPO ALVO: {data.tipo_alvo || data.tipoAlvo || '---'} {data.tipo_alvo_especificar || data.tipoAlvoEspecificar ? `(${data.tipo_alvo_especificar || data.tipoAlvoEspecificar})` : ''}
                                    </p>
                                    {hasMap && (
                                        <a
                                            href={`https://www.google.com/maps/search/?api=1&query=${lat},${lng}`}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="text-[9px] font-mono font-bold text-blue-600 hover:text-blue-800 bg-blue-50 rounded border border-blue-200 inline-block px-2 py-1 transition-colors no-underline"
                                            title="Ver no Google Maps"
                                        >
                                            LAT: {lat.toFixed(6)} / LNG: {lng.toFixed(6)}
                                        </a>
                                    )}
                                </div>
                            </div>
                        </div>
                    </section>

                    {/* 3. Diagnóstico e Medida Administrativa */}
                    <section className="mb-8 avoid-break">
                        <div className="flex items-center gap-2 mb-3">
                            <div className="w-1 h-5 bg-orange-500 rounded-full"></div>
                            <h2 className="text-sm font-black text-slate-800 uppercase tracking-widest">3. Diagnóstico e Medida Administrativa</h2>
                        </div>

                        <div className="grid grid-cols-2 gap-4">
                            <div className="col-span-2">
                                <div className="p-3 border border-slate-200 rounded-lg bg-slate-50/50">
                                    <p className="text-[9px] font-bold text-slate-400 uppercase mb-2">Riscos Identificados</p>
                                    <div className="flex flex-wrap gap-2">
                                        {(() => {
                                            let types = data.risco_tipo || data.riscoTipo || [];
                                            if (typeof types === 'string') {
                                                try { types = JSON.parse(types); } catch (e) { types = [types]; }
                                            }
                                            return Array.isArray(types) ? types : [];
                                        })().map((r, i) => (
                                            <span key={i} className="bg-blue-50 text-blue-700 border border-blue-200 px-2 py-1 rounded text-[10px] font-bold uppercase">{r}</span>
                                        ))}
                                    </div>
                                </div>
                            </div>
                            <div className="flex flex-col gap-2">
                                <div className="p-3 border border-slate-200 rounded-lg bg-red-50">
                                    <p className="text-[9px] font-bold text-red-800 uppercase mb-1">Tipo de Interdição</p>
                                    <p className="font-black text-slate-800 text-sm uppercase">{data.medida_tipo || data.medidaTipo || 'Não Especificado'}</p>
                                </div>
                                <div className="p-3 border border-slate-200 rounded-lg">
                                    <p className="text-[10px] font-bold text-slate-400 uppercase mb-1">Prazo / Condição</p>
                                    <p className="font-bold text-slate-800 text-xs">{data.medida_prazo || data.medidaPrazo || 'Indeterminado'}</p>
                                </div>
                            </div>

                            <div className="flex flex-col gap-2">
                                <div className="p-3 border border-slate-200 rounded-lg">
                                    <div className="flex justify-between items-start">
                                        <div>
                                            <p className="text-[9px] font-bold text-slate-400 uppercase mb-1">Grau de Risco</p>
                                            <span className={`text-xs font-black uppercase px-2 py-0.5 rounded border ${(data.risco_grau === 'Alto' || data.risco_grau === 'Iminente' || data.riscoGrau === 'Alto' || data.riscoGrau === 'Iminente') ? 'bg-red-100 text-red-700 border-red-200' :
                                                (data.risco_grau === 'Médio' || data.riscoGrau === 'Médio') ? 'bg-yellow-100 text-yellow-700 border-yellow-200' :
                                                    'bg-green-100 text-green-700 border-green-200'
                                                }`}>
                                                {data.risco_grau || data.riscoGrau || 'BAIXO'}
                                            </span>
                                        </div>
                                        <div className="text-right">
                                            <p className="text-[9px] font-bold text-slate-400 uppercase mb-1">Evacuação</p>
                                            <span className={`text-[10px] font-black uppercase px-2 py-0.5 rounded border ${data.evacuacao_necessaria || data.evacuacaoNecessaria ? 'bg-orange-100 text-orange-700 border-orange-200' : 'bg-slate-100 text-slate-500 border-slate-200'}`}>
                                                {data.evacuacao_necessaria || data.evacuacaoNecessaria ? 'SIM' : 'NÃO'}
                                            </span>
                                        </div>
                                    </div>
                                </div>
                                <div className="p-3 border border-slate-200 rounded-lg bg-slate-50">
                                    <p className="text-[9px] font-bold text-slate-400 uppercase mb-1">Situação Observada</p>
                                    <p className="font-bold text-slate-800 text-xs">{data.situacao_observada || data.situacaoObservada || '---'}</p>
                                </div>
                            </div>
                        </div>
                    </section>

                    {/* 4. Relatório Técnico */}
                    {(data.relatorio_tecnico || data.relatorioTecnico) && (
                        <section className="mb-8 avoid-break">
                            <div className="flex items-center gap-2 mb-3">
                                <div className="w-1 h-5 bg-purple-600 rounded-full"></div>
                                <h2 className="text-sm font-black text-slate-800 uppercase tracking-widest">4. Relatório Técnico</h2>
                            </div>
                            <div className="bg-slate-50 border border-slate-200 p-6 rounded-lg text-xs leading-relaxed text-slate-700 whitespace-pre-wrap font-medium">
                                <p className="font-black text-[10px] text-slate-400 uppercase mb-2">Parecer Técnico Elaborado:</p>
                                <div className="italic text-slate-800">"{data.relatorio_tecnico || data.relatorioTecnico}"</div>
                            </div>
                        </section>
                    )}

                    {/* 5. Recomendações Técnicas */}
                    <section className="mb-8 avoid-break">
                        <div className="flex items-center gap-2 mb-3">
                            <div className="w-1 h-5 bg-slate-600 rounded-full"></div>
                            <h2 className="text-sm font-black text-slate-800 uppercase tracking-widest">5. Recomendações Técnicas</h2>
                        </div>
                        <div className="bg-slate-50 border border-slate-200 p-6 rounded-lg text-xs leading-relaxed text-slate-700 whitespace-pre-wrap font-medium">
                            <p className="font-black text-[10px] text-slate-400 uppercase mb-2">Orientações e Providências:</p>
                            <div>{data.recomendacoes || 'Nenhuma recomendação registrada.'}</div>
                        </div>
                    </section>

                    <div className="page-break"></div>

                    {/* 5. Relatório Fotográfico */}
                    {photos.length > 0 && (
                        isEvidenceV2Enabled(tenant, 'interdicao') ? (
                            <EvidenceReportSection
                                sectionNumber="6"
                                module="interdicao"
                                parentId={data.id || data.interdicaoId || data.interdicao_id || ''}
                                parentCodigo={data.interdicaoId || data.interdicao_id || ''}
                                tenantId={tenant?.id || data.tenant_id || null}
                                fotos={photos}
                                referenceLat={data.latitude}
                                referenceLng={data.longitude}
                                agentName={data.agente}
                            />
                        ) : (
                        <section className="mb-10">
                            <div className="flex items-center gap-2 mb-6">
                                <div className="w-1 h-5 bg-pink-500 rounded-full"></div>
                                <h2 className="text-sm font-black text-slate-800 uppercase tracking-widest">6. Relatório Fotográfico</h2>
                            </div>
                            <div className="grid grid-cols-2 gap-6">
                                {photos.map((photo, i) => (
                                    <div key={i} className="space-y-2 break-inside-avoid avoid-break">
                                        <div className="bg-slate-100 rounded-lg overflow-hidden border border-slate-200 relative shadow-sm flex items-center justify-center min-h-[200px]">
                                            <img
                                                src={photo.data || photo.url}
                                                alt={`Foto ${i + 1}`}
                                                className="max-w-full max-h-[400px] w-auto h-auto object-contain"
                                                onError={(e) => { e.target.src = 'https://placehold.co/600x400?text=Erro+na+Imagem'; }}
                                            />
                                        </div>
                                        <div className="border-t-2 border-slate-100 pt-2">
                                            <p className="text-[9px] text-pink-600 font-bold uppercase mb-0.5">Foto {i + 1}</p>
                                            <p className="text-[10px] text-slate-600 font-medium leading-tight">
                                                {photo.legenda || photo.caption || 'Sem descrição.'}
                                            </p>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </section>
                        )
                    )}

                    {/* Footer / Signatures */}
                    <footer className="mt-auto pt-10 border-t-2 border-dashed border-slate-200 break-inside-avoid w-full flex flex-col items-center avoid-break bg-slate-50/30 rounded-xl p-8">
                        <div className="flex justify-center gap-20 w-full mb-8">
                            <div className="flex flex-col items-center text-center px-4">
                                <div className="h-20 flex items-end justify-center mb-2">
                                    {(data.assinatura_agente || data.assinaturaAgente) ? (
                                        <img src={data.assinatura_agente || data.assinaturaAgente} alt="Assinatura" className="max-h-full max-w-[200px]" />
                                    ) : <div className="h-full w-40"></div>}
                                </div>
                                <div className="w-64 border-b border-slate-800 mb-2"></div>
                                <p className="text-[11px] uppercase font-black text-slate-900">{data.agente}</p>
                                <p className="text-[9px] uppercase font-bold text-slate-500">{data.cargo || 'Agente de Defesa Civil'}</p>
                                <p className="text-[9px] uppercase text-slate-400">Matrícula: {data.matricula}</p>
                            </div>

                            {apoioTecnico && apoioTecnico.assinatura && (
                                <div className="flex flex-col items-center text-center px-4">
                                    <div className="h-20 flex items-end justify-center mb-2">
                                        <img src={apoioTecnico.assinatura} alt="Assinatura" className="max-h-full max-w-[200px]" />
                                    </div>
                                    <div className="w-64 border-b border-slate-800 mb-2"></div>
                                    <p className="text-[11px] uppercase font-black text-slate-900">{apoioTecnico.nome}</p>
                                    <p className="text-[9px] uppercase font-bold text-slate-500">{apoioTecnico.cargo || 'Apoio Técnico Esp.'}</p>
                                    <p className="text-[9px] uppercase text-slate-400">CREA/Registro: {apoioTecnico.crea}</p>
                                </div>
                            )}
                        </div>

                        <div className="w-full flex flex-col items-center justify-center pt-4">
                            <p className="text-[8px] font-bold text-slate-300 uppercase tracking-[0.2em] text-center">
                                Sistema Integrado de Gerenciamento de Riscos e Desastres - SIGERD Mobile
                            </p>
                            <p className="text-[8px] text-slate-300 mt-1 uppercase font-mono tracking-tighter">CERTIFICAÇÃO OFICIAL - INTERDIÇÃO Nº {data.interdicaoId || data.interdicao_id}</p>
                        </div>
                    </footer>

                    {/* Desinterdições Vinculadas (quando habilitado) */}
                    {incluirDesinterdicao && desinterdicoes.length > 0 && desinterdicoes.map((desint, dIdx) => {
                        const tipoDesint = desint.tipo_desinterdicao || desint.tipoDesinterdicao || 'Total';
                        const isParcial = String(tipoDesint).toLowerCase() === 'parcial';
                        const dataReg = desint.created_at || desint.createdAt;
                        const dataRegStr = dataReg ? new Date(dataReg).toLocaleString('pt-BR') : '---';
                        const dataNovaVist = desint.data_nova_vistoria || desint.dataNovaVistoria;
                        const dataNovaVistStr = dataNovaVist ? new Date(dataNovaVist).toLocaleDateString('pt-BR') : '';
                        const medidas = desint.medidas_corretivas_executadas || desint.medidasCorretivas || '---';
                        const situacao = desint.situacao_verificada || desint.situacaoVerificada || '---';
                        const obs = desint.observacoes_tecnicas || desint.observacoes || '';
                        const resp = desint.agente || data.agente || '---';
                        const mat = desint.matricula || data.matricula || '---';
                        const cargo = desint.cargo || data.cargo || 'Agente de Defesa Civil';
                        const ass = desint.assinatura_agente || desint.assinaturaAgente || null;

                        let desintPhotos = [];
                        try {
                            const rawF = desint.fotos || [];
                            desintPhotos = typeof rawF === 'string' ? JSON.parse(rawF) : (Array.isArray(rawF) ? rawF : []);
                        } catch { desintPhotos = []; }

                        return (
                            <div
                                key={desint.id || dIdx}
                                className={`mt-10 pt-8 border-t-4 ${isParcial ? 'border-orange-500' : 'border-emerald-600'}`}
                                style={{ pageBreakBefore: 'always', breakBefore: 'page' }}
                            >
                                <div className="text-center mb-6 pb-4 border-b border-slate-200">
                                    <span className={`text-[10px] font-black uppercase tracking-widest block mb-1 ${isParcial ? 'text-orange-600' : 'text-emerald-600'}`}>
                                        Histórico Administrativo Vinculado
                                    </span>
                                    <h2 className={`text-xl font-black uppercase tracking-wide ${isParcial ? 'text-orange-700' : 'text-emerald-700'}`}>
                                        AUTO DE DESINTERDIÇÃO {String(tipoDesint).toUpperCase()}
                                    </h2>
                                    <p className="text-[11px] font-bold text-slate-500 mt-1">
                                        Referente à Interdição Nº {data.interdicaoId || data.interdicao_id || '---'} • Registro: {dataRegStr}
                                    </p>
                                </div>

                                {/* 1. Identificação */}
                                <div className="grid grid-cols-2 border border-slate-200 rounded-xl overflow-hidden text-xs mb-6">
                                    <div className="p-3 border-b border-r border-slate-200 bg-slate-50">
                                        <p className="text-[9px] font-bold text-slate-400 uppercase mb-1">Data da Desinterdição</p>
                                        <p className="font-black text-slate-800">{dataRegStr}</p>
                                    </div>
                                    <div className="p-3 border-b border-slate-200 bg-slate-50">
                                        <p className="text-[9px] font-bold text-slate-400 uppercase mb-1">Agente Responsável</p>
                                        <p className="font-black text-slate-800 uppercase">{resp}</p>
                                    </div>
                                    <div className="p-3 border-r border-slate-200 bg-white">
                                        <p className="text-[9px] font-bold text-slate-400 uppercase mb-1">Proprietário / Responsável</p>
                                        <p className="font-black text-slate-800 uppercase">{desint.responsavel_nome || desint.responsavelNome || data.responsavel_nome || data.responsavelNome || '---'}</p>
                                    </div>
                                    <div className="p-3 bg-white">
                                        <p className="text-[9px] font-bold text-slate-400 uppercase mb-1">Localidade / Endereço</p>
                                        <p className="font-black text-slate-800">{desint.endereco || data.endereco || '---'} - {desint.bairro || data.bairro || '---'}</p>
                                    </div>
                                    {dataNovaVistStr && (
                                        <div className="col-span-2 p-3 border-t border-slate-200 bg-slate-50">
                                            <p className="text-[9px] font-bold text-slate-400 uppercase mb-1">Data da Nova Vistoria</p>
                                            <p className="font-bold text-slate-800">{dataNovaVistStr}</p>
                                        </div>
                                    )}
                                </div>

                                {/* 2. Parecer Técnico */}
                                <div className="space-y-4 mb-6">
                                    <div className="p-4 bg-emerald-50 rounded-xl border border-emerald-200 text-xs text-emerald-900 whitespace-pre-wrap">
                                        <p className="font-black text-[9px] text-emerald-700 uppercase mb-1.5">Medidas Corretivas Executadas:</p>
                                        {medidas}
                                    </div>
                                    <div className="p-4 bg-slate-50 rounded-xl border border-slate-200 text-xs text-slate-800 whitespace-pre-wrap">
                                        <p className="font-black text-[9px] text-slate-500 uppercase mb-1.5">Situação Verificada In Loco:</p>
                                        {situacao}
                                    </div>
                                    {obs && (
                                        <div className="p-4 bg-white rounded-xl border border-slate-200 text-xs text-slate-600 whitespace-pre-wrap">
                                            <p className="font-black text-[9px] text-slate-400 uppercase mb-1.5">Observações Técnicas:</p>
                                            {obs}
                                        </div>
                                    )}
                                </div>

                                <div className={`p-5 border-2 rounded-2xl text-center mb-6 avoid-break ${isParcial ? 'bg-orange-50 border-orange-200' : 'bg-emerald-50 border-emerald-200'}`}>
                                    <h3 className={`text-sm font-black uppercase tracking-widest ${isParcial ? 'text-orange-800' : 'text-emerald-800'}`}>
                                        Parecer: Desinterdição {tipoDesint}
                                    </h3>
                                    <p className={`text-xs mt-1.5 font-bold ${isParcial ? 'text-orange-700' : 'text-emerald-700'}`}>
                                        {isParcial
                                            ? 'O referido imóvel / área encontra-se PARCIALMENTE LIBERADO. As restrições permanecem vigentes para as demais áreas não especificadas.'
                                            : 'O referido imóvel / área encontra-se LIBERADO para uso regular por não apresentar riscos iminentes no momento da inspeção.'}
                                    </p>
                                </div>

                                {desintPhotos.length > 0 && (
                                    <div className="mb-6">
                                        <h3 className="text-[11px] font-black text-slate-700 uppercase tracking-wider mb-3">
                                            Anexo Fotográfico da Desinterdição ({desintPhotos.length})
                                        </h3>
                                        <div className="grid grid-cols-2 gap-4">
                                            {desintPhotos.map((ph, pIdx) => (
                                                <div key={pIdx} className="border border-slate-200 rounded-lg p-2 bg-slate-50 avoid-break">
                                                    <img
                                                        src={ph.data || ph.url || ph}
                                                        alt={`Desinterdição Foto ${pIdx + 1}`}
                                                        className="max-w-full max-h-[260px] object-contain mx-auto rounded"
                                                    />
                                                    {(ph.legenda || ph.caption) && (
                                                        <p className="text-[10px] text-slate-600 mt-1.5 font-medium">{ph.legenda || ph.caption}</p>
                                                    )}
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                )}

                                <div className="mt-8 flex justify-center avoid-break">
                                    <div className="flex flex-col items-center text-center">
                                        <div className="h-16 flex items-end justify-center mb-2">
                                            {ass ? (
                                                <img src={ass} alt="Assinatura Desinterdição" className="max-h-full max-w-[180px]" />
                                            ) : <div className="h-16 w-32 border-b border-dashed border-slate-300"></div>}
                                        </div>
                                        <div className="w-52 border-b border-slate-400 mb-1"></div>
                                        <p className="text-[10px] font-black text-slate-800 uppercase">{resp}</p>
                                        <p className="text-[8px] font-bold text-slate-500 uppercase">{cargo}</p>
                                        <p className="text-[8px] text-slate-400 uppercase">Matrícula: {mat}</p>
                                    </div>
                                </div>
                            </div>
                        );
                    })}
        </PrintLayout>
    );
};

export default InterdicaoPrint;
