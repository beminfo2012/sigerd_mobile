import React, { useState, useEffect, useMemo } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
    ArrowLeft, Search, Filter, List, LayoutGrid, ExternalLink, FileText,
    Sparkles, ShieldCheck, AlertTriangle, ChevronLeft, ChevronRight, Plus, Loader2
} from 'lucide-react';
import { nortisService } from '../../services/nortisService';
import { nortisIaService } from '../../services/nortisIaService';
import {
    NORTIS_CATEGORIAS,
    NORTIS_TIPOS_DOCUMENTAIS,
    NORTIS_SITUACOES,
    NORTIS_NIVEIS_CONFIANCA,
} from '../../utils/nortisDocumentProcessor';

const GROUP_LABELS = {
    legislacao: 'Legislação',
    normas_tecnicas: 'Normas Técnicas',
    manuais: 'Manuais e Orientações',
    institucionais: 'Documentos Institucionais',
    outros: 'Outros Materiais de Referência',
};

const getGroupForTipo = (tipo) => {
    const found = NORTIS_TIPOS_DOCUMENTAIS.find((t) => t.value === tipo);
    return found?.grupo || 'outros';
};

export default function NortisSearch() {
    const navigate = useNavigate();
    const [searchParams] = useSearchParams();

    const [termo, setTermo] = useState(() => searchParams.get('q') || '');
    const [filters, setFilters] = useState({
        tipo: '',
        ambito: '',
        situacao: searchParams.get('situacao') || '',
        area_tematica: '',
        nivel_confianca: '',
    });
    const [viewMode, setViewMode] = useState('cards'); // 'cards' | 'list'
    const [groupByType, setGroupByType] = useState(true);
    const [page, setPage] = useState(1);
    const pageSize = 20;

    const [loading, setLoading] = useState(true);
    const [errorMsg, setErrorMsg] = useState('');
    const [items, setItems] = useState([]);
    const [total, setTotal] = useState(0);
    const [chunkMatches, setChunkMatches] = useState([]);

    // Análise IA ancorada no acervo
    const [aiLoading, setAiLoading] = useState(false);
    const [aiResult, setAiResult] = useState(null);

    const runSearch = async (targetPage = page) => {
        setLoading(true);
        setErrorMsg('');
        try {
            const res = await nortisService.searchAdvanced({
                termo,
                ...filters,
                page: targetPage,
                pageSize,
            });
            setItems(res.items || []);
            setTotal(res.total || 0);
            setChunkMatches(res.chunkMatches || []);
        } catch (err) {
            console.error('[NortisSearch] Erro:', err);
            setErrorMsg('Não foi possível consultar o acervo no momento.');
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        runSearch(1);
        setPage(1);
    }, [filters]);

    const handleSearchSubmit = (e) => {
        e.preventDefault();
        setPage(1);
        setAiResult(null);
        runSearch(1);
    };

    const handleAskIA = async () => {
        if (!termo.trim()) return;
        setAiLoading(true);
        try {
            const chunks = chunkMatches.length > 0
                ? chunkMatches
                : items.slice(0, 6).map((d) => ({
                    norma_id: d.id,
                    pagina_inicial: 1,
                    dispositivo_ref: 'Ementa',
                    conteudo: `${d.ementa || ''}\n${(d.texto_integral || '').slice(0, 900)}`,
                }));
            const res = await nortisIaService.perguntarComEvidencias({
                pergunta: termo.trim(),
                chunks,
                documentos: items,
            });
            setAiResult(res);
        } catch (err) {
            console.error(err);
        } finally {
            setAiLoading(false);
        }
    };

    const groupedItems = useMemo(() => {
        if (!groupByType) return { todos: items };
        return items.reduce((acc, item) => {
            const g = getGroupForTipo(item.tipo);
            if (!acc[g]) acc[g] = [];
            acc[g].push(item);
            return acc;
        }, {});
    }, [items, groupByType]);

    const chunkByNorma = useMemo(() => {
        const map = new Map();
        chunkMatches.forEach((c) => {
            if (!map.has(c.norma_id)) map.set(c.norma_id, c);
        });
        return map;
    }, [chunkMatches]);

    const totalPages = Math.max(1, Math.ceil(total / pageSize));

    return (
        <div className="min-h-screen bg-slate-50 dark:bg-slate-900 text-slate-800 dark:text-slate-100 pb-20">
            <header className="bg-white dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700 p-4 sticky top-0 z-10 shadow-sm">
                <div className="max-w-7xl mx-auto flex flex-col md:flex-row md:items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                        <button
                            onClick={() => navigate('/nortis')}
                            className="p-2 -ml-2 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-full transition-colors"
                        >
                            <ArrowLeft size={20} />
                        </button>
                        <div>
                            <h1 className="text-lg font-black text-slate-900 dark:text-white">
                                Biblioteca e Pesquisa Inteligente — NORTIS
                            </h1>
                            <p className="text-xs text-slate-500">
                                Busca textual, filtros por categoria/vigência, trechos com página e análise ancorada
                            </p>
                        </div>
                    </div>

                    <div className="flex items-center gap-2">
                        <button
                            onClick={() => setViewMode((m) => (m === 'cards' ? 'list' : 'cards'))}
                            className="px-3 py-2 rounded-xl text-xs font-bold bg-slate-100 dark:bg-slate-700 hover:bg-slate-200 flex items-center gap-1.5"
                        >
                            {viewMode === 'cards' ? <List size={14} /> : <LayoutGrid size={14} />}
                            {viewMode === 'cards' ? 'Lista' : 'Cartões'}
                        </button>
                        <button
                            onClick={() => navigate('/nortis/novo')}
                            className="px-3 py-2 rounded-xl text-xs font-black bg-indigo-600 hover:bg-indigo-700 text-white flex items-center gap-1.5"
                        >
                            <Plus size={14} /> Incorporar Documento
                        </button>
                    </div>
                </div>
            </header>

            <div className="max-w-7xl mx-auto p-4 md:p-6 space-y-5">
                {/* Barra de Pesquisa + Botão IA */}
                <form onSubmit={handleSearchSubmit} className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-4 shadow-sm space-y-3">
                    <div className="flex flex-col md:flex-row gap-2">
                        <div className="relative flex-1">
                            <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                            <input
                                type="text"
                                value={termo}
                                onChange={(e) => setTermo(e.target.value)}
                                placeholder="Ex: Quais dispositivos tratam das atribuições municipais na proteção e defesa civil? Ou número da norma..."
                                className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-sm"
                            />
                        </div>
                        <button
                            type="submit"
                            className="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black uppercase tracking-wide"
                        >
                            Pesquisar
                        </button>
                        <button
                            type="button"
                            onClick={handleAskIA}
                            disabled={aiLoading || !termo.trim()}
                            className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black flex items-center justify-center gap-1.5 disabled:opacity-50"
                        >
                            {aiLoading ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
                            Analisar com IA
                        </button>
                    </div>

                    {/* Filtros Avançados */}
                    <div className="grid grid-cols-2 md:grid-cols-5 gap-2 pt-2 border-t border-slate-100 dark:border-slate-700">
                        <select
                            value={filters.area_tematica}
                            onChange={(e) => setFilters((f) => ({ ...f, area_tematica: e.target.value }))}
                            className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-600 bg-slate-50 dark:bg-slate-900 text-xs"
                        >
                            <option value="">Todas as Categorias</option>
                            {NORTIS_CATEGORIAS.map((c) => <option key={c} value={c}>{c}</option>)}
                        </select>

                        <select
                            value={filters.tipo}
                            onChange={(e) => setFilters((f) => ({ ...f, tipo: e.target.value }))}
                            className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-600 bg-slate-50 dark:bg-slate-900 text-xs"
                        >
                            <option value="">Todos os Tipos</option>
                            {NORTIS_TIPOS_DOCUMENTAIS.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
                        </select>

                        <select
                            value={filters.ambito}
                            onChange={(e) => setFilters((f) => ({ ...f, ambito: e.target.value }))}
                            className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-600 bg-slate-50 dark:bg-slate-900 text-xs"
                        >
                            <option value="">Todas as Esferas</option>
                            <option value="federal">Federal</option>
                            <option value="estadual">Estadual</option>
                            <option value="municipal">Municipal</option>
                            <option value="institucional">Institucional</option>
                        </select>

                        <select
                            value={filters.situacao}
                            onChange={(e) => setFilters((f) => ({ ...f, situacao: e.target.value }))}
                            className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-600 bg-slate-50 dark:bg-slate-900 text-xs"
                        >
                            <option value="">Todas as Situações</option>
                            {Object.entries(NORTIS_SITUACOES).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
                        </select>

                        <select
                            value={filters.nivel_confianca}
                            onChange={(e) => setFilters((f) => ({ ...f, nivel_confianca: e.target.value }))}
                            className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-600 bg-slate-50 dark:bg-slate-900 text-xs"
                        >
                            <option value="">Qualquer Confiança</option>
                            {Object.entries(NORTIS_NIVEIS_CONFIANCA).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
                        </select>
                    </div>
                </form>

                {/* Resposta da IA Ancorada no Acervo */}
                {aiResult && (
                    <div className="bg-white dark:bg-slate-800 rounded-2xl border-2 border-emerald-200 dark:border-emerald-800 p-5 space-y-4 shadow-sm">
                        <div className="flex items-center justify-between flex-wrap gap-2">
                            <div className="flex items-center gap-2">
                                <Sparkles size={18} className="text-emerald-600" />
                                <h2 className="text-sm font-black uppercase text-emerald-700 dark:text-emerald-300">
                                    Análise Documental Assistida (Citações Rastreáveis)
                                </h2>
                            </div>
                            <span className="text-[10px] font-bold px-2.5 py-1 rounded-full bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300">
                                {aiResult.base_suficiente ? 'Base documental localizada' : 'Base documental insuficiente'}
                            </span>
                        </div>

                        {aiResult.texto_literal && (
                            <div className="bg-slate-50 dark:bg-slate-900 p-3.5 rounded-xl border border-slate-200 dark:border-slate-700">
                                <div className="text-[10px] font-black uppercase text-slate-500 mb-1">1. O que os documentos determinam (Texto Literal)</div>
                                <p className="text-xs whitespace-pre-line font-serif text-slate-700 dark:text-slate-300">{aiResult.texto_literal}</p>
                            </div>
                        )}

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                            <div className="bg-indigo-50/50 dark:bg-indigo-900/20 p-3.5 rounded-xl border border-indigo-100 dark:border-indigo-800">
                                <div className="text-[10px] font-black uppercase text-indigo-600 mb-1">2. Síntese / Interpretação Assistida</div>
                                <p className="text-xs text-slate-700 dark:text-slate-300">{aiResult.sintese_interpretacao}</p>
                            </div>
                            <div className="bg-emerald-50/50 dark:bg-emerald-900/20 p-3.5 rounded-xl border border-emerald-100 dark:border-emerald-800">
                                <div className="text-[10px] font-black uppercase text-emerald-600 mb-1">3. Relação com a Consulta</div>
                                <p className="text-xs text-slate-700 dark:text-slate-300">{aiResult.relacao_com_consulta}</p>
                            </div>
                        </div>

                        {aiResult.citacoes?.length > 0 && (
                            <div className="space-y-2">
                                <div className="text-[10px] font-black uppercase text-slate-500">Fontes e Dispositivos Citados</div>
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                                    {aiResult.citacoes.map((c, idx) => (
                                        <button
                                            key={idx}
                                            type="button"
                                            onClick={() => c.norma_id && navigate(`/nortis/visualizar/${c.norma_id}`)}
                                            className="text-left p-3 rounded-xl border border-slate-200 dark:border-slate-700 hover:border-indigo-400 transition-colors bg-slate-50 dark:bg-slate-900"
                                        >
                                            <div className="text-xs font-black text-indigo-700 dark:text-indigo-300">
                                                {c.titulo} — {c.dispositivo} (Pág. {c.pagina || 1})
                                            </div>
                                            <p className="text-[11px] text-slate-600 dark:text-slate-400 line-clamp-2 mt-1">{c.trecho}</p>
                                        </button>
                                    ))}
                                </div>
                            </div>
                        )}

                        {aiResult.limitacoes?.length > 0 && (
                            <div className="text-[11px] text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-900/20 p-2.5 rounded-lg">
                                {aiResult.limitacoes.join(' • ')}
                            </div>
                        )}

                        <p className="text-[10px] text-slate-400 italic">{aiResult.aviso_responsabilidade}</p>
                    </div>
                )}

                {/* Resultados */}
                {errorMsg ? (
                    <div className="bg-rose-50 border border-rose-200 text-rose-700 p-4 rounded-xl text-xs font-bold">{errorMsg}</div>
                ) : loading ? (
                    <div className="flex flex-col items-center justify-center py-20 gap-3">
                        <Loader2 size={28} className="animate-spin text-indigo-600" />
                        <span className="text-xs font-bold text-slate-400 uppercase tracking-widest">Consultando acervo...</span>
                    </div>
                ) : items.length === 0 ? (
                    <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-12 text-center space-y-2">
                        <FileText size={32} className="mx-auto text-slate-300" />
                        <p className="text-sm font-bold text-slate-600 dark:text-slate-300">Nenhum documento encontrado para os filtros atuais.</p>
                        <p className="text-xs text-slate-400">Ajuste os termos de pesquisa ou incorpore um novo documento ao acervo.</p>
                    </div>
                ) : (
                    <div className="space-y-6">
                        <div className="flex items-center justify-between text-xs text-slate-500">
                            <span>Exibindo <strong>{items.length}</strong> de <strong>{total}</strong> documentos</span>
                            <label className="flex items-center gap-1.5 cursor-pointer font-semibold">
                                <input
                                    type="checkbox"
                                    checked={groupByType}
                                    onChange={(e) => setGroupByType(e.target.checked)}
                                />
                                Agrupar por categoria documental
                            </label>
                        </div>

                        {Object.entries(groupedItems).map(([groupKey, groupList]) => (
                            <div key={groupKey} className="space-y-3">
                                {groupByType && (
                                    <h3 className="text-xs font-black uppercase tracking-wider text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-700 pb-1">
                                        {GROUP_LABELS[groupKey] || 'Documentos'} ({groupList.length})
                                    </h3>
                                )}

                                <div className={viewMode === 'cards' ? 'grid grid-cols-1 md:grid-cols-2 gap-4' : 'space-y-2'}>
                                    {groupList.map((doc) => {
                                        const chunk = chunkByNorma.get(doc.id);
                                        const sitInfo = NORTIS_SITUACOES[doc.situacao] || NORTIS_SITUACOES.nao_verificado;
                                        const confInfo = NORTIS_NIVEIS_CONFIANCA[doc.nivel_confianca] || NORTIS_NIVEIS_CONFIANCA.origem_nao_confirmada;
                                        const titulo = doc.titulo_oficial || `${(doc.tipo || 'Doc').toUpperCase()} Nº ${doc.numero || 'S/N'}${doc.ano ? `/${doc.ano}` : ''}`;

                                        return (
                                            <div
                                                key={doc.id}
                                                onClick={() => navigate(`/nortis/visualizar/${doc.id}`)}
                                                className="cursor-pointer bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 p-4 hover:border-indigo-400 transition-all shadow-sm space-y-2"
                                            >
                                                <div className="flex items-start justify-between gap-2">
                                                    <h4 className="font-black text-sm text-slate-900 dark:text-white leading-snug">{titulo}</h4>
                                                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-700 shrink-0">
                                                        {sitInfo.label}
                                                    </span>
                                                </div>

                                                <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                                                    <span className={`px-2 py-0.5 rounded-full border font-bold ${confInfo.badge}`}>{confInfo.label}</span>
                                                    {doc.area_tematica && (
                                                        <span className="px-2 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-900/30 text-indigo-700 dark:text-indigo-300 font-semibold">
                                                            {doc.area_tematica}
                                                        </span>
                                                    )}
                                                    {doc.ambito && (
                                                        <span className="px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-700 uppercase font-bold">
                                                            {doc.ambito}
                                                        </span>
                                                    )}
                                                </div>

                                                <p className="text-xs text-slate-600 dark:text-slate-300 line-clamp-2">
                                                    {chunk ? chunk.conteudo : doc.ementa}
                                                </p>

                                                {chunk && (
                                                    <div className="text-[11px] bg-indigo-50/70 dark:bg-indigo-900/20 text-indigo-800 dark:text-indigo-300 px-2.5 py-1.5 rounded-lg">
                                                        <strong>{chunk.dispositivo_ref || 'Trecho'}</strong> • Pág. {chunk.pagina_inicial || 1} — Potencialmente pertinente (requer avaliação do responsável)
                                                    </div>
                                                )}

                                                <div className="flex items-center justify-between pt-1 text-[11px] text-slate-400">
                                                    <span>{doc.orgao_emissor || 'Órgão não informado'}</span>
                                                    {doc.url_fonte_oficial && (
                                                        <span className="flex items-center gap-1 text-indigo-600 font-semibold">
                                                            <ExternalLink size={11} /> Fonte Oficial
                                                        </span>
                                                    )}
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>
                            </div>
                        ))}

                        {/* Paginação */}
                        {totalPages > 1 && (
                            <div className="flex items-center justify-center gap-2 pt-4">
                                <button
                                    disabled={page <= 1}
                                    onClick={() => { const p = page - 1; setPage(p); runSearch(p); }}
                                    className="p-2 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 disabled:opacity-40"
                                >
                                    <ChevronLeft size={16} />
                                </button>
                                <span className="text-xs font-bold">Página {page} de {totalPages}</span>
                                <button
                                    disabled={page >= totalPages}
                                    onClick={() => { const p = page + 1; setPage(p); runSearch(p); }}
                                    className="p-2 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 disabled:opacity-40"
                                >
                                    <ChevronRight size={16} />
                                </button>
                            </div>
                        )}
                    </div>
                )}
            </div>
        </div>
    );
}
