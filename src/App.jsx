import React, { useState, useEffect, createContext, lazy, Suspense } from 'react'
import { BrowserRouter as Router, Routes, Route, Link, Navigate, useLocation, useNavigate } from 'react-router-dom'
import { Home, Map, FileText, AlertOctagon, Menu as MenuIcon } from 'lucide-react'
import SyncBackground from './components/SyncBackground'
import { ToastContainer } from './components/ToastNotification'
import PWAUpdater from './components/PWAUpdater'

// Core Components (Always loaded)
import Dashboard from './pages/Dashboard'
import Login from './pages/Login'
import Menu from './pages/Menu'
import ProtectedRoute from './components/ProtectedRoute'
import { supabase } from './services/supabase'
import { pullAllData, clearAllTenantLocalData } from './services/db'
import { getLatestDraftRedap } from './services/redapDb'
import Sidebar from './components/Sidebar'
import DesktopHeader from './components/DesktopHeader'
import MobileHeader from './components/MobileHeader'
import MobileNavigation from './components/MobileNavigation'
import { ativarSincronizacaoOfflineAutomatica } from './services/SincronizacaoVistorias'
import { OperacaoProvider } from './contexts/OperacaoContext'
import { TenantProvider } from './contexts/TenantContext'
import { ExercicioProvider } from './contexts/ExercicioContext'
import { isRedapSubdomain, isRedapStandalonePath, probeRedapSubdomain } from './utils/redapDomain'
import { isAdminSubdomain, isAdminStandalonePath, probeAdminSubdomain } from './utils/adminDomain'
import { isStrictSuperAdmin, DEFAULT_TENANT_ID } from './services/tenantService'


// Lazy loaded components
const GeoRescue = lazy(() => import('./pages/GeoRescue'))
const Vistorias = lazy(() => import('./pages/Vistorias'))
const Pluviometros = lazy(() => import('./pages/Pluviometros'))
const Interdicao = lazy(() => import('./pages/Interdicao'))
const Alerts = lazy(() => import('./pages/Alerts'))
const GeoDashboard = lazy(() => import('./pages/Monitoramento/GeoDashboard'))
const ChecklistSaida = lazy(() => import('./pages/Checklist/ChecklistSaida'))
const VistoriaPrint = lazy(() => import('./pages/Vistorias/VistoriaPrint'))
const RelatorioSituacionalPrint = lazy(() => import('./pages/Dashboard/RelatorioSituacionalPrint'))
const InterdicaoPrint = lazy(() => import('./pages/Interdicao/InterdicaoPrint'))
const DesinterdicaoPrint = lazy(() => import('./pages/Interdicao/DesinterdicaoPrint'))
const LegadoDashboard = lazy(() => import('./pages/Legado'))
const Agenda = lazy(() => import('./pages/Agenda'))

// Ocorrencias Module (Lazy)
// Ocorrencias Module (Lazy)
const OcorrenciasDashboard = lazy(() => import('./pages/Ocorrencias/OcorrenciasDashboard'))
const OcorrenciasForm = lazy(() => import('./pages/Ocorrencias/OcorrenciasForm'))
const OcorrenciasPrint = lazy(() => import('./pages/Ocorrencias/OcorrenciasPrint'))

// Shelter Module (Lazy)
const ShelterMenu = lazy(() => import('./pages/Abrigos/Menu'))
const ShelterList = lazy(() => import('./pages/Abrigos/ShelterList'))
const ShelterDetail = lazy(() => import('./pages/Abrigos/ShelterDetail'))
const Desalojados = lazy(() => import('./pages/Abrigos/Desalojados'))

// Animais Module (Lazy)
const PontosApoioAnimal = lazy(() => import('./pages/Animais/PontosApoio'))
const ShelterForm = lazy(() => import('./pages/Abrigos/ShelterForm'))
const OccupantForm = lazy(() => import('./pages/Abrigos/OccupantForm'))
const DonationForm = lazy(() => import('./pages/Abrigos/DonationForm'))
const DistributionForm = lazy(() => import('./pages/Abrigos/DistributionForm'))
const ShelterReports = lazy(() => import('./pages/Abrigos/Reports'))
const ShelterResidents = lazy(() => import('./pages/Abrigos/Residents'))
const StockHub = lazy(() => import('./pages/Abrigos/StockHub'))
const OperacaoPainel = lazy(() => import('./pages/Abrigos/OperacaoPainel'))
const OperacoesHistorico = lazy(() => import('./pages/Abrigos/OperacoesHistorico'))
const DonationHub = lazy(() => import('./pages/Abrigos/DonationHub'))
const DistributionManager = lazy(() => import('./pages/Abrigos/DistributionManager'))
const LogisticsHub = lazy(() => import('./pages/Abrigos/LogisticsHub'))
const ArrecadacaoSolidaria = lazy(() => import('./pages/Abrigos/ArrecadacaoSolidaria'))
const ContractList = lazy(() => import('./pages/Abrigos/ContractList'))
const ContractForm = lazy(() => import('./pages/Abrigos/ContractForm'))
const SAHModule = lazy(() => import('./pages/Abrigos/SAHModule'))
const OperacaoPrint = lazy(() => import('./pages/Abrigos/OperacaoPrint'))
const ShelterPrint = lazy(() => import('./pages/Abrigos/ShelterPrint'))
const SheltersGlobalPrint = lazy(() => import('./pages/Abrigos/SheltersGlobalPrint'))
const RotinaAbrigoPrint = lazy(() => import('./pages/Abrigos/RotinaAbrigoPrint'))

// User Management (Lazy)
const UserManagement = lazy(() => import('./pages/UserManagement'))
const ProfileManagement = lazy(() => import('./pages/ProfileManagement'))

// Configurações do Sistema (Lazy)
const ConfiguracoesPage = lazy(() => import('./pages/Configuracoes'))
const MrcrPage = lazy(() => import('./pages/Mrcr'))
const RefPrecosPage = lazy(() => import('./pages/RefPrecos'))
const GeoRescueAdminPage = lazy(() => import('./pages/GeoRescue/GeoRescueAdminPage'))
const SuperAdminPage = lazy(() => import('./pages/SuperAdmin'))

// Redap Module (Lazy)
const RedapLayout = lazy(() => import('./pages/Redap/RedapLayout'))
const RedapPortalDashboard = lazy(() => import('./pages/Redap/RedapPortalDashboard'))
const RedapEventPanel = lazy(() => import('./pages/Redap/RedapEventPanel'))
const RedapReportWizard = lazy(() => import('./pages/Redap/RedapReportWizard'))
const RedapReviewPanel = lazy(() => import('./pages/Redap/RedapReviewPanel'))
const RedapModelsPage = lazy(() => import('./pages/Redap/RedapModelsPage'))
const RedapIndicatorsPage = lazy(() => import('./pages/Redap/RedapIndicatorsPage'))
const RedapUserLinksPage = lazy(() => import('./pages/Redap/RedapUserLinksPage'))
const LocalidadesPage = lazy(() => import('./pages/Configuracoes/LocalidadesPage'))
const RedapSectorPrint = lazy(() => import('./pages/Redap/RedapSectorPrint'))
const RedapConsolidatedPrint = lazy(() => import('./pages/Redap/RedapConsolidatedPrint'))

