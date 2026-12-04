import React, { useState, useEffect } from 'react'
import { User, Settings, LogOut, Database, WifiOff, CheckCircle, RefreshCcw, X, Edit2, Save, Trash2, ShieldAlert, ArrowLeft, Users, Edit, Moon, Sun, BarChart3, Globe, History, Calendar, Shield, HeartHandshake, ClipboardList, Flame, Calculator, Activity, Map, Book, Zap, MapPin, Building2 } from 'lucide-react'
import { syncPendingData, getPendingSyncCount, resetDatabase, clearLocalData, pullAllData } from '../../services/db'
import { supabase } from '../../services/supabase'
import SignaturePadComp from '../../components/SignaturePad'
import ConfirmModal from '../../components/ConfirmModal'
import { toast } from '../../components/ToastNotification'
import { useNavigate } from 'react-router-dom'
import { openRedapPortal } from '../../utils/redapDomain'
import { openAdminPortal } from '../../utils/adminDomain'
import { isStrictSuperAdmin } from '../../services/tenantService'
import { useTenant } from '../../contexts/TenantContext'

const Menu = ({ userProfile, onLogout, setUserProfile, isDarkMode, setIsDarkMode }) => {
    const navigate = useNavigate()
    const { isModuleEnabled } = useTenant()
    const [syncDetail, setSyncDetail] = useState({ total: 0 })
    const [syncing, setSyncing] = useState(false)
    const [showProfileModal, setShowProfileModal] = useState(false)
    const [showClearCacheModal, setShowClearCacheModal] = useState(false)
    const [showResetDBModal, setShowResetDBModal] = useState(false)
    const [showLogoutModal, setShowLogoutModal] = useState(false)
    const [editName, setEditName] = useState(userProfile?.full_name || '')
    const [editMatricula, setEditMatricula] = useState(userProfile?.matricula || '')
    const [editSignature, setEditSignature] = useState(userProfile?.signature || null)
    const [showSignaturePad, setShowSignaturePad] = useState(false)
    const [savingProfile, setSavingProfile] = useState(false)

    useEffect(() => {
        loadPendingCount()
    }, [])

    const loadPendingCount = async () => {
        const detail = await getPendingSyncCount()
        setSyncDetail(detail)
    }

    // [FIX] Ensure saude@s2id.com has correct role if it was accidentally promoted
    useEffect(() => {
        const fixRole = async () => {
            if (userProfile?.email === 'saude@s2id.com' && userProfile?.role !== 'Redap_Saude') {
                console.log('Correcting saude role to Redap_Saude...')
                const { data: { user } } = await supabase.auth.getUser()

                if (user) {
                    const { error } = await supabase
                        .from('profiles')
                        .update({
                            role: 'Redap_Saude',
                            updated_at: new Date().toISOString()
                        })
                        .eq('id', user.id)

                    if (!error) {
                        const newProfile = { ...userProfile, role: 'Redap_Saude' }
                        setUserProfile(newProfile)
                        localStorage.setItem('userProfile', JSON.stringify(newProfile))
                        toast.info('Perfil Corrigido', 'Perfil atualizado automaticamente para Secretaria de Saúde.')
                    }
                }
            }

            // [FIX] Ensure freitas.edificar@gmail.com has correct role (Agente de Defesa Civil) to access all menus
            if (userProfile?.email === 'freitas.edificar@gmail.com' && userProfile?.role !== 'Agente de Defesa Civil') {
                console.log('Correcting freitas role to Agente de Defesa Civil...')
                const { data: { user } } = await supabase.auth.getUser()

                if (user) {
                    const { error } = await supabase
                        .from('profiles')
                        .update({
                            role: 'Agente de Defesa Civil',
                            updated_at: new Date().toISOString()
                        })
                        .eq('id', user.id)

                    if (!error) {
                        const newProfile = { ...userProfile, role: 'Agente de Defesa Civil' }
                        setUserProfile(newProfile)
                        localStorage.setItem('userProfile', JSON.stringify(newProfile))
                        toast.success('Acesso Restaurado', 'Acesso total restaurado ao SIGERD.')
                    }
                }
            }
        }
        fixRole()
    }, [userProfile])

    const handleManualSync = async () => {
        if (syncDetail.total === 0 || syncing) return
        if (!navigator.onLine) {
            toast.warning('Offline', 'Você precisa estar online para sincronizar dados.')
            return
        }

        setSyncing(true)
        try {
            const result = await syncPendingData()
            if (result.success) {
                await loadPendingCount()
                toast.success('Sincronizado', `${result.count} registros enviados com sucesso!`)
                window.dispatchEvent(new CustomEvent('sync-complete'))
            }
        } catch (e) {
            console.error('Sync failed:', e)
            toast.error('Erro', 'Falha na sincronização dos dados.')
        } finally {
            setSyncing(false)
        }
    }

    const handleSaveProfile = async () => {
        if (!editName.trim()) return
        setSavingProfile(true)
        try {
            const { data: { user } } = await supabase.auth.getUser()
            if (user) {
                const { error } = await supabase
                    .from('profiles')
                    .update({
                        full_name: editName,
                        matricula: editMatricula,
                        signature: editSignature,
                        updated_at: new Date().toISOString()
                    })
                    .eq('id', user.id)

                if (!error) {
                    const updatedProfile = { ...userProfile, full_name: editName, matricula: editMatricula, signature: editSignature }
                    setUserProfile(updatedProfile)
                    localStorage.setItem('userProfile', JSON.stringify(updatedProfile))
                    setShowProfileModal(false)
                    toast.success('Perfil Atualizado', 'Suas informações foram salvas.')
                } else {
                    toast.error('Erro', 'Não foi possível atualizar o perfil.')
                }
            }
        } catch (e) {
            console.error(e)
            toast.error('Conexão', 'Erro de conexão com o servidor.')
        } finally {
            setSavingProfile(false)
        }
    }

    const handleResetDB = async () => {
        try {
            await resetDatabase()
            onLogout()
        } catch (e) {
            console.error(e)
            await clearLocalData()
            onLogout()
        }
    }

    const handleLogoutClick = () => {
        if (!navigator.onLine) {
            toast.warning('🚫 Você está offline!', 'Não é seguro sair agora sem sincronizar seus dados.')
            return
        }
        setShowLogoutModal(true)
    }

    const handleConfirmClearCache = async () => {
        await clearLocalData()
        toast.info('Cache Limpo', 'O histórico foi removido para liberar espaço.')
        setTimeout(() => window.location.reload(), 1500)
    }

    return (
        <div className="bg-slate-50 dark:bg-slate-900 min-h-screen p-5 pb-24 font-sans transition-colors duration-300">
            {/* Header Back Button */}
            <div className="flex items-center gap-3 mb-6">
                <button
                    onClick={() => navigate('/')}
                    className="p-3 bg-white text-slate-400 rounded-2xl shadow-sm border border-slate-100 hover:text-blue-600 transition-colors"
                >
                    <ArrowLeft size={20} />
                </button>
                <h1 className="text-sm font-black text-slate-400 dark:text-slate-500 uppercase tracking-[0.2em]">Menu do Sistema</h1>
                <div className="flex-1"></div>
                <button
                    onClick={() => setIsDarkMode(!isDarkMode)}
                    className="p-3 bg-white dark:bg-slate-800 text-slate-400 dark:text-slate-500 rounded-2xl shadow-sm border border-slate-100 dark:border-slate-700 hover:text-blue-600 transition-colors"
                >
                    {isDarkMode ? <Sun size={20} /> : <Moon size={20} />}
                </button>
            </div>

            {/* User Header Card */}
            <div className="bg-white dark:bg-slate-800 border border-slate-200 p-6 shadow-[0_8px_30px_rgb(0,0,0,0.04)] border border-slate-100 dark:border-slate-700 flex items-center mb-8">
                <div className="w-16 h-16 bg-blue-50 dark:bg-blue-900/30 rounded-full flex items-center justify-center text-xl font-black text-blue-600 mr-5 border-2 border-blue-100 dark:border-blue-900/50">
                    {userProfile?.full_name?.charAt(0)?.toUpperCase() || 'A'}
                </div>
                <div className="flex-1">
                    <h2 className="text-xl font-black text-slate-800 dark:text-slate-100 leading-tight">
                        {userProfile?.full_name || 'Usuário'}
                    </h2>
                    <p className="text-xs font-bold text-slate-400 uppercase tracking-widest mt-1">
                        {userProfile?.role || 'Acesso Restrito'}
                    </p>
                    {userProfile?.matricula && (
                        <p className="text-[10px] font-bold text-slate-300 mt-0.5">
                            Matrícula: {userProfile.matricula}
                        </p>
                    )}
                </div>
                <button
                    onClick={() => {
                        setEditName(userProfile?.full_name || '')
                        setEditMatricula(userProfile?.matricula || '')
                        setEditSignature(userProfile?.signature || null)
                        setShowProfileModal(true)
                    }}
                    className="p-3 bg-slate-50 dark:bg-slate-700 text-slate-400 rounded-2xl hover:bg-blue-50 dark:hover:bg-blue-900/40 hover:text-blue-600 transition-colors"
                >
                    <Edit2 size={20} />
                </button>
            </div>

            {/* Menu Sections */}
            {/* Menu Sections */}
            <div className="space-y-6">

                {/* SISTEMA */}
                <div>
                    <h3 className="text-[10px] font-black text-slate-400 uppercase tracking-[0.15em] mb-3 ml-2 flex items-center gap-2">
                        <Settings size={12} /> Sistema & Sincronização
                    </h3>
                    <div className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shadow-[0_8px_30px_rgb(0,0,0,0.02)] rounded-3xl overflow-hidden flex flex-col">
                        {userProfile?.role !== 'Operador' && (
                            <button
                                onClick={handleManualSync}
                                disabled={syncing}
                                className="w-full p-5 flex items-center justify-between hover:bg-slate-50 dark:hover:bg-slate-700/50 transition-colors text-left border-b border-slate-50 dark:border-slate-700/50"
                            >
                                <div className="flex items-center">
                                    <div className={`p-3 rounded-2xl mr-4 ${syncDetail.total > 0 ? 'bg-orange-50 dark:bg-orange-950/30 text-orange-500' : 'bg-green-50 dark:bg-green-950/30 text-green-500'}`}>
                                        <Database size={22} className={syncing ? 'animate-spin' : ''} />
                                    </div>
                                    <div>
                                        <span className="block font-bold text-slate-800 dark:text-slate-100 text-sm">Sincronizar Dados</span>
                                        <span className="text-[10px] font-bold text-slate-400 uppercase tracking-tight">
                                            {syncDetail.total > 0 ? `${syncDetail.total} registros pendentes` : 'Tudo atualizado'}
                                        </span>
                                    </div>
                                </div>
                                {syncDetail.total > 0 && <RefreshCcw size={18} className="text-slate-300" />}
                                {syncDetail.total === 0 && <CheckCircle size={18} className="text-green-500" />}
                            </button>
                        )}

                        <button
                            onClick={() => setShowClearCacheModal(true)}
                            className={`w-full p-5 flex items-center hover:bg-slate-50 dark:hover:bg-slate-700/50 transition-colors text-left ${['Agente de Defesa Civil', 'Técnico em Edificações', 'admin'].includes(userProfile?.role) ? 'border-b border-slate-50 dark:border-slate-700/50' : ''}`}
                        >
                            <div className="p-3 bg-slate-50 dark:bg-slate-700 text-slate-500 rounded-2xl mr-4">
                                <Settings size={22} />
                            </div>
                            <div>
                                <span className="block font-bold text-slate-800 dark:text-slate-100 text-sm">Limpar Cache</span>
                                <span className="text-[10px] font-bold text-slate-400 uppercase tracking-tight">Otimizar espaço local</span>
                            </div>
                        </button>

                        {['Agente de Defesa Civil', 'Técnico em Edificações', 'admin'].includes(userProfile?.role) && (
                            <button
                                onClick={() => setShowResetDBModal(true)}
                                className="w-full p-5 flex items-center hover:bg-red-50 dark:hover:bg-red-950/20 transition-colors text-left"
                            >
                                <div className="p-3 bg-red-50 dark:bg-red-950/30 text-red-500 rounded-2xl mr-4">
                                    <ShieldAlert size={22} />
                                </div>
                                <div>
                                    <span className="block font-bold text-red-600 text-sm">Resetar Aplicativo</span>
                                    <span className="text-[10px] font-bold text-red-300 uppercase tracking-tight">Uso emergencial apenas</span>
                                </div>
                            </button>
                        )}
                    </div>
                </div>

                {/* OPERACIONAL */}
                {(['Admin', 'Administrador', 'administrador', 'Coordenador', 'Coordenador de Proteção e Defesa Civil', 'Agente de Defesa Civil', 'Técnico em Edificações', 'Secretário', 'admin', 'Operador'].includes(userProfile?.role)) && (
                    <div className="md:hidden">
                        <h3 className="text-[10px] font-black text-slate-400 uppercase tracking-[0.15em] mb-3 ml-2 flex items-center gap-2">
                            <Activity size={12} /> Módulos Operacionais
                        </h3>
                        <div className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shadow-[0_8px_30px_rgb(0,0,0,0.02)] rounded-3xl overflow-hidden flex flex-col">
                            
                            {isModuleEnabled('noprer') && ['Admin', 'Coordenador', 'Coordenador de Proteção e Defesa Civil', 'Agente de Defesa Civil', 'admin'].includes(userProfile?.role) && (
                                <button
                                    onClick={() => navigate('/noprer')}
                                    className="w-full p-5 flex items-center justify-between hover:bg-slate-100 dark:hover:bg-slate-700/50 transition-colors text-left border-b border-slate-50 dark:border-slate-700/50"
                                >
                                    <div className="flex items-center">
                                        <div className="p-3 bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300 rounded-2xl mr-4">
                                            <Shield size={22} />
                                        </div>
                                        <div className="flex-1">
                                            <span className="block font-bold text-slate-800 dark:text-slate-100 text-sm">NOPRER</span>
                                            <span className="text-[10px] font-black text-slate-500 uppercase tracking-widest leading-tight">Núcleo Operacional</span>
                                        </div>
                                    </div>
                                    <div className="bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-400 text-[9px] font-black px-2 py-1 rounded-lg uppercase">Operacional</div>
                                </button>
                            )}

                            {isModuleEnabled('agenda') && ['Admin', 'Administrador', 'administrador', 'Agente de Defesa Civil', 'Técnico em Edificações', 'Coordenador', 'Coordenador de Proteção e Defesa Civil', 'Secretário', 'admin', 'Operador'].includes(userProfile?.role) && (
                                <button
                                    onClick={() => navigate('/agenda')}
                                    className="w-full p-5 flex items-center justify-between hover:bg-indigo-50 dark:hover:bg-indigo-900/20 transition-colors text-left border-b border-slate-50 dark:border-slate-700/50"
                                >
                                    <div className="flex items-center">
                                        <div className="p-3 bg-indigo-50 dark:bg-indigo-950/30 text-indigo-600 rounded-2xl mr-4">
                                            <Calendar size={22} />
                                        </div>
                                        <div className="flex-1">
                                            <span className="block font-bold text-slate-800 dark:text-slate-100 text-sm">Agenda de Prazos</span>
                                            <span className="text-[10px] font-black text-indigo-500 uppercase tracking-widest leading-tight">Painel Operacional</span>
                                        </div>
                                    </div>
                                </button>
                            )}

                            {isModuleEnabled('voluntarios') && ['Admin', 'Administrador', 'administrador', 'Agente de Defesa Civil', 'Coordenador', 'Coordenador de Proteção e Defesa Civil', 'admin'].includes(userProfile?.role) && (
                                <button
                                    onClick={() => navigate('/voluntarios')}
                                    className="w-full p-5 flex items-center justify-between hover:bg-teal-50 dark:hover:bg-teal-900/20 transition-colors text-left"
                                >
                                    <div className="flex items-center">
                                        <div className="p-3 bg-teal-50 dark:bg-teal-900/30 text-teal-600 rounded-2xl mr-4">
                                            <HeartHandshake size={22} />
                                        </div>
                                        <div className="flex-1">
                                            <span className="block font-bold text-slate-800 dark:text-slate-100 text-sm">Banco de Voluntários</span>
                                            <span className="text-[10px] font-black text-teal-500 uppercase tracking-widest leading-tight">Gestão e Acionamento</span>
                                        </div>
                                    </div>
                                    <div className="bg-teal-50 dark:bg-teal-900/30 text-teal-600 dark:text-teal-400 text-[9px] font-black px-2 py-1 rounded-lg uppercase">Novo</div>
                                </button>
                            )}
                        </div>
                    </div>
                )}

                {/* ASSISTÊNCIA HUMANITÁRIA — seção dedicada para perfis sociais */}
                {(isModuleEnabled('abrigos') && ['Assistente Social', 'Humanitario_Total', 'Humanitario_Leitura'].includes(userProfile?.role)) && (
                    <div className="md:hidden">
                        <h3 className="text-[10px] font-black text-emerald-500 uppercase tracking-[0.15em] mb-3 ml-2 flex items-center gap-2">
                            <HeartHandshake size={12} /> Assistência Humanitária
                        </h3>
                        <div className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shadow-[0_8px_30px_rgb(0,0,0,0.02)] rounded-3xl overflow-hidden flex flex-col">
                            <button
                                onClick={() => navigate('/assisthumanitaria')}
                                className="w-full p-5 flex items-center justify-between hover:bg-emerald-50 dark:hover:bg-emerald-900/20 transition-colors text-left border-b border-slate-50 dark:border-slate-700/50"
                            >
                                <div className="flex items-center">
                                    <div className="p-3 bg-emerald-50 dark:bg-emerald-900/30 text-emerald-600 rounded-2xl mr-4">
                                        <HeartHandshake size={22} />
                                    </div>
                                    <div className="flex-1">
                                        <span className="block font-bold text-slate-800 dark:text-slate-100 text-sm">Central Humanitária</span>
                                        <span className="text-[10px] font-black text-emerald-500 uppercase tracking-widest leading-tight">Abrigos, Censo e Logística</span>
                                    </div>
                                </div>
                                <div className="bg-emerald-50 dark:bg-emerald-900/30 text-emerald-600 text-[9px] font-black px-2 py-1 rounded-lg uppercase">Acessar</div>
                            </button>

                            {userProfile?.role !== 'Humanitario_Leitura' && (
                                <button
                                    onClick={() => navigate('/assisthumanitaria/lista')}
                                    className="w-full p-5 flex items-center justify-between hover:bg-emerald-50 dark:hover:bg-emerald-900/20 transition-colors text-left border-b border-slate-50 dark:border-slate-700/50"
                                >
                                    <div className="flex items-center">
                                        <div className="p-3 bg-emerald-50 dark:bg-emerald-900/30 text-emerald-600 rounded-2xl mr-4">
                                            <ClipboardList size={22} />
                                        </div>
                                        <div className="flex-1">
                                            <span className="block font-bold text-slate-800 dark:text-slate-100 text-sm">Lista de Abrigos</span>
                                            <span className="text-[10px] font-black text-emerald-500 uppercase tracking-widest leading-tight">Gestão de Abrigos Ativos</span>
                                        </div>
                                    </div>
                                </button>
                            )}

                            <button
                                onClick={() => navigate('/assisthumanitaria/estoque')}
                                className="w-full p-5 flex items-center justify-between hover:bg-emerald-50 dark:hover:bg-emerald-900/20 transition-colors text-left"
                            >
                                <div className="flex items-center">
                                    <div className="p-3 bg-emerald-50 dark:bg-emerald-900/30 text-emerald-600 rounded-2xl mr-4">
                                        <Database size={22} />
                                    </div>
                                    <div className="flex-1">
                                        <span className="block font-bold text-slate-800 dark:text-slate-100 text-sm">Estoque e Doações</span>
                                        <span className="text-[10px] font-black text-emerald-500 uppercase tracking-widest leading-tight">Gestão de Insumos</span>
                                    </div>
                                </div>
                            </button>
                        </div>
                    </div>
                )}


                {/* ESTRATÉGICO & LOGÍSTICA */}
                <div className="md:hidden">
                    <h3 className="text-[10px] font-black text-slate-400 uppercase tracking-[0.15em] mb-3 ml-2 flex items-center gap-2">
                        <Map size={12} /> Estratégico & Logística
                    </h3>
                    <div className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shadow-[0_8px_30px_rgb(0,0,0,0.02)] rounded-3xl overflow-hidden flex flex-col">
                        
                        {isModuleEnabled('bi') && (
                            <button
                                onClick={() => navigate('/bi')}
                                className="w-full p-5 flex items-center justify-between hover:bg-blue-50 dark:hover:bg-blue-900/20 transition-colors text-left border-b border-slate-50 dark:border-slate-700/50"
                            >
                                <div className="flex items-center">
                                    <div className="p-3 bg-blue-50 dark:bg-blue-900/30 text-blue-600 rounded-2xl mr-4">
                                        <BarChart3 size={22} />
                                    </div>
                                    <div className="flex-1">
                                        <span className="block font-bold text-slate-800 dark:text-slate-100 text-sm">Business Intelligence (BI)</span>
                                        <span className="text-[10px] font-black text-blue-500 uppercase tracking-widest leading-tight">Painel Analítico & Indicadores</span>
                                    </div>
                                </div>
                                <div className="bg-blue-50 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400 text-[9px] font-black px-2 py-1 rounded-lg uppercase">BI</div>
                            </button>
                        )}
                        
                        {isModuleEnabled('placon') && ['Admin', 'Coordenador', 'Coordenador de Proteção e Defesa Civil', 'Agente de Defesa Civil', 'admin'].includes(userProfile?.role) && (
                            <button
                                onClick={() => navigate('/contingencia')}
                                className="w-full p-5 flex items-center justify-between hover:bg-orange-50 dark:hover:bg-orange-900/20 transition-colors text-left border-b border-slate-50 dark:border-slate-700/50"
                            >
                                <div className="flex items-center">
                                    <div className="p-3 bg-orange-50 dark:bg-orange-900/30 text-orange-600 rounded-2xl mr-4">
                                        <Shield size={22} />
                                    </div>
                                    <div className="flex-1">
                                        <span className="block font-bold text-slate-800 dark:text-slate-100 text-sm">Plano de Contingência</span>
                                        <span className="text-[10px] font-black text-orange-500 uppercase tracking-widest leading-tight">Módulo Estratégico SCO</span>
                                    </div>
                                </div>
                                <div className="bg-orange-50 dark:bg-orange-900/30 text-orange-600 dark:text-orange-400 text-[9px] font-black px-2 py-1 rounded-lg uppercase">Máximo</div>
                            </button>
                        )}

                        {isModuleEnabled('nortis') && (
                            <button
                                onClick={() => navigate('/nortis')}
                                className="w-full p-5 flex items-center justify-between hover:bg-indigo-50 dark:hover:bg-indigo-900/20 transition-colors text-left border-b border-slate-50 dark:border-slate-700/50"
                            >
                                <div className="flex items-center">
                                    <div className="p-3 bg-indigo-50 dark:bg-indigo-900/30 text-indigo-600 rounded-2xl mr-4">
                                        <Book size={22} />
                                    </div>
                                    <div className="flex-1">
                                        <span className="block font-bold text-slate-800 dark:text-slate-100 text-sm">Módulo NORTIS</span>
                                        <span className="text-[10px] font-black text-indigo-500 uppercase tracking-widest leading-tight">Central de Legislação</span>
                                    </div>
                                </div>
                                <div className="bg-indigo-50 dark:bg-indigo-900/30 text-indigo-600 dark:text-indigo-400 text-[9px] font-black px-2 py-1 rounded-lg uppercase">Novo</div>
                            </button>
                        )}


                        {(isModuleEnabled('redap') && ['Admin', 'Coordenador', 'Coordenador de Proteção e Defesa Civil', 'Agente de Defesa Civil', 'admin',
                            'Redap_Geral', 'Redap_Setorial', 'Redap_Saude', 'Redap_Educacao', 'Redap_Obras', 'Redap_Agricultura',
                            'Redap_Social', 'Redap_Interior', 'Redap_Administracao', 'Redap_CDL', 'Redap_Cesan', 'Redap_DefesaSocial',
                            'Redap_EsporteTurismo', 'Redap_ServicosUrbanos', 'Redap_Transportes',
                            'S2id_Geral', 'S2id_Setorial', 'S2id_Saude', 'S2id_Educacao', 'S2id_Obras', 'S2id_Agricultura',
                            'S2id_Social', 'S2id_Interior', 'S2id_Administracao', 'S2id_CDL', 'S2id_Cesan', 'S2id_DefesaSocial',
                            'S2id_EsporteTurismo', 'S2id_ServicosUrbanos', 'S2id_Transportes'
                        ].includes(userProfile?.role)) && (
                            <button
                                onClick={() => openRedapPortal(navigate, '/redap')}
                                className="w-full p-5 flex items-center justify-between hover:bg-blue-50 dark:hover:bg-blue-900/20 transition-colors text-left border-b border-slate-50 dark:border-slate-700/50"
                            >
                                <div className="flex items-center">
                                    <div className="p-3 bg-blue-50 dark:bg-blue-900/30 text-blue-600 rounded-2xl mr-4">
                                        <Globe size={22} />
                                    </div>
                                    <div className="flex-1">
                                        <span className="block font-bold text-slate-800 dark:text-slate-100 text-sm">Módulo REDAP</span>
                                        <span className="text-[10px] font-black text-blue-500 uppercase tracking-widest leading-tight">Relatório de Danos e Prejuízos</span>
                                    </div>
                                </div>
                                <div className="bg-blue-50 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400 text-[9px] font-black px-2 py-1 rounded-lg uppercase">Nacional</div>
                            </button>
                        )}

                        {(isModuleEnabled('mci') && ['Admin', 'Coordenador', 'Coordenador de Proteção e Defesa Civil', 'Agente de Defesa Civil', 'admin',
                            'Redap_Geral', 'Redap_Setorial', 'Redap_Saude', 'Redap_Educacao', 'Redap_Obras', 'Redap_Agricultura',
                            'Redap_Social', 'Redap_Interior', 'Redap_Administracao', 'Redap_CDL', 'Redap_Cesan', 'Redap_DefesaSocial',
                            'Redap_EsporteTurismo', 'Redap_ServicosUrbanos', 'Redap_Transportes',
                            'S2id_Geral', 'S2id_Setorial', 'S2id_Saude', 'S2id_Educacao', 'S2id_Obras', 'S2id_Agricultura',
                            'S2id_Social', 'S2id_Interior', 'S2id_Administracao', 'S2id_CDL', 'S2id_Cesan', 'S2id_DefesaSocial',
                            'S2id_EsporteTurismo', 'S2id_ServicosUrbanos', 'S2id_Transportes'
                        ].includes(userProfile?.role)) && (
                            <button
                                onClick={() => navigate('/mci')}
                                className={`w-full p-5 flex items-center justify-between hover:bg-emerald-50 dark:hover:bg-emerald-900/20 transition-colors text-left ${['Agente de Defesa Civil', 'Técnico em Edificações', 'admin'].includes(userProfile?.role) ? 'border-b border-slate-50 dark:border-slate-700/50' : ''}`}
                            >
                                <div className="flex items-center">
                                    <div className="p-3 bg-emerald-50 dark:bg-emerald-900/30 text-emerald-600 rounded-2xl mr-4">
                                        <ClipboardList size={22} />
                                    </div>
                                    <div className="flex-1">
                                        <span className="block font-bold text-slate-800 dark:text-slate-100 text-sm">Capacidade Instalada</span>
                                        <span className="text-[10px] font-black text-emerald-500 uppercase tracking-widest leading-tight">Logística e Recursos</span>
                                    </div>
                                </div>
                                <div className="bg-emerald-50 dark:bg-emerald-900/30 text-emerald-600 dark:text-emerald-400 text-[9px] font-black px-2 py-1 rounded-lg uppercase">Logística</div>
                            </button>
                        )}

                        {isModuleEnabled('legado') && ['Agente de Defesa Civil', 'Técnico em Edificações', 'admin'].includes(userProfile?.role) && (
                            <button
                                onClick={() => navigate('/monitoramento/legado')}
                                className="w-full p-5 flex items-center justify-between hover:bg-amber-50 dark:hover:bg-amber-900/20 transition-colors text-left"
                            >
                                <div className="flex items-center">
                                    <div className="p-3 bg-amber-50 dark:bg-amber-950/30 text-amber-600 rounded-2xl mr-4">
                                        <History size={22} />
                                    </div>
                                    <div className="flex-1">
                                        <span className="block font-bold text-slate-800 dark:text-slate-100 text-sm">Legado COMPDEC</span>
                                        <span className="text-[10px] font-black text-amber-500 uppercase tracking-widest leading-tight">Histórico de Vistorias</span>
                                    </div>
                                </div>
                            </button>
                        )}
                    </div>
                </div>

                {/* ADMINISTRAÇÃO */}
                {['Admin', 'Administrador', 'administrador', 'Coordenador', 'Coordenador de Proteção e Defesa Civil', 'admin'].includes(userProfile?.role) && (
                    <div>
                        <h3 className="text-[10px] font-black text-slate-400 uppercase tracking-[0.15em] mb-3 ml-2 flex items-center gap-2">
                            <Users size={12} /> Gestão & Administração
                        </h3>
                        <div className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shadow-[0_8px_30px_rgb(0,0,0,0.02)] rounded-3xl overflow-hidden flex flex-col">
                            <button
                                onClick={() => navigate('/usuarios')}
                                className="w-full p-5 flex items-center justify-between hover:bg-fuchsia-50 dark:hover:bg-fuchsia-900/20 transition-colors text-left border-b border-slate-50 dark:border-slate-700/50"
                            >
                                <div className="flex items-center">
                                    <div className="p-3 bg-fuchsia-50 dark:bg-fuchsia-950/30 text-fuchsia-600 rounded-2xl mr-4">
                                        <Users size={22} />
                                    </div>
                                    <div className="flex-1">
                                        <span className="block font-bold text-slate-800 dark:text-slate-100 text-sm">Gerenciar Usuários</span>
                                        <span className="text-[10px] font-black text-fuchsia-500 uppercase tracking-widest leading-tight">Painel de Administração</span>
                                    </div>
                                </div>
                            </button>

                            {isStrictSuperAdmin(userProfile) && (
                                <button
                                    onClick={() => openAdminPortal('/admin/clientes')}
                                    className="w-full p-5 flex items-center justify-between hover:bg-blue-50 dark:hover:bg-blue-900/20 transition-colors text-left border-b border-slate-50 dark:border-slate-700/50"
                                >
                                    <div className="flex items-center">
                                        <div className="p-3 bg-blue-50 dark:bg-blue-950/40 text-blue-600 rounded-2xl mr-4">
                                            <Building2 size={22} />
                                        </div>
                                        <div className="flex-1">
                                            <span className="block font-bold text-slate-800 dark:text-slate-100 text-sm">Administração Multi-Tenant</span>
                                            <span className="text-[10px] font-black text-blue-600 uppercase tracking-widest leading-tight">SuperAdmin • Abre em Nova Página (Subdomínio)</span>
                                        </div>
                                    </div>
                                </button>
                            )}

                            {isModuleEnabled('orthofotos') && (
                                <button
                                    onClick={() => navigate('/configuracoes')}
                                    className="w-full p-5 flex items-center justify-between hover:bg-emerald-50 dark:hover:bg-emerald-900/20 transition-colors text-left border-b border-slate-50 dark:border-slate-700/50"
                                >
                                    <div className="flex items-center">
                                        <div className="p-3 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-600 rounded-2xl mr-4">
                                            <Globe size={22} />
                                        </div>
                                        <div className="flex-1">
                                            <span className="block font-bold text-slate-800 dark:text-slate-100 text-sm">Gerenciar Orthofotos</span>
                                            <span className="text-[10px] font-black text-emerald-500 uppercase tracking-widest leading-tight">Camadas GIS</span>
                                        </div>
                                    </div>
                                </button>
                            )}

                            {isModuleEnabled('localidades') && (
                                <button
                                    onClick={() => navigate('/localidades')}
                                    className="w-full p-5 flex items-center justify-between hover:bg-teal-50 dark:hover:bg-teal-900/20 transition-colors text-left border-b border-slate-50 dark:border-slate-700/50"
                                >
                                    <div className="flex items-center">
                                        <div className="p-3 bg-teal-50 dark:bg-teal-950/30 text-teal-600 rounded-2xl mr-4">
                                            <MapPin size={22} />
                                        </div>
                                        <div className="flex-1">
                                            <span className="block font-bold text-slate-800 dark:text-slate-100 text-sm">Bairros e Ruas</span>
                                            <span className="text-[10px] font-black text-teal-500 uppercase tracking-widest leading-tight">Base de Localidades e Logradouros</span>
                                        </div>
                                    </div>
                                </button>
                            )}

                            {isModuleEnabled('georescue') && (
                                <button
                                    onClick={() => navigate('/georescue/dados')}
                                    className="w-full p-5 flex items-center justify-between hover:bg-indigo-50 dark:hover:bg-indigo-900/20 transition-colors text-left border-b border-slate-50 dark:border-slate-700/50"
                                >
                                    <div className="flex items-center">
                                        <div className="p-3 bg-indigo-50 dark:bg-indigo-950/30 text-indigo-600 rounded-2xl mr-4">
                                            <Zap size={22} />
                                        </div>
                                        <div className="flex-1">
                                            <span className="block font-bold text-slate-800 dark:text-slate-100 text-sm">GeoRescue - Base de Dados</span>
                                            <span className="text-[10px] font-black text-indigo-500 uppercase tracking-widest leading-tight">Atualização de UCs & Rede Elétrica</span>
                                        </div>
                                    </div>
                                </button>
                            )}

                            {isModuleEnabled('mrcr') && (
                                <button
                                    onClick={() => navigate('/mrcr')}
                                    className="w-full p-5 flex items-center justify-between hover:bg-blue-50 dark:hover:bg-blue-900/20 transition-colors text-left"
                                >
                                    <div className="flex items-center">
                                        <div className="p-3 bg-blue-50 dark:bg-blue-950/30 text-blue-600 rounded-2xl mr-4">
                                            <Calculator size={22} />
                                        </div>
                                        <div className="flex-1">
                                            <span className="block font-bold text-slate-800 dark:text-slate-100 text-sm">Módulo MRCR</span>
                                            <span className="text-[10px] font-black text-blue-500 uppercase tracking-widest leading-tight">Referências de Custo</span>
                                        </div>
                                    </div>
                                </button>
                            )}

                            {isModuleEnabled('refprecos') && (
                                <button
                                    onClick={() => navigate('/refprecos')}
                                    className="w-full p-5 flex items-center justify-between hover:bg-blue-50 dark:hover:bg-blue-900/20 transition-colors text-left"
                                >
                                    <div className="flex items-center">
                                        <div className="p-3 bg-blue-50 dark:bg-blue-950/30 text-[#122e65] dark:text-blue-400 rounded-2xl mr-4">
                                            <Calculator size={22} />
                                        </div>
                                        <div className="flex-1">
                                            <span className="block font-bold text-slate-800 dark:text-slate-100 text-sm">Referenciais de Preços e Composições</span>
                                            <span className="text-[10px] font-black text-[#122e65] dark:text-blue-400 uppercase tracking-widest leading-tight">Orçamentação, Valoração & Memória de Cálculo</span>
                                        </div>
                                    </div>
                                </button>
                            )}
                        </div>
                    </div>
                )}

                {/* LOGOUT */}
                <div className="mt-8">
                    <button
                        onClick={handleLogoutClick}
                        className="w-full bg-white dark:bg-slate-800 p-5 border border-slate-200 dark:border-slate-700 shadow-[0_8px_30px_rgb(0,0,0,0.02)] rounded-3xl flex items-center text-red-600 hover:bg-red-50 dark:hover:bg-red-950/20 transition-colors text-left"
                    >
                        <div className="p-3 bg-red-50 dark:bg-red-950/30 rounded-2xl mr-4">
                            <LogOut size={22} />
                        </div>
                        <div>
                            <span className="block font-bold text-sm text-red-600 dark:text-red-500">Deslogar do Sistema</span>
                            <span className="text-[10px] font-bold text-red-300 uppercase tracking-tight leading-tight">Encerrar sessão atual</span>
                        </div>
                    </button>
                </div>
            </div>

            {/* Profile Modal */}
            {showProfileModal && (
                <div className="fixed inset-0 z-[100] bg-slate-900/40 backdrop-blur-sm flex items-end sm:items-center justify-center p-4">
                    <div className="bg-white dark:bg-slate-800 w-full max-w-sm border border-slate-200 p-6 shadow-2xl animate-in slide-in-from-bottom-10 duration-200">
                        <div className="flex justify-between items-center mb-6">
                            <h3 className="text-xl font-black text-slate-800 dark:text-slate-100 tracking-tight">Editar Perfil</h3>
                            <button onClick={() => setShowProfileModal(false)} className="text-slate-300 hover:text-slate-600">
                                <X size={24} />
                            </button>
                        </div>

                        <div className="space-y-4 mb-8">
                            <div>
                                <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-2 px-1">Nome Completo</label>
                                <input
                                    type="text"
                                    value={editName}
                                    onChange={e => setEditName(e.target.value)}
                                    className="w-full bg-slate-50 dark:bg-slate-900 p-4 rounded-2xl border-none outline-none focus:ring-2 focus:ring-blue-500/20 font-bold text-slate-800 dark:text-slate-100"
                                />
                            </div>
                            <div>
                                <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-2 px-1">Matrícula</label>
                                <input
                                    type="text"
                                    value={editMatricula}
                                    onChange={e => setEditMatricula(e.target.value)}
                                    className="w-full bg-slate-50 dark:bg-slate-900 p-4 rounded-2xl border-none outline-none focus:ring-2 focus:ring-blue-500/20 font-bold text-slate-800 dark:text-slate-100"
                                />
                            </div>

                            <div>
                                <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-2 px-1">Sua Assinatura Digital</label>
                                <div
                                    onClick={() => setShowSignaturePad(true)}
                                    className="w-full bg-slate-50 dark:bg-slate-900 h-32 rounded-2xl border-2 border-dashed border-slate-200 dark:border-slate-700 flex items-center justify-center cursor-pointer overflow-hidden group hover:border-blue-500 transition-colors"
                                >
                                    {editSignature ? (
                                        <img src={editSignature} className="h-full w-auto object-contain" />
                                    ) : (
                                        <div className="text-center">
                                            <Edit size={20} className="mx-auto text-slate-300 group-hover:text-blue-500 mb-1" />
                                            <span className="text-[10px] font-bold text-slate-400 uppercase">Tocar para cadastrar</span>
                                        </div>
                                    )}
                                </div>
                                {editSignature && (
                                    <button
                                        onClick={(e) => {
                                            e.stopPropagation()
                                            setEditSignature(null)
                                        }}
                                        className="text-[9px] font-bold text-red-500 uppercase mt-2 px-1"
                                    >
                                        Limpar Assinatura
                                    </button>
                                )}
                            </div>
                        </div>

                        <button
                            onClick={handleSaveProfile}
                            disabled={savingProfile}
                            className="w-full bg-blue-600 text-white p-5 rounded-2xl font-black text-sm uppercase tracking-widest flex items-center justify-center gap-3 shadow-lg shadow-blue-200 active:scale-95 transition-all"
                        >
                            <Save size={20} />
                            {savingProfile ? 'Salvando...' : 'Salvar Alterações'}
                        </button>
                    </div>
                </div>
            )}

            {/* Signature Pad Modal */}
            {showSignaturePad && (
                <SignaturePadComp
                    title="Cadastrar Assinatura Digital"
                    onCancel={() => setShowSignaturePad(false)}
                    onSave={(dataUrl) => {
                        setEditSignature(dataUrl)
                        setShowSignaturePad(false)
                    }}
                />
            )}

            <div className="mt-12 flex flex-col items-center w-full">
                <p className="text-[10px] font-black text-slate-300 dark:text-slate-600 uppercase tracking-[4px]">SIGERD MOBILE {isDarkMode ? '🌙' : '☀️'}</p>
                <p className="text-[10px] font-bold text-slate-200 mt-1">Defesa Civil Municipal</p>
            </div>

            <ConfirmModal 
                isOpen={showClearCacheModal}
                onClose={() => setShowClearCacheModal(false)}
                onConfirm={handleConfirmClearCache}
                title="Limpar Histórico?"
                message="Deseja limpar o cache de histórico? Isso não apaga vistorias pendentes e melhora a velocidade do app."
                confirmText="Limpar Agora"
                type="info"
            />

            <ConfirmModal 
                isOpen={showResetDBModal}
                onClose={() => setShowResetDBModal(false)}
                onConfirm={handleResetDB}
                title="Reset Total?"
                message="⚠️ AVISO CRÍTICO: Isso apagará TODOS os dados do celular e deslogará você. Use apenas se o aplicativo estiver travado."
                confirmText="Resetar Tudo"
                type="danger"
                requireTypedConfirmation={true}
                typedConfirmationWord="RESETAR"
            />

            <ConfirmModal 
                isOpen={showLogoutModal}
                onClose={() => setShowLogoutModal(false)}
                onConfirm={onLogout}
                title="Sair do Sistema?"
                message="Você terá que entrar novamente para acessar seus dados. Certifique-se de que seus registros foram sincronizados."
                confirmText="Sair Agora"
                cancelText="Voltar"
                type="danger"
            />
        </div>
    )
}

export default Menu
