import React, { useEffect, useState, useCallback } from 'react';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { RefreshCw, Download, Share, X, Smartphone, Sparkles, ArrowRight } from 'lucide-react';
import { useToast } from './ToastNotification';
import { APP_VERSION } from '../version';
import { checkRemoteVersion, forceHardUpdate } from '../services/versionCheckService';

const DISMISS_KEY = 'sigerd_pwa_install_dismissed_v1';
const VERSION_CHECK_INTERVAL_MS = 5 * 60 * 1000; // 5 minutos

const isMobileDevice = () => {
    if (typeof window === 'undefined') return false;
    const ua = window.navigator.userAgent || '';
    return /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(ua) || window.innerWidth < 1024;
};

const PWAUpdater = () => {
    const toast = useToast();
    const [deferredPrompt, setDeferredPrompt] = useState(null);
    const [showIosGuide, setShowIosGuide] = useState(false);
    const [isMobile, setIsMobile] = useState(isMobileDevice);
    const [remoteUpdateInfo, setRemoteUpdateInfo] = useState(null); // { currentVersion, remoteVersion }
    const [isUpdating, setIsUpdating] = useState(false);
    const [dismissed, setDismissed] = useState(() => {
        try {
            return sessionStorage.getItem(DISMISS_KEY) === '1';
        } catch {
            return false;
        }
    });

    const {
        offlineReady: [offlineReady, setOfflineReady],
        needRefresh: [needRefresh],
        updateServiceWorker,
    } = useRegisterSW({
        onRegistered(r) {
            console.log('SW Registered:', r);
            if (r) {
                setInterval(() => {
                    r.update();
                }, 60 * 60 * 1000);
            }
        },
        onRegisterError(error) {
            console.error('SW registration error', error);
        },
    });

    const runVersionCheck = useCallback(async () => {
        const res = await checkRemoteVersion({ currentVersion: APP_VERSION });
        if (res.hasUpdate) {
            setRemoteUpdateInfo({
                currentVersion: res.currentVersion,
                remoteVersion: res.remoteVersion,
            });
        }
    }, []);

    useEffect(() => {
        const handleResize = () => setIsMobile(isMobileDevice());
        window.addEventListener('resize', handleResize);
        return () => window.removeEventListener('resize', handleResize);
    }, []);

    useEffect(() => {
        runVersionCheck();

        const onFocusOrVisible = () => {
            if (document.visibilityState === 'visible') {
                runVersionCheck();
            }
        };

        window.addEventListener('focus', runVersionCheck);
        document.addEventListener('visibilitychange', onFocusOrVisible);
        const timer = setInterval(runVersionCheck, VERSION_CHECK_INTERVAL_MS);

        return () => {
            window.removeEventListener('focus', runVersionCheck);
            document.removeEventListener('visibilitychange', onFocusOrVisible);
            clearInterval(timer);
        };
    }, [runVersionCheck]);

    useEffect(() => {
        const isStandalone =
            window.matchMedia('(display-mode: standalone)').matches ||
            window.navigator.standalone === true;

        if (isStandalone) return;

        const handleBeforeInstallPrompt = (e) => {
            e.preventDefault();
            setDeferredPrompt(e);
        };

        const handleAppInstalled = () => {
            setDeferredPrompt(null);
            setShowIosGuide(false);
        };

        window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
        window.addEventListener('appinstalled', handleAppInstalled);

        const ua = window.navigator.userAgent || '';
        const isIos = /iPad|iPhone|iPod/.test(ua) && !window.MSStream;
        const isSafari = /Safari/.test(ua) && !/CriOS|FxiOS|EdgiOS/.test(ua);
        if (isIos && isSafari) {
            setShowIosGuide(true);
        }

        return () => {
            window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
            window.removeEventListener('appinstalled', handleAppInstalled);
        };
    }, []);

    useEffect(() => {
        if (offlineReady) {
            toast.success('App pronto para uso offline', 'O conteúdo foi baixado e pode ser acessado sem internet.');
            setOfflineReady(false);
        }
    }, [offlineReady, setOfflineReady, toast]);

    const handleForceUpdate = async () => {
        setIsUpdating(true);
        await forceHardUpdate(updateServiceWorker);
    };

    const handleInstallClick = async () => {
        if (!deferredPrompt) return;
        deferredPrompt.prompt();
        const { outcome } = await deferredPrompt.userChoice;
        if (outcome === 'accepted') {
            setDeferredPrompt(null);
        }
    };

    const handleDismiss = () => {
        setDismissed(true);
        try {
            sessionStorage.setItem(DISMISS_KEY, '1');
        } catch {
            // ignore
        }
    };

    const hasUpdate = Boolean(needRefresh || remoteUpdateInfo);

    return (
        <>
            {/* Card centralizado, clean e moderno de atualização disponível (Web e Mobile) */}
            {hasUpdate && (
                <div
                    role="alertdialog"
                    aria-live="assertive"
                    className="fixed inset-0 z-[1100] bg-slate-950/55 backdrop-blur-md flex items-center justify-center p-5"
                >
                    <div className="w-full max-w-[380px] bg-white dark:bg-slate-900 rounded-3xl shadow-[0_24px_60px_-15px_rgba(15,23,42,0.45)] border border-slate-200/80 dark:border-slate-700/70 p-6 text-center space-y-5 animate-in fade-in zoom-in-95 duration-200">
                        {/* Ícone clean com halo sutil */}
                        <div className="mx-auto w-14 h-14 rounded-2xl bg-gradient-to-br from-blue-600 to-indigo-600 text-white flex items-center justify-center shadow-lg shadow-blue-600/25">
                            <Sparkles size={26} strokeWidth={2} />
                        </div>

                        <div className="space-y-1.5">
                            <span className="inline-block text-[10px] font-extrabold uppercase tracking-[2px] text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-950/60 px-3 py-1 rounded-full">
                                Atualização disponível
                            </span>
                            <h2 className="text-lg font-extrabold text-slate-900 dark:text-white tracking-tight pt-1">
                                Nova versão do SIGERD
                            </h2>
                            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed max-w-[280px] mx-auto">
                                Há melhorias e correções prontas para uso. Atualize agora para continuar com a versão mais recente.
                            </p>
                        </div>

                        {/* Pill de comparação de versão */}
                        <div className="inline-flex items-center justify-center gap-2.5 bg-slate-50 dark:bg-slate-800/80 border border-slate-200/80 dark:border-slate-700 rounded-2xl px-4 py-2.5 text-xs">
                            <span className="font-mono font-semibold text-slate-500 dark:text-slate-400">
                                v{remoteUpdateInfo?.currentVersion || APP_VERSION}
                            </span>
                            <ArrowRight size={14} className="text-slate-400" />
                            <span className="font-mono font-extrabold text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/60 px-2 py-0.5 rounded-lg">
                                {remoteUpdateInfo?.remoteVersion ? `v${remoteUpdateInfo.remoteVersion}` : 'Nova'}
                            </span>
                        </div>

                        <button
                            type="button"
                            onClick={handleForceUpdate}
                            disabled={isUpdating}
                            className="w-full bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 active:scale-[0.98] text-white font-bold text-sm py-3.5 px-5 rounded-2xl shadow-lg shadow-blue-600/25 flex items-center justify-center gap-2 disabled:opacity-70 transition-all"
                        >
                            <RefreshCw size={17} className={isUpdating ? 'animate-spin' : ''} />
                            {isUpdating ? 'Atualizando aplicativo…' : 'Atualizar Agora'}
                        </button>
                    </div>
                </div>
            )}

            {/* Banner de instalação exibido SOMENTE no mobile (nunca na versão Web Desktop) */}
            {isMobile && !hasUpdate && !dismissed && deferredPrompt && (
                <div className="fixed bottom-20 inset-x-3 z-[999] bg-[#0B1F3A] text-white rounded-2xl p-3.5 shadow-2xl border border-white/15 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                        <div className="p-2 bg-blue-600 rounded-xl shrink-0">
                            <Smartphone size={18} />
                        </div>
                        <div className="min-w-0">
                            <div className="text-xs font-bold truncate">Instalar SIGERD Mobile</div>
                            <div className="text-[11px] text-slate-300 truncate">Acesso rápido e uso offline</div>
                        </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                        <button
                            type="button"
                            onClick={handleInstallClick}
                            className="bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold px-3 py-1.5 rounded-lg inline-flex items-center gap-1"
                        >
                            <Download size={13} /> Instalar
                        </button>
                        <button type="button" onClick={handleDismiss} aria-label="Fechar" className="p-1 text-slate-400 hover:text-white">
                            <X size={15} />
                        </button>
                    </div>
                </div>
            )}

            {isMobile && !hasUpdate && !dismissed && !deferredPrompt && showIosGuide && (
                <div className="fixed bottom-20 inset-x-3 z-[999] bg-[#0B1F3A] text-white rounded-2xl p-3.5 shadow-2xl border border-white/15 flex items-start justify-between gap-3">
                    <div className="flex items-start gap-2.5 text-xs">
                        <div className="p-2 bg-blue-600 rounded-xl shrink-0 mt-0.5">
                            <Share size={16} />
                        </div>
                        <div>
                            <div className="font-bold">Instalar SIGERD no iPhone</div>
                            <p className="text-[11px] text-slate-300 mt-0.5 leading-snug">
                                Toque no ícone de <strong>Compartilhar</strong> na barra do Safari e selecione{' '}
                                <strong>“Adicionar à Tela de Início”</strong>.
                            </p>
                        </div>
                    </div>
                    <button type="button" onClick={handleDismiss} aria-label="Fechar" className="p-1 text-slate-400 hover:text-white shrink-0">
                        <X size={15} />
                    </button>
                </div>
            )}
        </>
    );
};

export default PWAUpdater;