const RedapDashboard = lazy(() => import('./pages/Redap/RedapDashboard'))
const RedapForm = lazy(() => import('./pages/Redap/RedapForm'))
const RedapEventDetails = lazy(() => import('./pages/Redap/RedapEventDetails'))
const RedapSectorForm = lazy(() => import('./pages/Redap/RedapSectorForm'))
const RedapPrint = lazy(() => import('./pages/Redap/RedapPrint'))
const RedapPrintSecao = lazy(() => import('./pages/Redap/RedapPrintSecao'))

// Voluntarios (Lazy)
const VoluntariosDashboard = lazy(() => import('./pages/Voluntarios/index'))
const BancoVoluntarios = lazy(() => import('./pages/Voluntarios/BancoVoluntarios'))
const VoluntarioList = lazy(() => import('./pages/Voluntarios/VoluntarioList'))
const VoluntarioForm = lazy(() => import('./pages/Voluntarios/VoluntarioForm'))
const AcionamentosList = lazy(() => import('./pages/Voluntarios/AcionamentosList'))
const MissoesList = lazy(() => import('./pages/Voluntarios/MissoesList'))
const HabilidadesList = lazy(() => import('./pages/Voluntarios/HabilidadesList'))
const TermoVoluntariado = lazy(() => import('./pages/Voluntarios/TermoVoluntariado'))

// Alertas CEMADEN (Lazy)
const AlertasCemadenList = lazy(() => import('./pages/AlertasCemaden/index'))
const AlertaCemadenDetail = lazy(() => import('./pages/AlertasCemaden/AlertaDetail'))

// Contingency Plan (Lazy)
const PlanoContingencia = lazy(() => import('./pages/PlanoContingencia'))
const PlaconPublico = lazy(() => import('./pages/PlanoContingencia/PlaconPublico'))
const VerificarDocumento = lazy(() => import('./pages/VerificarDocumento'))

// Mapeamento de Capacidade Instalada (MCI)
const MciDashboard = lazy(() => import('./pages/Mci'))
const MciPrint = lazy(() => import('./pages/Mci/MciPrint'))

// NOPRER
const NoprerModule = lazy(() => import('./pages/Noprer'))

// NORTIS
const NortisModule = lazy(() => import('./pages/Nortis'))
const MapaEvidencias = lazy(() => import('./pages/MapaEvidencias'))

// Histórico e Indicadores Anuais
const HistoricoAnual = lazy(() => import('./pages/HistoricoAnual'))
const RelatorioAnualPrint = lazy(() => import('./pages/HistoricoAnual/RelatorioAnualPrint'))

// Global Search Page
const SearchResultsPage = lazy(() => import('./pages/Search/SearchResultsPage'))

// Create context for user profile
export const UserContext = createContext(null)

import ErrorBoundary from './components/ErrorBoundary'

