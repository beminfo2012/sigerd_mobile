import React, { useEffect, useState, useCallback } from 'react';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { RefreshCw, Download, Share, X, Smartphone, AlertCircle } from 'lucide-react';
import { useToast } from './ToastNotification';
import { APP_VERSION } from '../version';
import { checkRemoteVersion, forceHardUpdate } from '../services/versionCheckService';

const DISMISS_KEY = 'sigerd_pwa_install_dismissed_v1';
const VERSION_CHECK_INTERVAL_MS = 5 * 60 * 1000; // 5 minutos

const PWAUpdater = () => {
    const toast = useToast();
    const [deferredPrompt, setDeferredPrompt] = useState(null);
    const [showIosGuide, setShowIosGuide] = useState(false);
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
        // Checa na abertura, ao voltar para a aba/app e periodicamente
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
            {/* Alerta em tela de atualização disponível (Web e Mobile PWA) */}
            {hasUpdate && (
                <div
                    role="alertdialog"
                    aria-live="assertive"
                    className="fixed inset-0 z-[1100] bg-slate-950/60 backdrop-blur-sm flex items-end sm:items-center justify-center p-3 sm:p-4"
                >
                    <div className="w-full max-w-md bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-blue-200 dark:border-blue-800 overflow-hidden animate-in fade-in slide-in-from-bottom-4 duration-200">
                        <div className="bg-[#0B1F3A] text-white px-5 py-4 flex items-center gap-3">
                            <div className="p-2 bg-blue-600 rounded-xl shrink-0">
                                <AlertCircle size={20} />
                            </div>
                            <div>
                                <h2 className="text-sm font-black uppercase tracking-wide">
                                    Nova versão do SIGERD disponível
                                </h2>
                                <p className="text-[11px] text-slate-300">
                                    Atualize para garantir os recursos e correções mais recentes.
                                </p>
                            </div>
                        </div>

                        <div className="p-5 space-y-4">
                            <div className="bg-slate-50 dark:bg-slate-800 rounded-xl p-3 border border-slate-200 dark:border-slate-700 flex items-center justify-between text-xs">
                                <div>
                                    <span className="text-slate-500 block text-[10px] uppercase font-bold">
                                        Sua versão atual
                                    </span>
                                    <span className="font-mono font-bold text-slate-800 dark:text-slate-200">
                                        v{remoteUpdateInfo?.currentVersion || APP_VERSION}
                                    </span>
                                </div>
                                <span className="text-slate-400 font-bold">→</span>
                                <div className="text-right">
                                    <span className="text-emerald-700 dark:text-emerald-400 block text-[10px] uppercase font-bold">
                                        Nova versão
                                    </span>
                                    <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400">
                                        {remoteUpdateInfo?.remoteVersion ? `v${remoteUpdateInfo.remoteVersion}` : 'Disponível'}
                                    </span>
                                </div>
                            </div>

                            <button
                                type="button"
                                onClick={handleForceUpdate}
                                disabled={isUpdating}
                                className="w-full bg-blue-700 hover:bg-blue-800 active:scale-[0.99] text-white font-bold text-sm py-3 px-4 rounded-xl shadow-lg flex items-center justify-center gap-2 disabled:opacity-70 transition-all"
                            >
                                <RefreshCw size={17} className={isUpdating ? 'animate-spin' : ''} />
                                {isUpdating ? 'Atualizando aplicativo…' : 'Atualizar Agora'}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {!hasUpdate && !dismissed && deferredPrompt && (
                <div className="fixed bottom-20 inset-x-3 md:left-auto md:right-4 md:w-80 z-[999] bg-[#0B1F3A] text-white rounded-2xl p-3.5 shadow-2xl border border-white/15 flex items-center justify-between gap-3">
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

            {!hasUpdate && !dismissed && !deferredPrompt && showIosGuide && (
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
