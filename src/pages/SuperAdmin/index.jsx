import React, { useState, useEffect, useMemo, useContext } from 'react';
import { useNavigate } from 'react-router-dom';
import {
    ArrowLeft, Building2, Users, Settings, Plus, Search, Pencil, Check, X,
    Copy, RefreshCw, ShieldCheck, Globe, Loader2, AlertTriangle, Power,
    BarChart3, Layers, MapPin, Palette, Save, CheckCircle2, UserPlus,
    Upload, Trash2, CloudRain, Map as MapIcon
} from 'lucide-react';
import { UserContext } from '../../App';
import { useTenant } from '../../contexts/TenantContext';
import { toast } from '../../components/ToastNotification';
import { createUser } from '../../services/userService';
import ProfileManagement from '../ProfileManagement';
import {
    DEFAULT_TENANT_ID,
    DEFAULT_TENANT_FALLBACK,
    AVAILABLE_MODULES,
    PLANOS_TENANT,
    UF_LIST,
    DEFAULT_PLATFORM_SETTINGS,
    slugifyTenant,
    fetchIbgeMunicipioGeojson,
    computeGeojsonBoundsAndCenter,
    listTenants,
    createTenant,
    updateTenant,
    toggleTenantActive,
    getTenantMetrics,
    listUsersWithTenants,
    updateUserTenant,
    getPlatformGeneralSettings,
    savePlatformGeneralSettings,
    uploadTenantLogo,
} from '../../services/tenantService';

const EMPTY_TENANT_FORM = {
    nome: '',
    nome_curto: '',
    slug: '',
    uf: 'ES',
    codigo_ibge: '',
    cnpj: '',
    orgao_nome: 'Coordenadoria Municipal de Proteção e Defesa Civil',
    orgao_sigla: 'COMPDEC',
    logo_prefeitura_url: '',
    logo_defesa_civil_url: '',
    cor_primaria: '#0B1F3A',
    cor_secundaria: '#1A6FBF',
    dominio_customizado: '',
    dominio_redap: '',
    email_contato: '',
    telefone_contato: '',
    endereco_sede: '',
    latitude_padrao: '-20.0246',
    longitude_padrao: '-40.7464',
    plano: 'COMPLETO',
    ativo: true,
    modulos_ativos: { ...DEFAULT_TENANT_FALLBACK.modulos_ativos },
    limite_municipal_geojson: null,
    estacoes_ana: [],
};

const parseKmlPolygonsToGeojson = (xmlText) => {
    const parser = new DOMParser();
    const xmlDoc = parser.parseFromString(xmlText, 'text/xml');
    const polygons = xmlDoc.querySelectorAll('Polygon');
    const features = [];

    polygons.forEach((poly, idx) => {
        const coordsText = poly.querySelector('coordinates')?.textContent?.trim();
        if (!coordsText) return;
        const ring = coordsText
            .split(/\s+/)
            .map((line) => {
                const parts = line.split(',');
                const lng = Number(parts[0]);
                const lat = Number(parts[1]);
                return [lng, lat];
            })
            .filter((c) => !Number.isNaN(c[0]) && !Number.isNaN(c[1]));

        if (ring.length >= 3) {
            const first = ring[0];
            const last = ring[ring.length - 1];
            if (first[0] !== last[0] || first[1] !== last[1]) {
                ring.push([...first]);
            }
            features.push({
                type: 'Feature',
                properties: { id: idx + 1 },
                geometry: { type: 'Polygon', coordinates: [ring] },
            });
        }
    });

    if (features.length === 0) {
        throw new Error('Nenhum polígono encontrado no arquivo KML.');
    }
    return { type: 'FeatureCollection', features };
};