const AppContent = ({
    isAuthenticated, userProfile, setUserProfile, activeTab, setActiveTab, handleLogout,
    handleLogin, AGENT_ROLES, HUMANITARIAN_ROLES, HUMANITARIAN_FULL_ROLES, REDAP_ROLES, isDarkMode, setIsDarkMode
}) => {
    const navigate = useNavigate();
    const location = useLocation();
    const isPrintPage = location.pathname.includes('/imprimir') || location.pathname.includes('/consolidado') || location.pathname.includes('/relatorio-') || location.pathname.includes('/termo/') || location.search.includes('fullscreen=true');
    const isTvMode = location.search.includes('tvMode=true');
    const isRedapHost = isRedapSubdomain();
    const isRedapPortal = isRedapStandalonePath(location.pathname);
    const isAdminHost = isAdminSubdomain();
    const isAdminPortal = isAdminStandalonePath(location.pathname);
    const isUserSuperAdmin = isStrictSuperAdmin(userProfile);
    const hideMainChrome = isPrintPage || isTvMode || isRedapPortal || isAdminPortal;

    useEffect(() => {
        if (!isPrintPage) {
            document.title = isAdminPortal
                ? 'SIGERD • Administração Multi-Tenant'
                : isRedapPortal
                    ? 'SIGERD • REDAP'
                    : 'SIGERD WEB';
        }
    }, [location.pathname, isPrintPage, isRedapPortal, isAdminPortal]);

    useEffect(() => {
        const checkRedirect = async () => {
            if (isAuthenticated && userProfile?.email) {
                // Determine if user has ONLY Redap role
                const isStrictlyRedap = userProfile.role?.startsWith('Redap_') && userProfile.role !== 'Redap_Geral';
                const isAdminOrAgent = ['Admin', 'Administrador', 'administrador', 'Agente de Defesa Civil', 'Coordenador', 'Coordenador de Proteção e Defesa Civil', 'Redap_Geral'].includes(userProfile.role);

                // For test/mock users like admin@s2id.com we want to let them through to dashboard if they are Admin.
                // Redirect strictly REDAP users to the REDAP module
                if (isStrictlyRedap && !isAdminOrAgent && location.pathname === '/') {
                    try {
                        const draft = await getLatestDraftRedap();
                        if (draft && draft.data.tipificacao.cobrade) {
                            navigate(`/redap/editar/${draft.id}`, { replace: true });
                        } else {
                            navigate('/redap', { replace: true });
                        }
                    } catch (error) {
                        console.error('Redirection error:', error);
                        navigate('/redap', { replace: true });
                    }
                }
            }
        };
        checkRedirect();
    }, [isAuthenticated, userProfile, location.pathname, navigate]);

    if (!isAuthenticated || !userProfile) {
        if (location.pathname.startsWith('/verificar')) {
            return (
                <ErrorBoundary>
                    <Suspense fallback={<div className="p-20 text-center">Carregando...</div>}>
                        <VerificarDocumento />
                    </Suspense>
                </ErrorBoundary>
            )
        }
        if (location.pathname === '/plano-contingencia/publico') {
            return (
                <ErrorBoundary>
                    <Suspense fallback={<div className="p-20 text-center">Carregando...</div>}>
                        <PlaconPublico />
                    </Suspense>
                </ErrorBoundary>
            )
        }
        return (
            <ErrorBoundary>
                <PWAUpdater />
                <Login onLogin={handleLogin} />
            </ErrorBoundary>
        )
    }

    if (location.pathname.startsWith('/verificar')) {
        return (
            <ErrorBoundary>
                <Suspense fallback={<div className="p-20 text-center">Carregando...</div>}>
                    <VerificarDocumento />
                </Suspense>
            </ErrorBoundary>
        )
    }

    if (location.pathname === '/plano-contingencia/publico') {
        return (
            <ErrorBoundary>
                <Suspense fallback={<div className="p-20 text-center">Carregando...</div>}>
                    <PlaconPublico />
                </Suspense>
            </ErrorBoundary>
        )
    }

    return (
        <OperacaoProvider municipioId={userProfile?.tenant_id || userProfile?.municipio_id || DEFAULT_TENANT_ID}>
            <div className={`app-container ${isDarkMode ? 'dark' : ''} ${isPrintPage ? '!h-auto !overflow-visible' : ''}`}>
            <SyncBackground />
            <PWAUpdater />

            {/* Desktop Header - Hide on print, mobile, TV mode and standalone REDAP */}
            {!hideMainChrome && <DesktopHeader userProfile={userProfile} />}

            <div className={`flex flex-1 ${isPrintPage ? '!overflow-visible h-auto' : 'overflow-hidden'}`}>
                {/* Sidebar - Desktop Only */}
                {!hideMainChrome && (
                    <Sidebar
                        userProfile={userProfile}
                        setUserProfile={setUserProfile}
                        onLogout={handleLogout}
                        isDarkMode={isDarkMode}
                        setIsDarkMode={setIsDarkMode}
                        AGENT_ROLES={AGENT_ROLES}
                        HUMANITARIAN_ROLES={HUMANITARIAN_ROLES}
                        REDAP_ROLES={REDAP_ROLES}
                    />
                )}



                <div className={`flex flex-col flex-1 relative ${isPrintPage ? '!overflow-visible h-auto' : 'overflow-hidden'}`}>
                    {/* Mobile Header - Hide on print, desktop, TV mode and standalone REDAP */}
                    {!hideMainChrome && (
                        <MobileHeader userProfile={userProfile} />
                    )}

                    {/* Main Content Area */}
                    <main className={isPrintPage ? "" : (isRedapPortal || isAdminPortal) ? "flex-1 overflow-y-auto" : "main-content"}>
                        <Suspense fallback={
                            <div className="flex flex-col items-center justify-center p-20 gap-3">
                                <div className="w-8 h-8 border-3 border-blue-600 border-t-transparent rounded-full animate-spin"></div>
                                <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">Abrindo módulo...</p>
                            </div>
                        }>
                            <Routes>
                                <Route path="/" element={
                                    isAdminHost ? (
                                        isUserSuperAdmin ? (
                                            <SuperAdminPage />
                                        ) : (
                                            <div className="min-h-screen flex items-center justify-center p-8 text-center">
                                                <div className="max-w-md space-y-2">
                                                    <h2 className="text-lg font-black text-rose-600 uppercase">Acesso Restrito</h2>
                                                    <p className="text-xs text-slate-500">Este portal administrativo multi-tenant é exclusivo para usuários com perfil <strong>SuperAdmin</strong>.</p>
                                                </div>
                                            </div>
                                        )
                                    ) : isRedapHost ? (
                                        <ProtectedRoute user={userProfile} allowedRoles={REDAP_ROLES}>
                                            <RedapLayout onLogout={handleLogout}>
                                                <RedapPortalDashboard />
                                            </RedapLayout>
                                        </ProtectedRoute>
                                    ) : (
                                        <ProtectedRoute user={userProfile} allowedRoles={[...AGENT_ROLES, 'Redap_Geral']}>
                                            <Dashboard />
                                        </ProtectedRoute>
                                    )
                                } />
                                <Route path="/georescue" element={
                                    <ProtectedRoute user={userProfile} allowedRoles={[...AGENT_ROLES, 'Redap_Geral'].filter(r => r !== 'Operador')}>
                                        <GeoRescue />
                                    </ProtectedRoute>
                                } />
                                <Route path="/vistorias/*" element={
                                    <ProtectedRoute user={userProfile} allowedRoles={AGENT_ROLES}>
                                        <Vistorias />
                                    </ProtectedRoute>
                                } />
                                <Route path="/vistorias/imprimir/:id" element={
                                    <ProtectedRoute user={userProfile} allowedRoles={AGENT_ROLES}>
                                        <VistoriaPrint />
                                    </ProtectedRoute>
                                } />
                                <Route path="/agenda" element={
                                    <ProtectedRoute user={userProfile} allowedRoles={AGENT_ROLES}>
                                        <Agenda />
                                    </ProtectedRoute>
                                } />
                                <Route path="/pluviometros" element={
                                    <ProtectedRoute user={userProfile} allowedRoles={AGENT_ROLES}>
                                        <Pluviometros onBack={() => setActiveTab('dashboard')} />
                                    </ProtectedRoute>
                                } />
                                <Route path="/interdicao" element={
                                    <ProtectedRoute user={userProfile} allowedRoles={AGENT_ROLES}>
                                        <Interdicao />
                                    </ProtectedRoute>
                                } />
                                <Route path="/interdicoes" element={
                                    <ProtectedRoute user={userProfile} allowedRoles={AGENT_ROLES}>
                                        <Interdicao />
                                    </ProtectedRoute>
                                } />
                                <Route path="/interdicao/imprimir/:id" element={
                                    <ProtectedRoute user={userProfile} allowedRoles={AGENT_ROLES}>
                                        <InterdicaoPrint />
                                    </ProtectedRoute>
                                } />
                                <Route path="/interdicoes/imprimir/:id" element={
                                    <ProtectedRoute user={userProfile} allowedRoles={AGENT_ROLES}>
                                        <InterdicaoPrint />
                                    </ProtectedRoute>
                                } />
                                <Route path="/desinterdicao/imprimir/:id" element={
                                    <ProtectedRoute user={userProfile} allowedRoles={AGENT_ROLES}>
                                        <DesinterdicaoPrint />
                                    </ProtectedRoute>
                                } />
                                <Route path="/alerts" element={
                                    <ProtectedRoute user={userProfile} allowedRoles={AGENT_ROLES.filter(r => r !== 'Operador')}>
                                        <Alerts />
                                    </ProtectedRoute>
                                } />
                                <Route path="/monitoramento/mapa-calor" element={
                                    <ProtectedRoute user={userProfile} allowedRoles={AGENT_ROLES}>
                                        <GeoDashboard />
                                    </ProtectedRoute>
                                } />
                                <Route path="/monitoramento" element={
                                    <ProtectedRoute user={userProfile} allowedRoles={AGENT_ROLES}>
                                        <Pluviometros />
                                    </ProtectedRoute>
                                } />
                                <Route path="/historico-anual" element={
                                    <ProtectedRoute user={userProfile} allowedRoles={['Admin', 'Administrador', 'administrador', 'Coordenador', 'Coordenador de Proteção e Defesa Civil', 'Agente de Defesa Civil', 'Secretário']}>
                                        <HistoricoAnual />
                                    </ProtectedRoute>
                                } />
                                <Route path="/historico-anual/imprimir" element={
                                    <ProtectedRoute user={userProfile} allowedRoles={['Admin', 'Administrador', 'administrador', 'Coordenador', 'Coordenador de Proteção e Defesa Civil', 'Agente de Defesa Civil', 'Secretário']}>
                                        <RelatorioAnualPrint />
                                    </ProtectedRoute>
                                } />
                                <Route path="/busca" element={
                                    <ProtectedRoute user={userProfile}>
                                        <SearchResultsPage />
                                    </ProtectedRoute>
                                } />
                                <Route path="/usuarios" element={
                                    <ProtectedRoute user={userProfile} allowedRoles={['Admin', 'Administrador', 'administrador', 'Coordenador', 'Coordenador de Proteção e Defesa Civil']}>
                                        <UserManagement />
                                    </ProtectedRoute>
                                } />
                                <Route path="/perfis" element={
                                    isUserSuperAdmin ? (
                                        <ProfileManagement />
                                    ) : (
                                        <Navigate to="/" replace />
                                    )
                                } />
                                <Route path="/configuracoes" element={
                                    <ProtectedRoute user={userProfile} allowedRoles={['Admin', 'Administrador', 'administrador', 'admin', 'Coordenador', 'Coordenador de Proteção e Defesa Civil', 'Agente de Defesa Civil', 'Redap_Geral']}>
                                        <ConfiguracoesPage />
                                    </ProtectedRoute>
                                } />
                                <Route path="/localidades" element={
                                    <ProtectedRoute user={userProfile} allowedRoles={['Admin', 'Administrador', 'administrador', 'admin', 'Coordenador', 'Coordenador de Proteção e Defesa Civil', 'Agente de Defesa Civil', 'Redap_Geral']}>
                                        <LocalidadesPage />
                                    </ProtectedRoute>
                                } />
                                <Route path="/admin/clientes" element={
                                    isUserSuperAdmin ? (
                                        <SuperAdminPage />
                                    ) : (
                                        <div className="min-h-screen flex items-center justify-center p-8 text-center">
                                            <div className="max-w-md space-y-2">
                                                <h2 className="text-lg font-black text-rose-600 uppercase">Acesso Restrito</h2>
                                                <p className="text-xs text-slate-500">O painel Multi-Tenant é exclusivo para usuários com perfil <strong>SuperAdmin</strong>.</p>
                                            </div>
                                        </div>
                                    )
                                } />
                                <Route path="/georescue/dados" element={
                                    <ProtectedRoute user={userProfile} allowedRoles={['Admin', 'Administrador', 'administrador', 'admin', 'Coordenador', 'Coordenador de Proteção e Defesa Civil', 'Agente de Defesa Civil', 'Redap_Geral']}>
                                        <GeoRescueAdminPage />
                                    </ProtectedRoute>
                                } />
                                <Route path="/georescue/gestao-dados" element={
                                    <ProtectedRoute user={userProfile} allowedRoles={['Admin', 'Administrador', 'administrador', 'admin', 'Coordenador', 'Coordenador de Proteção e Defesa Civil', 'Agente de Defesa Civil', 'Redap_Geral']}>
                                        <GeoRescueAdminPage />
                                    </ProtectedRoute>
                                } />
                                <Route path="/mrcr" element={
                                    <ProtectedRoute user={userProfile} allowedRoles={['Admin', 'Administrador', 'administrador', 'admin', 'Coordenador', 'Coordenador de Proteção e Defesa Civil', 'Agente de Defesa Civil', 'Redap_Geral']}>
                                        <MrcrPage />
                                    </ProtectedRoute>
                                } />
                                <Route path="/checklist-saida" element={
                                    <ProtectedRoute user={userProfile} allowedRoles={AGENT_ROLES}>
                                        <ChecklistSaida />
                                    </ProtectedRoute>
                                } />

                                {/* Ocorrencias Routes */}
                                <Route path="/ocorrencias" element={
                                    <ProtectedRoute user={userProfile} allowedRoles={AGENT_ROLES}>
                                        <OcorrenciasDashboard />
                                    </ProtectedRoute>
                                } />
                                <Route path="/ocorrencias/imprimir/:id" element={
                                    <ProtectedRoute user={userProfile} allowedRoles={AGENT_ROLES}>
                                        <OcorrenciasPrint />
                                    </ProtectedRoute>
                                } />
                                <Route path="/relatorio-situacional/imprimir" element={
                                    <ProtectedRoute user={userProfile} allowedRoles={AGENT_ROLES}>
                                        <RelatorioSituacionalPrint />
                                    </ProtectedRoute>
                                } />
                                <Route path="/ocorrencias/novo" element={
                                    <ProtectedRoute user={userProfile} allowedRoles={AGENT_ROLES}>
                                        <OcorrenciasForm />
                                    </ProtectedRoute>
                                } />
                                <Route path="/ocorrencias/editar/:id" element={
                                    <ProtectedRoute user={userProfile} allowedRoles={AGENT_ROLES}>
                                        <OcorrenciasForm />
                                    </ProtectedRoute>
                                } />
                                <Route path="/menu" element={<Menu userProfile={userProfile} onLogout={handleLogout} setUserProfile={setUserProfile} isDarkMode={isDarkMode} setIsDarkMode={setIsDarkMode} />} />
                                <Route path="/assisthumanitaria" element={
                                    <ProtectedRoute user={userProfile} allowedRoles={HUMANITARIAN_ROLES}>
                                        <ShelterMenu />
                                    </ProtectedRoute>
                                } />
                                <Route path="/assisthumanitaria/lista" element={
                                    <ProtectedRoute user={userProfile} allowedRoles={HUMANITARIAN_FULL_ROLES}>
                                        <ShelterList />
                                    </ProtectedRoute>
                                } />
                                <Route path="/assisthumanitaria/desalojados" element={
                                    <ProtectedRoute user={userProfile} allowedRoles={HUMANITARIAN_ROLES}>
                                        <Desalojados />
                                    </ProtectedRoute>
                                } />
                                <Route path="/assisthumanitaria/estoque" element={
                                    <ProtectedRoute user={userProfile} allowedRoles={HUMANITARIAN_ROLES}>
                                        <StockHub />
                                    </ProtectedRoute>
                                } />
                                <Route path="/assisthumanitaria/doacoes-central" element={
                                    <ProtectedRoute user={userProfile} allowedRoles={HUMANITARIAN_ROLES}>
                                        <DonationHub />
                                    </ProtectedRoute>
                                } />
                                <Route path="/assisthumanitaria/logistica" element={
                                    <ProtectedRoute user={userProfile} allowedRoles={HUMANITARIAN_ROLES}>
                                        <DistributionManager />
                                    </ProtectedRoute>
                                } />
                                <Route path="/assisthumanitaria/logistica/novo" element={
                                    <ProtectedRoute user={userProfile} allowedRoles={HUMANITARIAN_ROLES}>
                                        <LogisticsHub />
                                    </ProtectedRoute>
                                } />
                                <Route path="/assisthumanitaria/arrecadacao-solidaria" element={
                                    <ProtectedRoute user={userProfile} allowedRoles={HUMANITARIAN_ROLES}>
                                        <ArrecadacaoSolidaria />
                                    </ProtectedRoute>
                                } />
                                <Route path="/assisthumanitaria/novo" element={
                                    <ProtectedRoute user={userProfile} allowedRoles={HUMANITARIAN_FULL_ROLES}>
                                        <ShelterForm />
                                    </ProtectedRoute>
                                } />
                                <Route path="/assisthumanitaria/:id" element={
                                    <ProtectedRoute user={userProfile} allowedRoles={HUMANITARIAN_FULL_ROLES}>
                                        <ShelterDetail />
                                    </ProtectedRoute>
                                } />
                                <Route path="/pontos-apoio" element={
                                    <ProtectedRoute user={userProfile} allowedRoles={HUMANITARIAN_FULL_ROLES}>
                                        <PontosApoioAnimal />
                                    </ProtectedRoute>
                                } />
                                <Route path="/assisthumanitaria/:id/imprimir" element={
                                    <ProtectedRoute user={userProfile} allowedRoles={HUMANITARIAN_FULL_ROLES}>
                                        <ShelterPrint />
                                    </ProtectedRoute>
                                } />
                                <Route path="/assisthumanitaria/:id/rotina/imprimir" element={
                                    <ProtectedRoute user={userProfile} allowedRoles={HUMANITARIAN_FULL_ROLES}>
                                        <RotinaAbrigoPrint />
                                    </ProtectedRoute>
                                } />
                                <Route path="/assisthumanitaria/relatorio-geral" element={
                                    <ProtectedRoute user={userProfile} allowedRoles={HUMANITARIAN_FULL_ROLES}>
                                        <SheltersGlobalPrint />
                                    </ProtectedRoute>
                                } />
                                <Route path="/assisthumanitaria/editar/:id" element={
                                    <ProtectedRoute user={userProfile} allowedRoles={HUMANITARIAN_FULL_ROLES}>
                                        <ShelterForm />
                                    </ProtectedRoute>
                                } />
                                <Route path="/assisthumanitaria/:shelterId/abrigados/novo" element={
                                    <ProtectedRoute user={userProfile} allowedRoles={HUMANITARIAN_FULL_ROLES}>
                                        <OccupantForm />
                                    </ProtectedRoute>
                                } />
                                <Route path="/assisthumanitaria/:shelterId/doacoes/novo" element={
                                    <ProtectedRoute user={userProfile} allowedRoles={HUMANITARIAN_ROLES}>
                                        <DonationForm />
                                    </ProtectedRoute>
                                } />
                                <Route path="/assisthumanitaria/:shelterId/distribuicoes/novo" element={
                                    <ProtectedRoute user={userProfile} allowedRoles={HUMANITARIAN_ROLES}>
                                        <DistributionForm />
                                    </ProtectedRoute>
                                } />
                                <Route path="/assisthumanitaria/relatorios" element={
                                    <ProtectedRoute user={userProfile} allowedRoles={HUMANITARIAN_FULL_ROLES}>
                                        <ShelterReports />
                                    </ProtectedRoute>
                                } />
                                <Route path="/assisthumanitaria/residentes" element={
                                    <ProtectedRoute user={userProfile} allowedRoles={HUMANITARIAN_FULL_ROLES}>
                                        <ShelterResidents />
                                    </ProtectedRoute>
                                } />
                                <Route path="/assisthumanitaria/contratos" element={
                                    <ProtectedRoute user={userProfile} allowedRoles={HUMANITARIAN_FULL_ROLES}>
                                        <ContractList />
                                    </ProtectedRoute>
                                } />
                                <Route path="/assisthumanitaria/contratos/novo" element={
                                    <ProtectedRoute user={userProfile} allowedRoles={HUMANITARIAN_FULL_ROLES}>
                                        <ContractForm />
                                    </ProtectedRoute>
                                } />
                                <Route path="/assisthumanitaria/contratos/editar/:id" element={
                                    <ProtectedRoute user={userProfile} allowedRoles={HUMANITARIAN_FULL_ROLES}>
                                        <ContractForm />
                                    </ProtectedRoute>
                                } />
                                <Route path="/assisthumanitaria/sah" element={
                                    <ProtectedRoute user={userProfile} allowedRoles={AGENT_ROLES}>
                                        <SAHModule />
                                    </ProtectedRoute>
                                } />
                                <Route path="/assisthumanitaria/operacoes/:id" element={
                                    <ProtectedRoute allowedRoles={HUMANITARIAN_FULL_ROLES} user={userProfile}>
                                        <OperacaoPainel />
                                    </ProtectedRoute>
                                } />
                                <Route path="/assisthumanitaria/operacoes/imprimir/:id" element={
                                    <ProtectedRoute allowedRoles={HUMANITARIAN_FULL_ROLES} user={userProfile}>
                                        <OperacaoPrint />
                                    </ProtectedRoute>
                                } />
                                <Route path="/assisthumanitaria/historico" element={
                                    <ProtectedRoute allowedRoles={HUMANITARIAN_FULL_ROLES} user={userProfile}>
                                        <OperacoesHistorico />
                                    </ProtectedRoute>
                                } />

                                <Route path="/monitoramento/legado" element={<Navigate to="/legado/vistorias" replace />} />
                                <Route path="/legado" element={<Navigate to="/legado/vistorias" replace />} />
                                <Route path="/legado/vistorias" element={
                                    <ProtectedRoute user={userProfile}>
                                        <LegadoDashboard />
                                    </ProtectedRoute>
                                } />
                                <Route path="/legado/oficios" element={
                                    <ProtectedRoute user={userProfile}>
                                        <LegadoDashboard />
                                    </ProtectedRoute>
                                } />

                                {/* REDAP Routes (Portal Dedicado Standalone - Anexo A Manual) */}
                                <Route path="/redap" element={
                                    <ProtectedRoute user={userProfile} allowedRoles={REDAP_ROLES}>
                                        <RedapLayout onLogout={handleLogout}>
                                            <RedapPortalDashboard />
                                        </RedapLayout>
                                    </ProtectedRoute>
                                } />
                                <Route path="/redap/eventos" element={
                                    <ProtectedRoute user={userProfile} allowedRoles={REDAP_ROLES}>
                                        <RedapLayout onLogout={handleLogout}>
                                            <RedapPortalDashboard />
                                        </RedapLayout>
                                    </ProtectedRoute>
                                } />
                                <Route path="/redap/eventos/:eventoId" element={
                                    <ProtectedRoute user={userProfile} allowedRoles={REDAP_ROLES}>
                                        <RedapLayout onLogout={handleLogout}>
                                            <RedapEventPanel />
                                        </RedapLayout>
                                    </ProtectedRoute>
                                } />
                                <Route path="/redap/evento/:id" element={
                                    <ProtectedRoute user={userProfile} allowedRoles={REDAP_ROLES}>
                                        <RedapLayout onLogout={handleLogout}>
                                            <RedapEventPanel />
                                        </RedapLayout>
                                    </ProtectedRoute>
                                } />
                                <Route path="/redap/evento-legado/:id" element={
                                    <ProtectedRoute user={userProfile} allowedRoles={REDAP_ROLES}>
                                        <RedapLayout onLogout={handleLogout}>
                                            <RedapEventDetails />
                                        </RedapLayout>
                                    </ProtectedRoute>
                                } />
                                <Route path="/redap/relatorios/:relatorioId/preencher" element={
                                    <ProtectedRoute user={userProfile} allowedRoles={REDAP_ROLES}>
                                        <RedapLayout onLogout={handleLogout}>
                                            <RedapReportWizard />
                                        </RedapLayout>
                                    </ProtectedRoute>
                                } />
                                <Route path="/redap/relatorios/:relatorioId/analise" element={
                                    <ProtectedRoute user={userProfile} allowedRoles={REDAP_ROLES}>
                                        <RedapLayout onLogout={handleLogout}>
                                            <RedapReviewPanel />
                                        </RedapLayout>
                                    </ProtectedRoute>
                                } />
                                <Route path="/redap/modelos" element={
                                    <ProtectedRoute user={userProfile} allowedRoles={REDAP_ROLES}>
                                        <RedapLayout onLogout={handleLogout}>
                                            <RedapModelsPage />
                                        </RedapLayout>
                                    </ProtectedRoute>
                                } />
                                <Route path="/redap/indicadores" element={
                                    <ProtectedRoute user={userProfile} allowedRoles={REDAP_ROLES}>
                                        <RedapLayout onLogout={handleLogout}>
                                            <RedapIndicatorsPage />
                                        </RedapLayout>
                                    </ProtectedRoute>
                                } />
                                <Route path="/redap/vinculos" element={
                                    <ProtectedRoute user={userProfile} allowedRoles={REDAP_ROLES}>
                                        <RedapLayout onLogout={handleLogout}>
                                            <RedapUserLinksPage />
                                        </RedapLayout>
                                    </ProtectedRoute>
                                } />
                                <Route path="/redap/relatorios/:relatorioId/imprimir" element={
                                    <ProtectedRoute user={userProfile} allowedRoles={REDAP_ROLES}>
                                        <RedapSectorPrint />
                                    </ProtectedRoute>
                                } />
                                <Route path="/redap/eventos/:eventoId/consolidado" element={
                                    <ProtectedRoute user={userProfile} allowedRoles={REDAP_ROLES}>
                                        <RedapConsolidatedPrint />
                                    </ProtectedRoute>
                                } />
                                {/* Rotas legadas mantidas para compatibilidade */}
                                <Route path="/redap/registro/novo/:eventoId" element={
                                    <ProtectedRoute user={userProfile} allowedRoles={REDAP_ROLES}>
                                        <RedapLayout onLogout={handleLogout}>
                                            <RedapSectorForm />
                                        </RedapLayout>
                                    </ProtectedRoute>
                                } />
                                <Route path="/redap/registro/editar/:id" element={
                                    <ProtectedRoute user={userProfile} allowedRoles={REDAP_ROLES}>
                                        <RedapLayout onLogout={handleLogout}>
                                            <RedapSectorForm />
                                        </RedapLayout>
                                    </ProtectedRoute>
                                } />
                                <Route path="/redap/evento/:eventoId/secao/:secaoId" element={
                                    <ProtectedRoute user={userProfile} allowedRoles={REDAP_ROLES}>
                                        <RedapLayout onLogout={handleLogout}>
                                            <RedapSectorForm />
                                        </RedapLayout>
                                    </ProtectedRoute>
                                } />
                                <Route path="/redap/evento/imprimir-secao/:id/:secaoId" element={
                                    <ProtectedRoute user={userProfile} allowedRoles={REDAP_ROLES}>
                                        <RedapPrintSecao />
                                    </ProtectedRoute>
                                } />
                                <Route path="/redap/evento/imprimir/:id" element={
                                    <ProtectedRoute user={userProfile} allowedRoles={REDAP_ROLES}>
                                        <RedapPrint />
                                    </ProtectedRoute>
                                } />
                                <Route path="/redap/v1/:id" element={
                                    <ProtectedRoute user={userProfile} allowedRoles={REDAP_ROLES}>
                                        <RedapForm />
                                    </ProtectedRoute>
                                } />
                                <Route path="/refprecos" element={
                                    <ProtectedRoute user={userProfile} allowedRoles={[...AGENT_ROLES, ...REDAP_ROLES]}>
                                        <RefPrecosPage />
                                    </ProtectedRoute>
                                } />

                                <Route path="/contingencia/*" element={
                                    <ProtectedRoute user={userProfile} allowedRoles={AGENT_ROLES}>
                                        <PlanoContingencia />
                                    </ProtectedRoute>
                                } />
                                <Route path="/plano-contingencia/*" element={
                                    <ProtectedRoute user={userProfile} allowedRoles={AGENT_ROLES}>
                                        <PlanoContingencia />
                                    </ProtectedRoute>
                                } />

                                {/* Voluntarios Routes */}
                                <Route path="/voluntarios" element={
                                    <ProtectedRoute user={userProfile} allowedRoles={AGENT_ROLES}>
                                        <VoluntariosDashboard />
                                    </ProtectedRoute>
                                } />
                                <Route path="/voluntarios/lista" element={
                                    <ProtectedRoute user={userProfile} allowedRoles={AGENT_ROLES}>
                                        <VoluntarioList />
                                    </ProtectedRoute>
                                } />
                                <Route path="/voluntarios/banco" element={
                                    <ProtectedRoute user={userProfile} allowedRoles={AGENT_ROLES}>
                                        <BancoVoluntarios />
                                    </ProtectedRoute>
                                } />
                                <Route path="/voluntarios/novo" element={
                                    <ProtectedRoute user={userProfile} allowedRoles={AGENT_ROLES}>
                                        <VoluntarioForm />
                                    </ProtectedRoute>
                                } />
                                <Route path="/voluntarios/editar/:id" element={
                                    <ProtectedRoute user={userProfile} allowedRoles={AGENT_ROLES}>
                                        <VoluntarioForm />
                                    </ProtectedRoute>
                                } />
                                <Route path="/voluntarios/termo/:id" element={
                                    <ProtectedRoute user={userProfile} allowedRoles={AGENT_ROLES}>
                                        <TermoVoluntariado />
                                    </ProtectedRoute>
                                } />
                                <Route path="/voluntarios/acionamentos" element={
                                    <ProtectedRoute user={userProfile} allowedRoles={AGENT_ROLES}>
                                        <AcionamentosList />
                                    </ProtectedRoute>
                                } />
                                <Route path="/voluntarios/missoes" element={
                                    <ProtectedRoute user={userProfile} allowedRoles={AGENT_ROLES}>
                                        <MissoesList />
                                    </ProtectedRoute>
                                } />
                                <Route path="/voluntarios/habilidades" element={
                                    <ProtectedRoute user={userProfile} allowedRoles={AGENT_ROLES}>
                                        <HabilidadesList />
                                    </ProtectedRoute>
                                } />

                                {/* Alertas CEMADEN Routes */}
                                <Route path="/alertas-cemaden" element={
                                    <ProtectedRoute user={userProfile} allowedRoles={AGENT_ROLES}>
                                        <AlertasCemadenList />
                                    </ProtectedRoute>
                                } />
                                <Route path="/alertas-cemaden/:id" element={
                                    <ProtectedRoute user={userProfile} allowedRoles={AGENT_ROLES}>
                                        <AlertaCemadenDetail />
                                    </ProtectedRoute>
                                } />

                                {/* MCI Routes */}
                                <Route path="/mci" element={
                                    <ProtectedRoute user={userProfile} allowedRoles={[...AGENT_ROLES, ...REDAP_ROLES]}>
                                        <MciDashboard />
                                    </ProtectedRoute>
                                } />
                                <Route path="/mci/imprimir" element={
                                    <ProtectedRoute user={userProfile} allowedRoles={[...AGENT_ROLES, ...REDAP_ROLES]}>
                                        <MciPrint />
                                    </ProtectedRoute>
                                } />

                                {/* NOPRER Routes */}
                                <Route path="/noprer/*" element={
                                    <ProtectedRoute user={userProfile} allowedRoles={AGENT_ROLES}>
                                        <NoprerModule />
                                    </ProtectedRoute>
                                } />

                                {/* NORTIS Routes */}
                                <Route path="/nortis/*" element={
                                    <ProtectedRoute user={userProfile} allowedRoles={AGENT_ROLES}>
                                        <NortisModule />
                                    </ProtectedRoute>
                                } />

                                {/* Mapa de Evidências Fotográficas */}
                                <Route path="/mapa-evidencias" element={
                                    <ProtectedRoute user={userProfile} allowedRoles={AGENT_ROLES}>
                                        <MapaEvidencias />
                                    </ProtectedRoute>
                                } />

                                <Route path="*" element={<Navigate to="/" replace />} />
                            </Routes>
                        </Suspense>
                    </main>

                    {/* Bottom Navigation - Hide on print, desktop, TV mode and standalone REDAP */}
                    {!hideMainChrome && (AGENT_ROLES.includes(userProfile?.role) || userProfile?.role === 'Admin' || userProfile?.role === 'Redap_Geral' || userProfile?.role === 'SuperAdmin' || userProfile?.is_super_admin) && (
                        <MobileNavigation activeTab={activeTab} setActiveTab={setActiveTab} />
                    )}
                </div>
            </div>
        </div>
        </OperacaoProvider>
    )
}

