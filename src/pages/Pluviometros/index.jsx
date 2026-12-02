import React, { useEffect, useState, useRef, useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import { ArrowLeft, RefreshCw, Share2, CloudRain, Calendar, AlertTriangle, Waves, Activity, Plus, MapPin, X, Plus as ZoomIn, Minus as ZoomOut, Search, FileText } from 'lucide-react'
import { ComposedChart, Bar, Line, XAxis, YAxis, CartesianGrid, Legend, ResponsiveContainer, Tooltip, AreaChart, Area } from 'recharts'
import { saveManualReading, getManualReadings } from '../../services/db'
import { STATION_METADATA } from '../../services/cemaden'
import { DEFAULT_TENANT_ID, resolveTenantCenter } from '../../services/tenantService'
import { useTenant } from '../../contexts/TenantContext'
import { sharePluviometricReport } from '../../utils/pluviometricShareUtils'
import { MapContainer, TileLayer, useMap, useMapEvents, Marker, GeoJSON } from 'react-leaflet'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import LimiteSMJLayer from '../../components/LimiteSMJLayer'

// Helper to parse dates safely from BR (DD/MM/YY HH:MM) or ISO formats
// Verifica formato brasileiro ANTES de `new Date()` para evitar inversão dia/mês (ex: 02/12/26 virar 12/02/26)
const parseDateSafe = (dateStr) => {
    if (!dateStr) return null;
    const raw = String(dateStr).trim();

    // Format: DD/MM/YY HH:MM(:SS) or DD/MM/YYYY HH:MM(:SS) (CEMADEN retorna em UTC)
    const brMatch = raw.match(/^(\d{2})\/(\d{2})\/(\d{2,4})(?:[\sT]+(\d{2}):(\d{2})(?::(\d{2}))?)?$/);
    if (brMatch) {
        const [, day, month, year, hour = '00', minute = '00', second = '00'] = brMatch;
        const fullYear = year.length === 2 ? `20${year}` : year;
        const d = new Date(`${fullYear}-${month}-${day}T${hour}:${minute}:${second}Z`);
        if (!isNaN(d.getTime())) return d;
    }

    const parsed = new Date(raw);
    if (!isNaN(parsed.getTime())) return parsed;
    return null;
};

// Check if a station is active (updated in the last 48 hours)
const isStationActive = (station) => {
    if (station.isManual) return true;
    if (station.status === 'Offline') return false;
    
    const lastUpdateDate = parseDateSafe(station.lastUpdate);
    if (!lastUpdateDate) return false;
    
    const diffHrs = (new Date() - lastUpdateDate) / (1000 * 60 * 60);
    return diffHrs <= 48;
};

// Get color based on risk level
const getPluvioColor = (level) => {
    if (level === 'Extremo') return '#ef4444';
    if (level === 'Alerta') return '#f97316';
    if (level === 'Atenção') return '#f59e0b';
    return '#22c55e'; // Green for normal
};

// Create custom icons for Leaflet Map
const createPluvioIcon = (station, isActive) => {
    if (!isActive) {
        return L.divIcon({
            className: 'custom-pluvio-inactive',
            html: `
                <div style="
                    background-color: #94a3b8;
                    width: 14px;
                    height: 14px;
                    border-radius: 50%;
                    border: 2px solid white;
                    box-shadow: 0 1.5px 3px rgba(0,0,0,0.35);
                "></div>
            `,
            iconSize: [14, 14],
            iconAnchor: [7, 7],
            popupAnchor: [0, -7]
        });
    }

    const rainVal = (station.acc24hr || 0).toFixed(1);
    const level = station.level || 'Normal';
    const color = getPluvioColor(level);
    const isCritical = level === 'Extremo' || level === 'Alerta';

    return L.divIcon({
        className: 'custom-pluvio-active',
        html: `
            <div style="position: relative; width: 44px; height: 56px; display: flex; justify-content: center; align-items: flex-start;">
                ${isCritical ? `<div style="position: absolute; top: 18px; left: 22px; width: 44px; height: 44px; background-color: transparent; border: 3px solid ${color}; border-radius: 50%; transform: translate(-50%, -50%); animation: pulse-ring-marker 2s cubic-bezier(0.215, 0.61, 0.355, 1) infinite;"></div>` : ''}
                <svg viewBox="0 0 24 36" style="position: absolute; top: 0; left: 0; width: 44px; height: 56px; filter: drop-shadow(0px 4px 6px rgba(0,0,0,0.3)); z-index: 2;">
                    <path d="M12 0C5.373 0 0 5.373 0 12C0 21 12 36 12 36C12 36 24 21 24 12C24 5.373 18.627 0 12 0Z" fill="${color}" stroke="#ffffff" stroke-width="2"/>
                </svg>
                <div style="position: relative; z-index: 10; margin-top: 11px; color: white; font-weight: 900; font-size: 13px; font-family: 'Outfit', 'Inter', sans-serif;">
                    ${rainVal}
                </div>
            </div>
            <style>
                @keyframes pulse-ring-marker {
                    0% { transform: translate(-50%, -50%) scale(0.8); opacity: 0.8; }
                    100% { transform: translate(-50%, -50%) scale(1.6); opacity: 0; }
                }
            </style>
        `,
        iconSize: [44, 56],
        iconAnchor: [22, 56],
        popupAnchor: [0, -56]
    });
};
// --- Bacias Hidrográficas Layer ---
const BACIAS_COLORS = [
    '#3b82f6', '#ef4444', '#10b981', '#f59e0b', '#8b5cf6', '#ec4899', '#06b6d4', '#f97316'
];
const getBaciaColor = (name) => {
    let hash = 0;
    for (let i = 0; i < name.length; i++) {
        hash = name.charCodeAt(i) + ((hash << 5) - hash);
    }
    return BACIAS_COLORS[Math.abs(hash) % BACIAS_COLORS.length];
};

const BaciasLayer = ({ data }) => {
    if (!data || !data.features || data.features.length === 0) return null;
    return (
        <GeoJSON
            data={data}
            style={(feature) => {
                const color = getBaciaColor(feature.properties?.Name || 'Unknown');
                return {
                    color: color,
                    fillColor: color,
                    fillOpacity: 0.3,
                    weight: 2,
                    opacity: 0.9
                };
            }}
            onEachFeature={(feature, layer) => {
                const p = feature.properties || {};
                const color = getBaciaColor(p.Name || 'Unknown');
                layer.bindPopup(`
                    <div style="font-family:sans-serif;min-width:190px">
                        <div style="font-size:10px;font-weight:900;color:${color};text-transform:uppercase;letter-spacing:2px;margin-bottom:4px">Bacia Hidrográfica</div>
                        <div style="font-size:12px;font-weight:700;color:#1e293b;margin-bottom:4px">${p.Name || 'Bacia'}</div>
                        <div style="font-size:10px;color:#475569;max-height:150px;overflow-y:auto;line-height:1.4;">${p.description || ''}</div>
                    </div>
                `);
            }}
        />
    );
};

// Map hook component to capture Leaflet map instance
const MapInstanceCapture = ({ setMap }) => {
    const map = useMap();
    useEffect(() => {
        if (map) {
            setMap(map);
        }
    }, [map, setMap]);
    return null;
};

// Map hook component to listen for mouse move and update coords
const CoordsListener = ({ setCoords }) => {
    useMapEvents({
        mousemove(e) {
            setCoords(e.latlng);
        }
    });
    return null;
};

// Risk Badge for Detailed Modal
const RiskBadge = ({ level, size = 'sm' }) => {
    const colors = {
        'NORMAL': { bg: 'bg-green-100 dark:bg-green-900/30', text: 'text-green-700 dark:text-green-400', border: 'border-green-200 dark:border-green-800/50' },
        'OBSERVAÇÃO': { bg: 'bg-yellow-100 dark:bg-yellow-900/30', text: 'text-yellow-700 dark:text-yellow-400', border: 'border-yellow-200 dark:border-yellow-800/50' },
        'ATENÇÃO': { bg: 'bg-orange-100 dark:bg-orange-900/30', text: 'text-orange-700 dark:text-orange-400', border: 'border-orange-200 dark:border-orange-800/50' },
        'ALERTA MÁXIMO': { bg: 'bg-red-100 dark:bg-red-900/30', text: 'text-red-700 dark:text-red-400', border: 'border-red-200 dark:border-red-800/50' }
    };
    const style = colors[level] || colors['NORMAL'];
    const sizeClass = size === 'lg' ? 'px-4 py-2 text-sm' : 'px-2.5 py-1 text-[10px]';

    return (
        <span className={`${style.bg} ${style.text} ${style.border} border ${sizeClass} font-black rounded-full uppercase tracking-wide`}>
            {level}
        </span>
    );
};

const Pluviometros = ({ hideHeader = false }) => {
    const navigate = useNavigate();
    const [stations, setStations] = useState([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(null);
    const [baciasData, setBaciasData] = useState(null);
    const [showBacias, setShowBacias] = useState(false);
    
    // Selection state for Map & Charts
    const [selectedStation, setSelectedStation] = useState(null);
    
    // Detailed analysis modal state (opens on click/select)
    const [analysisModalStation, setAnalysisModalStation] = useState(null);
    
    const activeStation = analysisModalStation || selectedStation;
    
    // Manual reading modal state
    const [manualModalOpen, setManualModalOpen] = useState(false);
    const [manualDate, setManualDate] = useState(new Date().toISOString().slice(0, 16));
    const [manualVolume, setManualVolume] = useState('');
    const [manualPeriod, setManualPeriod] = useState('1h');
    
    // Interactive Map States
    const [mapInstance, setMapInstance] = useState(null);
    const [mapStyle, setMapStyle] = useState('google');
    const [mouseCoords, setMouseCoords] = useState(null);
    const [searchTerm, setSearchTerm] = useState('');
    const [showControlsPopover, setShowControlsPopover] = useState(false);
    
    const { tenant } = useTenant();
    const isSmjTenant = !tenant?.id || tenant.id === DEFAULT_TENANT_ID;
    const tenantCenter = useMemo(() => resolveTenantCenter(tenant), [tenant]);
    const tenantCityLabel = (tenant?.nome_curto || tenant?.nome || 'Santa Maria de Jetibá').toUpperCase();
    const tenantUfLabel = (tenant?.uf || 'ES').toUpperCase();

    // Table Filters
    const [cityFilter, setCityFilter] = useState('');
    const [nameFilter, setNameFilter] = useState('');

    const chartsRef = useRef(null);
    const reportRef = useRef(null);
    const modalReportRef = useRef(null);

    useEffect(() => {
        setSelectedStation(null);
        setAnalysisModalStation(null);
        fetchData();
        if (isSmjTenant) {
            fetch('/bacias_hidrograficas.geojson')
                .then(r => r.json())
                .then(d => setBaciasData(d))
                .catch(e => console.warn('[Bacias] Falha ao carregar JSON:', e));
        } else {
            setBaciasData(null);
        }
    }, [tenant?.id, tenant?.codigo_ibge, tenant?.uf]);

    useEffect(() => {
        if (!mapInstance) return;
        const validCoords = stations
            .filter(s => Number.isFinite(Number(s.lat)) && Number.isFinite(Number(s.lng)))
            .map(s => [Number(s.lat), Number(s.lng)]);

        if (validCoords.length > 1) {
            try {
                const bounds = L.latLngBounds(validCoords);
                if (bounds.isValid()) {
                    mapInstance.fitBounds(bounds, { padding: [55, 55], maxZoom: 12 });
                    return;
                }
            } catch { /* fallback below */ }
        } else if (validCoords.length === 1) {
            mapInstance.setView(validCoords[0], 12);
            return;
        }
        if (tenantCenter) {
            mapInstance.setView(tenantCenter, 11);
        }
    }, [mapInstance, tenantCenter, stations]);

    // Set first station as default for charts once loaded
    useEffect(() => {
        if (stations.length > 0 && !selectedStation) {
            setSelectedStation(stations[0]);
        }
    }, [stations, selectedStation]);

    const fetchData = async () => {
        setLoading(true);
        setError(null);
        try {
            // 1. Fetch Manual Readings (SEDE)
            const manualReadings = await getManualReadings().catch(() => []);
            const now = new Date();

            const getLatestForPeriod = (period, hours) => {
                const windowStart = new Date(now.getTime() - hours * 60 * 60 * 1000);
                const relevant = manualReadings.filter(r =>
                    (r.period === period || (!r.period && period === '1h')) &&
                    new Date(r.date) > windowStart &&
                    new Date(r.date) <= now
                );
                return relevant.length > 0 ? parseFloat(relevant[0].volume) : 0;
            };

            const manualAcc1h = getLatestForPeriod('1h', 1);
            const manualAcc24h = getLatestForPeriod('24h', 24);
            const manualAcc48h = getLatestForPeriod('48h', 48);
            const manualAcc96h = getLatestForPeriod('96h', 96);
            const lastManualDate = manualReadings.length > 0 ? manualReadings[0].date : null;

            const manualMeta = STATION_METADATA['SEDE_DEFESA_CIVIL'] || {};
            const manualStation = {
                id: 'SEDE_DEFESA_CIVIL',
                name: 'SEDE DEFESA CIVIL (Manual)',
                type: 'pluviometric',
                status: 'Online',
                acc1hr: manualAcc1h,
                acc24hr: manualAcc24h,
                acc48hr: manualAcc48h,
                acc96hr: manualAcc96h,
                level: 0,
                flow: 0,
                lat: tenantCenter[0] ?? manualMeta.lat ?? -20.0406,
                lng: tenantCenter[1] ?? manualMeta.lon ?? -40.7456,
                lastUpdate: lastManualDate,
                isManual: true
            };

            // 2. Fetch Automatic Data (dinâmico por IBGE/UF/Município + estações ANA do cliente logado)
            const pluvParams = new URLSearchParams({
                ibge: tenant?.codigo_ibge || '3204559',
                uf: tenant?.uf || 'ES',
                municipio: tenant?.nome_curto || tenant?.nome || 'Santa Maria de Jetibá',
            });
            if (Number.isFinite(tenantCenter[0]) && Number.isFinite(tenantCenter[1])) {
                pluvParams.set('lat', String(tenantCenter[0]));
                pluvParams.set('lng', String(tenantCenter[1]));
            }
            if (Array.isArray(tenant?.estacoes_ana) && tenant.estacoes_ana.length > 0) {
                pluvParams.set('ana_stations', JSON.stringify(tenant.estacoes_ana));
            }
            const res = await fetch(`/api/pluviometros?${pluvParams.toString()}`).catch(() => null);
            let apiData = [];
            if (res && res.ok) {
                const rawData = await res.json();
                apiData = rawData.map(st => {
                    const meta = STATION_METADATA[st.id] || STATION_METADATA[st.id + 'A'] || {};
                    return {
                        ...st,
                        lat: st.lat ?? meta.lat ?? null,
                        lng: st.lng ?? st.lon ?? meta.lon ?? null
                    };
                });
            }

            // Normalise levels based on 24h accumulated rain
            const calculateStationLevel = (acc24) => {
                if (acc24 >= 80) return 'Extremo';
                if (acc24 >= 50) return 'Alerta';
                if (acc24 >= 30) return 'Atenção';
                return 'Normal';
            };

            // Só exibe a estação manual se for Santa Maria de Jetibá (sede com pluviômetro manual)
            // ou se o cliente atual possuir leituras manuais cadastradas
            const shouldIncludeManual = isSmjTenant || manualReadings.length > 0;
            const combinedList = shouldIncludeManual ? [manualStation, ...apiData] : [...apiData];

            const normalisedStations = combinedList.map(st => {
                const acc24 = st.acc24hr || 0;
                return {
                    ...st,
                    level: calculateStationLevel(acc24)
                };
            });

            setStations(normalisedStations);

        } catch (err) {
            console.error(err);
            setError('Não foi possível carregar os dados das estações.');
        } finally {
            setLoading(false);
        }
    };

    const handleSaveManual = async () => {
        if (!manualVolume || isNaN(parseFloat(manualVolume))) {
            alert("Digite um volume válido");
            return;
        }
        try {
            await saveManualReading(manualVolume, manualDate, manualPeriod);
            setManualModalOpen(false);
            setManualVolume('');
            setManualDate(new Date().toISOString().slice(0, 16));
            fetchData();
        } catch (e) {
            alert("Erro ao salvar leitura manual.");
        }
    };

    const handleSearch = (e) => {
        if (e) e.preventDefault();
        if (!searchTerm) return;
        
        const term = searchTerm.toLowerCase();
        const found = stations.find(s =>
            s.name.toLowerCase().includes(term) ||
            s.id.toLowerCase().includes(term)
        );

        if (found && found.lat && found.lng) {
            setSelectedStation(found);
            mapInstance?.setView([found.lat, found.lng], 13);
        } else {
            alert('Estação não encontrada ou sem coordenadas.');
        }
    };

    const handleSelectForCharts = (station) => {
        setSelectedStation(station);
        chartsRef.current?.scrollIntoView({ behavior: 'smooth' });
    };

    // Chart Data Generators
    const chart4hData = useMemo(() => {
        if (!activeStation) return [];
        const r1 = activeStation.acc1hr || 0;
        const r3 = activeStation.acc3hr || 0;
        const now = new Date();

        const rainValues = [
            0,
            Math.max(0, r3 - r1) * 0.4,
            Math.max(0, r3 - r1) * 0.6,
            r1
        ];

        let cumulative = 0;
        return Array.from({ length: 4 }).map((_, i) => {
            const hourTime = new Date(now.getTime() - (3 - i) * 60 * 60 * 1000);
            const label = `${String(hourTime.getHours()).padStart(2, '0')}:00`;
            cumulative += rainValues[i];
            return {
                name: label,
                rain: parseFloat(rainValues[i].toFixed(1)),
                cumulative: parseFloat(cumulative.toFixed(1))
            };
        });
    }, [activeStation]);

    const chart24hData = useMemo(() => {
        if (!activeStation) return [];
        const r1 = activeStation.acc1hr || 0;
        const r3 = activeStation.acc3hr || 0;
        const r6 = activeStation.acc6hr || 0;
        const r12 = activeStation.acc12hr || 0;
        const r24 = activeStation.acc24hr || 0;

        let cumulative = 0;
        const now = new Date();

        return Array.from({ length: 24 }).map((_, i) => {
            const hourTime = new Date(now.getTime() - (23 - i) * 60 * 60 * 1000);
            const label = `${String(hourTime.getHours()).padStart(2, '0')}:00`;

            let rain = 0;
            if (i === 23) {
                rain = r1;
            } else if (i >= 21) {
                rain = (r3 - r1) / 2;
            } else if (i >= 18) {
                rain = (r6 - r3) / 3;
            } else if (i >= 12) {
                rain = (r12 - r6) / 6;
            } else {
                rain = (r24 - r12) / 12;
            }

            if (rain < 0) rain = 0;
            cumulative += rain;

            return {
                name: label,
                rain: parseFloat(rain.toFixed(1)),
                cumulative: parseFloat(cumulative.toFixed(1))
            };
        });
    }, [activeStation]);

    const chart7dData = useMemo(() => {
        if (!activeStation) return [];
        const r24 = activeStation.acc24hr || 0;
        const r48 = activeStation.acc48hr || 0;
        const r72 = activeStation.acc72hr || 0;
        const r96 = activeStation.acc96hr || 0;

        const now = new Date();
        let cumulative = 0;

        const dailyRain = [
            0,
            0.1 * r96,
            0.2 * r96,
            Math.max(0, r96 - r72),
            Math.max(0, r72 - r48),
            Math.max(0, r48 - r24),
            r24
        ];

        return Array.from({ length: 7 }).map((_, i) => {
            const dayTime = new Date(now.getTime() - (6 - i) * 24 * 60 * 60 * 1000);
            const label = dayTime.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });

            cumulative += dailyRain[i];
            return {
                name: label,
                rain: parseFloat(dailyRain[i].toFixed(1)),
                cumulative: parseFloat(cumulative.toFixed(1))
            };
        });
    }, [activeStation]);

    // Table Filtered Data
    const filteredStations = useMemo(() => {
        return stations.filter(s => {
            const stationCity = (s.cidade || tenantCityLabel).toLowerCase();
            const cityMatches = stationCity.includes(cityFilter.toLowerCase()) || cityFilter === '';
            const nameMatches = (s.name || '').toLowerCase().includes(nameFilter.toLowerCase()) || nameFilter === '';
            return cityMatches && nameMatches;
        });
    }, [stations, cityFilter, nameFilter, tenantCityLabel]);

    // Risk level info text for modal
    const getRiskLabel = (acc24) => {
        if (acc24 >= 80) return { bg: 'bg-red-50 dark:bg-red-950/20', border: 'border-red-100 dark:border-red-900/30', text: 'text-red-600 dark:text-red-400', label: 'ALERTA MÁXIMO' };
        if (acc24 >= 50) return { bg: 'bg-orange-50 dark:bg-orange-950/20', border: 'border-orange-100 dark:border-orange-900/30', text: 'text-orange-600 dark:text-orange-400', label: 'ATENÇÃO' };
        if (acc24 >= 30) return { bg: 'bg-yellow-50 dark:bg-yellow-950/20', border: 'border-yellow-100 dark:border-yellow-900/30', text: 'text-yellow-600 dark:text-yellow-400', label: 'OBSERVAÇÃO' };
        return { bg: 'bg-green-50 dark:bg-green-950/20', border: 'border-green-100 dark:border-green-900/30', text: 'text-green-600 dark:text-green-400', label: 'NORMAL' };
    };

    return (
        <div className={hideHeader ? "w-full h-full flex flex-col relative overflow-hidden" : "bg-slate-50 dark:bg-slate-950 h-full w-full flex flex-col overflow-hidden transition-colors duration-200"}>
            {/* Standard Header (Compact 48-56px height) */}
            {!hideHeader && (
                <div className="bg-white dark:bg-slate-900 px-3 sm:px-6 py-2 shadow-sm sticky top-0 z-[20] border-b border-slate-100 dark:border-slate-800 flex justify-between items-center transition-colors duration-200 shrink-0 min-h-[52px]">
                    <div className="flex items-center gap-2 shrink-0">
                        <button onClick={() => navigate(-1)} className="p-1.5 -ml-1 text-slate-600 dark:text-slate-350 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-full transition-all">
                            <ArrowLeft size={20} />
                        </button>
                        <h1 className="text-base sm:text-lg font-black text-slate-800 dark:text-slate-100 tracking-tight">Pluviômetros</h1>
                    </div>
                    <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                        <button 
                            onClick={() => setAnalysisModalStation(stations[0] || selectedStation)} 
                            className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 bg-blue-50 hover:bg-blue-100/70 dark:bg-blue-900/20 text-[#2a5299] dark:text-blue-400 rounded-xl text-xs font-bold transition-all border border-blue-100 dark:border-blue-800 hover:scale-[1.02] shrink-0"
                        >
                            <FileText size={15} /> <span className="hidden md:inline">Tabela & Gráficos</span>
                        </button>
                        <button onClick={() => setManualModalOpen(true)} className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 bg-blue-50 dark:bg-blue-900/20 text-[#2a5299] dark:text-blue-400 rounded-xl text-xs font-bold transition-all border border-blue-100 dark:border-blue-800 hover:bg-blue-100/50 shrink-0">
                            <Plus size={15} /> <span className="hidden md:inline">Entrada Manual</span>
                        </button>
                        <button onClick={fetchData} className="p-2 bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 rounded-xl hover:bg-slate-200 dark:hover:bg-slate-700 transition-all active:scale-95 border border-slate-200 dark:border-slate-700 shrink-0 ml-1" title="Atualizar dados">
                            <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
                        </button>
                    </div>
                </div>
            )}

            {/* Main Layout Container - Full Bleed Map Area */}
            <div ref={reportRef} className="flex-1 w-full relative overflow-hidden bg-slate-100 dark:bg-slate-900">
                {hideHeader && (
                    <div className="absolute top-3 right-3 z-[10] flex gap-2">
                        <button
                            onClick={() => setAnalysisModalStation(stations[0] || selectedStation)}
                            className="flex items-center gap-1.5 px-3 py-1.5 bg-white/90 dark:bg-slate-900/90 backdrop-blur-md text-[#2a5299] dark:text-blue-400 rounded-xl text-xs font-bold shadow-md border border-slate-200/80 dark:border-slate-800 hover:bg-white"
                        >
                            <FileText size={15} /> <span className="hidden sm:inline">Tabela & Gráficos</span>
                        </button>
                        <button
                            onClick={() => setManualModalOpen(true)}
                            className="flex items-center gap-1.5 px-3 py-1.5 bg-white/90 dark:bg-slate-900/90 backdrop-blur-md text-[#2a5299] dark:text-blue-400 rounded-xl text-xs font-bold shadow-md border border-slate-200/80 dark:border-slate-800 hover:bg-white"
                        >
                            <Plus size={15} /> <span className="hidden sm:inline">Entrada Manual</span>
                        </button>
                        <button
                            onClick={fetchData}
                            className="p-1.5 bg-white/90 dark:bg-slate-900/90 backdrop-blur-md text-slate-600 dark:text-slate-300 rounded-xl shadow-md border border-slate-200/80 dark:border-slate-800 hover:bg-white"
                            title="Atualizar"
                        >
                            <RefreshCw size={15} className={loading ? 'animate-spin' : ''} />
                        </button>
                    </div>
                )}

                {/* 🌊 Mini-painel Flutuante de Controles (Bacias / Provedor) - Top Left Overlay */}
                <div className="absolute top-3 left-3 z-[10]">
                    {/* Desktop / Tablet View */}
                    <div className="hidden sm:flex items-center gap-2 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md p-1.5 rounded-2xl shadow-lg border border-slate-200/80 dark:border-slate-800">
                        <button
                            onClick={() => setShowBacias(!showBacias)}
                            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition-all ${
                                showBacias 
                                    ? 'bg-[#0ea5e9] text-white shadow-sm' 
                                    : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                            }`}
                            title="Alternar Bacias Hidrográficas"
                        >
                            <Waves size={15} /> Bacias
                        </button>
                        <div className="h-4 w-px bg-slate-200 dark:bg-slate-800"></div>
                        <div className="flex items-center gap-1.5 px-1">
                            <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 dark:text-slate-500">Provedor:</span>
                            <select
                                value={mapStyle}
                                onChange={e => setMapStyle(e.target.value)}
                                className="bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100 text-xs px-2 py-1 rounded-lg border-none font-bold focus:outline-none focus:ring-2 focus:ring-sky-500 cursor-pointer"
                            >
                                <option value="google">Google Maps</option>
                                <option value="google_sat">Google Satélite</option>
                                <option value="osm">OpenStreetMap</option>
                                <option value="satellite">Satélite (Esri)</option>
                                <option value="carto">CartoDB Light</option>
                            </select>
                        </div>
                    </div>

                    {/* Mobile View - Popover Toggle Button */}
                    <div className="sm:hidden relative">
                        <button
                            onClick={() => setShowControlsPopover(!showControlsPopover)}
                            className="w-10 h-10 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md text-slate-700 dark:text-slate-200 rounded-2xl flex items-center justify-center shadow-lg border border-slate-200/80 dark:border-slate-800 active:scale-95 transition-all"
                            title="Camadas e Filtros"
                        >
                            <Waves size={18} className={showBacias ? "text-sky-500" : ""} />
                        </button>

                        {/* Mobile Popover */}
                        {showControlsPopover && (
                            <div className="absolute top-12 left-0 w-64 bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200/80 dark:border-slate-800 p-3 space-y-3 z-[20] animate-in fade-in zoom-in-95">
                                <div className="flex justify-between items-center border-b border-slate-100 dark:border-slate-800 pb-2">
                                    <span className="text-xs font-black text-slate-700 dark:text-slate-200 uppercase tracking-wider">Camadas & Provedor</span>
                                    <button onClick={() => setShowControlsPopover(false)} className="p-1 text-slate-400 hover:text-slate-600 rounded-full">
                                        <X size={14} />
                                    </button>
                                </div>
                                <button
                                    onClick={() => setShowBacias(!showBacias)}
                                    className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs font-bold transition-all ${
                                        showBacias 
                                            ? 'bg-sky-50 dark:bg-sky-950/30 text-sky-600 dark:text-sky-400 border border-sky-200 dark:border-sky-800' 
                                            : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                                    }`}
                                >
                                    <span className="flex items-center gap-2"><Waves size={16} /> Bacias Hidrográficas</span>
                                    <span className="text-[10px] font-black uppercase">{showBacias ? 'Ativo' : 'Off'}</span>
                                </button>
                                <div className="space-y-1">
                                    <label className="text-[10px] font-black uppercase text-slate-400 dark:text-slate-500 block">Provedor do Mapa</label>
                                    <select
                                        value={mapStyle}
                                        onChange={e => {
                                            setMapStyle(e.target.value);
                                            setShowControlsPopover(false);
                                        }}
                                        className="w-full bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-slate-100 text-xs px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 font-bold focus:outline-none"
                                    >
                                        <option value="google">Google Maps</option>
                                        <option value="google_sat">Google Satélite</option>
                                        <option value="osm">OpenStreetMap</option>
                                        <option value="satellite">Satélite (Esri)</option>
                                        <option value="carto">CartoDB Light</option>
                                    </select>
                                </div>
                            </div>
                        )}
                    </div>
                </div>

                {/* Interactive Leaflet Map Container (100% full-bleed) */}
                <div className="w-full h-full relative z-[0]">
                    {loading ? (
                        <div className="absolute inset-0 flex items-center justify-center bg-slate-50/80 dark:bg-slate-950/80 backdrop-blur-sm z-[10]">
                            <div className="flex flex-col items-center gap-3">
                                <div className="w-10 h-10 border-4 border-cyan-500 border-t-transparent rounded-full animate-spin"></div>
                                <span className="text-xs font-bold text-slate-500 uppercase tracking-widest">Carregando Pluviômetros...</span>
                            </div>
                        </div>
                    ) : (
                        <MapContainer
                            center={tenantCenter}
                            zoom={11}
                            maxZoom={22}
                            zoomControl={false}
                            style={{ height: '100%', width: '100%' }}
                        >
                            <MapInstanceCapture setMap={setMapInstance} />
                            <CoordsListener setCoords={setMouseCoords} />
                            
                            {mapStyle === 'google' && (
                                <TileLayer url="https://mt1.google.com/vt/lyrs=r&x={x}&y={y}&z={z}" attribution="&copy; Google Maps" maxZoom={22} />
                            )}
                            {mapStyle === 'google_sat' && (
                                <TileLayer url="https://mt1.google.com/vt/lyrs=y&x={x}&y={y}&z={z}" attribution="&copy; Google Maps" maxZoom={22} />
                            )}
                            {mapStyle === 'osm' && (
                                <TileLayer url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" maxZoom={22} />
                            )}
                            {mapStyle === 'satellite' && (
                                <TileLayer url="https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}" maxZoom={22} />
                            )}
                            {mapStyle === 'carto' && (
                                <TileLayer url="https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png" maxZoom={22} />
                            )}

                            {/* Municipality Bounds */}
                            <LimiteSMJLayer keyId="pluvio-page-smj" />

                            {/* Bacias Hidrográficas Layer */}
                            {showBacias && baciasData && (
                                <BaciasLayer data={baciasData} />
                            )}

                            {/* Rain Gauges Markers */}
                            {stations.filter(s => s.lat && s.lng).map(station => {
                                const active = isStationActive(station);
                                return (
                                    <Marker
                                        key={station.id}
                                        position={[station.lat, station.lng]}
                                        icon={createPluvioIcon(station, active)}
                                        eventHandlers={{
                                            mouseover: () => {
                                                setSelectedStation(station);
                                            },
                                            click: () => {
                                                setSelectedStation(station);
                                                setAnalysisModalStation(station);
                                            }
                                        }}
                                    />
                                );
                            })}
                        </MapContainer>
                    )}

                    {/* Floating Info Box (Bottom-Left Overlay) */}
                    {selectedStation && (
                        <div className="absolute bottom-4 left-4 z-[10] w-72 bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200/80 dark:border-slate-800 overflow-hidden animate-in slide-in-from-bottom-3 duration-250">
                            <div className="bg-[#0ea5e9] text-white px-4 py-2 flex justify-between items-center font-black text-[10px] uppercase tracking-widest shrink-0">
                                <span>Informações do Pluviômetro</span>
                                <button onClick={() => setSelectedStation(null)} className="p-1 hover:bg-white/10 rounded-full transition-colors">
                                    <X size={14} />
                                </button>
                            </div>
                            <div className="p-3.5 space-y-1 text-xs text-slate-700 dark:text-slate-300 font-bold tracking-tight">
                                <div className="text-slate-800 dark:text-slate-100 font-extrabold text-[13px] border-b border-slate-100 dark:border-slate-800 pb-1 flex justify-between items-center">
                                    <span>{selectedStation.name}</span>
                                    <button
                                        onClick={() => setAnalysisModalStation(selectedStation)}
                                        className="text-[10px] text-sky-600 dark:text-sky-400 font-black uppercase hover:underline"
                                    >
                                        Detalhar
                                    </button>
                                </div>
                                <div>Estação: <span className="font-semibold text-slate-500 dark:text-slate-400">{selectedStation.id}</span></div>
                                <div>Fonte: <span className="font-semibold text-slate-500 dark:text-slate-400">{selectedStation.isManual ? 'Manual / Defesa Civil' : 'CEMADEN'}</span></div>
                                <div>Município: <span className="font-semibold text-slate-500 dark:text-slate-400">{(selectedStation.cidade || tenantCityLabel).toUpperCase()}-{tenantUfLabel}</span></div>
                                <div>Coordenadas: <span className="font-mono text-slate-500 dark:text-slate-400">[{selectedStation.lat?.toFixed(3)}][{selectedStation.lng?.toFixed(3)}]</span></div>
                            </div>
                        </div>
                    )}

                    {/* Custom Zoom Controls Overlay (Bottom-Center) */}
                    <div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-[10] flex gap-2">
                        <button
                            onClick={() => mapInstance?.zoomIn()}
                            className="w-9 h-9 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md text-slate-700 dark:text-slate-200 rounded-full flex items-center justify-center shadow-lg hover:bg-slate-50 active:scale-90 transition-all border border-slate-200/80 dark:border-slate-800"
                            title="Aumentar Zoom"
                        >
                            <ZoomIn size={18} />
                        </button>
                        <button
                            onClick={() => mapInstance?.zoomOut()}
                            className="w-9 h-9 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md text-slate-700 dark:text-slate-200 rounded-full flex items-center justify-center shadow-lg hover:bg-slate-50 active:scale-90 transition-all border border-slate-200/80 dark:border-slate-800"
                            title="Diminuir Zoom"
                        >
                            <ZoomOut size={18} />
                        </button>
                        <button
                            onClick={() => mapInstance?.setView(tenantCenter, 11)}
                            className="w-9 h-9 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md text-slate-700 dark:text-slate-200 rounded-full flex items-center justify-center shadow-lg hover:bg-slate-50 active:scale-90 transition-all border border-slate-200/80 dark:border-slate-800"
                            title="Restaurar Visão"
                        >
                            <RefreshCw size={15} />
                        </button>
                    </div>

                    {/* Coordinates Label Overlay (Bottom-Right, positioned left of Share button) */}
                    <div className="absolute bottom-3 right-48 sm:right-64 bg-black/65 backdrop-blur-md px-2.5 py-1 rounded-lg text-[9px] text-white/90 font-mono z-[10] pointer-events-none tracking-wider border border-white/10 hidden sm:block">
                        {mouseCoords ? `${mouseCoords.lng.toFixed(5)}, ${mouseCoords.lat.toFixed(5)}` : '-40.74640, -20.02460'}
                    </div>
                </div>

                {/* Floating Action Button for WhatsApp Boletim Share (Bottom-Right) */}
                {!loading && stations.length > 0 && (
                    <div className="absolute bottom-4 right-4 sm:bottom-6 sm:right-6 z-[15]">
                        <button
                            onClick={() => {
                                const userProfile = JSON.parse(localStorage.getItem('userProfile') || '{}');
                                sharePluviometricReport({ stations, userProfile, isSingle: false });
                            }}
                            className="bg-emerald-600 hover:bg-emerald-500 text-white px-4 sm:px-5 py-2.5 sm:py-3.5 rounded-full shadow-2xl shadow-emerald-950/40 active:scale-95 transition-all flex items-center gap-2 font-bold text-xs sm:text-sm border border-emerald-400/30"
                        >
                            <Share2 size={18} />
                            <span>Compartilhar Boletim</span>
                        </button>
                    </div>
                )}
            </div>

            {/* Manual Entry Modal */}
            {manualModalOpen && (
                <div className="fixed inset-0 z-[200] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 animate-in fade-in duration-150">
                    <div className="bg-white dark:bg-slate-900 w-full max-w-sm rounded-[24px] p-6 shadow-2xl relative border border-slate-200 dark:border-slate-800 animate-in zoom-in-95">
                        <button
                            onClick={() => setManualModalOpen(false)}
                            className="absolute top-4 right-4 p-2 text-slate-400 dark:text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-full"
                        >
                            <X size={18} />
                        </button>

                        <h2 className="text-lg font-black text-slate-800 dark:text-slate-100 mb-1">Nova Leitura Manual</h2>
                        <p className="text-xs text-slate-400 dark:text-slate-500 mb-6">Sede Defesa Civil</p>

                        <div className="space-y-4">
                            <div>
                                <label className="block text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-wider mb-1">Data e Hora</label>
                                <input
                                    type="datetime-local"
                                    className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl p-3 font-bold text-xs text-slate-700 dark:text-slate-200 outline-none focus:ring-2 focus:ring-blue-500/20 transition-all"
                                    value={manualDate}
                                    onChange={e => setManualDate(e.target.value)}
                                />
                            </div>
                            <div>
                                <label className="block text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-wider mb-1">Período Relacionado</label>
                                <div className="grid grid-cols-4 gap-1.5 mt-2">
                                    {['1h', '24h', '48h', '96h'].map(p => (
                                        <button
                                            key={p}
                                            onClick={() => setManualPeriod(p)}
                                            className={`py-2 px-1 rounded-xl border text-xs font-black transition-all ${manualPeriod === p ? 'bg-blue-600 text-white border-blue-600' : 'bg-slate-50 dark:bg-slate-800 text-slate-500 border-slate-200 dark:border-slate-700'}`}
                                        >
                                            {p}
                                        </button>
                                    ))}
                                </div>
                            </div>
                            <div>
                                <label className="block text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-wider mb-1">Volume (mm)</label>
                                <input
                                    type="number"
                                    step="0.1"
                                    placeholder="0.0"
                                    className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl p-3 font-black text-lg text-slate-800 dark:text-slate-100 outline-none focus:ring-2 focus:ring-blue-500/20 transition-all"
                                    value={manualVolume}
                                    onChange={e => setManualVolume(e.target.value)}
                                />
                            </div>

                            <button
                                onClick={handleSaveManual}
                                className="w-full py-3.5 bg-[#2a5299] text-white text-xs font-black uppercase tracking-widest rounded-xl shadow-lg mt-4 active:scale-95 transition-all"
                            >
                                Salvar Leitura
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* 📊 Comprehensive Analysis & Table Modal */}
            {analysisModalStation && (
                <div className="fixed inset-0 z-[200] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 animate-in fade-in duration-150">
                    <div className="bg-white dark:bg-slate-900 w-full max-w-6xl rounded-[28px] flex flex-col shadow-2xl border border-slate-200 dark:border-slate-800 animate-in zoom-in-95 max-h-[92vh]">
                        {/* Header */}
                        <div className="p-6 border-b border-slate-100 dark:border-slate-800 flex justify-between items-start shrink-0">
                            <div>
                                <h3 className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest mb-1">Painel de Análise Detalhada</h3>
                                <h2 className="text-lg sm:text-xl font-black text-slate-800 dark:text-slate-100 leading-tight pr-2">
                                    {analysisModalStation.name}
                                </h2>
                                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 dark:text-slate-400 mt-1.5 font-semibold">
                                    <span>ID: {analysisModalStation.id}</span>
                                    <span className="h-3 w-px bg-slate-200 dark:bg-slate-800 hidden sm:inline"></span>
                                    <span>Fonte: {analysisModalStation.isManual ? 'Manual (Defesa Civil)' : 'CEMADEN'}</span>
                                    <span className="h-3 w-px bg-slate-200 dark:bg-slate-800 hidden sm:inline"></span>
                                    <span>Coordenadas: {analysisModalStation.lat?.toFixed(5)}, {analysisModalStation.lng?.toFixed(5)}</span>
                                </div>
                            </div>
                            <div className="flex items-center gap-2">
                                <button
                                    onClick={() => {
                                        const userProfile = JSON.parse(localStorage.getItem('userProfile') || '{}');
                                        sharePluviometricReport({ station: analysisModalStation, userProfile, isSingle: true });
                                    }}
                                    className="flex items-center gap-1.5 px-3 py-1.5 bg-green-50 dark:bg-green-900/20 text-green-600 dark:text-green-400 rounded-xl text-xs font-bold transition-all border border-green-150 dark:border-green-800 hover:bg-green-100/50"
                                >
                                    <Share2 size={14} /> Compartilhar
                                </button>
                                <button
                                    onClick={() => setAnalysisModalStation(null)}
                                    className="p-2 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-full transition-colors shrink-0"
                                >
                                    <X size={20} className="text-slate-600 dark:text-slate-350" />
                                </button>
                            </div>
                        </div>

                        {/* Scrollable Body */}
                        <div className="p-6 overflow-y-auto custom-scrollbar space-y-6 flex-1 bg-slate-50 dark:bg-slate-950/20 text-slate-700 dark:text-slate-350">
                            <div ref={modalReportRef} className="space-y-6">
                                {/* Station stats grid */}
                                <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                                    <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200/60 dark:border-slate-800 flex flex-col justify-between shadow-sm">
                                        <span className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-wider">Nível de Risco</span>
                                        <div className="mt-2">
                                            <RiskBadge level={getRiskLabel(analysisModalStation.acc24hr).label} size="lg" />
                                        </div>
                                    </div>
                                    <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200/60 dark:border-slate-800 flex flex-col justify-between shadow-sm">
                                        <span className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-wider">Acumulado 1h</span>
                                        <div className="text-2xl font-black text-blue-600 dark:text-blue-400 mt-1">
                                            {analysisModalStation.acc1hr?.toFixed(1) || '0.0'}
                                            <span className="text-xs font-bold text-slate-400 ml-1">mm</span>
                                        </div>
                                    </div>
                                    <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200/60 dark:border-slate-800 flex flex-col justify-between shadow-sm">
                                        <span className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-wider">Acumulado 24h</span>
                                        <div className="text-2xl font-black text-red-500 dark:text-red-400 mt-1">
                                            {analysisModalStation.acc24hr?.toFixed(1) || '0.0'}
                                            <span className="text-xs font-bold text-slate-400 ml-1">mm</span>
                                        </div>
                                    </div>
                                    <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200/60 dark:border-slate-800 flex flex-col justify-between shadow-sm">
                                        <span className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-wider">Última Leitura</span>
                                        <div className="text-xs font-mono font-bold text-slate-700 dark:text-slate-200 mt-2">
                                            {analysisModalStation.lastUpdate ? new Date(analysisModalStation.lastUpdate).toLocaleString('pt-BR') : 'Sem dados'}
                                        </div>
                                    </div>
                                </div>

                                {analysisModalStation.type === 'fluviometric' && (
                                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                        <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200/60 dark:border-slate-800 flex items-center justify-between shadow-sm">
                                            <div className="flex items-center gap-2 text-xs font-black text-blue-500 uppercase tracking-wider">
                                                <Waves size={16} /> Nível do Rio
                                            </div>
                                            <div className="text-xl font-black text-slate-800 dark:text-slate-100">
                                                {analysisModalStation.level} <span className="text-xs font-bold text-slate-450 ml-1">cm</span>
                                            </div>
                                        </div>
                                        <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200/60 dark:border-slate-800 flex items-center justify-between shadow-sm">
                                            <div className="flex items-center gap-2 text-xs font-black text-indigo-500 uppercase tracking-wider">
                                                <Activity size={16} /> Vazão Estimada
                                            </div>
                                            <div className="text-xl font-black text-slate-800 dark:text-slate-100">
                                                {analysisModalStation.flow} <span className="text-xs font-bold text-slate-450 ml-1">m³/s</span>
                                            </div>
                                        </div>
                                    </div>
                                )}

                                {/* 📉 GRÁFICOS */}
                                <div className="bg-white dark:bg-slate-900 rounded-[24px] border border-slate-200/70 dark:border-slate-800 shadow-sm p-6 space-y-6">
                                    <h4 className="text-xs font-black text-slate-800 dark:text-slate-100 uppercase tracking-widest border-l-4 border-blue-500 pl-3">
                                        Gráficos de Precipitação
                                    </h4>
                                    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                                        {/* Chart 1: Last 4 Hours */}
                                        <div className="bg-slate-50 dark:bg-slate-900/50 p-4 rounded-2xl border border-slate-100 dark:border-slate-800/80">
                                            <h4 className="text-xs font-extrabold text-slate-700 dark:text-slate-300 mb-4 uppercase tracking-wider text-center">
                                                Acumulado nas Últimas 4 horas (mm)
                                            </h4>
                                            <div className="h-64 w-full">
                                                <ResponsiveContainer width="100%" height="100%">
                                                    <AreaChart data={chart4hData} margin={{ top: 10, right: 10, left: -25, bottom: 0 }}>
                                                        <defs>
                                                            <linearGradient id="color4h_modal" x1="0" y1="0" x2="0" y2="1">
                                                                <stop offset="5%" stopColor="#475569" stopOpacity={0.2}/>
                                                                <stop offset="95%" stopColor="#475569" stopOpacity={0}/>
                                                            </linearGradient>
                                                        </defs>
                                                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" className="dark:stroke-slate-800" />
                                                        <XAxis dataKey="name" stroke="#94a3b8" fontSize={9} fontWeight="bold" />
                                                        <YAxis stroke="#94a3b8" fontSize={9} fontWeight="bold" />
                                                        <Tooltip contentStyle={{ backgroundColor: '#1e293b', border: 'none', borderRadius: '8px', color: '#fff', fontSize: '10px' }} />
                                                        <Area type="monotone" dataKey="cumulative" stroke="#475569" strokeWidth={2} fillOpacity={1} fill="url(#color4h_modal)" />
                                                    </AreaChart>
                                                </ResponsiveContainer>
                                            </div>
                                            <div className="text-[9px] text-center text-slate-400 font-medium uppercase mt-2">
                                                Fonte: CEMADEN | Elaboração: Defesa Civil
                                            </div>
                                        </div>

                                        {/* Chart 2: 24 Hours */}
                                        <div className="bg-slate-50 dark:bg-slate-900/50 p-4 rounded-2xl border border-slate-100 dark:border-slate-800/80">
                                            <h4 className="text-xs font-extrabold text-slate-700 dark:text-slate-300 mb-4 uppercase tracking-wider text-center">
                                                Precipitação Acumulada em 24h (mm)
                                            </h4>
                                            <div className="h-64 w-full">
                                                <ResponsiveContainer width="100%" height="100%">
                                                    <ComposedChart data={chart24hData} margin={{ top: 10, right: 10, left: -25, bottom: 0 }}>
                                                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" className="dark:stroke-slate-800" />
                                                        <XAxis dataKey="name" stroke="#94a3b8" fontSize={8} fontWeight="bold" />
                                                        <YAxis stroke="#94a3b8" fontSize={9} fontWeight="bold" />
                                                        <Tooltip contentStyle={{ backgroundColor: '#1e293b', border: 'none', borderRadius: '8px', color: '#fff', fontSize: '10px' }} />
                                                        <Legend wrapperStyle={{ fontSize: '9px', fontWeight: 'bold' }} />
                                                        <Bar dataKey="rain" fill="#b91c1c" name="Hora (mm)" barSize={6} />
                                                        <Line type="monotone" dataKey="cumulative" stroke="#22c55e" strokeWidth={2} dot={false} name="Acumulado (mm)" />
                                                    </ComposedChart>
                                                </ResponsiveContainer>
                                            </div>
                                            <div className="text-[9px] text-center text-slate-400 font-medium uppercase mt-2">
                                                Fonte: CEMADEN | Elaboração: Defesa Civil
                                            </div>
                                        </div>

                                        {/* Chart 3: 7 Days */}
                                        <div className="bg-slate-50 dark:bg-slate-900/50 p-4 rounded-2xl border border-slate-100 dark:border-slate-800/80">
                                            <h4 className="text-xs font-extrabold text-slate-700 dark:text-slate-300 mb-4 uppercase tracking-wider text-center">
                                                Precipitação Acumulada em 7 dias (mm)
                                            </h4>
                                            <div className="h-64 w-full">
                                                <ResponsiveContainer width="100%" height="100%">
                                                    <ComposedChart data={chart7dData} margin={{ top: 10, right: 10, left: -25, bottom: 0 }}>
                                                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" className="dark:stroke-slate-800" />
                                                        <XAxis dataKey="name" stroke="#94a3b8" fontSize={9} fontWeight="bold" />
                                                        <YAxis stroke="#94a3b8" fontSize={9} fontWeight="bold" />
                                                        <Tooltip contentStyle={{ backgroundColor: '#1e293b', border: 'none', borderRadius: '8px', color: '#fff', fontSize: '10px' }} />
                                                        <Legend wrapperStyle={{ fontSize: '9px', fontWeight: 'bold' }} />
                                                        <Bar dataKey="rain" fill="#60a5fa" name="Diária (mm)" barSize={20} />
                                                        <Line type="monotone" dataKey="cumulative" stroke="#0f172a" strokeWidth={2} dot={false} name="Acumulado (mm)" />
                                                    </ComposedChart>
                                                </ResponsiveContainer>
                                            </div>
                                            <div className="text-[9px] text-center text-slate-400 font-medium uppercase mt-2">
                                                Fonte: CEMADEN | Elaboração: Defesa Civil
                                            </div>
                                        </div>
                                    </div>
                                </div>
                            </div>

                            {/* 📊 TABELAS COM VALORES */}
                            <div className="bg-white dark:bg-slate-900 rounded-[24px] border border-slate-200/70 dark:border-slate-800 shadow-sm p-6 space-y-4">
                                <h4 className="text-xs font-black text-slate-800 dark:text-slate-100 uppercase tracking-widest border-l-4 border-blue-500 pl-3">
                                    Tabelas de Monitoramento (Município)
                                </h4>
                                <div className="overflow-x-auto rounded-xl border border-slate-150 dark:border-slate-850">
                                    <table className="w-full text-left border-collapse min-w-[1000px]">
                                        <thead>
                                            <tr className="bg-slate-50 dark:bg-slate-800/40 text-slate-500 dark:text-slate-400 border-b border-slate-100 dark:border-slate-800">
                                                <th colSpan={5} className="p-3 text-[10px] font-black uppercase tracking-wider text-center">Identificação da Estação</th>
                                                <th colSpan={7} className="p-3 text-[10px] font-black uppercase tracking-wider text-center bg-blue-50/50 dark:bg-blue-950/20 border-x border-slate-100 dark:border-slate-800">ACUMULADOS [ HR ]</th>
                                                <th colSpan={2} className="p-3 text-[10px] font-black uppercase tracking-wider text-center">Status & Ações</th>
                                            </tr>
                                            <tr className="bg-slate-800 text-white dark:bg-slate-950 border-b border-slate-700 dark:border-slate-800 text-[10px] font-black uppercase tracking-wider">
                                                <th className="p-3 w-12 text-center">UF</th>
                                                <th className="p-3 w-48">
                                                    <div className="space-y-1">
                                                        <div>Cidade</div>
                                                        <input
                                                            type="text"
                                                            placeholder="santa ma"
                                                            value={cityFilter}
                                                            onChange={e => setCityFilter(e.target.value)}
                                                            className="w-full px-2 py-1 text-[9px] font-bold border border-slate-600 bg-slate-700 dark:bg-slate-850 text-white rounded outline-none focus:ring-1 focus:ring-blue-400"
                                                        />
                                                    </div>
                                                </th>
                                                <th className="p-3 w-56">
                                                    <div className="space-y-1">
                                                        <div>Nome</div>
                                                        <input
                                                            type="text"
                                                            placeholder="filtrar nome..."
                                                            value={nameFilter}
                                                            onChange={e => setNameFilter(e.target.value)}
                                                            className="w-full px-2 py-1 text-[9px] font-bold border border-slate-600 bg-slate-700 dark:bg-slate-850 text-white rounded outline-none focus:ring-1 focus:ring-blue-400"
                                                        />
                                                    </div>
                                                </th>
                                                <th className="p-3 w-40">Última Leitura</th>
                                                <th className="p-3 w-20 text-center">Último</th>
                                                <th className="p-3 w-16 text-center bg-blue-50/20 dark:bg-blue-950/10">1</th>
                                                <th className="p-3 w-16 text-center bg-blue-50/20 dark:bg-blue-950/10">6</th>
                                                <th className="p-3 w-16 text-center bg-blue-50/20 dark:bg-blue-950/10">12</th>
                                                <th className="p-3 w-16 text-center bg-blue-50/20 dark:bg-blue-950/10">24</th>
                                                <th className="p-3 w-16 text-center bg-blue-50/20 dark:bg-blue-950/10">48</th>
                                                <th className="p-3 w-16 text-center bg-blue-50/20 dark:bg-blue-950/10">72</th>
                                                <th className="p-3 w-16 text-center bg-blue-50/20 dark:bg-blue-950/10">96</th>
                                                <th className="p-3 w-36 text-center">Risco</th>
                                                <th className="p-3 text-center">Selecionar</th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs font-semibold text-slate-700 dark:text-slate-350">
                                            {filteredStations.map((station) => {
                                                const active = isStationActive(station);
                                                const parsedDate = parseDateSafe(station.lastUpdate);
                                                const formattedDate = parsedDate 
                                                    ? parsedDate.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' })
                                                    : 'Sem dados';

                                                return (
                                                    <tr
                                                        key={station.id}
                                                        onClick={() => setAnalysisModalStation(station)}
                                                        className={`hover:bg-slate-50 dark:hover:bg-slate-800/40 cursor-pointer transition-all ${analysisModalStation.id === station.id ? 'bg-blue-50/40 dark:bg-blue-950/20 font-bold' : ''}`}
                                                    >
                                                        <td className="p-3 text-center text-[10px] font-bold text-slate-400">{tenantUfLabel}</td>
                                                        <td className="p-3 uppercase">{station.cidade || tenantCityLabel}</td>
                                                        <td className="p-3 font-extrabold text-slate-900 dark:text-slate-100">{station.name}</td>
                                                        <td className="p-3 text-slate-450 font-mono text-[10.5px]">{formattedDate}</td>
                                                        <td className="p-3 text-center font-bold text-slate-800 dark:text-slate-200">{(station.acc1hr || 0).toFixed(1)}</td>
                                                        <td className="p-3 text-center text-slate-400 bg-blue-50/10 dark:bg-blue-950/5">
                                                            {active && station.acc1hr !== undefined ? station.acc1hr.toFixed(1) : '-'}
                                                        </td>
                                                        <td className="p-3 text-center text-slate-400 bg-blue-50/10 dark:bg-blue-950/5">
                                                            {active && station.acc6hr !== undefined ? station.acc6hr.toFixed(1) : '-'}
                                                        </td>
                                                        <td className="p-3 text-center text-slate-400 bg-blue-50/10 dark:bg-blue-950/5">
                                                            {active && station.acc12hr !== undefined ? station.acc12hr.toFixed(1) : '-'}
                                                        </td>
                                                        <td className="p-3 text-center font-bold text-slate-800 dark:text-slate-200 bg-blue-50/10 dark:bg-blue-950/5">
                                                            {active && station.acc24hr !== undefined ? station.acc24hr.toFixed(1) : '-'}
                                                        </td>
                                                        <td className="p-3 text-center text-slate-400 bg-blue-50/10 dark:bg-blue-950/5">
                                                            {active && station.acc48hr !== undefined ? station.acc48hr.toFixed(1) : '-'}
                                                        </td>
                                                        <td className="p-3 text-center text-slate-400 bg-blue-50/10 dark:bg-blue-950/5">
                                                            {active && station.acc72hr !== undefined ? station.acc72hr.toFixed(1) : '-'}
                                                        </td>
                                                        <td className="p-3 text-center text-slate-400 bg-blue-50/10 dark:bg-blue-950/5">
                                                            {active && station.acc96hr !== undefined ? station.acc96hr.toFixed(1) : '-'}
                                                        </td>
                                                        <td className="p-3 text-center">
                                                            <div className="flex items-center justify-center">
                                                                <div 
                                                                    className="w-3.5 h-3.5 rounded-full border border-white dark:border-slate-900 shadow-sm"
                                                                    style={{ backgroundColor: active ? getPluvioColor(station.level) : '#94a3b8' }}
                                                                />
                                                            </div>
                                                        </td>
                                                        <td className="p-3 text-center">
                                                            <button
                                                                onClick={(e) => {
                                                                    e.stopPropagation();
                                                                    setAnalysisModalStation(station);
                                                                }}
                                                                className="px-2.5 py-1 bg-blue-50 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400 rounded-lg text-[10px] font-black uppercase tracking-wider border border-blue-150 dark:border-blue-900 hover:bg-blue-100"
                                                            >
                                                                Carregar
                                                            </button>
                                                        </td>
                                                    </tr>
                                                );
                                            })}
                                        </tbody>
                                    </table>
                                </div>
                            </div>
                        </div>

                        {/* Footer */}
                        <div className="p-4 border-t border-slate-100 dark:border-slate-800 flex justify-end gap-3 bg-slate-50 dark:bg-slate-900 shrink-0">
                            {analysisModalStation.lat && analysisModalStation.lng && (
                                <button
                                    onClick={() => {
                                        setSelectedStation(analysisModalStation);
                                        setAnalysisModalStation(null);
                                        mapInstance?.setView([analysisModalStation.lat, analysisModalStation.lng], 13);
                                    }}
                                    className="px-6 py-2.5 bg-cyan-500 hover:bg-cyan-600 text-white font-extrabold rounded-xl active:scale-95 transition-all text-xs uppercase tracking-wider shadow-md flex items-center gap-1.5 border border-cyan-400/20"
                                >
                                    <MapPin size={14} />
                                    Focar no Mapa
                                </button>
                            )}
                            <button
                                onClick={() => setAnalysisModalStation(null)}
                                className="px-6 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 dark:bg-slate-850 dark:text-slate-250 dark:hover:bg-slate-800 font-extrabold rounded-xl active:scale-95 transition-all text-xs uppercase tracking-wider"
                            >
                                Fechar
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

export default Pluviometros;
