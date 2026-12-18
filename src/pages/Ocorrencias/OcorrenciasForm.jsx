import React, { useState, useEffect, useContext, useRef } from 'react';
import NortisQuickSearch from '../../components/NortisQuickSearch';
import RichTextEditor from '../../components/Editor/RichTextEditor';
import { useNavigate, useParams } from 'react-router-dom';
import {
    ArrowLeft, Save, MapPin, Share2, Camera, ShieldAlert,
    ChevronDown, ChevronUp, CheckCircle, Plus, Minus, FileText, Share,
    Edit2, Trash2, ChevronLeft, ChevronRight, X, Download, Sparkles, Search, FileUp, AlertCircle, Printer, Calendar, Clock
} from 'lucide-react';
import FileInput from '../../components/FileInput';
import ImageEditor from '../../components/ImageEditor';
import SignaturePadComp from '../../components/SignaturePad';
import DespachoModal from '../../components/DespachoModal';
import { generateDespachoPDF } from '../../utils/despachoGenerator';
import { extractMetadata, compressImage } from '../../utils/imageOptimizer';
import { saveOcorrenciaLocal, getOcorrenciaById, INITIAL_OCORRENCIA_STATE } from '../../services/ocorrenciasDb';
import { initDB, saveDespachoOffline, getDespachosByVistoriaId, deleteDespachoLocal } from '../../services/db';
import { supabase } from '../../services/supabase';
import { useToast } from '../../components/ToastNotification';
import { UserContext } from '../../App';
import { useLocalidades } from '../../hooks/useLocalidades';
import { useTenant } from '../../contexts/TenantContext';
import EvidenceGallery from '../../components/Evidencias/EvidenceGallery';
import { isEvidenceV2Enabled } from '../../services/evidencias/evidenceTypes';

// CONSTANTS & OPTIONS
const ORGAOS_OPTIONS = ['Defesa Civil', 'Bombeiros', 'SECOBR', 'Agropecuária', 'Saúde', 'Assistência Social', 'Outro'];
const TIPO_OCORRENCIA_OPTIONS = [
    'Deslizamento de terra', 'Alagamento', 'Queda de árvore',
    'Rachadura/trinca em edificação', 'Erosão', 'Risco de desabamento',
    'Desabamento de imóvel', 'Queda de muro', 'Interdição de via', 'Outros'
];
const NIVEL_GRAVIDADE_OPTIONS = ['Baixo', 'Médio', 'Alto', 'Iminente'];
const SITUACAO_OBSERVADA_OPTIONS = ['Estabilizado', 'Em Evolução', 'Ativo', 'Em Monitoramento'];
const DESCRICAO_CHIPS = [
    'Sem risco aparente', 'Risco estrutural', 'Risco geológico', 'Área isolada',
    'Família desalojada', 'Família desabrigada', 'Lona fornecida', 'Cesta básica fornecida'
];

const toInputDate = (val) => {
    if (!val) return '';
    const str = String(val).trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(str)) return str;
    if (/^\d{2}\/\d{2}\/\d{4}$/.test(str)) {
        const [d, m, y] = str.split('/');
        return `${y}-${m}-${d}`;
    }
    const parsed = new Date(str);
    if (!isNaN(parsed.getTime())) {
        const y = parsed.getFullYear();
        const m = String(parsed.getMonth() + 1).padStart(2, '0');
        const d = String(parsed.getDate()).padStart(2, '0');
        return `${y}-${m}-${d}`;
    }
    return '';
};

