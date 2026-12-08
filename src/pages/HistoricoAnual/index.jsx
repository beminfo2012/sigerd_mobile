import React, { useState, useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import {
    ArrowLeft, Calendar, BarChart3, TrendingUp, Layers, RefreshCw,
    ClipboardCheck, AlertTriangle, ShieldAlert, FileText, MapPin, Download, Printer
} from 'lucide-react';
import {
    ResponsiveContainer, BarChart, Bar, XAxis, YAxis, CartesianGrid,
    Tooltip, Legend, LineChart, Line
} from 'recharts';
import { useExercicio } from '../../contexts/ExercicioContext';
import { useTenant } from '../../contexts/TenantContext';
import { exercicioReportService } from '../../services/exercicioReportService';

const HistoricoAnual = () => {
    const navigate = useNavigate();
    const { exercicio, setExercicio, currentDefaultExercicio } = useExercicio();
    const { tenant } = useTenant();

    const [loading, setLoading] = useState(true);
    const [datasets, setDatasets] = useState(null);
    const [selectedFocusYear, setSelectedFocusYear] = useState(() =>
        exercicio === 'todos' ? currentDefaultExercicio : Number(exercicio)
    );

    useEffect(() => {
        if (exercicio !== 'todos') {
            setSelectedFocusYear(Number(exercicio));
        }
    }, [exercicio]);

    const loadData = async () => {
        setLoading(true);
        try {
            const res = await exercicioReportService.fetchAllHistoricalDatasets();
            setDatasets(res);
        } catch (e) {
            console.error('[HistoricoAnual] Erro ao carregar histórico:', e);
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        loadData();
    }, [tenant?.id]);

    const comparison = useMemo(() => {
        if (!datasets) return [];
        return exercicioReportService.buildComparisonSummary(datasets);
    }, [datasets]);

    const analytics = useMemo(() => {
        if (!datasets) return null;
        return exercicioReportService.buildYearAnalytics(datasets, selectedFocusYear);
    }, [datasets, selectedFocusYear]);

    const handleExportAnnualStructure = () => {
        if (!datasets) return;
        const payload = exercicioReportService.buildAnnualReportPayload(datasets, selectedFocusYear);
        const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `relatorio_anual_compdec_${selectedFocusYear}.json`;
        a.click();
        URL.revokeObjectURL(url);
    };

    return (
        <div className="min-h-screen bg-slate-50 dark:bg-slate-900 text-slate-800 dark:text-slate-100 pb-24">
            {/* Header */}
            <div className="bg-white dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700 sticky top-0 z-20 px-4 md:px-8 py-4 shadow-sm">
                <div className="max-w-7xl mx-auto flex flex-col md:flex-row md:items-center justify-between gap-4">
                    <div className="flex items-center gap-3">
                        <button
                            onClick={() => navigate(-1)}
                            className="p-2 rounded-xl bg-slate-100 dark:bg-slate-700 hover:bg-slate-200 dark:hover:bg-slate-600 transition-colors"
                            title="Voltar"
                        >
                            <ArrowLeft size={18} />
                        </button>
                        <div>
                            <div className="flex items-center gap-2 flex-wrap">
                                <h1 className="text-lg md:text-xl font-black tracking-tight uppercase text-slate-900 dark:text-white">
                                    Histórico e Indicadores Anuais
                                </h1>
                                <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300 uppercase">
                                    {tenant?.nome_curto || tenant?.nome || 'COMPDEC'}
                                </span>
                            </div>
                            <p className="text-xs text-slate-500 dark:text-slate-400">
                                Comparativo entre exercícios, evolução temporal e preparação do Relatório Anual da Defesa Civil
                            </p>
                        </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                        <select
                            value={selectedFocusYear}
                            onChange={(e) => {
                                const yr = Number(e.target.value);
                                setSelectedFocusYear(yr);
                                setExercicio(yr);
                            }}
                            className="px-3 py-2 rounded-xl text-xs font-bold bg-slate-100 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 text-slate-800 dark:text-white"
                        >
                            {(datasets?.availableYears || [2026, 2027]).map((y) => (
                                <option key={y} value={y}>
                                    Análise Detalhada: {y}
                                </option>
                            ))}
                        </select>

                        <button
                            onClick={loadData}
                            disabled={loading}
                            className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold bg-slate-100 dark:bg-slate-700 hover:bg-slate-200 dark:hover:bg-slate-600 transition-colors"
                        >
                            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
                            Atualizar
                        </button>

                        <button
                            onClick={handleExportAnnualStructure}
                            disabled={loading || !datasets}
                            className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold bg-blue-600 hover:bg-blue-700 text-white transition-colors shadow-sm"
                            title="Exportar estrutura de dados do Relatório Anual da Defesa Civil"
                        >
                            <Download size={14} />
                            Estrutura Relatório Anual
                        </button>

                        <button
                            onClick={() => navigate(`/historico-anual/imprimir?ano=${selectedFocusYear}`)}
                            className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold bg-slate-800 dark:bg-slate-600 hover:bg-slate-900 text-white transition-colors"
                        >
                            <Printer size={14} />
                            Imprimir Relatório
                        </button>
                    </div>
                </div>
            </div>

            <div className="max-w-7xl mx-auto px-4 md:px-8 py-6 space-y-6">
                {loading ? (
                    <div className="flex flex-col items-center justify-center py-24 gap-3">
                        <div className="w-10 h-10 border-4 border-blue-600 border-t-transparent rounded-full animate-spin" />
                        <span className="text-xs font-bold uppercase tracking-widest text-slate-400">
                            Consolidando histórico multi-exercício...
                        </span>
                    </div>
                ) : (
                    <>
                        {/* Tabela Comparativa Entre Exercícios */}
                        <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-sm overflow-hidden">
                            <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-700 flex items-center justify-between">
                                <div className="flex items-center gap-2">
                                    <Layers size={18} className="text-blue-600" />
                                    <h2 className="text-sm font-black uppercase tracking-wide">
                                        Quadro Comparativo Entre Exercícios
                                    </h2>
                                </div>
                                <span className="text-[11px] text-slate-400 font-semibold">
                                    Valores calculados diretamente dos registros reais
                                </span>
                            </div>

                            <div className="overflow-x-auto">
                                <table className="w-full text-left text-xs">
                                    <thead className="bg-slate-50 dark:bg-slate-900/50 text-slate-500 dark:text-slate-400 uppercase font-black">
                                        <tr>
                                            <th className="px-5 py-3">Indicador</th>
                                            {comparison.map((row) => (
                                                <th key={row.year} className="px-5 py-3 text-right">
                                                    {row.year}
                                                </th>
                                            ))}
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100 dark:divide-slate-700 font-medium">
                                        <tr>
                                            <td className="px-5 py-3 font-bold flex items-center gap-2">
                                                <ClipboardCheck size={14} className="text-blue-500" /> Vistorias Técnicas
                                            </td>
                                            {comparison.map((r) => (
                                                <td key={r.year} className="px-5 py-3 text-right font-black text-slate-800 dark:text-white">
                                                    {r.vistorias}
                                                </td>
                                            ))}
                                        </tr>
                                        <tr>
                                            <td className="px-5 py-3 font-bold flex items-center gap-2">
                                                <AlertTriangle size={14} className="text-amber-500" /> Ocorrências Operacionais
                                            </td>
                                            {comparison.map((r) => (
                                                <td key={r.year} className="px-5 py-3 text-right font-black text-slate-800 dark:text-white">
                                                    {r.ocorrencias}
                                                </td>
                                            ))}
                                        </tr>
                                        <tr>
                                            <td className="px-5 py-3 font-bold flex items-center gap-2">
                                                <ShieldAlert size={14} className="text-rose-500" /> Interdições Emitidas no Ano
                                            </td>
                                            {comparison.map((r) => (
                                                <td key={r.year} className="px-5 py-3 text-right font-black text-slate-800 dark:text-white">
                                                    {r.interdicoes}
                                                </td>
                                            ))}
                                        </tr>
                                        <tr>
                                            <td className="px-5 py-3 font-bold flex items-center gap-2 text-slate-500 dark:text-slate-400">
                                                <Calendar size={14} className="text-orange-500" /> Interdições Vigentes de Anos Anteriores
                                            </td>
                                            {comparison.map((r) => (
                                                <td key={r.year} className="px-5 py-3 text-right font-bold text-orange-600 dark:text-orange-400">
                                                    {r.interdicoesVigentesAnteriores}
                                                </td>
                                            ))}
                                        </tr>
                                        <tr>
                                            <td className="px-5 py-3 font-bold flex items-center gap-2">
                                                <FileText size={14} className="text-indigo-500" /> Eventos REDAP
                                            </td>
                                            {comparison.map((r) => (
                                                <td key={r.year} className="px-5 py-3 text-right font-black text-slate-800 dark:text-white">
                                                    {r.redap}
                                                </td>
                                            ))}
                                        </tr>
                                        <tr>
                                            <td className="px-5 py-3 font-bold">Desalojados / Desabrigados Registrados</td>
                                            {comparison.map((r) => (
                                                <td key={r.year} className="px-5 py-3 text-right font-bold text-slate-700 dark:text-slate-300">
                                                    {r.desalojados} / {r.desabrigados}
                                                </td>
                                            ))}
                                        </tr>
                                    </tbody>
                                </table>
                            </div>
                        </div>

                        {/* Gráficos: Comparativo Anual + Evolução Mensal */}
                        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                            <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-5 shadow-sm">
                                <div className="flex items-center gap-2 mb-4">
                                    <BarChart3 size={18} className="text-blue-600" />
                                    <h3 className="text-sm font-black uppercase tracking-wide">
                                        Comparativo Multi-Exercício
                                    </h3>
                                </div>
                                <div className="h-72">
                                    <ResponsiveContainer width="100%" height="100%">
                                        <BarChart data={comparison}>
                                            <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                                            <XAxis dataKey="year" tick={{ fontSize: 12 }} />
                                            <YAxis allowDecimals={false} tick={{ fontSize: 12 }} />
                                            <Tooltip />
                                            <Legend />
                                            <Bar dataKey="vistorias" name="Vistorias" fill="#2563eb" radius={[4, 4, 0, 0]} />
                                            <Bar dataKey="ocorrencias" name="Ocorrências" fill="#f59e0b" radius={[4, 4, 0, 0]} />
                                            <Bar dataKey="interdicoes" name="Interdições" fill="#e11d48" radius={[4, 4, 0, 0]} />
                                            <Bar dataKey="redap" name="REDAP" fill="#6366f1" radius={[4, 4, 0, 0]} />
                                        </BarChart>
                                    </ResponsiveContainer>
                                </div>
                            </div>

                            <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-5 shadow-sm">
                                <div className="flex items-center gap-2 mb-4">
                                    <TrendingUp size={18} className="text-emerald-600" />
                                    <h3 className="text-sm font-black uppercase tracking-wide">
                                        Evolução Temporal Mensal ({selectedFocusYear})
                                    </h3>
                                </div>
                                <div className="h-72">
                                    <ResponsiveContainer width="100%" height="100%">
                                        <LineChart data={analytics?.monthly || []}>
                                            <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                                            <XAxis dataKey="mes" tick={{ fontSize: 11 }} />
                                            <YAxis allowDecimals={false} tick={{ fontSize: 12 }} />
                                            <Tooltip />
                                            <Legend />
                                            <Line type="monotone" dataKey="vistorias" name="Vistorias" stroke="#2563eb" strokeWidth={2.5} dot={{ r: 3 }} />
                                            <Line type="monotone" dataKey="ocorrencias" name="Ocorrências" stroke="#f59e0b" strokeWidth={2.5} dot={{ r: 3 }} />
                                            <Line type="monotone" dataKey="interdicoes" name="Interdições" stroke="#e11d48" strokeWidth={2.5} dot={{ r: 3 }} />
                                        </LineChart>
                                    </ResponsiveContainer>
                                </div>
                            </div>
                        </div>

                        {/* Distribuições do Exercício Selecionado */}
                        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                            <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-5 shadow-sm">
                                <h3 className="text-xs font-black uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-3">
                                    Tipologias de Vistorias ({selectedFocusYear})
                                </h3>
                                {analytics?.tipologiasVistorias?.length ? (
                                    <div className="space-y-2.5">
                                        {analytics.tipologiasVistorias.slice(0, 8).map((item) => (
                                            <div key={item.label} className="flex items-center justify-between text-xs">
                                                <span className="truncate pr-2 font-medium">{item.label}</span>
                                                <span className="font-black px-2 py-0.5 rounded-md bg-blue-50 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300">
                                                    {item.count}
                                                </span>
                                            </div>
                                        ))}
                                    </div>
                                ) : (
                                    <p className="text-xs text-slate-400">Sem vistorias registradas em {selectedFocusYear}.</p>
                                )}
                            </div>

                            <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-5 shadow-sm">
                                <h3 className="text-xs font-black uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-3">
                                    Ocorrências por COBRADE / Tipo ({selectedFocusYear})
                                </h3>
                                {analytics?.cobradeOcorrencias?.length ? (
                                    <div className="space-y-2.5">
                                        {analytics.cobradeOcorrencias.slice(0, 8).map((item) => (
                                            <div key={item.label} className="flex items-center justify-between text-xs">
                                                <span className="truncate pr-2 font-medium">{item.label}</span>
                                                <span className="font-black px-2 py-0.5 rounded-md bg-amber-50 dark:bg-amber-900/30 text-amber-700 dark:text-amber-300">
                                                    {item.count}
                                                </span>
                                            </div>
                                        ))}
                                    </div>
                                ) : (
                                    <p className="text-xs text-slate-400">Sem ocorrências registradas em {selectedFocusYear}.</p>
                                )}
                            </div>

                            <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-5 shadow-sm">
                                <h3 className="text-xs font-black uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-3 flex items-center gap-1.5">
                                    <MapPin size={13} className="text-rose-500" />
                                    Distribuição Geográfica ({selectedFocusYear})
                                </h3>
                                {analytics?.distribuicaoGeografica?.length ? (
                                    <div className="space-y-2.5">
                                        {analytics.distribuicaoGeografica.slice(0, 8).map((item) => (
                                            <div key={item.label} className="flex items-center justify-between text-xs">
                                                <span className="truncate pr-2 font-medium">{item.label}</span>
                                                <span className="font-black px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-200">
                                                    {item.count}
                                                </span>
                                            </div>
                                        ))}
                                    </div>
                                ) : (
                                    <p className="text-xs text-slate-400">Sem registros geográficos em {selectedFocusYear}.</p>
                                )}
                            </div>
                        </div>
                    </>
                )}
            </div>
        </div>
    );
};

export default HistoricoAnual;