function App() {
    const [isDarkMode, setIsDarkMode] = useState(() => {
        return localStorage.getItem('theme') === 'dark'
    })
    const [activeTab, setActiveTab] = useState('dashboard')
    const [isAuthenticated, setIsAuthenticated] = useState(false)
    const [isLoading, setIsLoading] = useState(true)
    const [userProfile, setUserProfile] = useState(() => {
        try {
            const isAuth = localStorage.getItem('auth') === 'true'
            const saved = localStorage.getItem('userProfile')
            return (isAuth && saved) ? JSON.parse(saved) : null
        } catch (e) {
            console.error('Failed to parse cached profile:', e)
            return null
        }
    })

    const AGENT_ROLES = ['Admin', 'Administrador', 'administrador', 'Agente de Defesa Civil', 'Coordenador', 'Coordenador de Proteção e Defesa Civil', 'Secretário', 'Técnico em Edificações', 'Operador']
    const HUMANITARIAN_ROLES = ['Humanitario_Leitura', 'Humanitario_Total', 'Admin', 'Administrador', 'administrador', 'Coordenador', 'Coordenador de Proteção e Defesa Civil', 'Assistente Social']
    const HUMANITARIAN_FULL_ROLES = ['Humanitario_Total', 'Admin', 'Administrador', 'administrador', 'Coordenador', 'Coordenador de Proteção e Defesa Civil', 'Assistente Social']
    const REDAP_ROLES = [
        'Admin',
        'Administrador',
        'administrador',
        'Coordenador',
        'Coordenador de Proteção e Defesa Civil',
        'Agente de Defesa Civil',
        'Operador',
        'Redap_Geral',
        'Redap_Setorial',
        'Redap_Saude',
        'Redap_Educacao',
        'Redap_Obras',
        'Redap_Agricultura',
        'Redap_Social',
        'Redap_Interior',
        'Redap_Administracao',
        'Redap_CDL',
        'Redap_Cesan',
        'Redap_DefesaSocial',
        'Redap_EsporteTurismo',
        'Redap_ServicosUrbanos',
        'Redap_Transportes',
    ]

    useEffect(() => {
        if (isDarkMode) {
            document.documentElement.classList.add('dark')
            localStorage.setItem('theme', 'dark')
        } else {
            document.documentElement.classList.remove('dark')
            localStorage.setItem('theme', 'light')
        }
    }, [isDarkMode])

    useEffect(() => {
        // Safety: force end loading after 10s to prevent infinite spinner
        const safetyTimer = setTimeout(() => {
            setIsLoading(current => {
                if (current) {
                    console.warn('[App] Loading exceeded 10s, forcing app activation.');
                    return false;
                }
                return current;
            });
        }, 10000);

        const clearStaleSession = async () => {
            console.warn('[Auth] Sessão Supabase ausente ou expirada online. Solicitando novo login.');
            localStorage.removeItem('auth');
            localStorage.removeItem('userProfile');
            localStorage.removeItem('sigerd_active_tenant_v1');
            localStorage.removeItem('sigerd_last_tenant_id');
            setIsAuthenticated(false);
            setUserProfile(null);
            setIsLoading(false);
        };

        const initSession = async () => {
            const auth = localStorage.getItem('auth');
            if (auth === 'true') {
                if (navigator.onLine) {
                    try {
                        const { data: { session } } = await Promise.race([
                            supabase.auth.getSession(),
                            new Promise((_, reject) => setTimeout(() => reject(new Error('getSession timeout')), 3500)),
                        ]);
                        if (!session || !session.user) {
                            await clearStaleSession();
                            return;
                        }
                    } catch (e) {
                        console.warn('[Auth] Verificação de sessão lenta ou falhou, usando cache local:', e);
                    }
                }

                setIsAuthenticated(true);

                // Load cached profile instantly
                try {
                    const saved = localStorage.getItem('userProfile');
                    if (saved) setUserProfile(JSON.parse(saved));
                } catch (e) { /* ignore */ }

                setIsLoading(false); // Release UI immediately

                // Background refresh happens via SyncBackground component
                refreshProfileFromServer();
            } else {
                setIsLoading(false);
            }
        };

        initSession();

        const { data: { subscription } } = supabase.auth.onAuthStateChange((event) => {
            if (event === 'SIGNED_OUT' && navigator.onLine) {
                localStorage.removeItem('auth');
                localStorage.removeItem('userProfile');
                localStorage.removeItem('sigerd_active_tenant_v1');
                setIsAuthenticated(false);
                setUserProfile(null);
            }
        });

        // Ativa a sincronização "blindada" de vistorias proposta pelo usuário
        ativarSincronizacaoOfflineAutomatica();

        return () => {
            clearTimeout(safetyTimer);
            subscription?.unsubscribe();
        };
    }, [])


    // Background-only: refreshes profile from Supabase (never blocks UI)
    const refreshProfileFromServer = () => {
        if (!navigator.onLine) return;
        supabase.auth.getUser().then(({ data, error }) => {
            if (error || !data?.user) {
                // Sessão inválida/expirada em produção: evita ficar travado em modo anônimo (0 registros / 406)
                if (navigator.onLine) {
                    console.warn('[Auth] JWT inválido/ausente no background, redirecionando para login...');
                    localStorage.removeItem('auth');
                    localStorage.removeItem('userProfile');
                    localStorage.removeItem('sigerd_active_tenant_v1');
                    setIsAuthenticated(false);
                    setUserProfile(null);
                }
                return null;
            }
            return supabase.from('profiles').select('*').eq('id', data.user.id).maybeSingle();
        }).then(async result => {
            if (result?.data) {
                if (result.data.is_active === false) {
                    console.warn('[Profile] Usuário inativo detectado no background, deslogando...');
                    handleLogout();
                    return;
                }
                let permissions = {};
                try {
                    const { data: roleDef } = await supabase
                        .from('role_definitions')
                        .select('permissions')
                        .eq('role_key', result.data.role)
                        .single();
                    if (roleDef) {
                        permissions = roleDef.permissions;
                    }
                } catch (e) {
                    console.warn('[Profile] Failed to fetch role permissions from role_definitions:', e);
                }
                const fresh = { 
                    ...result.data, 
                    role: result.data.role || 'Agente de Defesa Civil',
                    permissions: permissions 
                };
                const prevTenantId = localStorage.getItem('sigerd_last_tenant_id');
                const nextTenantId = fresh.tenant_id || DEFAULT_TENANT_ID;
                setUserProfile(fresh);
                localStorage.setItem('userProfile', JSON.stringify(fresh));

                if (prevTenantId && prevTenantId !== nextTenantId) {
                    console.log(`[Profile] Tenant alterado (${prevTenantId} -> ${nextTenantId}). Limpando dados locais...`);
                    await clearAllTenantLocalData();
                    localStorage.setItem('sigerd_last_tenant_id', nextTenantId);
                    pullAllData(true).catch(e => console.warn('[Profile] Pull após troca de tenant falhou:', e));
                } else {
                    localStorage.setItem('sigerd_last_tenant_id', nextTenantId);
                }
            }
        }).catch(err => console.warn('[Profile] Background refresh failed:', err));
    }

    const handleLogin = () => {
        console.log('--- handleLogin: Entering system ---')

        // 1. Set auth state IMMEDIATELY (synchronous, no awaits)
        localStorage.setItem('auth', 'true')
        setIsAuthenticated(true)

        // 2. Load cached profile to populate UI
        try {
            const saved = localStorage.getItem('userProfile');
            if (saved) {
                setUserProfile(JSON.parse(saved));
                console.log('[Login] Using cached profile for instant entry.');
            }
        } catch (e) { /* ignore */ }

        // 3. Release loading screen
        setIsLoading(false)

        // 4. Background tasks (fire-and-forget, never block)
        refreshProfileFromServer();
        if (navigator.onLine) {
            pullAllData()
                .then(r => console.log('[Login] Cloud data restored:', r))
                .catch(e => console.warn('[Login] Cloud pull failed:', e));
        }
    }



    const handleLogout = async () => {
        if (!navigator.onLine) {
            alert('🚫 Você está offline!\n\nNão é seguro sair agora...')
            return
        }
        // Limpa sessão Supabase + IndexedDB + caches do cliente atual para evitar vazamento entre clientes
        try {
            await supabase.auth.signOut();
        } catch (e) { /* ignore */ }
        await clearAllTenantLocalData();
        localStorage.removeItem('sigerd_last_tenant_id');
        localStorage.removeItem('auth')
        localStorage.removeItem('userProfile')
        setIsAuthenticated(false)
        setUserProfile(null)
    }

    if (isLoading) {
        return (
            <div className="flex items-center justify-center min-h-screen bg-slate-50">
                <div className="flex flex-col items-center gap-4">
                    <div className="w-12 h-12 border-4 border-blue-600 border-t-transparent rounded-full animate-spin"></div>
                    <p className="text-slate-500 font-bold uppercase tracking-widest text-[10px]">Carregando SIGERD...</p>
                </div>
            </div>
        )
    }

    return (
        <ErrorBoundary>
            <UserContext.Provider value={userProfile}>
                <TenantProvider userProfile={userProfile}>
                    <ExercicioProvider>
                        <Router>
                        <AppContent
                            isAuthenticated={isAuthenticated}
                            userProfile={userProfile}
                            setUserProfile={setUserProfile}
                            activeTab={activeTab}
                            setActiveTab={setActiveTab}
                            handleLogout={handleLogout}
                            handleLogin={handleLogin}
                            AGENT_ROLES={AGENT_ROLES}
                            HUMANITARIAN_ROLES={HUMANITARIAN_ROLES}
                            HUMANITARIAN_FULL_ROLES={HUMANITARIAN_FULL_ROLES}
                            REDAP_ROLES={REDAP_ROLES}
                            isDarkMode={isDarkMode}
                            setIsDarkMode={setIsDarkMode}
                        />
                    </Router>
                    <ToastContainer />
                    </ExercicioProvider>
                </TenantProvider>
            </UserContext.Provider>
        </ErrorBoundary>
    )
}

export default App