const SearchableInput = ({
    label,
    value,
    onChange,
    options,
    placeholder,
    icon: IconComponent,
    labelClasses,
    inputClasses
}) => {
    const [search, setSearch] = useState('');
    const [isOpen, setIsOpen] = useState(false);

    const filteredOptions = (options || []).filter(opt =>
        opt && typeof opt === 'string' && opt.toLowerCase().includes((search || '').toLowerCase())
    );

    return (
        <div className="relative">
            <label className={labelClasses}>{label}</label>
            <div className="relative group">
                {IconComponent && <IconComponent size={20} className="absolute left-4 top-1/2 -translate-y-1/2 text-blue-600 dark:text-blue-400" />}
                <div
                    onClick={() => setIsOpen(true)}
                    className={`${inputClasses} ${IconComponent ? 'pl-12' : ''} cursor-pointer min-h-[56px] flex items-center justify-between pr-4`}
                >
                    <span className={value ? 'text-slate-800' : 'text-slate-400'}>
                        {value || placeholder}
                    </span>
                    <Search size={16} className="text-slate-300" />
                </div>
            </div>

            {isOpen && (
                <div className="fixed inset-0 z-[100] bg-black/60 backdrop-blur-sm flex flex-col p-4 animate-in fade-in duration-200">
                    <div className="bg-white border border-slate-200 w-full max-w-xl mx-auto flex flex-col max-h-[85vh] overflow-hidden shadow-2xl rounded-2xl">
                        <div className="p-6 border-b border-slate-100 space-y-4">
                            <div className="flex justify-between items-center">
                                <h3 className="font-black text-slate-800 uppercase tracking-widest text-sm">{label}</h3>
                                <button onClick={(e) => { e.stopPropagation(); setIsOpen(false); }} className="p-2 hover:bg-slate-100 rounded-full transition-colors">
                                    <X size={24} className="text-slate-400" />
                                </button>
                            </div>
                            <div className="relative">
                                <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
                                <input
                                    autoFocus
                                    className={`${inputClasses} pl-12 text-black`}
                                    placeholder="Comece a digitar para filtrar..."
                                    value={search}
                                    onChange={e => setSearch(e.target.value)}
                                />
                            </div>
                        </div>
                        <div className="overflow-y-auto p-2 pb-20">
                            {filteredOptions.length > 0 ? (
                                filteredOptions.map((opt, idx) => (
                                    <button
                                        key={idx}
                                        onClick={() => {
                                            onChange(opt);
                                            setIsOpen(false);
                                            setSearch('');
                                        }}
                                        className="w-full text-left p-4 hover:bg-slate-50 border-b border-slate-50 last:border-0 font-bold text-slate-600 transition-colors"
                                    >
                                        {opt}
                                    </button>
                                ))
                            ) : (
                                <div className="p-8 text-center text-slate-400 font-bold">
                                    Nenhum resultado encontrado.
                                </div>
                            )}
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

const CHIPS_DESCRICAO = {
    'Árvores e vegetação': ["Árvore caída na via", "Árvore com risco de queda", "Galho comprometendo rede elétrica", "Raiz danificando estrutura/calçada"],
    'Estruturas e edificações': ["Rachadura visível na parede", "Trinca estrutural aparente", "Infiltração de água", "Telhado danificado/destelhado", "Muro com risco de desabamento", "Desabamento parcial de estrutura", "Desabamento total de estrutura", "Imóvel com recalque de fundação"],
    'Água e drenagem': ["Residência alagada", "Via pública alagada", "Bueiro obstruído", "Transbordamento de córrego/rio", "Erosão às margens de curso d'água", "Assoreamento de drenagem"],
    'Encostas e solo': ["Deslizamento de terra", "Escorregamento de talude", "Rachadura no solo", "Erosão em encosta", "Risco de deslizamento identificado"],
    'Vias e trânsito': ["Via interditada", "Via parcialmente obstruída", "Ponte/passarela danificada", "Queda de poste/fiação", "Sinalização de trânsito danificada"],
    'Pessoas e vulnerabilidade': ["Morador idoso em situação de risco", "Presença de pessoa com mobilidade reduzida", "Necessidade de evacuação imediata", "Família removida preventivamente", "Ausência de moradores no momento da vistoria"],
    'Animais': ["Animal de grande porte na via", "Animal silvestre em área urbana", "Necessidade de resgate de animal"],
    'Diversos / apoio': ["Solicitado apoio de outro órgão", "Local já monitorado anteriormente", "Reincidência de ocorrência no mesmo ponto", "Sem constatação de risco no momento da vistoria", "Vistoria realizada sem intercorrências"]
};

// COMPONENTS
const StepperInput = ({ label, value, onChange }) => (
    <div className="flex flex-col space-y-2 mb-4 w-full">
        <label className="text-xs font-bold text-slate-500 uppercase tracking-wide">{label}</label>
        <div className="flex items-center space-x-1 sm:space-x-2">
            <button
                type="button"
                onClick={() => onChange(Math.max(0, (value || 0) - 1))}
                className="w-10 h-10 sm:w-12 sm:h-12 flex-shrink-0 flex items-center justify-center bg-slate-100 rounded-lg active:bg-slate-200 transition-colors"
            >
                <Minus size={18} className="text-slate-600" />
            </button>
            <input
                type="number"
                value={value || ''}
                onChange={(e) => onChange(parseInt(e.target.value) || 0)}
                className="w-full min-w-0 h-10 sm:h-12 text-center text-base sm:text-lg font-black bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                min="0"
            />
            <button
                type="button"
                onClick={() => onChange((value || 0) + 1)}
                className="w-10 h-10 sm:w-12 sm:h-12 flex-shrink-0 flex items-center justify-center bg-blue-100 rounded-lg active:bg-blue-200 transition-colors"
            >
                <Plus size={18} className="text-blue-600" />
            </button>
        </div>
    </div>
);

export default function OcorrenciasForm() {
    const { id } = useParams();
    const navigate = useNavigate();
    const { toast } = useToast();
    const userProfile = useContext(UserContext);
    const { tenant } = useTenant();
    const useEvidenceV2 = isEvidenceV2Enabled(tenant, 'ocorrencia');
    const { bairrosRows: bairrosData, logradouros: logradourosData } = useLocalidades();

    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [importingPdf, setImportingPdf] = useState(false);
    const [unrecognizedFields, setUnrecognizedFields] = useState({});
    const fileInputPdfRef = useRef(null);
    const [formData, setFormData] = useState(INITIAL_OCORRENCIA_STATE);
    const [periodMode, setPeriodMode] = useState('unico'); // 'unico' | 'periodo'
    const [isNortisIAOpen, setIsNortisIAOpen] = useState(false);
    
    const [expandedCategory, setExpandedCategory] = useState(null);

    // Photo and Signature states
    const [selectedPhotoIndex, setSelectedPhotoIndex] = useState(null);
    const [editingPhotoIndex, setEditingPhotoIndex] = useState(null);
    const [showSignaturePad, setShowSignaturePad] = useState(false);
    const [activeSignatureType, setActiveSignatureType] = useState('agente');
    const [docType, setDocType] = useState('CPF');

    // Despacho states
    const [showDespachoModal, setShowDespachoModal] = useState(false);
    const [despachosHistorico, setDespachosHistorico] = useState([]);
    const [selectedDespachoForEdit, setSelectedDespachoForEdit] = useState(null);

    const loadDespachos = async () => {
        const docRef = formData.ocorrencia_id_format || id;
        if (docRef) {
            const list = await getDespachosByVistoriaId(docRef, formData.numero_referencia);
            setDespachosHistorico(list || []);
        }
    };

    useEffect(() => {
        loadDespachos();
    }, [formData.ocorrencia_id_format, id]);

    const labelClasses = "text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-1 block ml-1";
    const baseInputClasses = "w-full p-3 rounded-xl border font-bold focus:ring-2 focus:ring-blue-500 outline-none text-sm transition-all";
    const getInputClass = (fieldName) => {
        if (unrecognizedFields[fieldName]) {
            return `${baseInputClasses} border-amber-400 bg-amber-50 dark:bg-amber-950/30 ring-2 ring-amber-400/20 text-amber-900 dark:text-amber-200`;
        }
        return `${baseInputClasses} border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-800 dark:text-slate-100`;
    };

    // Handlers
    const handlePhotoSelect = async (files, source = 'gallery') => {
        const currentFotos = Array.isArray(formData.fotos) ? formData.fotos : [];
        const newFotos = await Promise.all(Array.from(files).map(file => {
            return new Promise(async (resolve) => {
                try {
                    // Se já for um objeto com dataUrl customizado (ex: retornado por modal de câmera)
                    if (file.dataUrl) {
                        const currentLat = formData.lat || formData.latitude;
                        const currentLng = formData.lng || formData.longitude;
                        const coords = currentLat && currentLng ? { lat: String(currentLat), lng: String(currentLng) } : null;

                        const compressed = await compressImage(file.dataUrl, {
                            coordinates: coords,
                            timestamp: new Date(),
                            fonteMetadados: coords ? 'gps_device' : 'ausente'
                        }).catch(() => file.dataUrl);

                        resolve({
                            id: Math.random().toString(36).substr(2, 9),
                            data: compressed,
                            legenda: '',
                            latitude: coords?.lat || null,
                            longitude: coords?.lng || null,
                            data_hora_captura: new Date().toISOString(),
                            metadados_verificados: !!coords,
                            fonte_metadados: coords ? 'gps_device' : 'ausente',
                            tipo_captura: source
                        });
                        return;
                    }

                    // Se for um arquivo File (Câmera ou Galeria)
                    const reader = new FileReader();
                    reader.onloadend = async () => {
                        try {
                            const meta = await extractMetadata(file);

                            let finalCoords = null;
                            let finalTimestamp = null;
                            let metadadosVerificados = false;
                            let fonteMetadados = 'ausente';

                            if (source === 'camera') {
                                let currentLat = formData.lat || formData.latitude;
                                let currentLng = formData.lng || formData.longitude;

                                // Se o formulário não tiver GPS, tenta buscar no dispositivo
                                if (!currentLat || !currentLng) {
                                    try {
                                        if (navigator.geolocation) {
                                            const pos = await new Promise((res, rej) => {
                                                navigator.geolocation.getCurrentPosition(res, rej, { enableHighAccuracy: true, timeout: 5000 });
                                            });
                                            currentLat = pos.coords.latitude.toFixed(6);
                                            currentLng = pos.coords.longitude.toFixed(6);

                                            setFormData(prev => ({
                                                ...prev,
                                                lat: currentLat,
                                                lng: currentLng,
                                                latitude: currentLat,
                                                longitude: currentLng
                                            }));
                                        }
                                    } catch (geoErr) {
                                        console.warn("Não foi possível obter GPS no momento da captura:", geoErr);
                                    }
                                }

                                if (currentLat && currentLng) {
                                    finalCoords = { lat: String(currentLat), lng: String(currentLng) };
                                    finalTimestamp = new Date();
                                    metadadosVerificados = true;
                                    fonteMetadados = 'gps_device';
                                }
                            } else if (source === 'gallery') {
                                // 1. Tentar extrair do EXIF original da foto carregada
                                if (meta && meta.coords) {
                                    finalCoords = meta.coords;
                                    finalTimestamp = meta.timestamp || new Date();
                                    metadadosVerificados = true;
                                    fonteMetadados = 'exif_original';
                                } else {
                                    // 2. Fallback: Se a imagem da galeria não tem EXIF (ex: imagem recebida por WhatsApp), usa o GPS da Ocorrência
                                    const currentLat = formData.lat || formData.latitude;
                                    const currentLng = formData.lng || formData.longitude;
                                    if (currentLat && currentLng) {
                                        finalCoords = { lat: String(currentLat), lng: String(currentLng) };
                                        finalTimestamp = meta?.timestamp || new Date();
                                        metadadosVerificados = false;
                                        fonteMetadados = 'form_gps';
                                    }
                                }
                            }

                            const compressed = await compressImage(reader.result, {
                                coordinates: finalCoords,
                                timestamp: finalTimestamp || new Date(),
                                fonteMetadados
                            });

                            resolve({
                                id: Math.random().toString(36).substr(2, 9),
                                data: compressed,
                                name: file.name || 'foto.jpg',
                                legenda: '',
                                latitude: finalCoords?.lat || null,
                                longitude: finalCoords?.lng || null,
                                data_hora_captura: finalTimestamp ? (finalTimestamp instanceof Date ? finalTimestamp.toISOString() : finalTimestamp) : new Date().toISOString(),
                                metadados_verificados: metadadosVerificados,
                                fonte_metadados: fonteMetadados,
                                tipo_captura: source
                            });
                        } catch (err) {
                            console.error("Erro ao otimizar foto:", err);
                            resolve({
                                id: Math.random().toString(36).substr(2, 9),
                                data: reader.result,
                                legenda: '',
                                metadados_verificados: false,
                                fonte_metadados: 'ausente'
                            });
                        }
                    };
                    reader.readAsDataURL(file);
                } catch (e) {
                    console.error("Erro ao carregar arquivo de foto:", e);
                    resolve(null);
                }
            });
        }));

        const validFotos = newFotos.filter(Boolean);
        setFormData(prev => ({ ...prev, fotos: [...currentFotos, ...validFotos] }));
    };

    const removePhoto = (id) => {
        setFormData(prev => ({
            ...prev,
            fotos: prev.fotos.filter(f => f.id !== id)
        }));
    };

    const updatePhotoCaption = (id, legenda) => {
        setFormData(prev => ({
            ...prev,
            fotos: prev.fotos.map(f => f.id === id ? { ...f, legenda } : f)
        }));
    };

    const movePhoto = (id, direction) => {
        setFormData(prev => {
            const fotos = [...prev.fotos];
            const idx = fotos.findIndex(f => f.id === id);
            if (idx < 0) return prev;
            if (direction === 'left' && idx > 0) {
                [fotos[idx - 1], fotos[idx]] = [fotos[idx], fotos[idx - 1]];
            } else if (direction === 'right' && idx < fotos.length - 1) {
                [fotos[idx + 1], fotos[idx]] = [fotos[idx], fotos[idx + 1]];
            }
            return { ...prev, fotos };
        });
    };

    const prevPhoto = () => {
        setSelectedPhotoIndex(p => p > 0 ? p - 1 : (formData.fotos?.length || 1) - 1);
    };

    const nextPhoto = () => {
        setSelectedPhotoIndex(p => p < (formData.fotos?.length || 0) - 1 ? p + 1 : 0);
    };

    const handlePdfImport = async (e) => {
        const file = e.target.files[0];
        if (!file) return;

        setImportingPdf(true);
        const formPayload = new FormData();
        formPayload.append('file', file);

        try {
            const response = await fetch('/api/importar_pdf', {
                method: 'POST',
                body: formPayload
            });
            const result = await response.json();

            if (!response.ok) {
                const errorMsg = result.message || (result.detail ? JSON.stringify(result.detail) : 'Erro ao importar PDF');
                toast.error(errorMsg);
                console.error('Erro na resposta da API:', result);
                return;
            }

            const c = result.campos || {};
            const updateFields = {
                origem: 'importacao_pdf',
                tipo_documento_origem: result.tipo,
                nome_arquivo_original: file.name,
                numero_referencia: c.numero_referencia || '',
                tipo_ocorrencia: c.natureza || '',
                data_aproximada: c.data_aproximada || '',
                endereco: c.rua || '',
                bairro: c.bairro || '',
                referencia: c.referencia || '',
                observacoes_local: c.observacoes_local || '',
                descricao: c.descricao || ''
            };

            const unrecog = {
                tipo_ocorrencia: !c.natureza,
                endereco: !c.rua,
                bairro: !c.bairro,
                descricao: !c.descricao
            };

            setFormData(prev => ({ ...prev, ...updateFields }));
            setUnrecognizedFields(unrecog);
            toast.success(`PDF ${result.tipo} importado para revisão.`);
        } catch (error) {
            console.error('Erro na importação:', error);
            toast.error('Erro ao conectar com o serviço de extração.');
        } finally {
            setImportingPdf(false);
            if (fileInputPdfRef.current) fileInputPdfRef.current.value = '';
        }
    };

    const downloadPhoto = (dataUrl, filename) => {
        const link = document.createElement('a');
        link.href = dataUrl;
        link.download = filename;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
    };

    // Load data
    useEffect(() => {
        const init = async () => {
            if (id && id !== 'novo') {
                const record = await getOcorrenciaById(id);
                if (record) {
                    const dataInicioNorm = toInputDate(record.data_ocorrencia || record.data_chamado || record.created_at);
                    const dataFimNorm = toInputDate(record.data_fim_ocorrencia);
                    const hasPeriod = Boolean(
                        (dataFimNorm && dataFimNorm !== dataInicioNorm) ||
                        record.horario_fim_ocorrencia
                    );
                    const hasDanos = Boolean(
                        record.tem_danos_humanos ||
                        Number(record.mortos) > 0 ||
                        Number(record.feridos) > 0 ||
                        Number(record.enfermos) > 0 ||
                        Number(record.desalojados) > 0 ||
                        Number(record.desabrigados) > 0 ||
                        Number(record.desaparecidos) > 0 ||
                        Number(record.outros_afetados) > 0
                    );
                    setPeriodMode(hasPeriod ? 'periodo' : 'unico');
                    setFormData({
                        ...INITIAL_OCORRENCIA_STATE,
                        ...record,
                        data_ocorrencia: dataInicioNorm,
                        data_fim_ocorrencia: dataFimNorm,
                        horario_ocorrencia: record.horario_ocorrencia || '',
                        horario_fim_ocorrencia: record.horario_fim_ocorrencia || '',
                        situacao_observada: record.situacao_observada || 'Estabilizado',
                        area_estimada: record.area_estimada || '',
                        tem_danos_humanos: hasDanos,
                        assinaturaAgente: record.assinaturaAgente || record.assinatura_agente || null,
                        assinaturaAssistido: record.assinaturaAssistido || record.assinatura_assistido || null,
                        apoioTecnico: record.apoioTecnico || record.apoio_tecnico || INITIAL_OCORRENCIA_STATE.apoioTecnico,
                        cargo: record.cargo || userProfile?.cargo || localStorage.getItem('lastAgentCargo') || 'Agente de Proteção e Defesa Civil'
                    });
                }
            } else {
                const now = new Date();
                setPeriodMode('unico');
                setFormData(prev => ({
                    ...prev,
                    data_chamado: now.toISOString(),
                    data_ocorrencia: prev.data_ocorrencia || toInputDate(now),
                    agente: userProfile?.full_name || localStorage.getItem('lastAgentName') || '',
                    matricula: userProfile?.matricula || localStorage.getItem('lastAgentMatricula') || '',
                    cargo: userProfile?.cargo || localStorage.getItem('lastAgentCargo') || 'Agente de Proteção e Defesa Civil'
                }));
            }
            setLoading(false);
        };
        init();
    }, [id, userProfile]);

    const handleInputChange = (e) => {
        const { name, value, type, checked } = e.target;
        setFormData(prev => ({
            ...prev,
            [name]: type === 'checkbox' ? checked : value
        }));
    };

    const handleChipClick = (texto) => {
        setFormData(prev => {
            const currentDesc = prev.descricao ? prev.descricao.trim() : '';
            const newDesc = currentDesc ? `${currentDesc} - ${texto}` : texto;
            return { ...prev, descricao: newDesc };
        });
    };

    const getGPS = () => {
        if (!navigator.geolocation) return;
        navigator.geolocation.getCurrentPosition(
            (pos) => {
                const latStr = pos.coords.latitude.toFixed(6);
                const lngStr = pos.coords.longitude.toFixed(6);
                setFormData(prev => ({
                    ...prev,
                    lat: latStr,
                    lng: lngStr,
                    latitude: latStr,
                    longitude: lngStr,
                    accuracy: pos.coords.accuracy
                }));
                toast.success('Localização GPS obtida!');
            },
            () => toast.error('Falha ao obter GPS'),
            { enableHighAccuracy: true }
        );
    };

    const handleShare = () => {
        const text = `*Ocorrência ${formData.tipo_ocorrencia || 'Não definida'}*\n` +
                     `Gravidade: ${formData.nivel_gravidade || 'Não definida'}\n` +
                     `Endereço: ${formData.endereco || 'Não informado'}, ${formData.bairro || 'Não informado'}\n` +
                     `Coordenadas: ${formData.lat || ''}, ${formData.lng || ''}`;
        const encodedUrl = `https://wa.me/?text=${encodeURIComponent(text)}`;
        window.open(encodedUrl, '_blank');
    };

    const isValid = () => true;

    const saveRecord = async (isDraft, resetAfter = false) => {
        if (
            periodMode === 'periodo' &&
            formData.data_ocorrencia &&
            formData.data_fim_ocorrencia &&
            formData.data_fim_ocorrencia < formData.data_ocorrencia
        ) {
            toast.error('A data final não pode ser anterior à data inicial.');
            return;
        }

        setSaving(true);
        try {
            const tipoVal = (formData.tipo_ocorrencia && formData.tipo_ocorrencia !== 'Outros') ? formData.tipo_ocorrencia :
                            (formData.tipoOcorrencia && formData.tipoOcorrencia !== 'Outros') ? formData.tipoOcorrencia :
                            (formData.cobrade_subtipo && formData.cobrade_subtipo !== 'Outros') ? formData.cobrade_subtipo :
                            (formData.categoria_risco && formData.categoria_risco !== 'Outros') ? formData.categoria_risco :
                            (formData.categoriaRisco && formData.categoriaRisco !== 'Outros') ? formData.categoriaRisco :
                            formData.tipo_ocorrencia || formData.tipoOcorrencia || formData.categoria_risco || formData.categoriaRisco || '';

            const gravVal = formData.nivel_gravidade || formData.nivelGravidade || formData.nivel_risco || formData.nivelRisco || '';
            const descVal = formData.descricao || formData.observacoes || formData.informacoes_complementares || formData.descricao_danos || '';
            const temDanos = Boolean(formData.tem_danos_humanos);

            const finalData = {
                ...formData,
                data_ocorrencia: formData.data_ocorrencia || toInputDate(new Date()),
                horario_ocorrencia: formData.horario_ocorrencia || '',
                data_fim_ocorrencia: periodMode === 'periodo' ? (formData.data_fim_ocorrencia || '') : '',
                horario_fim_ocorrencia: periodMode === 'periodo' ? (formData.horario_fim_ocorrencia || '') : '',
                situacao_observada: formData.situacao_observada || 'Estabilizado',
                area_estimada: formData.area_estimada || '',
                complemento: formData.complemento || '',
                tem_danos_humanos: temDanos,
                mortos: temDanos ? (Number(formData.mortos) || 0) : 0,
                feridos: temDanos ? (Number(formData.feridos) || 0) : 0,
                enfermos: temDanos ? (Number(formData.enfermos) || 0) : 0,
                desalojados: temDanos ? (Number(formData.desalojados) || 0) : 0,
                desabrigados: temDanos ? (Number(formData.desabrigados) || 0) : 0,
                desaparecidos: temDanos ? (Number(formData.desaparecidos) || 0) : 0,
                outros_afetados: temDanos ? (Number(formData.outros_afetados) || 0) : 0,
                tipo_ocorrencia: tipoVal,
                tipoOcorrencia: tipoVal,
                categoria_risco: tipoVal || 'Outros',
                categoriaRisco: tipoVal || 'Outros',
                nivel_gravidade: gravVal,
                nivelGravidade: gravVal,
                nivel_risco: gravVal || 'Baixo',
                nivelRisco: gravVal || 'Baixo',
                descricao: descVal,
                observacoes: descVal,
                solicitante: formData.solicitante_nome || formData.solicitante || '',
                solicitante_nome: formData.solicitante_nome || formData.solicitante || '',
                telefone: formData.solicitante_telefone || formData.telefone || '',
                solicitante_telefone: formData.solicitante_telefone || formData.telefone || '',
                assinaturaAgente: formData.assinaturaAgente || formData.assinatura_agente || null,
                assinatura_agente: formData.assinaturaAgente || formData.assinatura_agente || null,
                status: isDraft ? 'Aberta' : 'Finalizada',
                encaminhada: formData.orgao_solicitado !== formData.orgao_atendeu
            };
            
            await saveOcorrenciaLocal(finalData, !navigator.onLine);
            
            toast.success('Ocorrência salva!');
            if (resetAfter) {
                const now = new Date();
                setPeriodMode('unico');
                setFormData({
                    ...INITIAL_OCORRENCIA_STATE,
                    data_chamado: now.toISOString(),
                    data_ocorrencia: toInputDate(now),
                    agente: userProfile?.full_name || localStorage.getItem('lastAgentName') || '',
                    matricula: userProfile?.matricula || localStorage.getItem('lastAgentMatricula') || '',
                    cargo: userProfile?.cargo || localStorage.getItem('lastAgentCargo') || 'Agente de Proteção e Defesa Civil'
                });
                window.scrollTo(0, 0);
            } else {
                navigate('/ocorrencias');
            }
        } catch (error) {
            console.error(error);
            toast.error('Erro ao salvar.');
        } finally {
            setSaving(false);
        }
    };

    if (loading) return <div className="p-8 text-center">Carregando...</div>;

    const showEncaminhamento = formData.orgao_solicitado !== formData.orgao_atendeu && formData.orgao_solicitado && formData.orgao_atendeu;

    return (
        <div className="min-h-screen bg-slate-50 dark:bg-slate-900 pb-52 sm:pb-36 transition-colors duration-300">
            {/* Topbar */}
            <div className="bg-white dark:bg-slate-800 px-4 py-3 sticky top-0 z-30 shadow-sm flex items-center justify-between border-b border-slate-100 dark:border-slate-700">
                <div className="flex items-center gap-3">
                    <button onClick={() => navigate('/ocorrencias')} className="p-2 -ml-2 rounded-full active:bg-slate-100 dark:active:bg-slate-700">
                        <ArrowLeft size={24} className="text-slate-700 dark:text-slate-200" />
                    </button>
                    <div>
                        <h1 className="font-black text-lg text-slate-800 dark:text-slate-100">Nova Ocorrência</h1>
                        <p className="text-xs font-bold text-slate-400 dark:text-slate-400">{formData.data_chamado ? new Date(formData.data_chamado).toLocaleDateString('pt-BR') : ''}</p>
                    </div>
                </div>
                <div className="flex gap-2">
                    <input type="file" accept="application/pdf" ref={fileInputPdfRef} className="hidden" onChange={handlePdfImport} />
                    <button onClick={() => fileInputPdfRef.current?.click()} disabled={importingPdf} className="p-2 rounded-full text-purple-600 bg-purple-50 active:bg-purple-100 flex items-center gap-2 px-3">
                        {importingPdf ? <span className="w-4 h-4 border-2 border-purple-600 border-t-transparent rounded-full animate-spin"></span> : <FileUp size={18} />}
                        <span className="text-xs font-bold hidden sm:block">Importar PDF</span>
                    </button>
                    <button onClick={handleShare} className="p-2 rounded-full text-blue-600 bg-blue-50 active:bg-blue-100">
                        <Share size={20} />
                    </button>
                </div>
            </div>

            <div className="p-4 space-y-4 max-w-7xl mx-auto">
                {formData.origem === 'importacao_pdf' && (
                    <div className="bg-purple-50 border border-purple-200 text-purple-800 p-4 rounded-xl flex gap-3 text-sm font-medium">
                        <AlertCircle size={20} className="text-purple-600 flex-shrink-0" />
                        <div>
                            <strong>Importação em modo de revisão:</strong> Verifique e complete os campos abaixo antes de salvar.
                            Alguns dados do documento original ({formData.nome_arquivo_original}) podem não ter sido reconhecidos.
                        </div>
                    </div>
                )}
                {/* DATA / PERÍODO DA OCORRÊNCIA */}
                <div className="bg-white dark:bg-slate-800 p-4 rounded-2xl shadow-sm border border-slate-100 dark:border-slate-700">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-3">
                        <h2 className="text-xs font-black text-slate-400 uppercase tracking-widest flex items-center gap-1.5">
                            <Calendar size={14} className="text-blue-600" />
                            Data / Período da Ocorrência
                        </h2>
                        <div className="flex bg-slate-100 dark:bg-slate-900 p-1 rounded-xl border border-slate-200 dark:border-slate-700 w-fit">
                            <button
                                type="button"
                                onClick={() => {
                                    setPeriodMode('unico');
                                    setFormData(prev => ({
                                        ...prev,
                                        data_fim_ocorrencia: '',
                                        horario_fim_ocorrencia: ''
                                    }));
                                }}
                                className={`text-[10px] px-3 py-1.5 rounded-lg font-black uppercase tracking-wider transition-all ${
                                    periodMode === 'unico'
                                        ? 'bg-white dark:bg-slate-800 text-blue-600 shadow-sm'
                                        : 'text-slate-500 hover:text-slate-700'
                                }`}
                            >
                                Data Única (1 dia)
                            </button>
                            <button
                                type="button"
                                onClick={() => setPeriodMode('periodo')}
                                className={`text-[10px] px-3 py-1.5 rounded-lg font-black uppercase tracking-wider transition-all ${
                                    periodMode === 'periodo'
                                        ? 'bg-white dark:bg-slate-800 text-blue-600 shadow-sm'
                                        : 'text-slate-500 hover:text-slate-700'
                                }`}
                            >
                                Período (Início e Fim)
                            </button>
                        </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div className="space-y-1.5">
                            <label className={labelClasses}>
                                {periodMode === 'periodo' ? 'Data Inicial' : 'Data da Ocorrência'}
                            </label>
                            <input
                                type="date"
                                className={getInputClass('data_ocorrencia')}
                                value={formData.data_ocorrencia || ''}
                                onChange={e => setFormData(prev => ({ ...prev, data_ocorrencia: e.target.value }))}
                            />
                        </div>

                        <div className="space-y-1.5">
                            <div className="flex items-center justify-between">
                                <label className={labelClasses}>
                                    {periodMode === 'periodo' ? 'Horário Inicial (Opcional)' : 'Horário (Opcional)'}
                                </label>
                                {formData.horario_ocorrencia && (
                                    <button
                                        type="button"
                                        onClick={() => setFormData(prev => ({ ...prev, horario_ocorrencia: '' }))}
                                        className="text-[10px] font-bold text-slate-400 hover:text-red-500"
                                    >
                                        Limpar
                                    </button>
                                )}
                            </div>
                            <div className="relative">
                                <Clock size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                                <input
                                    type="time"
                                    className={`${getInputClass('horario_ocorrencia')} pl-10`}
                                    value={formData.horario_ocorrencia || ''}
                                    onChange={e => setFormData(prev => ({ ...prev, horario_ocorrencia: e.target.value }))}
                                />
                            </div>
                        </div>

                        {periodMode === 'periodo' && (
                            <>
                                <div className="space-y-1.5">
                                    <label className={labelClasses}>Data Final</label>
                                    <input
                                        type="date"
                                        min={formData.data_ocorrencia || undefined}
                                        className={getInputClass('data_fim_ocorrencia')}
                                        value={formData.data_fim_ocorrencia || ''}
                                        onChange={e => setFormData(prev => ({ ...prev, data_fim_ocorrencia: e.target.value }))}
                                    />
                                </div>

                                <div className="space-y-1.5">
                                    <div className="flex items-center justify-between">
                                        <label className={labelClasses}>Horário Final (Opcional)</label>
                                        {formData.horario_fim_ocorrencia && (
                                            <button
                                                type="button"
                                                onClick={() => setFormData(prev => ({ ...prev, horario_fim_ocorrencia: '' }))}
                                                className="text-[10px] font-bold text-slate-400 hover:text-red-500"
                                            >
                                                Limpar
                                            </button>
                                        )}
                                    </div>
                                    <div className="relative">
                                        <Clock size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                                        <input
                                            type="time"
                                            className={`${getInputClass('horario_fim_ocorrencia')} pl-10`}
                                            value={formData.horario_fim_ocorrencia || ''}
                                            onChange={e => setFormData(prev => ({ ...prev, horario_fim_ocorrencia: e.target.value }))}
                                        />
                                    </div>
                                </div>
                            </>
                        )}
                    </div>
                </div>

                {/* SOLICITANTE */}
                <div className="bg-white dark:bg-slate-800 p-4 rounded-2xl shadow-sm border border-slate-100 dark:border-slate-700">
                    <h2 className="text-xs font-black text-slate-400 uppercase tracking-widest mb-3">Solicitante</h2>
                    <div className="space-y-4">
                        <div className="space-y-2">
                            <label className={labelClasses}>Nome Completo</label>
                            <input
                                type="text"
                                className={getInputClass('solicitante_nome')}
                                value={formData.solicitante_nome || formData.solicitante || ''}
                                onChange={e => {
                                    setFormData(prev => ({ ...prev, solicitante_nome: e.target.value, solicitante: e.target.value }));
                                    setUnrecognizedFields(prev => ({ ...prev, solicitante_nome: false }));
                                }}
                                placeholder="Nome completo do solicitante/morador"
                            />
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                            <div className="space-y-2">
                                <div className="flex justify-between items-center px-1">
                                    <label className={labelClasses}>{docType}</label>
                                    <div className="flex bg-slate-100 p-0.5 rounded-lg border border-slate-200">
                                        <button
                                            type="button"
                                            onClick={() => {
                                                setDocType('CPF');
                                                setFormData(prev => ({ ...prev, cpf: '' }));
                                            }}
                                            className={`text-[9px] px-2 py-1 rounded-md font-black transition-all ${docType === 'CPF' ? 'bg-white text-blue-600 shadow-sm' : 'text-slate-400'}`}
                                        >
                                            CPF
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => {
                                                setDocType('CNPJ');
                                                setFormData(prev => ({ ...prev, cpf: '' }));
                                            }}
                                            className={`text-[9px] px-2 py-1 rounded-md font-black transition-all ${docType === 'CNPJ' ? 'bg-white text-blue-600 shadow-sm' : 'text-slate-400'}`}
                                        >
                                            CNPJ
                                        </button>
                                    </div>
                                </div>
                                <input
                                    type="tel"
                                    className={getInputClass('cpf')}
                                    placeholder={docType === 'CPF' ? "000.000.000-00" : "00.000.000/0000-00"}
                                    value={formData.cpf || ''}
                                    onChange={e => {
                                        let v = e.target.value.replace(/\D/g, '');
                                        if (docType === 'CPF') {
                                            if (v.length > 11) v = v.slice(0, 11);
                                            v = v.replace(/(\d{3})(\d)/, '$1.$2');
                                            v = v.replace(/(\d{3})(\d)/, '$1.$2');
                                            v = v.replace(/(\d{3})(\d{1,2})$/, '$1-$2');
                                        } else {
                                            if (v.length > 14) v = v.slice(0, 14);
                                            v = v.replace(/^(\d{2})(\d)/, '$1.$2');
                                            v = v.replace(/^(\d{2})\.(\d{3})(\d)/, '$1.$2.$3');
                                            v = v.replace(/\.(\d{3})(\d)/, '.$1/$2');
                                            v = v.replace(/(\d{4})(\d)/, '$1-$2');
                                        }
                                        setFormData(prev => ({ ...prev, cpf: v }));
                                    }}
                                />
                            </div>
                            <div className="space-y-2">
                                <label className={labelClasses}>Telefone</label>
                                <div className="relative group">
                                    <span className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 font-bold text-sm select-none pointer-events-none group-focus-within:text-blue-500 transition-colors">(27)</span>
                                    <input
                                        type="tel"
                                        className={`${getInputClass('telefone')} pl-12`}
                                        placeholder="90000-0000"
                                        value={(formData.solicitante_telefone || formData.telefone || '').replace(/^\(27\) /, '')}
                                        onChange={e => {
                                            let v = e.target.value.replace(/\D/g, '');
                                            if (v.length > 9) v = v.slice(0, 9);
                                            v = v.replace(/^(\d{5})(\d)/, '$1-$2');
                                            setFormData(prev => ({ ...prev, solicitante_telefone: `(27) ${v}`, telefone: `(27) ${v}` }));
                                        }}
                                    />
                                </div>
                            </div>
                        </div>
                    </div>
                </div>

                {/* LOCALIZAÇÃO */}
                <div className="bg-white dark:bg-slate-800 p-4 rounded-2xl shadow-sm border border-slate-100 dark:border-slate-700">
                    <div className="flex justify-between items-center mb-3">
                        <h2 className="text-xs font-black text-slate-400 uppercase tracking-widest">Localização</h2>
                        <button onClick={getGPS} type="button" className="text-blue-600 bg-blue-50 px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1">
                            <MapPin size={14} /> OBTER GPS
                        </button>
                    </div>
                    <div className="space-y-4">
                        <div className="space-y-2">
                            <SearchableInput
                                label="Endereço"
                                placeholder="Nome da rua, avenida..."
                                value={formData.endereco || ''}
                                onChange={val => {
                                    const found = logradourosData.find(l => l.nome.toLowerCase() === val.toLowerCase());
                                    setFormData(prev => ({
                                        ...prev,
                                        endereco: val,
                                        bairro: found ? found.bairro : prev.bairro
                                    }));
                                    setUnrecognizedFields(prev => ({ ...prev, endereco: false }));
                                }}
                                options={logradourosData
                                    .map(l => l.nome)
                                    .sort()}
                                icon={MapPin}
                                labelClasses={labelClasses}
                                inputClasses={getInputClass('endereco')}
                            />
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                            <div className="space-y-2">
                                <SearchableInput
                                    label="Bairro"
                                    placeholder="Selecione o bairro..."
                                    value={formData.bairro || ''}
                                    onChange={val => {
                                        setFormData(prev => ({ ...prev, bairro: val }));
                                        setUnrecognizedFields(prev => ({ ...prev, bairro: false }));
                                    }}
                                    options={bairrosData.map(b => b.nome).sort()}
                                    labelClasses={labelClasses}
                                    inputClasses={getInputClass('bairro')}
                                />
                            </div>
                            <div className="space-y-2">
                                <label className={labelClasses}>Complemento (opcional)</label>
                                <input
                                    type="text"
                                    className={getInputClass('complemento')}
                                    placeholder="Nº, Bloco, Referência..."
                                    value={formData.complemento || ''}
                                    onChange={e => {
                                        setFormData(prev => ({ ...prev, complemento: e.target.value }));
                                    }}
                                />
                            </div>
                        </div>
                        
                        {/* COORDENADAS GPS MANUAIS */}
                        <div className="pt-3 border-t border-slate-100 space-y-3">
                            <div className="flex justify-between items-center">
                                <span className="text-[10px] font-black text-slate-400 uppercase tracking-wider flex items-center gap-1">
                                    <MapPin size={12} className="text-blue-600" />
                                    Coordenadas Geográficas (Manual / GPS)
                                </span>
                                {(formData.lat || formData.lng || formData.latitude || formData.longitude) && (
                                    <button
                                        type="button"
                                        onClick={() => setFormData(prev => ({ ...prev, lat: '', lng: '', latitude: '', longitude: '' }))}
                                        className="text-[10px] font-bold text-red-500 hover:underline"
                                    >
                                        Limpar Coordenadas
                                    </button>
                                )}
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <div className="space-y-1">
                                    <label className={labelClasses}>Latitude</label>
                                    <input
                                        type="text"
                                        className={getInputClass('lat')}
                                        placeholder="Ex: -20.315500"
                                        value={formData.lat ?? formData.latitude ?? ''}
                                        onChange={e => {
                                            const val = e.target.value;
                                            if (val.includes(',')) {
                                                const parts = val.split(',').map(s => s.trim());
                                                const pLat = parts[0] || '';
                                                const pLng = parts[1] || '';
                                                setFormData(prev => ({
                                                    ...prev,
                                                    lat: pLat,
                                                    lng: pLng || prev.lng,
                                                    latitude: pLat,
                                                    longitude: pLng || prev.longitude
                                                }));
                                            } else {
                                                setFormData(prev => ({
                                                    ...prev,
                                                    lat: val,
                                                    latitude: val
                                                }));
                                            }
                                        }}
                                    />
                                </div>

                                <div className="space-y-1">
                                    <label className={labelClasses}>Longitude</label>
                                    <input
                                        type="text"
                                        className={getInputClass('lng')}
                                        placeholder="Ex: -40.312800"
                                        value={formData.lng ?? formData.longitude ?? ''}
                                        onChange={e => {
                                            const val = e.target.value;
                                            if (val.includes(',')) {
                                                const parts = val.split(',').map(s => s.trim());
                                                const pLat = parts[0] || '';
                                                const pLng = parts[1] || '';
                                                setFormData(prev => ({
                                                    ...prev,
                                                    lat: pLat || prev.lat,
                                                    lng: pLng,
                                                    latitude: pLat || prev.latitude,
                                                    longitude: pLng
                                                }));
                                            } else {
                                                setFormData(prev => ({
                                                    ...prev,
                                                    lng: val,
                                                    longitude: val
                                                }));
                                            }
                                        }}
                                    />
                                </div>
                            </div>
                            <p className="text-[10px] text-slate-400 font-medium">
                                💡 Pode digitar manualmente, clicar no botão <strong>OBTER GPS</strong>, ou colar as coordenadas completas (ex: <code>-20.3155, -40.3128</code>) em qualquer um dos campos.
                            </p>
                        </div>
                    </div>
                </div>



                {/* CLASSIFICAÇÃO OPERACIONAL */}
                <div className="bg-white dark:bg-slate-800 p-4 rounded-2xl shadow-sm border border-slate-100 dark:border-slate-700">
                    <h2 className="text-xs font-black text-slate-400 uppercase tracking-widest mb-3">Classificação Operacional</h2>
                    
                    <select
                        name="tipo_ocorrencia"
                        value={formData.tipo_ocorrencia || formData.tipoOcorrencia || (formData.categoria_risco !== 'Outros' ? formData.categoria_risco : '') || ''}
                        onChange={e => {
                            const val = e.target.value;
                            setFormData(prev => ({
                                ...prev,
                                tipo_ocorrencia: val,
                                tipoOcorrencia: val,
                                categoria_risco: val || 'Outros',
                                categoriaRisco: val || 'Outros'
                            }));
                        }}
                        className="w-full bg-slate-50 p-3 rounded-xl border border-slate-200 font-bold mb-4 outline-none"
                    >
                        <option value="">Tipo de Ocorrência...</option>
                        {TIPO_OCORRENCIA_OPTIONS.map(o => <option key={o} value={o}>{o}</option>)}
                    </select>

                    {/* Nível de Risco / Gravidade */}
                    <div className="mb-4">
                        <label className={labelClasses}>Nível de Risco / Gravidade</label>
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                            {NIVEL_GRAVIDADE_OPTIONS.map(nivel => {
                                const current = formData.nivel_gravidade || formData.nivel_risco || 'Baixo';
                                const isSelected = current === nivel;
                                const activeColor =
                                    nivel === 'Iminente' ? 'bg-red-600 text-white border-red-600' :
                                    nivel === 'Alto' ? 'bg-orange-500 text-white border-orange-500' :
                                    nivel === 'Médio' ? 'bg-amber-500 text-white border-amber-500' :
                                    'bg-emerald-600 text-white border-emerald-600';
                                return (
                                    <button
                                        key={nivel}
                                        type="button"
                                        onClick={() => setFormData(prev => ({
                                            ...prev,
                                            nivel_gravidade: nivel,
                                            nivelGravidade: nivel,
                                            nivel_risco: nivel,
                                            nivelRisco: nivel
                                        }))}
                                        className={`py-2.5 px-3 rounded-xl border text-xs font-black uppercase tracking-wider transition-all ${
                                            isSelected
                                                ? `${activeColor} shadow-sm`
                                                : 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100'
                                        }`}
                                    >
                                        {nivel}
                                    </button>
                                );
                            })}
                        </div>
                    </div>

                    {/* Situação Observada e Área Estimada */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-4">
                        <div className="space-y-1.5">
                            <label className={labelClasses}>Situação Observada</label>
                            <select
                                value={formData.situacao_observada || 'Estabilizado'}
                                onChange={e => setFormData(prev => ({ ...prev, situacao_observada: e.target.value }))}
                                className={getInputClass('situacao_observada')}
                            >
                                {SITUACAO_OBSERVADA_OPTIONS.map(opt => (
                                    <option key={opt} value={opt}>{opt}</option>
                                ))}
                            </select>
                        </div>
                        <div className="space-y-1.5">
                            <label className={labelClasses}>Área Estimada Afetada (m² - Opcional)</label>
                            <input
                                type="text"
                                placeholder="Ex: 150"
                                className={getInputClass('area_estimada')}
                                value={formData.area_estimada || ''}
                                onChange={e => setFormData(prev => ({ ...prev, area_estimada: e.target.value }))}
                            />
                        </div>
                    </div>

                    {/* Danos Humanos / Vítimas */}
                    <div className="mb-4 p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-900/50">
                        <label className="flex items-center justify-between cursor-pointer select-none">
                            <div>
                                <span className="text-xs font-black text-slate-700 dark:text-slate-200 uppercase tracking-wider block">
                                    Danos Humanos / Vítimas
                                </span>
                                <span className="text-[11px] text-slate-500">
                                    Marque se houve pessoas afetadas, desalojadas, desabrigadas ou feridas
                                </span>
                            </div>
                            <input
                                type="checkbox"
                                className="w-5 h-5 rounded accent-blue-600 cursor-pointer"
                                checked={Boolean(formData.tem_danos_humanos)}
                                onChange={e => setFormData(prev => ({ ...prev, tem_danos_humanos: e.target.checked }))}
                            />
                        </label>

                        {formData.tem_danos_humanos && (
                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 mt-3 pt-3 border-t border-slate-200 dark:border-slate-700">
                                {[
                                    { key: 'desalojados', label: 'Desalojados' },
                                    { key: 'desabrigados', label: 'Desabrigados' },
                                    { key: 'feridos', label: 'Feridos' },
                                    { key: 'enfermos', label: 'Enfermos' },
                                    { key: 'desaparecidos', label: 'Desaparecidos' },
                                    { key: 'mortos', label: 'Mortos' },
                                    { key: 'outros_afetados', label: 'Outros Afetados' }
                                ].map(({ key, label }) => (
                                    <StepperInput
                                        key={key}
                                        label={label}
                                        value={Number(formData[key]) || 0}
                                        onChange={val => setFormData(prev => ({ ...prev, [key]: val }))}
                                    />
                                ))}
                            </div>
                        )}
                    </div>


                    <div className="mb-4">
                        <label className="text-[10px] font-bold text-slate-500 uppercase block mb-2">Descrição Rápida (Chips)</label>
                        <div className="bg-slate-50 rounded-xl p-2 border border-slate-100 space-y-2">
                            {Object.entries(CHIPS_DESCRICAO).map(([categoria, chips]) => {
                                const availableChips = chips.filter(c => !(formData.descricao || '').includes(c));
                                if (availableChips.length === 0) return null;
                                
                                const isExpanded = expandedCategory === categoria;
                                return (
                                <div key={categoria} className="border border-slate-200 rounded-lg bg-white overflow-hidden">
                                    <button 
                                        type="button" 
                                        onClick={() => setExpandedCategory(isExpanded ? null : categoria)}
                                        className="w-full flex justify-between items-center p-2 bg-slate-100/50 hover:bg-slate-100 transition-colors"
                                    >
                                        <span className="text-[10px] font-black text-slate-500 uppercase">{categoria} ({availableChips.length})</span>
                                        {isExpanded ? <ChevronUp size={14} className="text-slate-400"/> : <ChevronDown size={14} className="text-slate-400"/>}
                                    </button>
                                    {isExpanded && (
                                        <div className="p-2 flex flex-wrap gap-1.5 border-t border-slate-100">
                                            {availableChips.map(chip => (
                                                <button
                                                    key={chip}
                                                    type="button"
                                                    onClick={() => handleChipClick(chip)}
                                                    className="bg-white border border-slate-200 px-2 py-1.5 rounded-md text-xs font-medium text-slate-600 hover:bg-blue-50 hover:border-blue-200 transition-colors text-left shadow-sm"
                                                >
                                                    {chip}
                                                </button>
                                            ))}
                                        </div>
                                    )}
                                </div>
                            )})}
                        </div>
                    </div>

                    <div className="flex items-center justify-between mt-4 mb-2">
                        <label className="text-[10px] font-bold text-slate-500 uppercase block">Descrição da Ocorrência</label>
                        <button type="button" onClick={() => setIsNortisIAOpen(true)} className="flex items-center gap-1.5 text-[10px] font-black text-indigo-600 bg-indigo-50 px-2.5 py-1 rounded-lg border border-indigo-100 hover:bg-indigo-100 transition-colors">
                            ✨ REFERÊNCIAS
                        </button>
                    </div>
                    <textarea
                        className="w-full bg-white p-3 rounded-xl border border-slate-200 font-bold outline-none text-sm min-h-[100px]"
                        placeholder="O que aconteceu? Onde? Quais condições foram constatadas no local?"
                        value={formData.descricao || formData.observacoes || ''}
                        onChange={e => setFormData(prev => ({ ...prev, descricao: e.target.value, observacoes: e.target.value }))}
                    />
                    
                    <div className="flex items-center justify-between mt-4 mb-2">
                        <label className="text-[10px] font-bold text-slate-500 uppercase block">Medidas Adotadas</label>
                    </div>
                    <textarea
                        className="w-full bg-white p-3 rounded-xl border border-slate-200 font-bold outline-none text-sm min-h-[80px]"
                        placeholder="Quais ações foram tomadas no local de forma objetiva?"
                        value={formData.medidas_adotadas || ''}
                        onChange={e => setFormData(prev => ({ ...prev, medidas_adotadas: e.target.value }))}
                    />

                    {/* Próxima ação (Providência vigente) */}
                    <div className="mt-4 pt-4 border-t border-slate-100 space-y-3">
                        <div>
                            <label className="text-[10px] font-black text-slate-600 uppercase block">
                                Próxima ação (Providência vigente)
                            </label>
                            <p className="text-[10px] text-slate-400">
                                Opcional: defina a providência em aberto, unidade responsável e prazo para exibição rápida no detalhe.
                            </p>
                        </div>
                        <input
                            type="text"
                            className="w-full bg-white p-3 rounded-xl border border-slate-200 font-bold outline-none text-sm"
                            placeholder="Ex: Verificar a obstrução do bueiro"
                            value={formData.proxima_acao_providencia || ''}
                            onChange={e => setFormData(prev => ({ ...prev, proxima_acao_providencia: e.target.value }))}
                        />
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div>
                                <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">Unidade responsável</label>
                                <input
                                    type="text"
                                    list="ocorrencias-unidades-list"
                                    className="w-full bg-white p-2.5 rounded-xl border border-slate-200 font-bold outline-none text-xs"
                                    placeholder="Ex: Secretaria de Obras"
                                    value={formData.proxima_acao_unidade || ''}
                                    onChange={e => setFormData(prev => ({ ...prev, proxima_acao_unidade: e.target.value }))}
                                />
                                <datalist id="ocorrencias-unidades-list">
                                    {ORGAOS_OPTIONS.map(opt => (
                                        <option key={opt} value={opt} />
                                    ))}
                                    <option value="Secretaria de Obras" />
                                    <option value="Secretaria de Serviços Urbanos" />
                                </datalist>
                            </div>
                            <div>
                                <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">Prazo (opcional)</label>
                                <input
                                    type="date"
                                    className="w-full bg-white p-2.5 rounded-xl border border-slate-200 font-bold outline-none text-xs"
                                    value={formData.proxima_acao_prazo || ''}
                                    onChange={e => setFormData(prev => ({ ...prev, proxima_acao_prazo: e.target.value }))}
                                />
                            </div>
                        </div>
                    </div>
                </div>



                {/* FOTOS E ASSINATURAS */}
                <div className="bg-white dark:bg-slate-800 p-4 rounded-2xl shadow-sm border border-slate-100 dark:border-slate-700">
                    <h2 className="text-xs font-black text-slate-400 uppercase tracking-widest mb-3">Registro Fotográfico e Evidências ({formData.fotos?.length || 0})</h2>
                    {useEvidenceV2 ? (
                        <EvidenceGallery
                            module="ocorrencia"
                            parentId={formData.id || formData.ocorrencia_id || ''}
                            parentCodigo={formData.ocorrencia_id || ''}
                            tenantId={tenant?.id || userProfile?.tenant_id || null}
                            userProfile={userProfile}
                            fotos={formData.fotos || []}
                            onChange={(updatedFotos) => setFormData((prev) => ({ ...prev, fotos: updatedFotos }))}
                            referenceLat={formData.lat}
                            referenceLng={formData.lng}
                            aiEnabled={tenant?.configuracoes?.evidencias_ia_enabled !== false}
                        />
                    ) : (
                    <>
                    <div className="mb-4">
                        <FileInput onFileSelect={handlePhotoSelect} />
                    </div>
                    {formData.fotos?.length > 0 && (
                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 mb-6">
                            {formData.fotos.map((foto, idx) => (
                                <div key={foto.id} className="relative aspect-square rounded-xl overflow-hidden border border-slate-100 group shadow-sm bg-slate-50">
                                    <img
                                        src={foto.data || foto}
                                        className="w-full h-full object-cover cursor-zoom-in hover:scale-105 transition-transform duration-500"
                                        onClick={() => setSelectedPhotoIndex(idx)}
                                    />
                                    {(foto.latitude && foto.longitude) && (
                                        <div className="absolute top-1 left-1 bg-slate-900/80 backdrop-blur-md text-white text-[8px] font-black px-1.5 py-0.5 rounded-md flex items-center gap-1 z-10 border border-white/20">
                                            <MapPin size={10} className="text-emerald-400" />
                                            <span>GPS VERIFICADO</span>
                                        </div>
                                    )}
                                    <div className="absolute top-1 inset-x-1 flex justify-between items-center opacity-0 group-hover:opacity-100 transition-all z-20">
                                        <div className="flex gap-0.5">
                                            {idx > 0 && (
                                                <button type="button" onClick={() => movePhoto(foto.id, 'left')} className="bg-slate-800/80 backdrop-blur-md text-white p-1.5 rounded-lg shadow-sm hover:bg-slate-700">
                                                    <ChevronLeft size={14} />
                                                </button>
                                            )}
                                            {idx < formData.fotos.length - 1 && (
                                                <button type="button" onClick={() => movePhoto(foto.id, 'right')} className="bg-slate-800/80 backdrop-blur-md text-white p-1.5 rounded-lg shadow-sm hover:bg-slate-700">
                                                    <ChevronRight size={14} />
                                                </button>
                                            )}
                                        </div>
                                        <div className="flex gap-0.5">
                                            <button type="button" onClick={() => setEditingPhotoIndex(idx)} className="bg-blue-600/90 backdrop-blur-md text-white p-1.5 rounded-lg shadow-sm hover:bg-blue-600">
                                                <Edit2 size={14} />
                                            </button>
                                            <button type="button" onClick={() => removePhoto(foto.id)} className="bg-red-600/80 backdrop-blur-md text-white p-1.5 rounded-lg shadow-sm hover:bg-red-600">
                                                <Trash2 size={14} />
                                            </button>
                                        </div>
                                    </div>
                                    <div className="absolute bottom-0 inset-x-0 bg-black/50 backdrop-blur-sm p-1.5 z-10">
                                        <input
                                            className="w-full bg-transparent border-none text-[9px] text-white placeholder-white/70 focus:ring-0 p-0 font-bold"
                                            placeholder="Legenda..."
                                            value={foto.legenda || ''}
                                            onChange={e => updatePhotoCaption(foto.id, e.target.value)}
                                        />
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}
                    </>
                    )}

                    <h2 className="text-xs font-black text-slate-400 uppercase tracking-widest mb-3 mt-6">Assinaturas</h2>
                    <div className="grid grid-cols-1 gap-4">
                        <div className="space-y-2">
                            <div className="flex justify-between items-center">
                                <label className="text-[10px] font-bold text-slate-500 uppercase">Assinatura do Agente</label>
                                <div className="flex gap-2">
                                    {userProfile?.signature && (
                                        <button type="button" onClick={() => setFormData(prev => ({ ...prev, assinaturaAgente: userProfile.signature }))} className="text-[10px] font-black bg-blue-50 text-blue-600 hover:bg-blue-100 px-2 py-1 rounded-md uppercase flex items-center gap-1 transition-colors">
                                            <Sparkles size={12} /> Auto-assinar
                                        </button>
                                    )}
                                    {formData.assinaturaAgente && (
                                        <button type="button" onClick={() => setFormData(prev => ({ ...prev, assinaturaAgente: null }))} className="text-[10px] font-black bg-red-50 text-red-500 hover:bg-red-100 px-2 py-1 rounded-md uppercase flex items-center gap-1 transition-colors">
                                            <Trash2 size={12} /> Limpar
                                        </button>
                                    )}
                                </div>
                            </div>
                            <div
                                onClick={() => { setActiveSignatureType('agente'); setShowSignaturePad(true); }}
                                className="h-28 bg-slate-50 border-2 border-dashed border-slate-200 rounded-xl flex items-center justify-center cursor-pointer overflow-hidden hover:border-blue-500/50 hover:bg-blue-50/30 transition-all"
                            >
                                {formData.assinaturaAgente ? (
                                    <img src={formData.assinaturaAgente} className="h-full w-auto p-2" alt="Agente" />
                                ) : (
                                    <div className="flex gap-8 items-center justify-center w-full h-full">
                                        <div className="text-center space-y-1 hover:scale-110 transition-transform">
                                            <Edit2 size={24} className="mx-auto text-slate-400" />
                                            <p className="text-[10px] font-black text-slate-500 uppercase">Desenhar</p>
                                        </div>
                                        {userProfile?.signature && (
                                            <>
                                                <div className="w-px h-12 bg-slate-200"></div>
                                                <div 
                                                    onClick={(e) => { 
                                                        e.stopPropagation(); 
                                                        setFormData(prev => ({ ...prev, assinaturaAgente: userProfile.signature })); 
                                                    }}
                                                    className="text-center space-y-1 hover:scale-110 transition-transform group"
                                                >
                                                    <Sparkles size={24} className="mx-auto text-blue-400 group-hover:text-blue-600" />
                                                    <p className="text-[10px] font-black text-blue-500 group-hover:text-blue-600 uppercase">Usar Perfil</p>
                                                </div>
                                            </>
                                        )}
                                    </div>
                                )}
                            </div>
                        </div>


                    </div>
                </div>

                {/* DESPACHOS E EMISSÃO OFICIAL */}
                <div className="bg-white dark:bg-slate-800 p-4 rounded-2xl shadow-sm border border-slate-100 dark:border-slate-700 space-y-4">
                    <div className="flex justify-between items-center">
                        <div>
                            <h2 className="text-xs font-black text-slate-400 uppercase tracking-widest">Despachos e Emissão Oficial</h2>
                            <p className="text-[10px] text-slate-400 font-medium">Encaminhamentos oficiais e despachos administrativos</p>
                        </div>
                        <button
                            type="button"
                            onClick={() => {
                                setSelectedDespachoForEdit(null);
                                setShowDespachoModal(true);
                            }}
                            className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all shadow-md"
                        >
                            <FileText size={14} /> + Novo Despacho
                        </button>
                    </div>

                    {despachosHistorico.length === 0 ? (
                        <div className="p-4 bg-slate-50 border border-slate-100 rounded-xl text-center text-xs font-medium text-slate-400">
                            Nenhum despacho emitido para esta ocorrência até o momento.
                        </div>
                    ) : (
                        <div className="space-y-2">
                            {despachosHistorico.map((d, index) => (
                                <div
                                    key={d.id || index}
                                    className="bg-blue-50/60 border border-blue-100 rounded-xl p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                                >
                                    <div className="space-y-1">
                                        <div className="flex items-center gap-2">
                                            <span className="font-mono font-bold text-xs bg-blue-600 text-white px-2 py-0.5 rounded">
                                                Nº {d.despacho_id || d.despachoId}
                                            </span>
                                            <span className="font-bold text-xs text-slate-800">
                                                {d.tipoDespacho || 'Despacho Administrativo'}
                                            </span>
                                        </div>
                                        <div className="text-[11px] text-slate-600 flex flex-wrap gap-3">
                                            <span>📍 <b>Destino:</b> {Array.isArray(d.destino) ? d.destino.join(', ') : d.destino}</span>
                                            <span>👤 <b>Emissor:</b> {d.responsavel}</span>
                                            <span>📅 {new Date(d.createdAt || d.dataEmissao || Date.now()).toLocaleDateString('pt-BR')}</span>
                                        </div>
                                    </div>

                                    <div className="flex items-center gap-1.5 shrink-0">
                                        <button
                                            type="button"
                                            onClick={() => {
                                                setSelectedDespachoForEdit(d);
                                                setShowDespachoModal(true);
                                            }}
                                            className="px-2.5 py-1.5 bg-white text-blue-600 border border-blue-200 hover:bg-blue-50 rounded-lg text-xs font-bold flex items-center gap-1 transition-colors"
                                            title="Editar Despacho"
                                        >
                                            <Edit2 size={13} /> Editar
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => generateDespachoPDF(d)}
                                            className="px-2.5 py-1.5 bg-white text-slate-700 border border-slate-200 hover:bg-slate-50 rounded-lg text-xs font-bold flex items-center gap-1 transition-colors"
                                            title="Imprimir PDF"
                                        >
                                            <Printer size={13} /> PDF
                                        </button>
                                        <button
                                            type="button"
                                            onClick={async () => {
                                                if (window.confirm(`Deseja excluir o Despacho Nº ${d.despacho_id || d.despachoId}?`)) {
                                                    await deleteDespachoLocal(d.id);
                                                    toast.success('Despacho excluído.');
                                                    loadDespachos();
                                                }
                                            }}
                                            className="px-2.5 py-1.5 bg-white text-red-600 border border-red-200 hover:bg-red-50 rounded-lg text-xs font-bold flex items-center gap-1 transition-colors"
                                            title="Excluir Despacho"
                                        >
                                            <Trash2 size={13} /> Excluir
                                        </button>
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}
                </div>

                {/* BOTTOM ACTIONS */}
                <div className="fixed bottom-[64px] md:bottom-0 left-0 right-0 bg-white dark:bg-slate-800 border-t border-slate-200 dark:border-slate-700 p-3 sm:p-4 z-40 pb-safe shadow-[0_-10px_20px_rgba(0,0,0,0.08)]">
                    <div className="max-w-7xl mx-auto flex flex-col gap-2">

                        <div className="flex gap-2">
                            <button
                                onClick={() => saveRecord(true)}
                                disabled={saving}
                                className="flex-1 bg-slate-100 dark:bg-slate-700 hover:bg-slate-200 dark:hover:bg-slate-600 text-slate-700 dark:text-slate-200 font-bold py-3 rounded-lg text-xs transition-colors uppercase tracking-wide"
                            >
                                Salvar Rascunho
                            </button>
                            <button
                                onClick={() => saveRecord(false)}
                                disabled={saving || !isValid()}
                                className="flex-1 bg-blue-600 hover:bg-blue-700 disabled:bg-blue-300 text-white font-bold py-3 rounded-lg text-xs transition-colors uppercase tracking-wide shadow-md"
                            >
                                {saving ? 'Salvando...' : 'Finalizar'}
                            </button>
                        </div>
                    </div>
                </div>
            </div>

            {/* Modals and Overlays */}
            {showSignaturePad && (
                <SignaturePadComp
                    title="Assinatura do Agente"
                    onCancel={() => setShowSignaturePad(false)}
                    onSave={(dataUrl) => {
                        setFormData(prev => ({ ...prev, assinaturaAgente: dataUrl }));
                        setShowSignaturePad(false);
                    }}
                />
            )}

            {/* Foto Lightbox / Popup */}
            {selectedPhotoIndex !== null && (
                <div
                    className="fixed inset-0 bg-slate-900/95 backdrop-blur-xl z-[6001] flex flex-col items-center justify-center p-4 animate-in fade-in duration-300"
                    onClick={() => setSelectedPhotoIndex(null)}
                >
                    <div className="absolute top-0 inset-x-0 p-6 flex justify-between items-center z-50">
                        <div className="flex flex-col">
                            <span className="text-white font-black text-sm uppercase tracking-widest drop-shadow-lg">
                                Foto {selectedPhotoIndex + 1} de {formData.fotos?.length}
                            </span>
                            {formData.fotos?.[selectedPhotoIndex]?.legenda && (
                                <span className="text-white/70 text-[10px] font-bold uppercase tracking-wider drop-shadow-md">
                                    {formData.fotos[selectedPhotoIndex].legenda}
                                </span>
                            )}
                        </div>
                        <div className="flex gap-4">
                            <button
                                onClick={(e) => {
                                    e.stopPropagation();
                                    const foto = formData.fotos[selectedPhotoIndex];
                                    downloadPhoto(foto.data || foto, `ocorrencia-foto-${selectedPhotoIndex + 1}.jpg`);
                                }}
                                className="p-3 bg-white/10 hover:bg-white/20 text-white rounded-2xl backdrop-blur-md transition-all border border-white/10 shadow-xl"
                            >
                                <Download size={22} />
                            </button>
                            <button onClick={() => setSelectedPhotoIndex(null)} className="p-3 bg-red-600/20 hover:bg-red-600/40 text-red-100 rounded-2xl backdrop-blur-md transition-all border border-red-500/20 shadow-xl">
                                <X size={22} />
                            </button>
                        </div>
                    </div>

                    {(formData.fotos?.length > 1) && (
                        <>
                            <button onClick={(e) => { e.stopPropagation(); prevPhoto(); }} className="absolute left-4 sm:left-24 top-1/2 -translate-y-1/2 p-4 bg-white/5 hover:bg-white/10 text-white rounded-full backdrop-blur-sm transition-all border border-white/5 z-50">
                                <ChevronLeft size={32} />
                            </button>
                            <button onClick={(e) => { e.stopPropagation(); nextPhoto(); }} className="absolute right-4 top-1/2 -translate-y-1/2 p-4 bg-white/5 hover:bg-white/10 text-white rounded-full backdrop-blur-sm transition-all border border-white/5 z-50">
                                <ChevronRight size={32} />
                            </button>
                        </>
                    )}

                    <div className="relative w-full max-w-7xl max-h-[70vh] flex items-center justify-center p-2" onClick={e => e.stopPropagation()}>
                        <img
                            src={formData.fotos[selectedPhotoIndex]?.data || formData.fotos[selectedPhotoIndex]}
                            className="w-full h-full object-contain rounded-2xl shadow-2xl animate-in zoom-in duration-300"
                        />
                    </div>

                    <div className="absolute bottom-10 flex gap-2 overflow-x-auto p-4 max-w-full no-scrollbar" onClick={e => e.stopPropagation()}>
                        {formData.fotos?.map((f, i) => (
                            <button key={i} onClick={() => setSelectedPhotoIndex(i)} className={`w-14 h-14 rounded-xl overflow-hidden border-2 transition-all flex-shrink-0 ${selectedPhotoIndex === i ? 'border-white scale-110 shadow-lg' : 'border-white/20 opacity-50 hover:opacity-100'}`}>
                                <img src={f.data || f} className="w-full h-full object-cover" />
                            </button>
                        ))}
                    </div>
                </div>
            )}

            {editingPhotoIndex !== null && (
                <ImageEditor
                    imageUrl={formData.fotos[editingPhotoIndex].data || formData.fotos[editingPhotoIndex]}
                    photoData={formData.fotos[editingPhotoIndex]}
                    onSave={(newData) => {
                        const updatedFotos = [...formData.fotos];
                        if (typeof updatedFotos[editingPhotoIndex] === 'string') {
                            updatedFotos[editingPhotoIndex] = { id: crypto.randomUUID(), data: newData, legenda: '' };
                        } else {
                            updatedFotos[editingPhotoIndex].data = newData;
                        }
                        setFormData(prev => ({ ...prev, fotos: updatedFotos }));
                        setEditingPhotoIndex(null);
                    }}
                    onCancel={() => setEditingPhotoIndex(null)}
                />
            )}
        
            {isNortisIAOpen && (
                <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
                    <div className="bg-white rounded-2xl w-full max-w-7xl h-[90vh] flex flex-col overflow-hidden shadow-2xl relative">
                        <button onClick={() => setIsNortisIAOpen(false)} className="absolute right-4 top-4 p-2 bg-slate-100 hover:bg-slate-200 rounded-full z-10 transition-colors">
                            <X size={20} className="text-slate-600" />
                        </button>
                        <NortisQuickSearch 
                            onClose={() => setIsNortisIAOpen(false)} 
                            onAcceptCitation={(citacao) => {
                                setFormData(prev => ({ 
                                    ...prev, 
                                    descricao: prev.descricao ? prev.descricao + "<br><br>" + citacao : citacao 
                                }));
                            }}
                            onApplyReference={(newRef) => {
                                setFormData(prev => ({ 
                                    ...prev, 
                                    referencias_normativas: [...(prev.referencias_normativas || []), newRef] 
                                }));
                            }}
                        />
                    </div>
                </div>
            )}
            {showDespachoModal && (
                <DespachoModal
                    isOpen={showDespachoModal}
                    onClose={() => {
                        setShowDespachoModal(false);
                        setSelectedDespachoForEdit(null);
                    }}
                    vistoriaData={{
                        ...formData,
                        vistoriaId: formData.ocorrencia_id_format || id,
                        id: formData.ocorrencia_id_format || id,
                        solicitante: formData.solicitante_nome || formData.solicitante,
                        endereco: `${formData.endereco || ''}${formData.bairro ? `, ${formData.bairro}` : ''}`,
                        grauRisco: formData.nivel_gravidade,
                        tipo_ocorrencia: formData.tipo_ocorrencia,
                        isOcorrencia: true
                    }}
                    userProfile={userProfile}
                    initialDespacho={selectedDespachoForEdit}
                    onDespachoCreated={() => {
                        setShowDespachoModal(false);
                        setSelectedDespachoForEdit(null);
                        loadDespachos();
                    }}
                />
            )}
        </div>
    );
}
