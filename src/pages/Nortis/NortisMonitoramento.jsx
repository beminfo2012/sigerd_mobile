import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, Radio, Plus, CheckCircle, AlertTriangle, History, Loader2 } from 'lucide-react';
import { nortisService } from '../../services/nortisService';
import { toast } from '../../components/ToastNotification';

export default function NortisMonitoramento() {
    const navigate = useNavigate();
    const [loading, setLoading] = useState(true);
    const [sources, setSources] = useState([]);
    const [events, setEvents] = useState([]);
    const [auditLogs, setAuditLogs] = useState([]);

    const [nome, setNome] = useState('');
    const [url, setUrl] = useState('');
    const [esfera, setEsfera] = useState('federal');
    const [frequencia, setFrequencia] = useState(24);
    const [saving, setSaving] = useState(false);

    const loadAll = async () => {
        setLoading(true);
        try {
            const [s, e, a] = await Promise.all([
                nortisService.getMonitoringSources(),
                nortisService.getMonitoringEvents(),
                nortisService.getAuditLogs(30),
            ]);
            setSources(s);
            setEvents(e);
            setAuditLogs(a);
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        loadAll();
    }, []);

    const handleAddSource = async (e) => {
        e.preventDefault();
        if (!nome.trim() || !url.trim()) return;
        setSaving(true);
        try {
            await nortisService.saveMonitoringSource({
                nome: nome.trim(),
                url: url.trim(),
                esfera,
                frequencia_horas: Number(frequencia) || 24,
            });
            setNome('');
            setUrl('');
            toast.success('Fonte cadastrada', 'Fonte oficial adicionada ao monitoramento normativo.');
            loadAll();
        } catch (err) {
            toast.error('Erro', err.message || 'Falha ao cadastrar fonte.');
        } finally {
            setSaving(false);
        }
    };

    const handleResolveEvent = async (eventId, status) => {
        try {
            await nortisService.resolveMonitoringEvent(eventId, status);
            toast.success('Atualizado', 'Evento de monitoramento revisado.');
            loadAll();
        } catch (err) {
            toast.error('Erro', 'Falha ao atualizar evento.');
        }
    };

    return (
        <div className="min-h-screen bg-slate-50 dark:bg-slate-900 text-slate-800 dark:text-slate-100 pb-20">
            <header className="bg-white dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700 p-4 sticky top-0 z-10 shadow-sm">
                <div className="max-w-6xl mx-auto flex items-center gap-3">
                    <button onClick={() => navigate('/nortis')} className="p-2 -ml-2 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-full">
                        <ArrowLeft size={20} />
                    </button>
                    <div>
                        <h1 className="text-lg font-black">Monitoramento Normativo e Auditoria</h1>
                        <p className="text-xs text-slate-500">
                            Fontes oficiais monitoradas, fila de possíveis atualizações e trilha de auditoria
                        </p>
                    </div>
                </div>
            </header>

            <div className="max-w-6xl mx-auto p-4 md:p-6 space-y-6">
                {/* Cadastrar Fonte Monitorada */}
                <form onSubmit={handleAddSource} className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-5 space-y-3">
                    <h2 className="text-xs font-black uppercase tracking-wider text-indigo-600 flex items-center gap-1.5">
                        <Radio size={15} /> Cadastrar Fonte Oficial Monitorada
                    </h2>
                    <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                        <input
                            type="text"
                            required
                            value={nome}
                            onChange={(e) => setNome(e.target.value)}
                            placeholder="Nome da fonte (ex: Diário Oficial / Planalto)"
                            className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-xs"
                        />
                        <input
                            type="url"
                            required
                            value={url}
                            onChange={(e) => setUrl(e.target.value)}
                            placeholder="URL oficial"
                            className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-xs"
                        />
                        <select
                            value={esfera}
                            onChange={(e) => setEsfera(e.target.value)}
                            className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-xs"
                        >
                            <option value="federal">Federal</option>
                            <option value="estadual">Estadual</option>
                            <option value="municipal">Municipal</option>
                            <option value="tecnica">Técnica</option>
                        </select>
                        <div className="flex gap-2">
                            <input
                                type="number"
                                min={1}
                                value={frequencia}
                                onChange={(e) => setFrequencia(e.target.value)}
                                title="Frequência em horas"
                                className="w-20 px-2.5 py-2 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-xs"
                            />
                            <button
                                type="submit"
                                disabled={saving}
                                className="flex-1 px-3 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black flex items-center justify-center gap-1"
                            >
                                <Plus size={14} /> Adicionar
                            </button>
                        </div>
                    </div>
                </form>

                {loading ? (
                    <div className="flex justify-center py-12"><Loader2 className="animate-spin text-indigo-600" size={28} /></div>
                ) : (
                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                        {/* Fontes */}
                        <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-5 space-y-3">
                            <h3 className="text-xs font-black uppercase text-slate-500">Fontes Cadastradas ({sources.length})</h3>
                            {sources.length === 0 ? (
                                <p className="text-xs text-slate-400">Nenhuma fonte cadastrada.</p>
                            ) : (
                                sources.map((s) => (
                                    <div key={s.id} className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs">
                                        <div className="font-black">{s.nome} <span className="uppercase text-[10px] text-indigo-600">({s.esfera})</span></div>
                                        <div className="text-[11px] text-slate-500 truncate">{s.url}</div>
                                        <div className="text-[10px] text-slate-400 mt-1">Frequência: a cada {s.frequencia_horas}h • Status: {s.ultimo_status}</div>
                                    </div>
                                ))
                            )}
                        </div>

                        {/* Fila de Revisão de Possíveis Atualizações */}
                        <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-5 space-y-3">
                            <h3 className="text-xs font-black uppercase text-slate-500 flex items-center gap-1.5">
                                <AlertTriangle size={14} className="text-amber-500" /> Eventos de Atualização ({events.length})
                            </h3>
                            {events.length === 0 ? (
                                <p className="text-xs text-slate-400">Nenhum evento de atualização pendente.</p>
                            ) : (
                                events.map((ev) => (
                                    <div key={ev.id} className="p-3 rounded-xl bg-amber-50/60 dark:bg-amber-900/10 border border-amber-200 dark:border-amber-800 text-xs space-y-1.5">
                                        <div className="font-black text-amber-800 dark:text-amber-300">
                                            {ev.status === 'possivel_atualizacao_aguardando_validacao'
                                                ? 'Possível atualização — aguardando validação'
                                                : ev.status}
                                        </div>
                                        <p>{ev.resumo}</p>
                                        {ev.status === 'possivel_atualizacao_aguardando_validacao' && (
                                            <div className="flex gap-2 pt-1">
                                                <button
                                                    onClick={() => handleResolveEvent(ev.id, 'validado')}
                                                    className="px-2.5 py-1 rounded bg-emerald-600 text-white text-[10px] font-bold flex items-center gap-1"
                                                >
                                                    <CheckCircle size={11} /> Confirmar Impacto
                                                </button>
                                                <button
                                                    onClick={() => handleResolveEvent(ev.id, 'descartado')}
                                                    className="px-2.5 py-1 rounded bg-slate-200 dark:bg-slate-700 text-[10px] font-bold"
                                                >
                                                    Descartar
                                                </button>
                                            </div>
                                        )}
                                    </div>
                                ))
                            )}
                        </div>
                    </div>
                )}

                {/* Trilha de Auditoria */}
                <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-5 space-y-3">
                    <h3 className="text-xs font-black uppercase text-slate-500 flex items-center gap-1.5">
                        <History size={14} /> Trilha de Auditoria Recente
                    </h3>
                    {auditLogs.length === 0 ? (
                        <p className="text-xs text-slate-400">Nenhum registro de auditoria ainda.</p>
                    ) : (
                        <div className="divide-y divide-slate-100 dark:divide-slate-700 text-xs">
                            {auditLogs.map((log) => (
                                <div key={log.id} className="py-2 flex items-center justify-between gap-2">
                                    <div>
                                        <span className="font-black uppercase text-indigo-600">{log.acao}</span> em <span className="font-semibold">{log.entidade}</span>
                                    </div>
                                    <span className="text-[11px] text-slate-400">{new Date(log.criado_em).toLocaleString('pt-BR')}</span>
                                </div>
                            ))}
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
}
