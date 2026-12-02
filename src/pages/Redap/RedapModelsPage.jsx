import React, { useState, useEffect, useContext } from 'react';
import {
    Layers, Sparkles, CheckCircle2, FileCode2, Plus, Trash2, Save,
    Search, X, ChevronDown, ChevronUp, CopyPlus, Shield, AlertCircle
} from 'lucide-react';
import { UserContext } from '../../App';
import * as redapV3 from '../../services/redapV3Service';
import {
    SECRETARIA_CATALOG,
    DEFAULT_DANOS_AMBIENTAIS_ITEMS,
    normalizePrejuizoConfigList,
} from '../../utils/redapModelsConfig';
import { useToast } from '../../components/ToastNotification';

const slugifySecretariaKey = (name) => {
    const clean = String(name || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/^secretaria\s+(municipal\s+)?(de\s+|da\s+|do\s+)?/i, '')
        .replace(/[^a-zA-Z0-9\s]/g, ' ')
        .trim()
        .split(/\s+/)
        .filter(Boolean)
        .map(w => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
        .join('');
    return clean ? `Redap_${clean}` : '';
};

const createEmptyModel = ({ secretaria_key, secretaria_nome }) => ({
    secretaria_key,
    secretaria_nome,
    nome: `Formulário Setorial — ${secretaria_nome.replace(/^Secretaria\s+(de\s+)?/i, '')}`,
    versao: 1,
    ativo: true,
    piloto: false,
    configuracao_json: {
        model: secretaria_key.replace(/^Redap_/i, '').toLowerCase(),
        version: 1,
        has_danos_humanos: false,
        has_danos_ambientais: /meio.?ambiente/i.test(secretaria_nome || secretaria_key),
        aviso_tecnico: '',
        danos_humanos_items: [],
        danos_ambientais_items: /meio.?ambiente/i.test(secretaria_nome || secretaria_key)
            ? JSON.parse(JSON.stringify(DEFAULT_DANOS_AMBIENTAIS_ITEMS))
            : [],
        danos_infraestrutura_categorias: [
            {
                categoria: 'Instalações e Infraestrutura do Setor',
                items: ['Instalações Públicas', 'Equipamentos e Veículos'],
            },
        ],
        prejuizos_servicos: [
            {
                nome: 'Serviços Públicos Essenciais do Setor',
                obrigatorio: false,
                pre_lancado: true,
                campos_obrigatorios: { valor: true, descricao: false, localidade: false },
            },
        ],
        prejuizos_privados_servicos: [],
        has_atuacao_orgao: true,
        has_ia_textos: true,
    },
});

const RedapModelsPage = () => {
    const user = useContext(UserContext);
    const { toast } = useToast();
    const isDC = redapV3.isDefesaCivilRole(user?.role);

    const [models, setModels] = useState([]);
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [searchTerm, setSearchTerm] = useState('');
    const [draft, setDraft] = useState(null);
    const [isDirty, setIsDirty] = useState(false);
    const [showJson, setShowJson] = useState(false);

    // Inputs auxiliares para adicionar itens/serviços
    const [newItemByCat, setNewItemByCat] = useState({});
    const [newServico, setNewServico] = useState('');
    const [newServicoPrivado, setNewServicoPrivado] = useState('');

    // Modal Novo Modelo / Secretaria
    const [showNewModal, setShowNewModal] = useState(false);
    const [newMode, setNewMode] = useState('catalog'); // 'catalog' | 'custom'
    const [selectedCatKey, setSelectedCatKey] = useState('');
    const [customSecNome, setCustomSecNome] = useState('');
    const [customSecKey, setCustomSecKey] = useState('');

    const loadModels = async (keepKey = null) => {
        setLoading(true);
        try {
            const list = await redapV3.listRedapModels();
            setModels(list || []);
            const target = keepKey
                ? (list || []).find(m => m.secretaria_key === keepKey)
                : (list?.[0] || null);
            if (target) {
                setDraft(JSON.parse(JSON.stringify(target)));
                setIsDirty(false);
            }
        } catch (err) {
            console.error(err);
            toast.error('Erro', 'Não foi possível carregar os modelos.');
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        loadModels();
    }, []);

    const selectModel = (m) => {
        if (isDirty && !window.confirm('Há alterações não salvas neste modelo. Deseja descartá-las e trocar de secretaria?')) {
            return;
        }
        setDraft(JSON.parse(JSON.stringify(m)));
        setIsDirty(false);
        setNewItemByCat({});
        setNewServico('');
        setNewServicoPrivado('');
    };

    const updateDraft = (updater) => {
        setDraft(prev => {
            const next = typeof updater === 'function' ? updater(prev) : updater;
            return next;
        });
        setIsDirty(true);
    };

    const updateCfg = (field, value) => {
        updateDraft(prev => ({
            ...prev,
            configuracao_json: {
                ...(prev.configuracao_json || {}),
                [field]: value,
            },
        }));
    };

    // Danos Humanos: indicadores
    const addHumanoIndicator = () => {
        const list = draft?.configuracao_json?.danos_humanos_items || [];
        updateCfg('danos_humanos_items', [
            ...list,
            { key: `indicador_${Date.now()}`, label: '', help: '' },
        ]);
    };

    const updateHumanoIndicator = (idx, field, val) => {
        const list = draft?.configuracao_json?.danos_humanos_items || [];
        const next = list.map((item, i) => {
            if (i !== idx) return item;
            const updated = { ...item, [field]: val };
            if (field === 'label' && (!item.key || item.key.startsWith('indicador_'))) {
                updated.key = val
                    .normalize('NFD')
                    .replace(/[\u0300-\u036f]/g, '')
                    .toLowerCase()
                    .replace(/[^a-z0-9]+/g, '_')
                    .replace(/^_|_$/g, '') || item.key;
            }
            return updated;
        });
        updateCfg('danos_humanos_items', next);
    };

    const removeHumanoIndicator = (idx) => {
        const list = draft?.configuracao_json?.danos_humanos_items || [];
        updateCfg('danos_humanos_items', list.filter((_, i) => i !== idx));
    };

    // Danos Ambientais: toggle e indicadores
    const toggleDanosAmbientais = (checked) => {
        updateDraft(prev => {
            const curCfg = prev.configuracao_json || {};
            const curItems = curCfg.danos_ambientais_items || [];
            return {
                ...prev,
                configuracao_json: {
                    ...curCfg,
                    has_danos_ambientais: checked,
                    danos_ambientais_items: checked && curItems.length === 0
                        ? JSON.parse(JSON.stringify(DEFAULT_DANOS_AMBIENTAIS_ITEMS))
                        : curItems,
                },
            };
        });
    };

    const addAmbientalIndicator = () => {
        const list = draft?.configuracao_json?.danos_ambientais_items || [];
        updateCfg('danos_ambientais_items', [
            ...list,
            {
                key: `ambiental_${Date.now()}`,
                label: '',
                tipo_medicao: 'percentual',
                unidade: '%',
                obrigatorio: true,
                help: '',
            },
        ]);
    };

    const updateAmbientalIndicator = (idx, field, val) => {
        const list = draft?.configuracao_json?.danos_ambientais_items || [];
        const next = list.map((item, i) => {
            if (i !== idx) return item;
            const updated = { ...item, [field]: val };
            if (field === 'tipo_medicao') {
                updated.unidade = val === 'area' ? 'ha' : val === 'percentual' ? '%' : '';
            }
            if (field === 'label' && (!item.key || item.key.startsWith('ambiental_'))) {
                updated.key = val
                    .normalize('NFD')
                    .replace(/[\u0300-\u036f]/g, '')
                    .toLowerCase()
                    .replace(/[^a-z0-9]+/g, '_')
                    .replace(/^_|_$/g, '') || item.key;
            }
            return updated;
        });
        updateCfg('danos_ambientais_items', next);
    };

    const removeAmbientalIndicator = (idx) => {
        const list = draft?.configuracao_json?.danos_ambientais_items || [];
        updateCfg('danos_ambientais_items', list.filter((_, i) => i !== idx));
    };

    // Categorias e Itens de Infraestrutura
    const addCategoria = () => {
        const cats = draft?.configuracao_json?.danos_infraestrutura_categorias || [];
        updateCfg('danos_infraestrutura_categorias', [
            ...cats,
            { categoria: 'Nova Categoria de Infraestrutura', items: [] },
        ]);
    };

    const updateCategoriaNome = (catIdx, nome) => {
        const cats = draft?.configuracao_json?.danos_infraestrutura_categorias || [];
        updateCfg(
            'danos_infraestrutura_categorias',
            cats.map((c, i) => (i === catIdx ? { ...c, categoria: nome } : c))
        );
    };

    const removeCategoria = (catIdx) => {
        const cats = draft?.configuracao_json?.danos_infraestrutura_categorias || [];
        updateCfg('danos_infraestrutura_categorias', cats.filter((_, i) => i !== catIdx));
    };

    const addItemToCategoria = (catIdx) => {
        const text = (newItemByCat[catIdx] || '').trim();
        if (!text) return;
        const cats = draft?.configuracao_json?.danos_infraestrutura_categorias || [];
        updateCfg(
            'danos_infraestrutura_categorias',
            cats.map((c, i) =>
                i === catIdx ? { ...c, items: [...(c.items || []), text] } : c
            )
        );
        setNewItemByCat(prev => ({ ...prev, [catIdx]: '' }));
    };

    const removeItemFromCategoria = (catIdx, itemIdx) => {
        const cats = draft?.configuracao_json?.danos_infraestrutura_categorias || [];
        updateCfg(
            'danos_infraestrutura_categorias',
            cats.map((c, i) =>
                i === catIdx ? { ...c, items: (c.items || []).filter((_, j) => j !== itemIdx) } : c
            )
        );
    };

    // Prejuízos Econômicos (Públicos e Privados) com pré-lançamento e obrigatoriedade
    const addServicoPrejuizo = (fieldKey = 'prejuizos_servicos') => {
        const isPriv = fieldKey === 'prejuizos_privados_servicos';
        const text = (isPriv ? newServicoPrivado : newServico).trim();
        if (!text) return;
        const list = normalizePrejuizoConfigList(draft?.configuracao_json?.[fieldKey] || []);
        updateCfg(fieldKey, [
            ...list,
            {
                nome: text,
                obrigatorio: false,
                pre_lancado: true,
                campos_obrigatorios: {
                    valor: true,
                    descricao: false,
                    localidade: false,
                },
            },
        ]);
        if (isPriv) setNewServicoPrivado('');
        else setNewServico('');
    };

    const updateServicoPrejuizo = (fieldKey, idx, updater) => {
        const list = normalizePrejuizoConfigList(draft?.configuracao_json?.[fieldKey] || []);
        updateCfg(
            fieldKey,
            list.map((item, i) => (i === idx ? updater(item) : item))
        );
    };

    const removeServicoPrejuizo = (fieldKey, idx) => {
        const list = normalizePrejuizoConfigList(draft?.configuracao_json?.[fieldKey] || []);
        updateCfg(fieldKey, list.filter((_, i) => i !== idx));
    };

    // Salvar (mesma versão ou nova versão)
    const handleSave = async (bumpVersion = false) => {
        if (!draft) return;
        if (!draft.secretaria_nome?.trim() || !draft.nome?.trim()) {
            toast.warning('Campos obrigatórios', 'Informe o nome da secretaria e do modelo.');
            return;
        }
        setSaving(true);
        try {
            const nextVersao = bumpVersion ? (Number(draft.versao) || 1) + 1 : (Number(draft.versao) || 1);
            const payload = {
                ...draft,
                versao: nextVersao,
                configuracao_json: {
                    ...(draft.configuracao_json || {}),
                    version: nextVersao,
                },
            };
            const saved = await redapV3.saveRedapModel(payload);
            toast.success(
                bumpVersion ? `Nova versão v${nextVersao} publicada!` : 'Modelo salvo com sucesso!',
                'As alterações já estão ativas para os formulários desta secretaria.'
            );
            await loadModels(saved?.secretaria_key || draft.secretaria_key);
        } catch (err) {
            console.error(err);
            toast.error('Erro ao salvar', 'Verifique sua conexão e permissões no banco.');
        } finally {
            setSaving(false);
        }
    };

    // Criar novo modelo / secretaria
    const existingKeys = new Set(models.map(m => m.secretaria_key));
    const availableCatalogSecretarias = SECRETARIA_CATALOG.filter(s => !existingKeys.has(s.key));

    const handleOpenNewModal = () => {
        if (availableCatalogSecretarias.length > 0) {
            setNewMode('catalog');
            setSelectedCatKey(availableCatalogSecretarias[0].key);
        } else {
            setNewMode('custom');
        }
        setCustomSecNome('');
        setCustomSecKey('');
        setShowNewModal(true);
    };

    const handleCreateNewModel = async (e) => {
        e.preventDefault();
        let secKey = '';
        let secNome = '';

        if (newMode === 'catalog') {
            const cat = SECRETARIA_CATALOG.find(s => s.key === selectedCatKey);
            if (!cat) {
                toast.warning('Selecione uma secretaria.');
                return;
            }
            secKey = cat.key;
            secNome = cat.nome;
        } else {
            secNome = customSecNome.trim();
            secKey = (customSecKey.trim() || slugifySecretariaKey(secNome)).replace(/\s+/g, '_');
            if (!secNome || !secKey) {
                toast.warning('Dados incompletos', 'Informe o nome da nova secretaria/órgão.');
                return;
            }
            if (existingKeys.has(secKey)) {
                toast.warning('Chave já existente', `Já existe um modelo cadastrado com a chave ${secKey}.`);
                return;
            }
        }

        setSaving(true);
        try {
            const novo = createEmptyModel({ secretaria_key: secKey, secretaria_nome: secNome });
            const saved = await redapV3.saveRedapModel(novo);
            setShowNewModal(false);
            toast.success('Novo modelo criado!', `${secNome} agora está disponível no REDAP e pronto para personalização.`);
            await loadModels(saved?.secretaria_key || secKey);
        } catch (err) {
            console.error(err);
            toast.error('Erro ao criar modelo', 'Não foi possível salvar o novo modelo.');
        } finally {
            setSaving(false);
        }
    };

    const filteredModels = models.filter(m => {
        const q = searchTerm.trim().toLowerCase();
        if (!q) return true;
        return (
            (m.secretaria_nome || '').toLowerCase().includes(q) ||
            (m.nome || '').toLowerCase().includes(q) ||
            (m.secretaria_key || '').toLowerCase().includes(q)
        );
    });

    if (!isDC) {
        return (
            <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-12 text-center space-y-2">
                <Shield size={32} className="mx-auto text-rose-500" />
                <h2 className="text-base font-black">Acesso Restrito</h2>
                <p className="text-xs text-slate-500">Somente a Defesa Civil pode gerenciar e editar os modelos setoriais REDAP.</p>
            </div>
        );
    }

    if (loading) {
        return (
            <div className="flex items-center justify-center py-24">
                <div className="w-10 h-10 border-4 border-blue-600 border-t-transparent rounded-full animate-spin" />
            </div>
        );
    }

    const cfg = draft?.configuracao_json || {};

    return (
        <div className="space-y-6 pb-16">
            {/* Cabeçalho */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                    <h1 className="text-2xl font-black tracking-tight">Editor Visual de Modelos REDAP</h1>
                    <p className="text-xs text-slate-500 font-medium mt-0.5">
                        Configure seções, categorias de danos e serviços previstos por secretaria — ou cadastre novas secretarias/órgãos.
                    </p>
                </div>
                <button
                    type="button"
                    onClick={handleOpenNewModal}
                    className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-black uppercase tracking-wider shadow-md shadow-blue-600/20 shrink-0"
                >
                    <Plus size={16} /> Novo Modelo / Secretaria
                </button>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                {/* Lista Lateral de Secretarias / Modelos */}
                <div className="space-y-3">
                    <div className="relative">
                        <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                        <input
                            type="text"
                            value={searchTerm}
                            onChange={(e) => setSearchTerm(e.target.value)}
                            placeholder="Filtrar secretaria..."
                            className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-semibold outline-none"
                        />
                    </div>

                    <div className="space-y-2 max-h-[70vh] overflow-y-auto pr-1">
                        {filteredModels.map(m => (
                            <button
                                key={m.secretaria_key}
                                type="button"
                                onClick={() => selectModel(m)}
                                className={`w-full text-left p-4 rounded-2xl border transition-all ${
                                    draft?.secretaria_key === m.secretaria_key
                                        ? 'bg-blue-50 dark:bg-blue-900/20 border-blue-600 shadow-sm'
                                        : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-blue-300'
                                }`}
                            >
                                <div className="flex items-center justify-between gap-2">
                                    <span className="font-black text-sm text-slate-900 dark:text-white leading-snug">
                                        {m.secretaria_nome}
                                    </span>
                                    <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 shrink-0">
                                        v{m.versao || 1}
                                    </span>
                                </div>
                                <div className="flex items-center gap-2 mt-1.5 flex-wrap">
                                    {m.piloto && (
                                        <span className="inline-flex items-center gap-1 text-[9px] font-black uppercase px-2 py-0.5 rounded-full bg-amber-100 text-amber-800">
                                            <Sparkles size={9} /> Piloto
                                        </span>
                                    )}
                                    <span className={`inline-flex items-center gap-1 text-[9px] font-black uppercase ${
                                        m.ativo !== false ? 'text-emerald-600' : 'text-slate-400'
                                    }`}>
                                        <CheckCircle2 size={10} /> {m.ativo !== false ? 'Ativo' : 'Inativo'}
                                    </span>
                                </div>
                            </button>
                        ))}
                    </div>
                </div>

                {/* Painel Principal — Editor Visual */}
                {draft && (
                    <div className="lg:col-span-2 bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-6 space-y-6 shadow-sm">
                        {/* Barra Superior do Editor */}
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-4">
                            <div className="flex items-center gap-2.5">
                                <div className="w-9 h-9 rounded-xl bg-blue-50 dark:bg-blue-900/30 text-blue-600 flex items-center justify-center shrink-0">
                                    <Layers size={18} />
                                </div>
                                <div>
                                    <div className="flex items-center gap-2">
                                        <h2 className="text-base font-black">{draft.secretaria_nome}</h2>
                                        {isDirty && (
                                            <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[9px] font-black uppercase">
                                                Não salvo
                                            </span>
                                        )}
                                    </div>
                                    <p className="text-[11px] text-slate-500">
                                        Chave: <code className="font-mono font-bold">{draft.secretaria_key}</code> • Versão <strong>v{draft.versao || 1}</strong>
                                    </p>
                                </div>
                            </div>

                            <div className="flex items-center gap-2 flex-wrap">
                                <button
                                    type="button"
                                    disabled={saving}
                                    onClick={() => handleSave(true)}
                                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-[11px] font-black uppercase disabled:opacity-50"
                                    title="Salva incrementando a versão (v+1)"
                                >
                                    <CopyPlus size={14} /> Nova Versão (v{(Number(draft.versao) || 1) + 1})
                                </button>
                                <button
                                    type="button"
                                    disabled={saving}
                                    onClick={() => handleSave(false)}
                                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black uppercase shadow disabled:opacity-50"
                                >
                                    <Save size={14} /> {saving ? 'Salvando...' : 'Salvar Modelo'}
                                </button>
                            </div>
                        </div>

                        {/* Dados Básicos */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                            <div>
                                <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">
                                    Nome da Secretaria / Órgão *
                                </label>
                                <input
                                    type="text"
                                    value={draft.secretaria_nome || ''}
                                    onChange={(e) => updateDraft(p => ({ ...p, secretaria_nome: e.target.value }))}
                                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-bold outline-none"
                                />
                            </div>
                            <div>
                                <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">
                                    Título do Formulário Setorial *
                                </label>
                                <input
                                    type="text"
                                    value={draft.nome || ''}
                                    onChange={(e) => updateDraft(p => ({ ...p, nome: e.target.value }))}
                                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-bold outline-none"
                                />
                            </div>
                        </div>

                        {/* Toggles de Seções */}
                        <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 space-y-3">
                            <div className="flex items-center justify-between flex-wrap gap-3">
                                <label className="flex items-center gap-2.5 cursor-pointer">
                                    <input
                                        type="checkbox"
                                        checked={draft.ativo !== false}
                                        onChange={(e) => updateDraft(p => ({ ...p, ativo: e.target.checked }))}
                                        className="w-4 h-4 rounded accent-emerald-600"
                                    />
                                    <span className="text-xs font-black text-slate-700 dark:text-slate-200">
                                        Modelo Ativo (disponível para convocação em eventos)
                                    </span>
                                </label>

                                <label className="flex items-center gap-2.5 cursor-pointer">
                                    <input
                                        type="checkbox"
                                        checked={Boolean(cfg.has_danos_humanos)}
                                        onChange={(e) => updateCfg('has_danos_humanos', e.target.checked)}
                                        className="w-4 h-4 rounded accent-blue-600"
                                    />
                                    <span className="text-xs font-black text-slate-700 dark:text-slate-200">
                                        Habilitar seção de Danos Humanos
                                    </span>
                                </label>

                                <label className="flex items-center gap-2.5 cursor-pointer">
                                    <input
                                        type="checkbox"
                                        checked={Boolean(cfg.has_danos_ambientais)}
                                        onChange={(e) => toggleDanosAmbientais(e.target.checked)}
                                        className="w-4 h-4 rounded accent-emerald-600"
                                    />
                                    <span className="text-xs font-black text-slate-700 dark:text-slate-200">
                                        Habilitar seção de Danos Ambientais
                                    </span>
                                </label>
                            </div>

                            <div>
                                <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">
                                    Aviso Técnico no Topo do Formulário (Opcional)
                                </label>
                                <input
                                    type="text"
                                    value={cfg.aviso_tecnico || ''}
                                    onChange={(e) => updateCfg('aviso_tecnico', e.target.value)}
                                    placeholder="Ex: Conferir criteriosamente os dados antes do envio oficial..."
                                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium outline-none"
                                />
                            </div>
                        </div>

                        {/* Indicadores de Danos Humanos (se habilitado) */}
                        {cfg.has_danos_humanos && (
                            <div className="space-y-3 p-4 rounded-2xl border border-rose-200 dark:border-rose-900/50 bg-rose-50/40 dark:bg-rose-950/10">
                                <div className="flex items-center justify-between gap-2">
                                    <span className="text-xs font-black uppercase text-rose-800 dark:text-rose-300">
                                        Indicadores de Danos Humanos ({(cfg.danos_humanos_items || []).length})
                                    </span>
                                    <button
                                        type="button"
                                        onClick={addHumanoIndicator}
                                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[10px] font-black uppercase"
                                    >
                                        <Plus size={12} /> Adicionar Indicador
                                    </button>
                                </div>

                                {(cfg.danos_humanos_items || []).length === 0 ? (
                                    <p className="text-xs italic text-slate-400">Nenhum indicador cadastrado. Adicione ex.: Mortos, Feridos, Desalojados...</p>
                                ) : (
                                    <div className="space-y-2">
                                        {(cfg.danos_humanos_items || []).map((ind, idx) => (
                                            <div key={idx} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center bg-white dark:bg-slate-900 p-2.5 rounded-xl border border-rose-100 dark:border-slate-800">
                                                <div className="sm:col-span-4">
                                                    <input
                                                        type="text"
                                                        value={ind.label || ''}
                                                        onChange={(e) => updateHumanoIndicator(idx, 'label', e.target.value)}
                                                        placeholder="Nome (Ex: Feridos)"
                                                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-bold outline-none"
                                                    />
                                                </div>
                                                <div className="sm:col-span-7">
                                                    <input
                                                        type="text"
                                                        value={ind.help || ''}
                                                        onChange={(e) => updateHumanoIndicator(idx, 'help', e.target.value)}
                                                        placeholder="Texto explicativo de apoio ao servidor..."
                                                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs outline-none"
                                                    />
                                                </div>
                                                <div className="sm:col-span-1 flex justify-end">
                                                    <button
                                                        type="button"
                                                        onClick={() => removeHumanoIndicator(idx)}
                                                        className="p-1.5 rounded-lg bg-rose-50 text-rose-600 hover:bg-rose-100"
                                                    >
                                                        <Trash2 size={13} />
                                                    </button>
                                                </div>
                                            </div>
                                        ))}
                                    </div>
                                )}
                            </div>
                        )}

                        {/* Indicadores de Danos Ambientais (se habilitado) */}
                        {cfg.has_danos_ambientais && (
                            <div className="space-y-3 p-4 rounded-2xl border border-emerald-200 dark:border-emerald-900/50 bg-emerald-50/40 dark:bg-emerald-950/10">
                                <div className="flex items-center justify-between gap-2 flex-wrap">
                                    <div>
                                        <span className="text-xs font-black uppercase text-emerald-800 dark:text-emerald-300 block">
                                            Indicadores de Danos Ambientais ({(cfg.danos_ambientais_items || []).length})
                                        </span>
                                        <span className="text-[10px] text-emerald-700/80 dark:text-emerald-400">
                                            Cada item terá resposta Sim/Não; em caso positivo, abre o campo de medição (% população atingida ou área atingida).
                                        </span>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={addAmbientalIndicator}
                                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-black uppercase"
                                    >
                                        <Plus size={12} /> Adicionar Dano Ambiental
                                    </button>
                                </div>

                                {(cfg.danos_ambientais_items || []).length === 0 ? (
                                    <p className="text-xs italic text-slate-400">Nenhum indicador ambiental cadastrado.</p>
                                ) : (
                                    <div className="space-y-2">
                                        {(cfg.danos_ambientais_items || []).map((ind, idx) => (
                                            <div key={idx} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center bg-white dark:bg-slate-900 p-2.5 rounded-xl border border-emerald-100 dark:border-slate-800">
                                                <div className="sm:col-span-4">
                                                    <input
                                                        type="text"
                                                        value={ind.label || ''}
                                                        onChange={(e) => updateAmbientalIndicator(idx, 'label', e.target.value)}
                                                        placeholder="Ex: Poluição da Água / Incêndio em APP"
                                                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-bold outline-none"
                                                    />
                                                </div>
                                                <div className="sm:col-span-3">
                                                    <select
                                                        value={ind.tipo_medicao || 'percentual'}
                                                        onChange={(e) => updateAmbientalIndicator(idx, 'tipo_medicao', e.target.value)}
                                                        className="w-full px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-[11px] font-bold outline-none"
                                                    >
                                                        <option value="percentual">Sim/Não + % Pop. Atingida</option>
                                                        <option value="area">Sim/Não + Área Atingida</option>
                                                        <option value="texto">Sim/Não + Detalhamento</option>
                                                    </select>
                                                </div>
                                                <div className="sm:col-span-3">
                                                    <input
                                                        type="text"
                                                        value={ind.help || ''}
                                                        onChange={(e) => updateAmbientalIndicator(idx, 'help', e.target.value)}
                                                        placeholder="Orientação ao servidor..."
                                                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs outline-none"
                                                    />
                                                </div>
                                                <div className="sm:col-span-2 flex items-center justify-end gap-2">
                                                    <label className="inline-flex items-center gap-1 text-[10px] font-black uppercase text-slate-600 dark:text-slate-300 cursor-pointer" title="Tornar resposta obrigatória">
                                                        <input
                                                            type="checkbox"
                                                            checked={Boolean(ind.obrigatorio)}
                                                            onChange={(e) => updateAmbientalIndicator(idx, 'obrigatorio', e.target.checked)}
                                                            className="w-3.5 h-3.5 accent-amber-600"
                                                        />
                                                        Obrig.
                                                    </label>
                                                    <button
                                                        type="button"
                                                        onClick={() => removeAmbientalIndicator(idx)}
                                                        className="p-1.5 rounded-lg bg-rose-50 text-rose-600 hover:bg-rose-100"
                                                    >
                                                        <Trash2 size={13} />
                                                    </button>
                                                </div>
                                            </div>
                                        ))}
                                    </div>
                                )}
                            </div>
                        )}

                        {/* Categorias e Itens de Infraestrutura */}
                        <div className="space-y-3">
                            <div className="flex items-center justify-between gap-2">
                                <span className="text-xs font-black uppercase text-slate-700 dark:text-slate-200">
                                    Categorias e Itens de Infraestrutura ({(cfg.danos_infraestrutura_categorias || []).length})
                                </span>
                                <button
                                    type="button"
                                    onClick={addCategoria}
                                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-[10px] font-black uppercase"
                                >
                                    <Plus size={12} /> Nova Categoria
                                </button>
                            </div>

                            <div className="space-y-3">
                                {(cfg.danos_infraestrutura_categorias || []).map((cat, catIdx) => (
                                    <div
                                        key={catIdx}
                                        className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 space-y-3"
                                    >
                                        <div className="flex items-center gap-2">
                                            <input
                                                type="text"
                                                value={cat.categoria || ''}
                                                onChange={(e) => updateCategoriaNome(catIdx, e.target.value)}
                                                placeholder="Nome da Categoria"
                                                className="flex-1 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-black outline-none"
                                            />
                                            <button
                                                type="button"
                                                onClick={() => removeCategoria(catIdx)}
                                                className="p-2 rounded-xl bg-rose-50 text-rose-600 hover:bg-rose-100"
                                                title="Remover categoria"
                                            >
                                                <Trash2 size={14} />
                                            </button>
                                        </div>

                                        {/* Chips de itens */}
                                        <div className="flex flex-wrap gap-1.5">
                                            {(cat.items || []).map((it, itemIdx) => (
                                                <span
                                                    key={itemIdx}
                                                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-slate-700 dark:text-slate-200"
                                                >
                                                    {it}
                                                    <button
                                                        type="button"
                                                        onClick={() => removeItemFromCategoria(catIdx, itemIdx)}
                                                        className="text-slate-400 hover:text-rose-600"
                                                    >
                                                        <X size={12} />
                                                    </button>
                                                </span>
                                            ))}
                                        </div>

                                        {/* Adicionar novo item à categoria */}
                                        <div className="flex gap-2">
                                            <input
                                                type="text"
                                                value={newItemByCat[catIdx] || ''}
                                                onChange={(e) => setNewItemByCat(prev => ({ ...prev, [catIdx]: e.target.value }))}
                                                onKeyDown={(e) => {
                                                    if (e.key === 'Enter') {
                                                        e.preventDefault();
                                                        addItemToCategoria(catIdx);
                                                    }
                                                }}
                                                placeholder="Adicionar item sugerido nesta categoria (Enter para incluir)..."
                                                className="flex-1 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs outline-none"
                                            />
                                            <button
                                                type="button"
                                                onClick={() => addItemToCategoria(catIdx)}
                                                className="px-3 py-1.5 rounded-xl bg-blue-50 hover:bg-blue-100 text-blue-700 text-xs font-black uppercase"
                                            >
                                                + Item
                                            </button>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </div>

                        {/* Prejuízos Econômicos Públicos e Privados Previstos (separados, com pré-lançamento e obrigatoriedade) */}
                        {[
                            {
                                fieldKey: 'prejuizos_servicos',
                                title: 'Prejuízos Econômicos Públicos Previstos',
                                subtitle: 'Itens pré-lançados já aparecem no formulário da secretaria com opção "Não houve prejuízo" ou "Houve prejuízo".',
                                placeholder: 'Ex: Abastecimento de água potável / Transporte escolar emergencial...',
                                inputVal: newServico,
                                setInputVal: setNewServico,
                                accentBtn: 'bg-emerald-600 hover:bg-emerald-700',
                                badgeBg: 'bg-blue-50 dark:bg-blue-950/30 border-blue-200 dark:border-blue-900/50',
                            },
                            {
                                fieldKey: 'prejuizos_privados_servicos',
                                title: 'Prejuízos Econômicos Privados Previstos',
                                subtitle: 'Cadastre setores privados (ex: Agricultura, Pecuária, Comércio, Indústria) para pré-lançamento e obrigatoriedade.',
                                placeholder: 'Ex: Agricultura / Pecuária / Comércio / Indústria / Serviços...',
                                inputVal: newServicoPrivado,
                                setInputVal: setNewServicoPrivado,
                                accentBtn: 'bg-indigo-600 hover:bg-indigo-700',
                                badgeBg: 'bg-indigo-50/50 dark:bg-indigo-950/20 border-indigo-200 dark:border-indigo-900/50',
                            },
                        ].map((group) => {
                            const normalizedList = normalizePrejuizoConfigList(cfg[group.fieldKey] || []);
                            return (
                                <div key={group.fieldKey} className={`space-y-3 p-4 rounded-2xl border ${group.badgeBg}`}>
                                    <div>
                                        <span className="text-xs font-black uppercase text-slate-800 dark:text-slate-100 block">
                                            {group.title} ({normalizedList.length})
                                        </span>
                                        <span className="text-[10px] text-slate-500 dark:text-slate-400">
                                            {group.subtitle}
                                        </span>
                                    </div>

                                    <div className="space-y-2">
                                        {normalizedList.map((serv, idx) => (
                                            <div
                                                key={idx}
                                                className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 space-y-2"
                                            >
                                                <div className="flex items-center justify-between gap-2 flex-wrap">
                                                    <span className="text-xs font-black text-slate-800 dark:text-slate-100">{serv.nome}</span>
                                                    <div className="flex items-center gap-3 flex-wrap">
                                                        <label className="inline-flex items-center gap-1.5 text-[10px] font-black uppercase text-blue-700 dark:text-blue-300 cursor-pointer" title="Exibir já pré-lançado no formulário da secretaria">
                                                            <input
                                                                type="checkbox"
                                                                checked={Boolean(serv.pre_lancado)}
                                                                onChange={(e) =>
                                                                    updateServicoPrejuizo(group.fieldKey, idx, (it) => ({
                                                                        ...it,
                                                                        pre_lancado: e.target.checked,
                                                                    }))
                                                                }
                                                                className="w-3.5 h-3.5 accent-blue-600"
                                                            />
                                                            Pré-lançado
                                                        </label>
                                                        <label className="inline-flex items-center gap-1.5 text-[10px] font-black uppercase text-amber-700 dark:text-amber-300 cursor-pointer" title="Secretaria deve marcar Não houve ou preencher Houve prejuízo">
                                                            <input
                                                                type="checkbox"
                                                                checked={Boolean(serv.obrigatorio)}
                                                                onChange={(e) =>
                                                                    updateServicoPrejuizo(group.fieldKey, idx, (it) => ({
                                                                        ...it,
                                                                        obrigatorio: e.target.checked,
                                                                        pre_lancado: e.target.checked ? true : it.pre_lancado,
                                                                    }))
                                                                }
                                                                className="w-3.5 h-3.5 accent-amber-600"
                                                            />
                                                            Obrigatório
                                                        </label>
                                                        <button
                                                            type="button"
                                                            onClick={() => removeServicoPrejuizo(group.fieldKey, idx)}
                                                            className="p-1 rounded-lg text-slate-400 hover:text-rose-600"
                                                        >
                                                            <Trash2 size={13} />
                                                        </button>
                                                    </div>
                                                </div>

                                                {(serv.pre_lancado || serv.obrigatorio) && (
                                                    <div className="flex items-center gap-3 flex-wrap pt-1.5 border-t border-slate-100 dark:border-slate-800 text-[10px] text-slate-500">
                                                        <span className="font-black uppercase tracking-wider text-slate-400">
                                                            Campos obrigatórios se houver prejuízo:
                                                        </span>
                                                        {[
                                                            { k: 'valor', l: 'Valor (R$)' },
                                                            { k: 'descricao', l: 'Descrição / Impacto' },
                                                            { k: 'localidade', l: 'Localidade' },
                                                        ].map(cf => (
                                                            <label key={cf.k} className="inline-flex items-center gap-1 font-bold text-slate-600 dark:text-slate-300 cursor-pointer">
                                                                <input
                                                                    type="checkbox"
                                                                    checked={Boolean(serv.campos_obrigatorios?.[cf.k])}
                                                                    onChange={(e) =>
                                                                        updateServicoPrejuizo(group.fieldKey, idx, (it) => ({
                                                                            ...it,
                                                                            campos_obrigatorios: {
                                                                                ...(it.campos_obrigatorios || {}),
                                                                                [cf.k]: e.target.checked,
                                                                            },
                                                                        }))
                                                                    }
                                                                    className="w-3 h-3 accent-emerald-600"
                                                                />
                                                                {cf.l}
                                                            </label>
                                                        ))}
                                                    </div>
                                                )}
                                            </div>
                                        ))}
                                    </div>

                                    <div className="flex gap-2">
                                        <input
                                            type="text"
                                            value={group.inputVal}
                                            onChange={(e) => group.setInputVal(e.target.value)}
                                            onKeyDown={(e) => {
                                                if (e.key === 'Enter') {
                                                    e.preventDefault();
                                                    addServicoPrejuizo(group.fieldKey);
                                                }
                                            }}
                                            placeholder={group.placeholder}
                                            className="flex-1 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs outline-none"
                                        />
                                        <button
                                            type="button"
                                            onClick={() => addServicoPrejuizo(group.fieldKey)}
                                            className={`px-3.5 py-2 rounded-xl ${group.accentBtn} text-white text-xs font-black uppercase`}
                                        >
                                            + Adicionar
                                        </button>
                                    </div>
                                </div>
                            );
                        })}

                        {/* Prévia JSON (recolhível) */}
                        <div className="border-t border-slate-100 dark:border-slate-800 pt-3">
                            <button
                                type="button"
                                onClick={() => setShowJson(v => !v)}
                                className="inline-flex items-center gap-1.5 text-[11px] font-black uppercase text-slate-400 hover:text-slate-600"
                            >
                                <FileCode2 size={13} />
                                {showJson ? 'Ocultar JSON técnico' : 'Ver JSON técnico da configuração'}
                                {showJson ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                            </button>
                            {showJson && (
                                <pre className="mt-2 p-3.5 rounded-xl bg-slate-900 text-slate-200 text-[11px] overflow-x-auto max-h-64">
                                    {JSON.stringify(cfg, null, 2)}
                                </pre>
                            )}
                        </div>
                    </div>
                )}
            </div>

            {/* MODAL: NOVO MODELO / NOVA SECRETARIA */}
            {showNewModal && (
                <div className="fixed inset-0 z-[120] bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
                    <form
                        onSubmit={handleCreateNewModel}
                        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl shadow-2xl w-full max-w-lg overflow-hidden"
                    >
                        <div className="px-6 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
                            <div className="flex items-center gap-2">
                                <Layers size={18} className="text-blue-600" />
                                <h3 className="text-sm font-black uppercase">Novo Modelo / Secretaria</h3>
                            </div>
                            <button
                                type="button"
                                onClick={() => setShowNewModal(false)}
                                className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400"
                            >
                                <X size={18} />
                            </button>
                        </div>

                        <div className="p-6 space-y-4">
                            {availableCatalogSecretarias.length > 0 && (
                                <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-slate-100 dark:bg-slate-800">
                                    <button
                                        type="button"
                                        onClick={() => setNewMode('catalog')}
                                        className={`py-2 rounded-lg text-xs font-black transition-all ${
                                            newMode === 'catalog'
                                                ? 'bg-white dark:bg-slate-900 text-blue-600 shadow-sm'
                                                : 'text-slate-500'
                                        }`}
                                    >
                                        Secretaria do Catálogo
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setNewMode('custom')}
                                        className={`py-2 rounded-lg text-xs font-black transition-all ${
                                            newMode === 'custom'
                                                ? 'bg-white dark:bg-slate-900 text-blue-600 shadow-sm'
                                                : 'text-slate-500'
                                        }`}
                                    >
                                        Nova Secretaria / Órgão
                                    </button>
                                </div>
                            )}

                            {newMode === 'catalog' && availableCatalogSecretarias.length > 0 ? (
                                <div className="space-y-1.5">
                                    <label className="block text-[10px] font-black uppercase text-slate-400">
                                        Selecione a Secretaria / Órgão *
                                    </label>
                                    <select
                                        value={selectedCatKey}
                                        onChange={(e) => setSelectedCatKey(e.target.value)}
                                        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-bold outline-none"
                                    >
                                        {availableCatalogSecretarias.map(s => (
                                            <option key={s.key} value={s.key}>{s.nome} ({s.key})</option>
                                        ))}
                                    </select>
                                </div>
                            ) : (
                                <div className="space-y-3">
                                    <div>
                                        <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">
                                            Nome da Nova Secretaria ou Órgão *
                                        </label>
                                        <input
                                            type="text"
                                            required
                                            value={customSecNome}
                                            onChange={(e) => {
                                                setCustomSecNome(e.target.value);
                                                setCustomSecKey(slugifySecretariaKey(e.target.value));
                                            }}
                                            placeholder="Ex: Secretaria de Cultura e Turismo / SAAE"
                                            className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-bold outline-none"
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">
                                            Chave Identificadora (gerada automaticamente)
                                        </label>
                                        <input
                                            type="text"
                                            value={customSecKey}
                                            onChange={(e) => setCustomSecKey(e.target.value.replace(/\s+/g, '_'))}
                                            placeholder="Ex: Redap_CulturaTurismo"
                                            className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-mono font-bold outline-none"
                                        />
                                    </div>
                                </div>
                            )}

                            <div className="flex items-start gap-2 p-3 rounded-xl bg-blue-50 dark:bg-blue-900/20 text-[11px] text-blue-800 dark:text-blue-200">
                                <AlertCircle size={15} className="shrink-0 mt-0.5" />
                                <span>
                                    Após criar, a nova secretaria já aparecerá automaticamente na tela de <strong>Convocação de Eventos</strong> e na tela de <strong>Vínculos de Usuários</strong>.
                                </span>
                            </div>
                        </div>

                        <div className="px-6 py-4 border-t border-slate-100 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/80 flex justify-end gap-2">
                            <button
                                type="button"
                                onClick={() => setShowNewModal(false)}
                                className="px-4 py-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-600 dark:text-slate-300"
                            >
                                Cancelar
                            </button>
                            <button
                                type="submit"
                                disabled={saving}
                                className="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-black uppercase shadow disabled:opacity-50"
                            >
                                {saving ? 'Criando...' : 'Criar Modelo'}
                            </button>
                        </div>
                    </form>
                </div>
            )}
        </div>
    );
};

export default RedapModelsPage;