const SuperAdminPage = () => {
    const navigate = useNavigate();
    const userProfile = useContext(UserContext);
    const { refreshTenant } = useTenant();

    const [activeTab, setActiveTab] = useState('clientes'); // 'clientes' | 'usuarios' | 'config'
    const [loading, setLoading] = useState(true);
    const [tableMissing, setTableMissing] = useState(false);

    // Clientes
    const [tenants, setTenants] = useState([]);
    const [tenantSearch, setTenantSearch] = useState('');
    const [tenantModal, setTenantModal] = useState({ open: false, editing: null, form: EMPTY_TENANT_FORM });
    const [logoUploading, setLogoUploading] = useState({ defesa_civil: false, prefeitura: false });

    const handleLogoFileChange = async (slot, file) => {
        if (!file) return;
        setLogoUploading((prev) => ({ ...prev, [slot]: true }));
        try {
            const tenantKey = tenantModal.editing?.id || tenantModal.form.slug || 'cliente';
            const publicUrl = await uploadTenantLogo(tenantKey, slot, file);
            const field = slot === 'defesa_civil' ? 'logo_defesa_civil_url' : 'logo_prefeitura_url';
            updateFormField(field, publicUrl);
            toast.success('Logo enviada', 'Imagem carregada no bucket tenant_logos.');
        } catch (err) {
            toast.error('Erro no envio', err?.message || 'Não foi possível enviar a logo.');
        } finally {
            setLogoUploading((prev) => ({ ...prev, [slot]: false }));
        }
    };
    const [savingTenant, setSavingTenant] = useState(false);
    const [loadingIbgeLimite, setLoadingIbgeLimite] = useState(false);
    const [newAnaStation, setNewAnaStation] = useState({ id: '', name: '', type: 'pluviometric' });

    // Métricas modal
    const [metricsModal, setMetricsModal] = useState({ open: false, tenant: null, loading: false, data: null });

    // Usuários
    const [users, setUsers] = useState([]);
    const [userSearch, setUserSearch] = useState('');
    const [userTenantFilter, setUserTenantFilter] = useState('');
    const [updatingUserId, setUpdatingUserId] = useState(null);
    const [newUserModal, setNewUserModal] = useState({
        open: false,
        saving: false,
        form: {
            tenant_id: DEFAULT_TENANT_ID,
            full_name: '',
            email: '',
            password: '',
            role: 'Admin',
            cargo: '',
            matricula: '',
        },
    });

    // Configurações Gerais
    const [settings, setSettings] = useState(DEFAULT_PLATFORM_SETTINGS);
    const [savingSettings, setSavingSettings] = useState(false);
    const [settingsUpdatedAt, setSettingsUpdatedAt] = useState(null);

    const loadAll = async () => {
        setLoading(true);
        const [tRes, uList, sRes] = await Promise.all([
            listTenants(),
            listUsersWithTenants(),
            getPlatformGeneralSettings(),
        ]);

        setTenants(tRes.data || []);
        setTableMissing(Boolean(tRes.tableMissing || sRes.tableMissing));
        setUsers(uList || []);
        setSettings(sRes.value || DEFAULT_PLATFORM_SETTINGS);
        setSettingsUpdatedAt(sRes.updated_at || null);
        setLoading(false);
    };

    useEffect(() => {
        loadAll();
    }, []);

    const tenantsById = useMemo(() => {
        const map = {};
        tenants.forEach((t) => {
            map[t.id] = t;
        });
        return map;
    }, [tenants]);

    const filteredTenants = useMemo(() => {
        const q = tenantSearch.trim().toLowerCase();
        if (!q) return tenants;
        return tenants.filter((t) =>
            (t.nome || '').toLowerCase().includes(q) ||
            (t.nome_curto || '').toLowerCase().includes(q) ||
            (t.slug || '').toLowerCase().includes(q) ||
            (t.codigo_ibge || '').toLowerCase().includes(q) ||
            (t.uf || '').toLowerCase().includes(q)
        );
    }, [tenants, tenantSearch]);

    const filteredUsers = useMemo(() => {
        const q = userSearch.trim().toLowerCase();
        return users.filter((u) => {
            if (userTenantFilter && (u.tenant_id || DEFAULT_TENANT_ID) !== userTenantFilter) return false;
            if (q) {
                return (
                    (u.full_name || '').toLowerCase().includes(q) ||
                    (u.email || '').toLowerCase().includes(q) ||
                    (u.role || '').toLowerCase().includes(q)
                );
            }
            return true;
        });
    }, [users, userSearch, userTenantFilter]);

    const activeTenantsCount = useMemo(() => tenants.filter((t) => t.ativo !== false).length, [tenants]);

    // ======================== HANDLERS CLIENTES ========================

    const openNewTenantModal = () => {
        setTenantModal({
            open: true,
            editing: null,
            form: {
                ...EMPTY_TENANT_FORM,
                modulos_ativos: { ...DEFAULT_TENANT_FALLBACK.modulos_ativos },
            },
        });
    };

    const openEditTenantModal = (t) => {
        setTenantModal({
            open: true,
            editing: t,
            form: {
                nome: t.nome || '',
                nome_curto: t.nome_curto || '',
                slug: t.slug || '',
                uf: t.uf || 'ES',
                codigo_ibge: t.codigo_ibge || '',
                cnpj: t.cnpj || '',
                orgao_nome: t.orgao_nome || '',
                orgao_sigla: t.orgao_sigla || 'COMPDEC',
                logo_prefeitura_url: t.logo_prefeitura_url || '',
                logo_defesa_civil_url: t.logo_defesa_civil_url || '',
                cor_primaria: t.cor_primaria || '#0B1F3A',
                cor_secundaria: t.cor_secundaria || '#1A6FBF',
                dominio_customizado: t.dominio_customizado || '',
                dominio_redap: t.dominio_redap || '',
                email_contato: t.email_contato || '',
                telefone_contato: t.telefone_contato || '',
                endereco_sede: t.endereco_sede || '',
                latitude_padrao: t.latitude_padrao ?? '-20.0246',
                longitude_padrao: t.longitude_padrao ?? '-40.7464',
                plano: t.plano || 'COMPLETO',
                ativo: t.ativo !== false,
                modulos_ativos: {
                    ...DEFAULT_TENANT_FALLBACK.modulos_ativos,
                    ...(t.modulos_ativos || {}),
                },
                limite_municipal_geojson: t.limite_municipal_geojson || null,
                estacoes_ana: Array.isArray(t.estacoes_ana) ? t.estacoes_ana : [],
            },
        });
    };

    const closeTenantModal = () => {
        if (savingTenant) return;
        setTenantModal({ open: false, editing: null, form: EMPTY_TENANT_FORM });
    };

    const updateFormField = (field, value) => {
        setTenantModal((prev) => {
            const nextForm = { ...prev.form, [field]: value };
            if (field === 'nome' && !prev.editing && !prev.form.slug) {
                nextForm.slug = slugifyTenant(value);
            }
            if (field === 'nome_curto' && !prev.editing) {
                nextForm.slug = slugifyTenant(value || nextForm.nome);
            }
            return { ...prev, form: nextForm };
        });
    };

    const toggleModule = (modKey) => {
        setTenantModal((prev) => ({
            ...prev,
            form: {
                ...prev.form,
                modulos_ativos: {
                    ...prev.form.modulos_ativos,
                    [modKey]: !prev.form.modulos_ativos?.[modKey],
                },
            },
        }));
    };

    const handleFetchIbgeBoundary = async () => {
        const ibge = tenantModal.form.codigo_ibge;
        if (!ibge || String(ibge).replace(/\D/g, '').length < 6) {
            toast.error('Informe primeiro o Código IBGE do município (7 dígitos).');
            return;
        }
        setLoadingIbgeLimite(true);
        try {
            const geojson = await fetchIbgeMunicipioGeojson(ibge);
            updateFormField('limite_municipal_geojson', geojson);
            const geoInfo = computeGeojsonBoundsAndCenter(geojson);
            if (geoInfo?.center) {
                updateFormField('latitude_padrao', geoInfo.center[0]);
                updateFormField('longitude_padrao', geoInfo.center[1]);
            }
            toast.success('Limite territorial e coordenadas oficiais carregados da API do IBGE!');
        } catch (err) {
            toast.error(err.message || 'Erro ao buscar limite territorial no IBGE.');
        } finally {
            setLoadingIbgeLimite(false);
        }
    };

    const handleUploadBoundaryFile = async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        try {
            const text = await file.text();
            let geojson;
            if (file.name.toLowerCase().endsWith('.kml')) {
                geojson = parseKmlPolygonsToGeojson(text);
            } else {
                geojson = JSON.parse(text);
                if (!geojson || (!geojson.features && !geojson.geometry)) {
                    throw new Error('Arquivo JSON não é um GeoJSON válido.');
                }
            }
            updateFormField('limite_municipal_geojson', geojson);
            toast.success(`Limite territorial importado de "${file.name}"!`);
        } catch (err) {
            toast.error(err.message || 'Erro ao ler arquivo de limite municipal.');
        } finally {
            e.target.value = '';
        }
    };

    const handleAddAnaStation = () => {
        const id = newAnaStation.id.trim();
        const name = newAnaStation.name.trim();
        if (!id || !name) {
            toast.error('Informe o código e o nome da estação ANA.');
            return;
        }
        const current = Array.isArray(tenantModal.form.estacoes_ana) ? tenantModal.form.estacoes_ana : [];
        if (current.some((s) => String(s.id) === id)) {
            toast.error('Estação ANA já adicionada.');
            return;
        }
        updateFormField('estacoes_ana', [...current, { id, name, type: newAnaStation.type }]);
        setNewAnaStation({ id: '', name: '', type: 'pluviometric' });
    };

    const handleRemoveAnaStation = (stationId) => {
        const current = Array.isArray(tenantModal.form.estacoes_ana) ? tenantModal.form.estacoes_ana : [];
        updateFormField('estacoes_ana', current.filter((s) => String(s.id) !== String(stationId)));
    };

    const handleSaveTenant = async (e) => {
        e.preventDefault();
        if (!tenantModal.form.nome.trim()) {
            toast.error('Informe o nome oficial do cliente / município.');
            return;
        }
        setSavingTenant(true);
        try {
            if (tenantModal.editing) {
                const updated = await updateTenant(tenantModal.editing.id, tenantModal.form);
                setTenants((prev) => prev.map((t) => (t.id === updated.id ? updated : t)));
                toast.success(`Cliente "${updated.nome_curto || updated.nome}" atualizado!`);
            } else {
                const created = await createTenant(tenantModal.form);
                setTenants((prev) => [...prev, created]);
                toast.success(`Cliente "${created.nome_curto || created.nome}" criado com sucesso!`);
            }
            setTenantModal({ open: false, editing: null, form: EMPTY_TENANT_FORM });
            refreshTenant();
        } catch (err) {
            toast.error(
                err.message?.includes('duplicate')
                    ? 'Já existe um cliente cadastrado com este slug.'
                    : (err.message || 'Erro ao salvar cliente.')
            );
        } finally {
            setSavingTenant(false);
        }
    };

    const handleToggleActive = async (t) => {
        try {
            const updated = await toggleTenantActive(t.id, !t.ativo);
            setTenants((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
            toast.info(updated.ativo ? `Cliente "${updated.nome_curto || updated.nome}" ativado.` : `Cliente "${updated.nome_curto || updated.nome}" desativado.`);
        } catch (err) {
            toast.error(err.message || 'Não foi possível alterar o status do cliente.');
        }
    };

    const handleOpenMetrics = async (t) => {
        setMetricsModal({ open: true, tenant: t, loading: true, data: null });
        const metrics = await getTenantMetrics(t.id);
        setMetricsModal({ open: true, tenant: t, loading: false, data: metrics });
    };

    const handleCopyUuid = (uuid) => {
        navigator.clipboard.writeText(uuid);
        toast.success('UUID copiado para a área de transferência!');
    };

    // ======================== HANDLERS USUÁRIOS ========================

    const handleChangeUserTenant = async (userId, newTenantId) => {
        setUpdatingUserId(userId);
        try {
            const updated = await updateUserTenant(userId, { tenant_id: newTenantId });
            setUsers((prev) => prev.map((u) => (u.id === userId ? { ...u, ...updated } : u)));
            toast.success('Município do usuário atualizado!');
        } catch (err) {
            toast.error(err.message || 'Erro ao atualizar vínculo do usuário.');
        } finally {
            setUpdatingUserId(null);
        }
    };

    const handleToggleSuperAdmin = async (user) => {
        setUpdatingUserId(user.id);
        try {
            const updated = await updateUserTenant(user.id, { is_super_admin: !user.is_super_admin });
            setUsers((prev) => prev.map((u) => (u.id === user.id ? { ...u, ...updated } : u)));
            toast.success(
                updated.is_super_admin
                    ? `${user.full_name || user.email} agora é Super-Admin.`
                    : `Permissão Super-Admin removida de ${user.full_name || user.email}.`
            );
        } catch (err) {
            toast.error(err.message || 'Erro ao atualizar permissão Super-Admin.');
        } finally {
            setUpdatingUserId(null);
        }
    };

    const openNewUserModal = (preselectedTenantId = null) => {
        setNewUserModal({
            open: true,
            saving: false,
            form: {
                tenant_id: preselectedTenantId || userTenantFilter || tenants[0]?.id || DEFAULT_TENANT_ID,
                full_name: '',
                email: '',
                password: '',
                role: 'Admin',
                cargo: '',
                matricula: '',
            },
        });
    };

    const handleCreateClientUser = async (e) => {
        e.preventDefault();
        const { tenant_id, full_name, email, password, role, cargo, matricula } = newUserModal.form;
        if (!full_name.trim() || !email.trim() || !password || password.length < 6) {
            toast.error('Preencha nome, e-mail válido e senha (mínimo 6 caracteres).');
            return;
        }
        setNewUserModal((p) => ({ ...p, saving: true }));
        try {
            const { data, error } = await createUser({
                tenant_id,
                full_name: full_name.trim(),
                email: email.trim(),
                password,
                role,
                cargo: cargo.trim(),
                matricula: matricula.trim(),
                is_super_admin: false,
            });
            if (error) throw error;
            toast.success(`Usuário "${full_name.trim()}" criado e vinculado ao cliente!`);
            setNewUserModal((p) => ({ ...p, open: false, saving: false }));
            const updatedUsers = await listUsersWithTenants();
            setUsers(updatedUsers || []);
        } catch (err) {
            toast.error(err.message || 'Erro ao cadastrar usuário no cliente.');
            setNewUserModal((p) => ({ ...p, saving: false }));
        }
    };

    // ======================== HANDLERS CONFIGURAÇÕES GERAIS ========================

    const handleSaveSettings = async (e) => {
        e.preventDefault();
        setSavingSettings(true);
        try {
            const saved = await savePlatformGeneralSettings(settings, userProfile?.id);
            setSettingsUpdatedAt(saved?.updated_at || new Date().toISOString());
            toast.success('Configurações gerais da plataforma salvas com sucesso!');
        } catch (err) {
            toast.error(err.message || 'Erro ao salvar configurações gerais.');
        } finally {
            setSavingSettings(false);
        }
    };

    return (
        <div className="min-h-screen bg-slate-50 dark:bg-slate-950 pb-20">
            {/* Header */}
            <header className="bg-[#0B1F3A] text-white border-b border-white/10 px-4 sm:px-6 h-16 flex items-center justify-between sticky top-0 z-20 shadow-md">
                <div className="flex items-center gap-3">
                    <button
                        onClick={() => navigate(-1)}
                        className="p-2 hover:bg-white/10 rounded-xl transition-colors text-slate-200"
                    >
                        <ArrowLeft size={20} />
                    </button>
                    <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-blue-500 to-indigo-600 flex items-center justify-center shadow-sm">
                        <Building2 size={18} className="text-white" />
                    </div>
                    <div>
                        <h1 className="text-sm sm:text-base font-black uppercase tracking-wider leading-tight">
                            Administração Multi-Tenant
                        </h1>
                        <p className="text-[10px] text-blue-200/80 font-bold uppercase tracking-widest">
                            Gestão de Clientes (Municípios), Vínculos e Configurações Gerais
                        </p>
                    </div>
                </div>

                <button
                    type="button"
                    onClick={loadAll}
                    disabled={loading}
                    className="px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-bold flex items-center gap-1.5 transition-colors"
                >
                    <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
                    <span className="hidden sm:inline">Atualizar</span>
                </button>
            </header>

            <main className="max-w-6xl mx-auto p-4 sm:p-6 space-y-6">
                {/* Alerta caso a migration multi-tenant ainda não tenha sido executada */}
                {tableMissing && (
                    <div className="bg-amber-50 dark:bg-amber-900/20 border border-amber-300 dark:border-amber-700 rounded-2xl p-4 flex items-start gap-3 shadow-sm">
                        <AlertTriangle size={20} className="text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                        <div className="text-xs text-amber-900 dark:text-amber-200 space-y-1">
                            <p className="font-black uppercase">Migração Multi-Tenant pendente no banco de dados</p>
                            <p className="leading-relaxed">
                                Execute o script{' '}
                                <code className="px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-900/50 font-mono text-[11px]">
                                    supabase/migrations/20261201_multitenant_foundation.sql
                                </code>{' '}
                                no SQL Editor do Supabase. Ele cria as tabelas <strong>tenants</strong> e <strong>system_settings</strong>, vincula 100% dos dados atuais em produção ao UUID de Santa Maria de Jetibá (<code>00000000-0000-0000-0000-000000000000</code>) sem perda de dados e ativa o isolamento RLS.
                            </p>
                        </div>
                    </div>
                )}

                {/* KPIs */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                    <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 shadow-sm flex items-center gap-3.5">
                        <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-blue-600 to-indigo-600 text-white flex items-center justify-center shadow-md shadow-blue-600/20 shrink-0">
                            <Building2 size={20} />
                        </div>
                        <div>
                            <p className="text-[10px] font-black uppercase tracking-widest text-slate-400">Clientes / Municípios</p>
                            <p className="text-2xl font-black text-slate-800 dark:text-slate-100 leading-tight">
                                {tenants.length}
                                <span className="text-xs font-bold text-emerald-600 ml-1.5">({activeTenantsCount} ativo{activeTenantsCount === 1 ? '' : 's'})</span>
                            </p>
                        </div>
                    </div>

                    <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 shadow-sm flex items-center gap-3.5">
                        <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-violet-600 to-fuchsia-600 text-white flex items-center justify-center shadow-md shadow-violet-600/20 shrink-0">
                            <Users size={20} />
                        </div>
                        <div>
                            <p className="text-[10px] font-black uppercase tracking-widest text-slate-400">Usuários na Plataforma</p>
                            <p className="text-2xl font-black text-slate-800 dark:text-slate-100 leading-tight">{users.length}</p>
                        </div>
                    </div>

                    <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 shadow-sm flex items-center gap-3.5">
                        <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-teal-500 to-emerald-600 text-white flex items-center justify-center shadow-md shadow-teal-600/20 shrink-0">
                            <MapPin size={20} />
                        </div>
                        <div className="min-w-0">
                            <p className="text-[10px] font-black uppercase tracking-widest text-slate-400">Cliente Matriz</p>
                            <p className="text-xs font-black text-slate-800 dark:text-slate-100 truncate">Santa Maria de Jetibá/ES</p>
                            <p className="text-[10px] font-mono text-slate-400 truncate">IBGE 3204559</p>
                        </div>
                    </div>

                    <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 shadow-sm flex items-center gap-3.5">
                        <div className={`w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 ${
                            tableMissing
                                ? 'bg-amber-100 text-amber-600 dark:bg-amber-900/30'
                                : 'bg-emerald-50 text-emerald-600 dark:bg-emerald-900/30'
                        }`}>
                            <ShieldCheck size={20} />
                        </div>
                        <div>
                            <p className="text-[10px] font-black uppercase tracking-widest text-slate-400">Isolamento RLS</p>
                            <p className="text-xs font-black text-slate-800 dark:text-slate-100">
                                {tableMissing ? 'Aguardando migração' : 'Multi-Tenant Ativo'}
                            </p>
                        </div>
                    </div>
                </div>

                {/* Navegação de Abas */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex items-center gap-1.5 bg-white dark:bg-slate-900 p-1.5 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm w-fit flex-wrap">
                        <button
                            type="button"
                            onClick={() => setActiveTab('clientes')}
                            className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-black transition-all ${
                                activeTab === 'clientes'
                                    ? 'bg-[#0B1F3A] text-white shadow-sm'
                                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                            }`}
                        >
                            <Building2 size={15} /> Clientes / Municípios
                        </button>
                        <button
                            type="button"
                            onClick={() => setActiveTab('usuarios')}
                            className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-black transition-all ${
                                activeTab === 'usuarios'
                                    ? 'bg-[#0B1F3A] text-white shadow-sm'
                                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                            }`}
                        >
                            <Users size={15} /> Usuários por Cliente
                        </button>
                        <button
                            type="button"
                            onClick={() => setActiveTab('perfis')}
                            className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-black transition-all ${
                                activeTab === 'perfis'
                                    ? 'bg-[#0B1F3A] text-white shadow-sm'
                                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                            }`}
                        >
                            <ShieldCheck size={15} /> Perfis & Permissões
                        </button>
                        <button
                            type="button"
                            onClick={() => setActiveTab('config')}
                            className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-black transition-all ${
                                activeTab === 'config'
                                    ? 'bg-[#0B1F3A] text-white shadow-sm'
                                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                            }`}
                        >
                            <Settings size={15} /> Configurações Gerais
                        </button>
                    </div>

                    {activeTab === 'clientes' && (
                        <button
                            type="button"
                            onClick={openNewTenantModal}
                            disabled={tableMissing}
                            className="px-5 py-3 rounded-2xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-black uppercase tracking-wider flex items-center justify-center gap-2 shadow-md shadow-blue-600/20 disabled:opacity-50 transition-all"
                        >
                            <Plus size={16} /> Novo Cliente / Município
                        </button>
                    )}

                    {activeTab === 'usuarios' && (
                        <button
                            type="button"
                            onClick={() => openNewUserModal()}
                            disabled={tableMissing}
                            className="px-5 py-3 rounded-2xl bg-violet-600 hover:bg-violet-700 text-white text-xs font-black uppercase tracking-wider flex items-center justify-center gap-2 shadow-md shadow-violet-600/20 disabled:opacity-50 transition-all"
                        >
                            <UserPlus size={16} /> Novo Usuário no Cliente
                        </button>
                    )}
                </div>

                {loading ? (
                    <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-16 flex flex-col items-center justify-center text-slate-400 gap-3">
                        <Loader2 size={28} className="animate-spin text-blue-600" />
                        <span className="text-xs font-bold uppercase tracking-wider">Carregando painel multi-tenant...</span>
                    </div>
                ) : activeTab === 'clientes' ? (
                    /* ======================== ABA 1: CLIENTES / MUNICÍPIOS ======================== */
                    <div className="space-y-4">
                        <div className="relative">
                            <Search size={16} className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" />
                            <input
                                type="text"
                                value={tenantSearch}
                                onChange={(e) => setTenantSearch(e.target.value)}
                                placeholder="Buscar cliente por nome, UF, slug ou código IBGE..."
                                className="w-full pl-11 pr-4 py-3 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs font-semibold outline-none focus:border-blue-500 shadow-sm"
                            />
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                            {filteredTenants.map((t) => {
                                const isDefault = t.id === DEFAULT_TENANT_ID;
                                const activeModsCount = AVAILABLE_MODULES.filter(
                                    (m) => t.modulos_ativos?.[m.key] !== false
                                ).length;

                                return (
                                    <div
                                        key={t.id}
                                        className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-5 shadow-sm hover:shadow-md transition-all flex flex-col justify-between gap-4"
                                    >
                                        <div className="space-y-3">
                                            <div className="flex items-start justify-between gap-3">
                                                <div className="flex items-center gap-3 min-w-0">
                                                    <div
                                                        className="w-11 h-11 rounded-2xl flex items-center justify-center text-white font-black text-sm shadow-sm shrink-0"
                                                        style={{ backgroundColor: t.cor_primaria || '#0B1F3A' }}
                                                    >
                                                        {(t.uf || 'ES').toUpperCase()}
                                                    </div>
                                                    <div className="min-w-0">
                                                        <div className="flex items-center gap-2 flex-wrap">
                                                            <h3 className="text-sm font-black text-slate-800 dark:text-slate-100 truncate">
                                                                {t.nome_curto || t.nome}
                                                            </h3>
                                                            {isDefault && (
                                                                <span className="px-2 py-0.5 rounded-full bg-blue-50 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300 text-[9px] font-black uppercase tracking-wider">
                                                                    Matriz
                                                                </span>
                                                            )}
                                                        </div>
                                                        <p className="text-[11px] font-semibold text-slate-500 truncate">
                                                            {t.orgao_nome || 'Defesa Civil Municipal'}
                                                        </p>
                                                    </div>
                                                </div>

                                                <span
                                                    className={`px-2.5 py-1 rounded-full text-[10px] font-black uppercase shrink-0 ${
                                                        t.ativo !== false
                                                            ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300'
                                                            : 'bg-rose-50 text-rose-700 dark:bg-rose-900/30 dark:text-rose-300'
                                                    }`}
                                                >
                                                    {t.ativo !== false ? 'Ativo' : 'Inativo'}
                                                </span>
                                            </div>

                                            <div className="grid grid-cols-2 gap-2 text-[11px] bg-slate-50 dark:bg-slate-950 rounded-2xl p-3 border border-slate-100 dark:border-slate-800">
                                                <div>
                                                    <span className="text-[9px] font-black uppercase text-slate-400 block">Slug / Plano</span>
                                                    <span className="font-bold text-slate-700 dark:text-slate-200">{t.slug}</span>
                                                    <span className="ml-1.5 px-1.5 py-0.5 rounded bg-indigo-50 dark:bg-indigo-900/40 text-indigo-700 dark:text-indigo-300 text-[9px] font-black">
                                                        {t.plano || 'COMPLETO'}
                                                    </span>
                                                </div>
                                                <div>
                                                    <span className="text-[9px] font-black uppercase text-slate-400 block">IBGE / Módulos</span>
                                                    <span className="font-bold text-slate-700 dark:text-slate-200">
                                                        {t.codigo_ibge || '—'} • {activeModsCount}/{AVAILABLE_MODULES.length} mód.
                                                    </span>
                                                </div>
                                                <div className="col-span-2 flex items-center justify-between gap-2 pt-1 border-t border-slate-200/70 dark:border-slate-800">
                                                    <span className="font-mono text-[10px] text-slate-400 truncate">
                                                        UUID: {t.id}
                                                    </span>
                                                    <button
                                                        type="button"
                                                        onClick={() => handleCopyUuid(t.id)}
                                                        className="text-[10px] font-black text-blue-600 hover:underline flex items-center gap-1 shrink-0"
                                                    >
                                                        <Copy size={11} /> Copiar
                                                    </button>
                                                </div>
                                            </div>
                                        </div>

                                        <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800 flex-wrap">
                                            <div className="flex items-center gap-1.5">
                                                <button
                                                    type="button"
                                                    onClick={() => handleOpenMetrics(t)}
                                                    className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-[11px] font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-1.5"
                                                >
                                                    <BarChart3 size={14} className="text-blue-600" /> Métricas
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => openNewUserModal(t.id)}
                                                    disabled={tableMissing}
                                                    className="px-3 py-2 rounded-xl border border-violet-200 dark:border-violet-800 bg-violet-50/70 dark:bg-violet-900/20 text-[11px] font-bold text-violet-700 dark:text-violet-300 hover:bg-violet-100 flex items-center gap-1.5 disabled:opacity-50"
                                                    title="Cadastrar usuário interno neste cliente"
                                                >
                                                    <UserPlus size={13} /> + Usuário
                                                </button>
                                            </div>

                                            <div className="flex items-center gap-1.5">
                                                <button
                                                    type="button"
                                                    onClick={() => openEditTenantModal(t)}
                                                    disabled={tableMissing}
                                                    className="px-3.5 py-2 rounded-xl bg-blue-50 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300 hover:bg-blue-100 text-[11px] font-black flex items-center gap-1.5 disabled:opacity-50"
                                                >
                                                    <Pencil size={13} /> Editar
                                                </button>
                                                {!isDefault && (
                                                    <button
                                                        type="button"
                                                        onClick={() => handleToggleActive(t)}
                                                        disabled={tableMissing}
                                                        className={`p-2 rounded-xl border transition-colors ${
                                                            t.ativo !== false
                                                                ? 'border-rose-200 text-rose-600 hover:bg-rose-50'
                                                                : 'border-emerald-200 text-emerald-600 hover:bg-emerald-50'
                                                        }`}
                                                        title={t.ativo !== false ? 'Desativar cliente' : 'Ativar cliente'}
                                                    >
                                                        <Power size={14} />
                                                    </button>
                                                )}
                                            </div>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    </div>
                ) : activeTab === 'usuarios' ? (
                    /* ======================== ABA 2: USUÁRIOS POR CLIENTE ======================== */
                    <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden">
                        <div className="p-4 sm:p-5 border-b border-slate-100 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-12 gap-3 bg-slate-50/70 dark:bg-slate-900/50">
                            <div className="relative sm:col-span-7">
                                <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                                <input
                                    type="text"
                                    value={userSearch}
                                    onChange={(e) => setUserSearch(e.target.value)}
                                    placeholder="Buscar usuário por nome, e-mail ou perfil..."
                                    className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-semibold outline-none focus:border-blue-500"
                                />
                            </div>
                            <select
                                value={userTenantFilter}
                                onChange={(e) => setUserTenantFilter(e.target.value)}
                                className="sm:col-span-5 px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-bold outline-none focus:border-blue-500"
                            >
                                <option value="">Todos os clientes ({tenants.length})</option>
                                {tenants.map((t) => (
                                    <option key={t.id} value={t.id}>
                                        {t.nome_curto || t.nome} ({t.uf})
                                    </option>
                                ))}
                            </select>
                        </div>

                        <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-[560px] overflow-y-auto">
                            {filteredUsers.map((u) => {
                                const currentTenantId = u.tenant_id || DEFAULT_TENANT_ID;
                                const isUpdating = updatingUserId === u.id;

                                return (
                                    <div
                                        key={u.id}
                                        className="px-4 sm:px-5 py-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/40"
                                    >
                                        <div className="min-w-0">
                                            <div className="flex items-center gap-2 flex-wrap">
                                                <span className="text-sm font-bold text-slate-800 dark:text-slate-100">
                                                    {u.full_name || 'Sem nome'}
                                                </span>
                                                <span className="px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-[10px] font-bold text-slate-500">
                                                    {u.role || 'Agente'}
                                                </span>
                                                {u.is_super_admin && (
                                                    <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-black uppercase">
                                                        Super-Admin
                                                    </span>
                                                )}
                                            </div>
                                            <p className="text-xs text-slate-400 truncate">{u.email || u.id}</p>
                                        </div>

                                        <div className="flex items-center gap-2.5 flex-wrap shrink-0">
                                            <select
                                                disabled={tableMissing || isUpdating}
                                                value={currentTenantId}
                                                onChange={(e) => handleChangeUserTenant(u.id, e.target.value)}
                                                className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-bold outline-none focus:border-blue-500 disabled:opacity-60"
                                            >
                                                {tenants.map((t) => (
                                                    <option key={t.id} value={t.id}>
                                                        {t.nome_curto || t.nome} ({t.uf})
                                                    </option>
                                                ))}
                                            </select>

                                            <button
                                                type="button"
                                                disabled={tableMissing || isUpdating}
                                                onClick={() => handleToggleSuperAdmin(u)}
                                                className={`px-3 py-2 rounded-xl text-[11px] font-black border transition-colors flex items-center gap-1.5 disabled:opacity-50 ${
                                                    u.is_super_admin
                                                        ? 'bg-amber-50 border-amber-300 text-amber-800 hover:bg-amber-100'
                                                        : 'bg-white dark:bg-slate-950 border-slate-200 dark:border-slate-700 text-slate-500 hover:bg-slate-100'
                                                }`}
                                            >
                                                {isUpdating ? <Loader2 size={13} className="animate-spin" /> : <ShieldCheck size={13} />}
                                                Super-Admin
                                            </button>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    </div>
                ) : activeTab === 'perfis' ? (
                    /* ======================== ABA 3: PERFIS E PERMISSÕES (EXCLUSIVO SUPERADMIN) ======================== */
                    <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 overflow-hidden shadow-sm">
                        <ProfileManagement />
                    </div>
                ) : (
                    /* ======================== ABA 4: CONFIGURAÇÕES GERAIS ======================== */
                    <form
                        onSubmit={handleSaveSettings}
                        className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-6 shadow-sm space-y-6"
                    >
                        <div className="flex items-center justify-between flex-wrap gap-2 border-b border-slate-100 dark:border-slate-800 pb-4">
                            <div>
                                <h2 className="text-sm font-black uppercase tracking-wider text-slate-800 dark:text-slate-100">
                                    Configurações Gerais da Plataforma
                                </h2>
                                <p className="text-xs text-slate-400">
                                    Parâmetros globais compartilhados por todos os clientes do SIGERD.
                                </p>
                            </div>
                            {settingsUpdatedAt && (
                                <span className="text-[11px] font-bold text-slate-400">
                                    Última atualização: {new Date(settingsUpdatedAt).toLocaleString('pt-BR')}
                                </span>
                            )}
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                            <div className="md:col-span-2">
                                <label className="block text-[11px] font-black uppercase tracking-wider text-slate-500 mb-1.5">
                                    Nome Global da Plataforma
                                </label>
                                <input
                                    type="text"
                                    value={settings.platform_name || ''}
                                    onChange={(e) => setSettings((p) => ({ ...p, platform_name: e.target.value }))}
                                    className="w-full px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-bold outline-none focus:border-blue-500"
                                />
                            </div>
                            <div>
                                <label className="block text-[11px] font-black uppercase tracking-wider text-slate-500 mb-1.5">
                                    E-mail de Suporte Técnico
                                </label>
                                <input
                                    type="email"
                                    value={settings.support_email || ''}
                                    onChange={(e) => setSettings((p) => ({ ...p, support_email: e.target.value }))}
                                    className="w-full px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-semibold outline-none focus:border-blue-500"
                                />
                            </div>
                            <div>
                                <label className="block text-[11px] font-black uppercase tracking-wider text-slate-500 mb-1.5">
                                    Telefone / Plantão de Suporte
                                </label>
                                <input
                                    type="text"
                                    value={settings.support_phone || ''}
                                    onChange={(e) => setSettings((p) => ({ ...p, support_phone: e.target.value }))}
                                    placeholder="(27) 99999-9999"
                                    className="w-full px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-semibold outline-none focus:border-blue-500"
                                />
                            </div>
                        </div>

                        {/* Aviso Global & Manutenção */}
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-slate-100 dark:border-slate-800">
                            <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-3">
                                <label className="flex items-center justify-between cursor-pointer">
                                    <div>
                                        <span className="text-xs font-black uppercase text-slate-700 dark:text-slate-200 block">
                                            Modo Manutenção
                                        </span>
                                        <span className="text-[11px] text-slate-400">Exibe aviso de manutenção global</span>
                                    </div>
                                    <input
                                        type="checkbox"
                                        checked={Boolean(settings.maintenance_mode)}
                                        onChange={(e) => setSettings((p) => ({ ...p, maintenance_mode: e.target.checked }))}
                                        className="w-4 h-4 accent-rose-600 rounded"
                                    />
                                </label>
                                <input
                                    type="text"
                                    value={settings.maintenance_message || ''}
                                    onChange={(e) => setSettings((p) => ({ ...p, maintenance_message: e.target.value }))}
                                    placeholder="Mensagem de manutenção..."
                                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs outline-none"
                                />
                            </div>

                            <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-3">
                                <label className="flex items-center justify-between cursor-pointer">
                                    <div>
                                        <span className="text-xs font-black uppercase text-slate-700 dark:text-slate-200 block">
                                            Banner Global de Comunicado
                                        </span>
                                        <span className="text-[11px] text-slate-400">Exibe faixa informativa para todos os clientes</span>
                                    </div>
                                    <input
                                        type="checkbox"
                                        checked={Boolean(settings.global_banner_enabled)}
                                        onChange={(e) => setSettings((p) => ({ ...p, global_banner_enabled: e.target.checked }))}
                                        className="w-4 h-4 accent-blue-600 rounded"
                                    />
                                </label>
                                <input
                                    type="text"
                                    value={settings.global_banner_text || ''}
                                    onChange={(e) => setSettings((p) => ({ ...p, global_banner_text: e.target.value }))}
                                    placeholder="Texto do comunicado global..."
                                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs outline-none"
                                />
                            </div>
                        </div>

                        {/* Integrações Globais */}
                        <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-3">
                            <h3 className="text-xs font-black uppercase tracking-wider text-slate-500">
                                Integrações Globais Ativas
                            </h3>
                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                                {[
                                    { key: 'cemaden', label: 'CEMADEN' },
                                    { key: 'inmet', label: 'INMET' },
                                    { key: 'open_meteo', label: 'Open-Meteo' },
                                    { key: 'nortis_ia', label: 'NORTIS IA (Gemini)' },
                                ].map((integ) => (
                                    <label
                                        key={integ.key}
                                        className="p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 flex items-center justify-between gap-2 cursor-pointer"
                                    >
                                        <span className="text-xs font-bold text-slate-700 dark:text-slate-200">{integ.label}</span>
                                        <input
                                            type="checkbox"
                                            checked={Boolean(settings.integrations?.[integ.key])}
                                            onChange={(e) =>
                                                setSettings((p) => ({
                                                    ...p,
                                                    integrations: {
                                                        ...(p.integrations || {}),
                                                        [integ.key]: e.target.checked,
                                                    },
                                                }))
                                            }
                                            className="w-4 h-4 accent-blue-600 rounded"
                                        />
                                    </label>
                                ))}
                            </div>
                        </div>

                        <div className="flex justify-end pt-2">
                            <button
                                type="submit"
                                disabled={tableMissing || savingSettings}
                                className="px-6 py-3 rounded-2xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-black uppercase tracking-wider flex items-center gap-2 shadow-md shadow-blue-600/20 disabled:opacity-50"
                            >
                                {savingSettings ? <Loader2 size={15} className="animate-spin" /> : <Save size={15} />}
                                Salvar Configurações Gerais
                            </button>
                        </div>
                    </form>
                )}
            </main>

            {/* ======================== MODAL: CRIAR / EDITAR CLIENTE ======================== */}
            {tenantModal.open && (
                <div
                    className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto"
                    onClick={closeTenantModal}
                >
                    <div
                        className="bg-white dark:bg-slate-900 w-full max-w-3xl rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden my-6 max-h-[90vh] flex flex-col"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <div className="px-6 py-5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between bg-[#0B1F3A] text-white shrink-0">
                            <div className="flex items-center gap-3">
                                <div className="w-10 h-10 rounded-2xl bg-blue-600 flex items-center justify-center">
                                    <Building2 size={18} />
                                </div>
                                <div>
                                    <h3 className="text-sm font-black uppercase tracking-wider">
                                        {tenantModal.editing ? 'Editar Cliente / Município' : 'Novo Cliente / Município'}
                                    </h3>
                                    <p className="text-[11px] text-blue-200/80 font-medium">
                                        Configure dados institucionais, identidade visual e módulos contratados.
                                    </p>
                                </div>
                            </div>
                            <button type="button" onClick={closeTenantModal} className="p-2 rounded-xl hover:bg-white/10">
                                <X size={18} />
                            </button>
                        </div>

                        <form onSubmit={handleSaveTenant} className="p-6 space-y-6 overflow-y-auto flex-1">
                            {/* Dados Institucionais */}
                            <div className="space-y-3">
                                <h4 className="text-[11px] font-black uppercase tracking-widest text-blue-600 flex items-center gap-1.5">
                                    <Building2 size={14} /> Dados Institucionais
                                </h4>
                                <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                                    <div className="sm:col-span-7">
                                        <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">Nome Oficial do Município *</label>
                                        <input
                                            type="text"
                                            required
                                            value={tenantModal.form.nome}
                                            onChange={(e) => updateFormField('nome', e.target.value)}
                                            placeholder="Ex: Município de Domingos Martins"
                                            className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-bold outline-none focus:border-blue-500"
                                        />
                                    </div>
                                    <div className="sm:col-span-5">
                                        <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">Nome Curto</label>
                                        <input
                                            type="text"
                                            value={tenantModal.form.nome_curto}
                                            onChange={(e) => updateFormField('nome_curto', e.target.value)}
                                            placeholder="Ex: Domingos Martins"
                                            className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-bold outline-none focus:border-blue-500"
                                        />
                                    </div>
                                    <div className="sm:col-span-4">
                                        <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">Slug (Identificador URL) *</label>
                                        <input
                                            type="text"
                                            required
                                            value={tenantModal.form.slug}
                                            onChange={(e) => updateFormField('slug', slugifyTenant(e.target.value))}
                                            placeholder="domingos-martins"
                                            className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-mono font-bold outline-none focus:border-blue-500"
                                        />
                                    </div>
                                    <div className="sm:col-span-2">
                                        <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">UF *</label>
                                        <select
                                            value={tenantModal.form.uf}
                                            onChange={(e) => updateFormField('uf', e.target.value)}
                                            className="w-full px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-bold outline-none"
                                        >
                                            {UF_LIST.map((uf) => (
                                                <option key={uf} value={uf}>{uf}</option>
                                            ))}
                                        </select>
                                    </div>
                                    <div className="sm:col-span-3">
                                        <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">Código IBGE</label>
                                        <input
                                            type="text"
                                            value={tenantModal.form.codigo_ibge}
                                            onChange={(e) => updateFormField('codigo_ibge', e.target.value)}
                                            placeholder="3201902"
                                            className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-semibold outline-none"
                                        />
                                    </div>
                                    <div className="sm:col-span-3">
                                        <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">Plano</label>
                                        <select
                                            value={tenantModal.form.plano}
                                            onChange={(e) => updateFormField('plano', e.target.value)}
                                            className="w-full px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-bold outline-none"
                                        >
                                            {PLANOS_TENANT.map((p) => (
                                                <option key={p.value} value={p.value}>{p.label}</option>
                                            ))}
                                        </select>
                                    </div>
                                    <div className="sm:col-span-6">
                                        <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">Nome do Órgão</label>
                                        <input
                                            type="text"
                                            value={tenantModal.form.orgao_nome}
                                            onChange={(e) => updateFormField('orgao_nome', e.target.value)}
                                            className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-semibold outline-none"
                                        />
                                    </div>
                                    <div className="sm:col-span-3">
                                        <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">Sigla</label>
                                        <input
                                            type="text"
                                            value={tenantModal.form.orgao_sigla}
                                            onChange={(e) => updateFormField('orgao_sigla', e.target.value)}
                                            placeholder="COMPDEC"
                                            className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-bold uppercase outline-none"
                                        />
                                    </div>
                                    <div className="sm:col-span-3">
                                        <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">CNPJ</label>
                                        <input
                                            type="text"
                                            value={tenantModal.form.cnpj}
                                            onChange={(e) => updateFormField('cnpj', e.target.value)}
                                            placeholder="00.000.000/0001-00"
                                            className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-semibold outline-none"
                                        />
                                    </div>
                                </div>
                            </div>

                            {/* Identidade Visual, Domínios & Coordenadas */}
                            <div className="space-y-3 pt-3 border-t border-slate-100 dark:border-slate-800">
                                <h4 className="text-[11px] font-black uppercase tracking-widest text-blue-600 flex items-center gap-1.5">
                                    <Palette size={14} /> Identidade Visual, Domínios e Geolocalização
                                </h4>
                                <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                                    <div className="sm:col-span-3">
                                        <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">Cor Primária</label>
                                        <div className="flex items-center gap-2">
                                            <input
                                                type="color"
                                                value={tenantModal.form.cor_primaria}
                                                onChange={(e) => updateFormField('cor_primaria', e.target.value)}
                                                className="w-10 h-9 rounded-lg border border-slate-200 cursor-pointer"
                                            />
                                            <input
                                                type="text"
                                                value={tenantModal.form.cor_primaria}
                                                onChange={(e) => updateFormField('cor_primaria', e.target.value)}
                                                className="w-full px-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-mono"
                                            />
                                        </div>
                                    </div>
                                    <div className="sm:col-span-3">
                                        <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">Cor Secundária</label>
                                        <div className="flex items-center gap-2">
                                            <input
                                                type="color"
                                                value={tenantModal.form.cor_secundaria}
                                                onChange={(e) => updateFormField('cor_secundaria', e.target.value)}
                                                className="w-10 h-9 rounded-lg border border-slate-200 cursor-pointer"
                                            />
                                            <input
                                                type="text"
                                                value={tenantModal.form.cor_secundaria}
                                                onChange={(e) => updateFormField('cor_secundaria', e.target.value)}
                                                className="w-full px-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-mono"
                                            />
                                        </div>
                                    </div>
                                    <div className="sm:col-span-3">
                                        <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">Latitude Padrão</label>
                                        <input
                                            type="number"
                                            step="any"
                                            value={tenantModal.form.latitude_padrao}
                                            onChange={(e) => updateFormField('latitude_padrao', e.target.value)}
                                            className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-mono"
                                        />
                                    </div>
                                    <div className="sm:col-span-3">
                                        <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">Longitude Padrão</label>
                                        <input
                                            type="number"
                                            step="any"
                                            value={tenantModal.form.longitude_padrao}
                                            onChange={(e) => updateFormField('longitude_padrao', e.target.value)}
                                            className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-mono"
                                        />
                                    </div>
                                    <div className="sm:col-span-6">
                                        <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">Domínio Principal (opcional)</label>
                                        <input
                                            type="text"
                                            value={tenantModal.form.dominio_customizado}
                                            onChange={(e) => updateFormField('dominio_customizado', e.target.value)}
                                            placeholder="sigerd.municipio.es.gov.br"
                                            className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-semibold outline-none"
                                        />
                                    </div>
                                    <div className="sm:col-span-6">
                                        <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">Domínio Portal REDAP (opcional)</label>
                                        <input
                                            type="text"
                                            value={tenantModal.form.dominio_redap}
                                            onChange={(e) => updateFormField('dominio_redap', e.target.value)}
                                            placeholder="redap.municipio.es.gov.br"
                                            className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-semibold outline-none"
                                        />
                                    </div>

                                    {/* Logos Oficiais dos Relatórios (Esquerda: Defesa Civil | Direita: Município) */}
                                    <div className="sm:col-span-6 p-3.5 rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950 space-y-2.5">
                                        <div className="flex items-center justify-between">
                                            <span className="text-[10px] font-black uppercase text-slate-600 dark:text-slate-300">
                                                1ª Logo (Esquerda): Defesa Civil
                                            </span>
                                            {tenantModal.form.logo_defesa_civil_url && (
                                                <button
                                                    type="button"
                                                    onClick={() => updateFormField('logo_defesa_civil_url', '')}
                                                    className="text-[10px] font-bold text-rose-600 hover:underline flex items-center gap-1"
                                                >
                                                    <Trash2 size={11} /> Remover
                                                </button>
                                            )}
                                        </div>
                                        <div className="flex items-center gap-3">
                                            <div className="w-16 h-16 rounded-xl border border-slate-200 dark:border-slate-700 bg-white flex items-center justify-center overflow-hidden shrink-0">
                                                {tenantModal.form.logo_defesa_civil_url ? (
                                                    <img src={tenantModal.form.logo_defesa_civil_url} alt="Logo Defesa" className="max-h-14 max-w-14 object-contain" />
                                                ) : (
                                                    <span className="text-[9px] font-bold text-slate-400 text-center px-1">(Logo Defesa)</span>
                                                )}
                                            </div>
                                            <div className="flex-1 space-y-1.5">
                                                <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-bold cursor-pointer">
                                                    {logoUploading.defesa_civil ? <Loader2 size={12} className="animate-spin" /> : <Upload size={12} />}
                                                    {logoUploading.defesa_civil ? 'Enviando...' : 'Enviar Logo Defesa'}
                                                    <input
                                                        type="file"
                                                        accept="image/png,image/jpeg,image/webp,image/svg+xml"
                                                        className="hidden"
                                                        disabled={logoUploading.defesa_civil}
                                                        onChange={(e) => handleLogoFileChange('defesa_civil', e.target.files?.[0])}
                                                    />
                                                </label>
                                                <input
                                                    type="url"
                                                    value={tenantModal.form.logo_defesa_civil_url}
                                                    onChange={(e) => updateFormField('logo_defesa_civil_url', e.target.value)}
                                                    placeholder="Ou cole a URL da logo..."
                                                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px]"
                                                />
                                            </div>
                                        </div>
                                    </div>

                                    <div className="sm:col-span-6 p-3.5 rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950 space-y-2.5">
                                        <div className="flex items-center justify-between">
                                            <span className="text-[10px] font-black uppercase text-slate-600 dark:text-slate-300">
                                                2ª Logo (Direita): Município
                                            </span>
                                            {tenantModal.form.logo_prefeitura_url && (
                                                <button
                                                    type="button"
                                                    onClick={() => updateFormField('logo_prefeitura_url', '')}
                                                    className="text-[10px] font-bold text-rose-600 hover:underline flex items-center gap-1"
                                                >
                                                    <Trash2 size={11} /> Remover
                                                </button>
                                            )}
                                        </div>
                                        <div className="flex items-center gap-3">
                                            <div className="w-16 h-16 rounded-xl border border-slate-200 dark:border-slate-700 bg-white flex items-center justify-center overflow-hidden shrink-0">
                                                {tenantModal.form.logo_prefeitura_url ? (
                                                    <img src={tenantModal.form.logo_prefeitura_url} alt="Logo Município" className="max-h-14 max-w-14 object-contain" />
                                                ) : (
                                                    <span className="text-[9px] font-bold text-slate-400 text-center px-1">(Logo Município)</span>
                                                )}
                                            </div>
                                            <div className="flex-1 space-y-1.5">
                                                <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-bold cursor-pointer">
                                                    {logoUploading.prefeitura ? <Loader2 size={12} className="animate-spin" /> : <Upload size={12} />}
                                                    {logoUploading.prefeitura ? 'Enviando...' : 'Enviar Logo Município'}
                                                    <input
                                                        type="file"
                                                        accept="image/png,image/jpeg,image/webp,image/svg+xml"
                                                        className="hidden"
                                                        disabled={logoUploading.prefeitura}
                                                        onChange={(e) => handleLogoFileChange('prefeitura', e.target.files?.[0])}
                                                    />
                                                </label>
                                                <input
                                                    type="url"
                                                    value={tenantModal.form.logo_prefeitura_url}
                                                    onChange={(e) => updateFormField('logo_prefeitura_url', e.target.value)}
                                                    placeholder="Ou cole a URL da logo..."
                                                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px]"
                                                />
                                            </div>
                                        </div>
                                    </div>
                                </div>
                            </div>

                            {/* Limite Territorial Municipal (GeoJSON / KML) */}
                            <div className="space-y-3 pt-3 border-t border-slate-100 dark:border-slate-800">
                                <div className="flex items-center justify-between flex-wrap gap-2">
                                    <h4 className="text-[11px] font-black uppercase tracking-widest text-amber-600 flex items-center gap-1.5">
                                        <MapIcon size={14} /> Limite Territorial Municipal (GeoJSON / KML)
                                    </h4>
                                    {tenantModal.form.limite_municipal_geojson && (
                                        <span className="px-2.5 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-300 text-[10px] font-black">
                                            ✓ Limite configurado ({tenantModal.form.limite_municipal_geojson.features?.length || 1} feição)
                                        </span>
                                    )}
                                </div>

                                <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                                    <p className="text-[11px] text-slate-500 leading-relaxed">
                                        Exibido nos mapas operacionais do município. Você pode buscar automaticamente da <strong>API oficial do IBGE</strong> (usando o Código IBGE acima) ou importar um arquivo <strong>.geojson / .kml</strong>.
                                    </p>
                                    <div className="flex items-center gap-2 shrink-0 flex-wrap">
                                        <button
                                            type="button"
                                            onClick={handleFetchIbgeBoundary}
                                            disabled={loadingIbgeLimite}
                                            className="px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-[11px] font-black flex items-center gap-1.5 shadow-sm disabled:opacity-60"
                                        >
                                            {loadingIbgeLimite ? <Loader2 size={13} className="animate-spin" /> : <Globe size={13} />}
                                            Buscar do IBGE
                                        </button>
                                        <label className="px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 text-[11px] font-bold flex items-center gap-1.5 cursor-pointer hover:bg-slate-100">
                                            <Upload size={13} /> Importar GeoJSON/KML
                                            <input
                                                type="file"
                                                accept=".geojson,.json,.kml"
                                                onChange={handleUploadBoundaryFile}
                                                className="hidden"
                                            />
                                        </label>
                                        {tenantModal.form.limite_municipal_geojson && (
                                            <button
                                                type="button"
                                                onClick={() => updateFormField('limite_municipal_geojson', null)}
                                                className="p-2 rounded-xl text-rose-600 hover:bg-rose-50 border border-rose-200"
                                                title="Remover limite"
                                            >
                                                <Trash2 size={14} />
                                            </button>
                                        )}
                                    </div>
                                </div>
                            </div>

                            {/* Estações ANA (opcional) */}
                            <div className="space-y-3 pt-3 border-t border-slate-100 dark:border-slate-800">
                                <h4 className="text-[11px] font-black uppercase tracking-widest text-cyan-600 flex items-center gap-1.5">
                                    <CloudRain size={14} /> Estações Pluviométricas / Fluviométricas ANA (Opcional)
                                </h4>
                                <p className="text-[11px] text-slate-500">
                                    Os pluviômetros do <strong>CEMADEN</strong> são carregados automaticamente pelo <strong>Código IBGE + UF</strong>. Adicione abaixo estações da <strong>ANA</strong> caso este município possua monitoramento hidrometeorológico da ANA.
                                </p>
                                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                                    <input
                                        type="text"
                                        value={newAnaStation.id}
                                        onChange={(e) => setNewAnaStation((p) => ({ ...p, id: e.target.value }))}
                                        placeholder="Código ANA (ex: 57115000)"
                                        className="sm:col-span-3 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-mono outline-none"
                                    />
                                    <input
                                        type="text"
                                        value={newAnaStation.name}
                                        onChange={(e) => setNewAnaStation((p) => ({ ...p, name: e.target.value }))}
                                        placeholder="Nome da estação (ex: Rio Santa Joana)"
                                        className="sm:col-span-5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-semibold outline-none"
                                    />
                                    <select
                                        value={newAnaStation.type}
                                        onChange={(e) => setNewAnaStation((p) => ({ ...p, type: e.target.value }))}
                                        className="sm:col-span-2 px-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-bold outline-none"
                                    >
                                        <option value="pluviometric">Pluv.</option>
                                        <option value="fluviometric">Fluv.</option>
                                    </select>
                                    <button
                                        type="button"
                                        onClick={handleAddAnaStation}
                                        className="sm:col-span-2 px-3 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-700 text-white text-xs font-black flex items-center justify-center gap-1"
                                    >
                                        <Plus size={14} /> Add
                                    </button>
                                </div>
                                {Array.isArray(tenantModal.form.estacoes_ana) && tenantModal.form.estacoes_ana.length > 0 && (
                                    <div className="flex flex-wrap gap-2">
                                        {tenantModal.form.estacoes_ana.map((st) => (
                                            <span
                                                key={st.id}
                                                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-cyan-50 dark:bg-cyan-900/30 border border-cyan-200 dark:border-cyan-800 text-[11px] font-bold text-cyan-800 dark:text-cyan-200"
                                            >
                                                <span className="font-mono text-[10px]">{st.id}</span> • {st.name} ({st.type === 'fluviometric' ? 'Fluv.' : 'Pluv.'})
                                                <button
                                                    type="button"
                                                    onClick={() => handleRemoveAnaStation(st.id)}
                                                    className="text-rose-500 hover:text-rose-700 ml-1"
                                                >
                                                    <X size={12} />
                                                </button>
                                            </span>
                                        ))}
                                    </div>
                                )}
                            </div>

                            {/* Módulos Ativos */}
                            <div className="space-y-3 pt-3 border-t border-slate-100 dark:border-slate-800">
                                <div className="flex items-center justify-between flex-wrap gap-2">
                                    <h4 className="text-[11px] font-black uppercase tracking-widest text-blue-600 flex items-center gap-1.5">
                                        <Layers size={14} /> Módulos Habilitados para este Cliente
                                    </h4>
                                    <div className="flex items-center gap-2">
                                        <button
                                            type="button"
                                            onClick={() =>
                                                setTenantModal((prev) => ({
                                                    ...prev,
                                                    form: {
                                                        ...prev.form,
                                                        modulos_ativos: Object.fromEntries(AVAILABLE_MODULES.map((m) => [m.key, true])),
                                                    },
                                                }))
                                            }
                                            className="text-[11px] font-bold text-blue-600 hover:underline"
                                        >
                                            Habilitar todos
                                        </button>
                                        <span className="text-slate-300">•</span>
                                        <button
                                            type="button"
                                            onClick={() =>
                                                setTenantModal((prev) => ({
                                                    ...prev,
                                                    form: {
                                                        ...prev.form,
                                                        modulos_ativos: Object.fromEntries(AVAILABLE_MODULES.map((m) => [m.key, false])),
                                                    },
                                                }))
                                            }
                                            className="text-[11px] font-bold text-slate-500 hover:underline"
                                        >
                                            Desmarcar todos
                                        </button>
                                    </div>
                                </div>

                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                    {AVAILABLE_MODULES.map((mod) => {
                                        const checked = tenantModal.form.modulos_ativos?.[mod.key] !== false;
                                        return (
                                            <label
                                                key={mod.key}
                                                className={`p-3 rounded-xl border cursor-pointer flex items-start gap-2.5 transition-colors ${
                                                    checked
                                                        ? 'border-blue-300 bg-blue-50/50 dark:bg-blue-900/20 dark:border-blue-800'
                                                        : 'border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950 opacity-70'
                                                }`}
                                            >
                                                <input
                                                    type="checkbox"
                                                    checked={checked}
                                                    onChange={() => toggleModule(mod.key)}
                                                    className="mt-0.5 w-4 h-4 accent-blue-600 rounded"
                                                />
                                                <div className="leading-tight">
                                                    <span className="text-xs font-bold text-slate-800 dark:text-slate-100 block">{mod.label}</span>
                                                    <span className="text-[10px] text-slate-500">{mod.desc}</span>
                                                </div>
                                            </label>
                                        );
                                    })}
                                </div>
                            </div>

                            <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                                <button
                                    type="button"
                                    onClick={closeTenantModal}
                                    disabled={savingTenant}
                                    className="px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-600 dark:text-slate-300"
                                >
                                    Cancelar
                                </button>
                                <button
                                    type="submit"
                                    disabled={savingTenant}
                                    className="px-6 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-black uppercase tracking-wider flex items-center gap-2 shadow-sm disabled:opacity-50"
                                >
                                    {savingTenant && <Loader2 size={14} className="animate-spin" />}
                                    {tenantModal.editing ? 'Salvar Alterações' : 'Criar Cliente'}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* ======================== MODAL: CADASTRAR USUÁRIO INTERNO NO CLIENTE ======================== */}
            {newUserModal.open && (
                <div
                    className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto"
                    onClick={() => !newUserModal.saving && setNewUserModal((p) => ({ ...p, open: false }))}
                >
                    <div
                        className="bg-white dark:bg-slate-900 w-full max-w-lg rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <div className="px-6 py-5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between bg-[#0B1F3A] text-white">
                            <div className="flex items-center gap-3">
                                <div className="w-10 h-10 rounded-2xl bg-violet-600 flex items-center justify-center">
                                    <UserPlus size={18} />
                                </div>
                                <div>
                                    <h3 className="text-sm font-black uppercase tracking-wider">
                                        Novo Usuário Interno do Cliente
                                    </h3>
                                    <p className="text-[11px] text-blue-200/80 font-medium">
                                        O usuário terá acesso isolado exclusivamente ao cliente selecionado.
                                    </p>
                                </div>
                            </div>
                            <button
                                type="button"
                                onClick={() => !newUserModal.saving && setNewUserModal((p) => ({ ...p, open: false }))}
                                className="p-2 rounded-xl hover:bg-white/10"
                            >
                                <X size={18} />
                            </button>
                        </div>

                        <form onSubmit={handleCreateClientUser} className="p-6 space-y-4">
                            <div>
                                <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">
                                    Cliente / Município *
                                </label>
                                <select
                                    required
                                    value={newUserModal.form.tenant_id}
                                    onChange={(e) =>
                                        setNewUserModal((p) => ({
                                            ...p,
                                            form: { ...p.form, tenant_id: e.target.value },
                                        }))
                                    }
                                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-bold outline-none focus:border-violet-500"
                                >
                                    {tenants.map((t) => (
                                        <option key={t.id} value={t.id}>
                                            {t.nome_curto || t.nome} ({t.uf})
                                        </option>
                                    ))}
                                </select>
                            </div>

                            <div>
                                <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">
                                    Nome Completo *
                                </label>
                                <input
                                    type="text"
                                    required
                                    value={newUserModal.form.full_name}
                                    onChange={(e) =>
                                        setNewUserModal((p) => ({
                                            ...p,
                                            form: { ...p.form, full_name: e.target.value },
                                        }))
                                    }
                                    placeholder="Ex: Maria Oliveira"
                                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-bold outline-none focus:border-violet-500"
                                />
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <div>
                                    <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">
                                        E-mail de Acesso *
                                    </label>
                                    <input
                                        type="email"
                                        required
                                        value={newUserModal.form.email}
                                        onChange={(e) =>
                                            setNewUserModal((p) => ({
                                                ...p,
                                                form: { ...p.form, email: e.target.value },
                                            }))
                                        }
                                        placeholder="usuario@municipio.es.gov.br"
                                        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-semibold outline-none focus:border-violet-500"
                                    />
                                </div>
                                <div>
                                    <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">
                                        Senha Inicial (mín. 6) *
                                    </label>
                                    <input
                                        type="password"
                                        required
                                        minLength={6}
                                        value={newUserModal.form.password}
                                        onChange={(e) =>
                                            setNewUserModal((p) => ({
                                                ...p,
                                                form: { ...p.form, password: e.target.value },
                                            }))
                                        }
                                        placeholder="••••••"
                                        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-semibold outline-none focus:border-violet-500"
                                    />
                                </div>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                                <div>
                                    <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">
                                        Perfil / Role *
                                    </label>
                                    <select
                                        value={newUserModal.form.role}
                                        onChange={(e) =>
                                            setNewUserModal((p) => ({
                                                ...p,
                                                form: { ...p.form, role: e.target.value },
                                            }))
                                        }
                                        className="w-full px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-bold outline-none"
                                    >
                                        <option value="Admin">Admin do Cliente</option>
                                        <option value="Coordenador">Coordenador Municipal</option>
                                        <option value="Agente de Defesa Civil">Agente de Defesa Civil</option>
                                        <option value="Técnico em Edificações">Técnico em Edificações</option>
                                        <option value="Secretário">Secretário</option>
                                        <option value="Operador">Operador</option>
                                        <option value="Humanitario_Total">Humanitário (Total)</option>
                                        <option value="Redap_Geral">REDAP Geral</option>
                                        <option value="Redap_Setorial">REDAP Setorial</option>
                                        <option value="Visualizador">Visualizador</option>
                                    </select>
                                </div>
                                <div>
                                    <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">
                                        Cargo / Função
                                    </label>
                                    <input
                                        type="text"
                                        value={newUserModal.form.cargo}
                                        onChange={(e) =>
                                            setNewUserModal((p) => ({
                                                ...p,
                                                form: { ...p.form, cargo: e.target.value },
                                            }))
                                        }
                                        placeholder="Ex: Coordenador"
                                        className="w-full px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-semibold outline-none"
                                    />
                                </div>
                                <div>
                                    <label className="block text-[10px] font-black uppercase text-slate-400 mb-1">
                                        Matrícula
                                    </label>
                                    <input
                                        type="text"
                                        value={newUserModal.form.matricula}
                                        onChange={(e) =>
                                            setNewUserModal((p) => ({
                                                ...p,
                                                form: { ...p.form, matricula: e.target.value },
                                            }))
                                        }
                                        placeholder="Opcional"
                                        className="w-full px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-semibold outline-none"
                                    />
                                </div>
                            </div>

                            <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                                <button
                                    type="button"
                                    disabled={newUserModal.saving}
                                    onClick={() => setNewUserModal((p) => ({ ...p, open: false }))}
                                    className="px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-600 dark:text-slate-300"
                                >
                                    Cancelar
                                </button>
                                <button
                                    type="submit"
                                    disabled={newUserModal.saving}
                                    className="px-5 py-2.5 rounded-xl bg-violet-600 hover:bg-violet-700 text-white text-xs font-black uppercase tracking-wider flex items-center gap-2 shadow-sm disabled:opacity-50"
                                >
                                    {newUserModal.saving && <Loader2 size={14} className="animate-spin" />}
                                    Cadastrar Usuário
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* ======================== MODAL: MÉTRICAS DO CLIENTE ======================== */}
            {metricsModal.open && (
                <div
                    className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4"
                    onClick={() => setMetricsModal({ open: false, tenant: null, loading: false, data: null })}
                >
                    <div
                        className="bg-white dark:bg-slate-900 w-full max-w-md rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <div className="px-6 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
                            <div>
                                <h3 className="text-sm font-black uppercase text-slate-800 dark:text-slate-100">
                                    Dados Vinculados ao Cliente
                                </h3>
                                <p className="text-[11px] font-bold text-blue-600">
                                    {metricsModal.tenant?.nome_curto || metricsModal.tenant?.nome}
                                </p>
                            </div>
                            <button
                                type="button"
                                onClick={() => setMetricsModal({ open: false, tenant: null, loading: false, data: null })}
                                className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400"
                            >
                                <X size={18} />
                            </button>
                        </div>

                        <div className="p-6">
                            {metricsModal.loading ? (
                                <div className="py-10 flex flex-col items-center gap-2 text-slate-400">
                                    <Loader2 size={24} className="animate-spin text-blue-600" />
                                    <span className="text-xs font-bold">Consultando registros...</span>
                                </div>
                            ) : (
                                <div className="grid grid-cols-2 gap-3">
                                    {[
                                        { label: 'Usuários', val: metricsModal.data?.usuarios },
                                        { label: 'Vistorias', val: metricsModal.data?.vistorias },
                                        { label: 'Ocorrências', val: metricsModal.data?.ocorrencias },
                                        { label: 'Interdições', val: metricsModal.data?.interdicoes },
                                        { label: 'NOPRERs', val: metricsModal.data?.noprer },
                                        { label: 'Eventos REDAP', val: metricsModal.data?.redap },
                                        { label: 'Bairros', val: metricsModal.data?.bairros },
                                        { label: 'Logradouros', val: metricsModal.data?.logradouros },
                                    ].map((item) => (
                                        <div
                                            key={item.label}
                                            className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-100 dark:border-slate-800"
                                        >
                                            <span className="text-[10px] font-black uppercase text-slate-400 block">{item.label}</span>
                                            <span className="text-xl font-black text-slate-800 dark:text-slate-100">
                                                {item.val === null || item.val === undefined ? '—' : item.val}
                                            </span>
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

export default SuperAdminPage;
