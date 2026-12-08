import React, { useState, useEffect } from 'react';
import { Routes, Route, useNavigate } from 'react-router-dom';
import {
    Book, Search, Plus, ArrowLeft, ShieldCheck, Activity, Settings,
    Sparkles, Radio, BookOpen, Clock, AlertTriangle, FileText
} from 'lucide-react';
import NortisSearch from './NortisSearch';
import NortisForm from './NortisForm';
import NortisView from './NortisView';
import NortisRevisaoRapida from './NortisRevisaoRapida';
import NortisCrawlerDashboard from './NortisCrawlerDashboard';
import NortisConfiguracoes from './NortisConfiguracoes';
import NortisFundamentacoes from './NortisFundamentacoes';
import NortisMonitoramento from './NortisMonitoramento';
import { nortisService } from '../../services/nortisService';

const NortisMenu = () => {
    const navigate = useNavigate();
    const [quickQuery, setQuickQuery] = useState('');
    const [stats, setStats] = useState({
        totalNormas: 0,
        validadas: 0,
        aguardandoValidacao: 0,
        alertasMonitoramento: 0,
        fundamentacoes: 0,
        recentes: [],
        pendentesList: [],
        categoriasTop: [],
    });

    useEffect(() => {
        nortisService.getStats().then(setStats).catch(() => {});
    }, []);

    const handleQuickSearch = (e) => {
        e.preventDefault();
        navigate(`/nortis/busca${quickQuery.trim() ? `?q=${encodeURIComponent(quickQuery.trim())}` : ''}`);
    };

    return (
        <div className="flex flex-col h-full bg-slate-50 dark:bg-slate-900 min-h-screen pb-20">
            <header className="bg-white dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700 p-4 sticky top-0 z-10 shadow-sm">
                <div className="max-w-7xl mx-auto flex flex-col md:flex-row md:items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                        <button
                            onClick={() => navigate('/')}
                            className="p-2 -ml-2 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-full transition-colors text-slate-600 dark:text-slate-400 shrink-0"
                        >
                            <ArrowLeft size={22} />
                        </button>
                        <div>
                            <div className="flex items-center gap-2">
                                <h1 className="text-xl font-black text-slate-800 dark:text-white leading-tight">
                                    NORTIS
                                </h1>
                                <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase bg-indigo-100 text-indigo-700 dark:bg-indigo-900/50 dark:text-indigo-300">
                                    Inteligência Normativa e Técnica
                                </span>
                            </div>
                            <p className="text-xs text-slate-500 dark:text-slate-400">
                                Biblioteca documental, pesquisa rastreável, análise assistida por IA e fundamentação de relatórios
                            </p>
                        </div>
                    </div>

                    <button
                        onClick={() => navigate('/nortis/novo')}
                        className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black flex items-center gap-1.5 w-fit"
                    >
                        <Plus size={15} /> Incorporar Documento
                    </button>
                </div>
            </header>

            <main className="max-w-7xl mx-auto w-full flex-1 p-4 md:p-6 space-y-6">
                {/* Pesquisa em Destaque */}
                <form
                    onSubmit={handleQuickSearch}
                    className="bg-gradient-to-r from-indigo-700 via-indigo-800 to-slate-900 rounded-2xl p-6 text-white shadow-md space-y-4"
                >
                    <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-indigo-200">
                        <Sparkles size={14} /> Pesquisa Inteligente no Acervo Normativo e Técnico
                    </div>
                    <div className="flex flex-col md:flex-row gap-2.5">
                        <div className="relative flex-1">
                            <Search size={18} className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" />
                            <input
                                type="text"
                                value={quickQuery}
                                onChange={(e) => setQuickQuery(e.target.value)}
                                placeholder="Descreva uma situação concreta ou pesquise por lei, norma técnica, órgão ou assunto..."
                                className="w-full pl-11 pr-4 py-3 rounded-xl bg-white text-slate-900 text-sm shadow-sm focus:outline-none"
                            />
                        </div>
                        <button
                            type="submit"
                            className="px-6 py-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs uppercase tracking-wider shrink-0"
                        >
                            Pesquisar
                        </button>
                    </div>
                </form>

                {/* Indicadores Reais do Acervo */}
                <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
                    <div className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 p-4">
                        <div className="text-[10px] font-black uppercase text-slate-400">Total no Acervo</div>
                        <div className="text-2xl font-black text-slate-900 dark:text-white mt-1">{stats.totalNormas}</div>
                    </div>
                    <div className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 p-4">
                        <div className="text-[10px] font-black uppercase text-emerald-600">Validados / Vigentes</div>
                        <div className="text-2xl font-black text-emerald-600 mt-1">{stats.validadas}</div>
                    </div>
                    <div className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 p-4">
                        <div className="text-[10px] font-black uppercase text-amber-600">Aguardando Validação</div>
                        <div className="text-2xl font-black text-amber-600 mt-1">{stats.aguardandoValidacao}</div>
                    </div>
                    <div className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 p-4">
                        <div className="text-[10px] font-black uppercase text-rose-600">Alertas de Atualização</div>
                        <div className="text-2xl font-black text-rose-600 mt-1">{stats.alertasMonitoramento}</div>
                    </div>
                    <div className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 p-4 col-span-2 md:col-span-1">
                        <div className="text-[10px] font-black uppercase text-indigo-600">Fundamentações</div>
                        <div className="text-2xl font-black text-indigo-600 mt-1">{stats.fundamentacoes}</div>
                    </div>
                </div>

                {/* Navegação das Áreas Integradas */}
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                    <button
                        onClick={() => navigate('/nortis/busca')}
                        className="flex flex-col text-left p-5 bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 shadow-sm hover:border-indigo-400 transition-all"
                    >
                        <div className="p-2.5 bg-indigo-50 dark:bg-indigo-900/30 rounded-xl text-indigo-600 w-fit mb-3">
                            <Book size={22} />
                        </div>
                        <h3 className="font-black text-sm">Biblioteca & Pesquisa</h3>
                        <p className="text-xs text-slate-500 mt-1">Consulta avançada, trechos por página e análise por IA</p>
                    </button>

                    <button
                        onClick={() => navigate('/nortis/novo')}
                        className="flex flex-col text-left p-5 bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 shadow-sm hover:border-indigo-400 transition-all"
                    >
                        <div className="p-2.5 bg-emerald-50 dark:bg-emerald-900/30 rounded-xl text-emerald-600 w-fit mb-3">
                            <Plus size={22} />
                        </div>
                        <h3 className="font-black text-sm">Incorporar Documento</h3>
                        <p className="text-xs text-slate-500 mt-1">Upload PDF, pré-visualização, SHA-256 e extração indexada</p>
                    </button>

                    <button
                        onClick={() => navigate('/nortis/fundamentacoes')}
                        className="flex flex-col text-left p-5 bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 shadow-sm hover:border-indigo-400 transition-all"
                    >
                        <div className="p-2.5 bg-sky-50 dark:bg-sky-900/30 rounded-xl text-sky-600 w-fit mb-3">
                            <BookOpen size={22} />
                        </div>
                        <h3 className="font-black text-sm">Fundamentações Utilizadas</h3>
                        <p className="text-xs text-slate-500 mt-1">Referências incorporadas em vistorias e relatórios</p>
                    </button>

                    <button
                        onClick={() => navigate('/nortis/monitoramento')}
                        className="flex flex-col text-left p-5 bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 shadow-sm hover:border-indigo-400 transition-all"
                    >
                        <div className="p-2.5 bg-amber-50 dark:bg-amber-900/30 rounded-xl text-amber-600 w-fit mb-3">
                            <Radio size={22} />
                        </div>
                        <h3 className="font-black text-sm">Monitoramento & Auditoria</h3>
                        <p className="text-xs text-slate-500 mt-1">Fontes oficiais, possíveis atualizações e logs</p>
                    </button>

                    <button
                        onClick={() => navigate('/nortis/revisao')}
                        className="flex flex-col text-left p-5 bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 shadow-sm hover:border-indigo-400 transition-all"
                    >
                        <div className="p-2.5 bg-teal-50 dark:bg-teal-900/30 rounded-xl text-teal-600 w-fit mb-3">
                            <ShieldCheck size={22} />
                        </div>
                        <h3 className="font-black text-sm">Revisão Rápida (Captura)</h3>
                        <p className="text-xs text-slate-500 mt-1">Curadoria de atos pré-capturados</p>
                    </button>

                    <button
                        onClick={() => navigate('/nortis/dashboard')}
                        className="flex flex-col text-left p-5 bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 shadow-sm hover:border-indigo-400 transition-all"
                    >
                        <div className="p-2.5 bg-blue-50 dark:bg-blue-900/30 rounded-xl text-blue-600 w-fit mb-3">
                            <Activity size={22} />
                        </div>
                        <h3 className="font-black text-sm">Dashboard do Crawler</h3>
                        <p className="text-xs text-slate-500 mt-1">Execuções de captura e status de fontes</p>
                    </button>

                    <button
                        onClick={() => navigate('/nortis/configuracoes')}
                        className="flex flex-col text-left p-5 bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 shadow-sm hover:border-indigo-400 transition-all"
                    >
                        <div className="p-2.5 bg-slate-100 dark:bg-slate-700 rounded-xl text-slate-600 dark:text-slate-300 w-fit mb-3">
                            <Settings size={22} />
                        </div>
                        <h3 className="font-black text-sm">Administração</h3>
                        <p className="text-xs text-slate-500 mt-1">Fontes, palavras-chave e exclusões</p>
                    </button>
                </div>

                {/* Painel de Recentes & Aguardando Validação */}
                <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                    <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-5 space-y-3">
                        <h3 className="text-xs font-black uppercase text-slate-500 flex items-center gap-1.5">
                            <Clock size={14} /> Adicionados Recentemente
                        </h3>
                        {stats.recentes.length === 0 ? (
                            <p className="text-xs text-slate-400">Nenhum documento cadastrado ainda.</p>
                        ) : (
                            stats.recentes.map((d) => (
                                <button
                                    key={d.id}
                                    onClick={() => navigate(`/nortis/visualizar/${d.id}`)}
                                    className="w-full text-left p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900 hover:bg-indigo-50 dark:hover:bg-indigo-900/20 text-xs transition-colors"
                                >
                                    <div className="font-bold truncate">{d.titulo_oficial || `${d.tipo?.toUpperCase()} ${d.numero}/${d.ano}`}</div>
                                    <div className="text-[11px] text-slate-400 truncate">{d.ementa}</div>
                                </button>
                            ))
                        )}
                    </div>

                    <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-5 space-y-3">
                        <h3 className="text-xs font-black uppercase text-amber-600 flex items-center gap-1.5">
                            <AlertTriangle size={14} /> Aguardando Validação
                        </h3>
                        {stats.pendentesList.length === 0 ? (
                            <p className="text-xs text-slate-400">Nenhum documento pendente de validação.</p>
                        ) : (
                            stats.pendentesList.map((d) => (
                                <button
                                    key={d.id}
                                    onClick={() => navigate(`/nortis/visualizar/${d.id}`)}
                                    className="w-full text-left p-2.5 rounded-xl bg-amber-50/60 dark:bg-amber-900/10 hover:bg-amber-100/70 text-xs transition-colors"
                                >
                                    <div className="font-bold truncate">{d.titulo_oficial || `${d.tipo?.toUpperCase()} ${d.numero}/${d.ano}`}</div>
                                    <div className="text-[11px] text-slate-500 truncate">{d.situacao || 'nao_verificado'}</div>
                                </button>
                            ))
                        )}
                    </div>

                    <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-5 space-y-3">
                        <h3 className="text-xs font-black uppercase text-slate-500 flex items-center gap-1.5">
                            <FileText size={14} /> Categorias Mais Utilizadas
                        </h3>
                        {stats.categoriasTop.length === 0 ? (
                            <p className="text-xs text-slate-400">Sem categorias contabilizadas ainda.</p>
                        ) : (
                            stats.categoriasTop.map((c) => (
                                <div key={c.nome} className="flex items-center justify-between text-xs py-1">
                                    <span className="truncate pr-2 font-medium">{c.nome}</span>
                                    <span className="px-2 py-0.5 rounded bg-indigo-50 dark:bg-indigo-900/30 text-indigo-700 dark:text-indigo-300 font-black">
                                        {c.total}
                                    </span>
                                </div>
                            ))
                        )}
                    </div>
                </div>
            </main>
        </div>
    );
};

export default function NortisModule() {
    return (
        <Routes>
            <Route path="/" element={<NortisMenu />} />
            <Route path="/busca" element={<NortisSearch />} />
            <Route path="/novo" element={<NortisForm />} />
            <Route path="/editar/:id" element={<NortisForm />} />
            <Route path="/visualizar/:id" element={<NortisView />} />
            <Route path="/revisao" element={<NortisRevisaoRapida />} />
            <Route path="/dashboard" element={<NortisCrawlerDashboard />} />
            <Route path="/configuracoes" element={<NortisConfiguracoes />} />
            <Route path="/fundamentacoes" element={<NortisFundamentacoes />} />
            <Route path="/monitoramento" element={<NortisMonitoramento />} />
        </Routes>
    );
}
