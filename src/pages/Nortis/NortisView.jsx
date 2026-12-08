import React, { useState, useEffect } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
    ArrowLeft, ExternalLink, FileText, Download, Calendar, Edit2,
    ShieldCheck, Sparkles, History, BookOpen, Lock, Loader2, Archive
} from 'lucide-react';
import { nortisService } from '../../services/nortisService';
import { nortisIaService } from '../../services/nortisIaService';
import { toast } from '../../components/ToastNotification';
import { NORTIS_SITUACOES, NORTIS_NIVEIS_CONFIANCA } from '../../utils/nortisDocumentProcessor';

export default function NortisView() {
    const navigate = useNavigate();
    const { id } = useParams();

    const [loading, setLoading] = useState(true);
    const [norma, setNorma] = useState(null);
    const [chunks, setChunks] = useState([]);
    const [versions, setVersions] = useState([]);
    const [citations, setCitations] = useState([]);
    const [fileUrl, setFileUrl] = useState(null);
    const [activeTab, setActiveTab] = useState('documento'); // 'documento' | 'ia' | 'historico'

    // IA sobre documento individual
    const [question, setQuestion] = useState('');
    const [aiLoading, setAiLoading] = useState(false);
    const [aiAnswer, setAiAnswer] = useState(null);

    // Validação rápida
    const [validating, setValidating] = useState(false);

    useEffect(() => {
        if (id) loadAll(id);
    }, [id]);

    const loadAll = async (normaId) => {
        try {
            setLoading(true);
            const [doc, ch, ver, cit] = await Promise.all([
                nortisService.getById(normaId),
                nortisService.getChunks(normaId),
                nortisService.getVersions(normaId),
                nortisService.getInternalCitations(normaId),
            ]);
            setNorma(doc);
            setChunks(ch);
            setVersions(ver);
            setCitations(cit);
            if (doc?.arquivo_pdf_path) {
                const url = await nortisService.getFileUrl(doc.arquivo_pdf_path);
                setFileUrl(url);
            }
        } catch (error) {
            toast.error('Erro', 'Falha ao carregar documento.');
            console.error(error);
        } finally {
            setLoading(false);
        }
    };

    const handleValidate = async (situacao) => {
        if (!norma) return;
        setValidating(true);
        try {
            const updated = await nortisService.validateNorma(norma.id, {
                situacao,
                nivel_confianca: norma.nivel_confianca || 'fonte_oficial_confirmada',
                status_validacao: 'validado',
            });
            setNorma(updated);
            toast.success('Validado', `Situação atualizada para "${NORTIS_SITUACOES[situacao]?.label || situacao}".`);
        } catch (err) {
            toast.error('Erro', 'Não foi possível validar o documento.');
        } finally {
            setValidating(false);
        }
    };

    const handleArchive = async () => {
        if (!norma) return;
        try {
            const res = await nortisService.archiveOrDelete(norma.id);
            toast.success(
                res.archived ? 'Arquivado' : 'Excluído',
                res.archived
                    ? 'Documento arquivado com preservação histórica porque já é citado em relatórios.'
                    : 'Documento removido do acervo.'
            );
            navigate('/nortis/busca');
        } catch (err) {
            toast.error('Erro', 'Falha ao arquivar/excluir documento.');
        }
    };

    const handleAskDocumentIA = async (e) => {
        e.preventDefault();
        if (!question.trim() || !norma) return;
        setAiLoading(true);
        try {
            const docChunks = chunks.length > 0
                ? chunks
                : [{
                    norma_id: norma.id,
                    pagina_inicial: 1,
                    dispositivo_ref: 'Texto Integral',
                    conteudo: `${norma.ementa || ''}\n${(norma.texto_integral || '').slice(0, 6000)}`,
                }];
            const res = await nortisIaService.perguntarComEvidencias({
                pergunta: question.trim(),
                chunks: docChunks,
                documentos: [norma],
            });
            setAiAnswer(res);
        } catch (err) {
            toast.error('Erro', err.message || 'Falha na análise.');
        } finally {
            setAiLoading(false);
        }
    };

    if (loading) {
        return (
            <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-900">
                <Loader2 className="animate-spin text-indigo-600" size={32} />
            </div>
        );
    }

    if (!norma) {
        return (
            <div className="min-h-screen flex flex-col items-center justify-center bg-slate-50 dark:bg-slate-900 p-6 text-center">
                <p className="font-bold text-slate-600 dark:text-slate-300">Documento não encontrado.</p>
                <button onClick={() => navigate('/nortis/busca')} className="mt-3 text-xs font-bold text-indigo-600 underline">
                    Voltar para a biblioteca
                </button>
            </div>
        );
    }

    const titulo = norma.titulo_oficial || `${(norma.tipo || 'Doc').toUpperCase()} Nº ${norma.numero || 'S/N'}${norma.ano ? `/${norma.ano}` : ''}`;
    const sitInfo = NORTIS_SITUACOES[norma.situacao] || NORTIS_SITUACOES.nao_verificado;
    const confInfo = NORTIS_NIVEIS_CONFIANCA[norma.nivel_confianca] || NORTIS_NIVEIS_CONFIANCA.origem_nao_confirmada;

    return (
        <div className="min-h-screen bg-slate-50 dark:bg-slate-900 text-slate-800 dark:text-slate-100 pb-20">
            <header className="bg-white dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700 p-4 sticky top-0 z-10 shadow-sm">
                <div className="max-w-6xl mx-auto flex flex-col md:flex-row md:items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                        <button
                            onClick={() => navigate(-1)}
                            className="p-2 -ml-2 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-full transition-colors"
                        >
                            <ArrowLeft size={20} />
                        </button>
                        <div>
                            <h1 className="text-base md:text-lg font-black text-slate-900 dark:text-white leading-tight">{titulo}</h1>
                            <div className="flex flex-wrap items-center gap-2 mt-1 text-[11px]">
                                <span className="px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-700 font-bold">{sitInfo.label}</span>
                                <span className={`px-2 py-0.5 rounded-full border font-bold ${confInfo.badge}`}>{confInfo.label}</span>
                                <span className="text-slate-500">Versão {norma.versao_atual || 1}</span>
                                {norma.ultima_verificacao_vigencia && (
                                    <span className="text-slate-400">
                                        Verificado em {new Date(norma.ultima_verificacao_vigencia).toLocaleDateString('pt-BR')}
                                    </span>
                                )}
                            </div>
                        </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                        {norma.url_fonte_oficial && (
                            <a
                                href={norma.url_fonte_oficial}
                                target="_blank"
                                rel="noreferrer"
                                className="px-3 py-1.5 rounded-xl text-xs font-bold bg-slate-100 dark:bg-slate-700 hover:bg-slate-200 flex items-center gap-1.5"
                            >
                                <ExternalLink size={13} /> Fonte Oficial
                            </a>
                        )}
                        {fileUrl && !norma.restrito_direitos_autorais && (
                            <a
                                href={fileUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="px-3 py-1.5 rounded-xl text-xs font-bold bg-indigo-50 text-indigo-700 hover:bg-indigo-100 flex items-center gap-1.5"
                            >
                                <Download size={13} /> PDF Original
                            </a>
                        )}
                        <button
                            onClick={() => navigate(`/nortis/editar/${norma.id}`)}
                            className="px-3 py-1.5 rounded-xl text-xs font-bold bg-slate-800 text-white hover:bg-slate-900 flex items-center gap-1.5"
                        >
                            <Edit2 size={13} /> Editar
                        </button>
                        <button
                            onClick={handleArchive}
                            className="px-3 py-1.5 rounded-xl text-xs font-bold bg-rose-50 text-rose-700 hover:bg-rose-100 flex items-center gap-1.5"
                        >
                            <Archive size={13} /> Arquivar
                        </button>
                    </div>
                </div>
            </header>

            <div className="max-w-6xl mx-auto p-4 md:p-6 space-y-5">
                {/* Governança e Validação */}
                <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
                    <div className="text-xs space-y-1">
                        <p className="font-bold text-slate-700 dark:text-slate-200">{norma.ementa}</p>
                        <div className="flex flex-wrap gap-3 text-[11px] text-slate-500">
                            <span>Órgão: <strong>{norma.orgao_emissor || 'Não informado'}</strong></span>
                            <span>Esfera: <strong className="uppercase">{norma.ambito || '-'}</strong></span>
                            <span>Extração: <strong>{norma.qualidade_extracao || 'media'}</strong></span>
                            <span>Escopo: <strong className="uppercase">{norma.escopo_acesso || 'municipal'}</strong></span>
                        </div>
                        {norma.restrito_direitos_autorais && (
                            <p className="text-[11px] text-amber-700 dark:text-amber-300 flex items-center gap-1 font-bold">
                                <Lock size={12} /> Documento protegido por direitos autorais ({norma.licenca_info || 'redistribuição restrita'}).
                            </p>
                        )}
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                        <button
                            disabled={validating}
                            onClick={() => handleValidate('vigente')}
                            className="px-3 py-1.5 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white flex items-center gap-1"
                        >
                            <ShieldCheck size={14} /> Confirmar Vigência
                        </button>
                        <button
                            disabled={validating}
                            onClick={() => handleValidate('revogada')}
                            className="px-3 py-1.5 rounded-xl text-xs font-bold bg-rose-100 text-rose-700 hover:bg-rose-200"
                        >
                            Marcar Revogada
                        </button>
                    </div>
                </div>

                {/* Abas */}
                <div className="flex gap-2 border-b border-slate-200 dark:border-slate-700">
                    <button
                        onClick={() => setActiveTab('documento')}
                        className={`px-4 py-2 text-xs font-black uppercase border-b-2 transition-colors ${
                            activeTab === 'documento' ? 'border-indigo-600 text-indigo-600' : 'border-transparent text-slate-500'
                        }`}
                    >
                        <FileText size={13} className="inline mr-1" /> Documento & Trechos ({chunks.length})
                    </button>
                    <button
                        onClick={() => setActiveTab('ia')}
                        className={`px-4 py-2 text-xs font-black uppercase border-b-2 transition-colors ${
                            activeTab === 'ia' ? 'border-indigo-600 text-indigo-600' : 'border-transparent text-slate-500'
                        }`}
                    >
                        <Sparkles size={13} className="inline mr-1" /> Perguntar à IA sobre o Documento
                    </button>
                    <button
                        onClick={() => setActiveTab('historico')}
                        className={`px-4 py-2 text-xs font-black uppercase border-b-2 transition-colors ${
                            activeTab === 'historico' ? 'border-indigo-600 text-indigo-600' : 'border-transparent text-slate-500'
                        }`}
                    >
                        <History size={13} className="inline mr-1" /> Versões ({versions.length}) & Citações ({citations.length})
                    </button>
                </div>

                {activeTab === 'documento' && (
                    <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
                        <div className="lg:col-span-2 bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-5">
                            <h3 className="text-xs font-black uppercase text-slate-400 mb-3">Texto Extraído / Integral</h3>
                            {norma.restrito_direitos_autorais ? (
                                <div className="p-6 rounded-xl bg-amber-50 dark:bg-amber-900/20 border border-amber-200 text-xs text-amber-800 dark:text-amber-300">
                                    Conteúdo integral protegido por direitos autorais. Consulte os metadados, a ementa e o link oficial da fonte.
                                </div>
                            ) : norma.texto_integral ? (
                                <pre className="whitespace-pre-wrap font-sans text-xs leading-relaxed text-slate-700 dark:text-slate-300">
                                    {norma.texto_integral}
                                </pre>
                            ) : (
                                <p className="text-xs text-slate-400">Nenhum texto extraído disponível. Consulte o arquivo PDF original.</p>
                            )}
                        </div>

                        <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-5 space-y-3">
                            <h3 className="text-xs font-black uppercase text-slate-400">Trechos Indexados por Página</h3>
                            {chunks.length === 0 ? (
                                <p className="text-xs text-slate-400">Sem trechos indexados para este documento.</p>
                            ) : (
                                <div className="space-y-2.5 max-h-[600px] overflow-y-auto pr-1">
                                    {chunks.map((c) => (
                                        <div key={c.id} className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs space-y-1">
                                            <div className="font-black text-indigo-600 dark:text-indigo-400">
                                                {c.dispositivo_ref || 'Trecho'} • Pág. {c.pagina_inicial}
                                            </div>
                                            <p className="text-[11px] text-slate-600 dark:text-slate-300 line-clamp-4">{c.conteudo}</p>
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>
                    </div>
                )}

                {activeTab === 'ia' && (
                    <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-5 space-y-4">
                        <form onSubmit={handleAskDocumentIA} className="flex flex-col md:flex-row gap-2">
                            <input
                                type="text"
                                value={question}
                                onChange={(e) => setQuestion(e.target.value)}
                                placeholder="Faça uma pergunta específica sobre este documento..."
                                className="flex-1 px-3 py-2.5 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-sm"
                            />
                            <button
                                type="submit"
                                disabled={aiLoading || !question.trim()}
                                className="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black flex items-center justify-center gap-1.5 disabled:opacity-50"
                            >
                                {aiLoading ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
                                Analisar Documento
                            </button>
                        </form>

                        {aiAnswer && (
                            <div className="space-y-3 pt-2">
                                {aiAnswer.texto_literal && (
                                    <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700">
                                        <div className="text-[10px] font-black uppercase text-slate-500 mb-1">Texto Literal</div>
                                        <p className="text-xs whitespace-pre-line font-serif">{aiAnswer.texto_literal}</p>
                                    </div>
                                )}
                                <div className="p-3.5 rounded-xl bg-indigo-50/60 dark:bg-indigo-900/20 border border-indigo-100 dark:border-indigo-800">
                                    <div className="text-[10px] font-black uppercase text-indigo-600 mb-1">Síntese Assistida</div>
                                    <p className="text-xs">{aiAnswer.sintese_interpretacao}</p>
                                </div>
                                <div className="p-3.5 rounded-xl bg-emerald-50/60 dark:bg-emerald-900/20 border border-emerald-100 dark:border-emerald-800">
                                    <div className="text-[10px] font-black uppercase text-emerald-600 mb-1">Relação com a Pergunta</div>
                                    <p className="text-xs">{aiAnswer.relacao_com_consulta}</p>
                                </div>
                                <p className="text-[10px] text-slate-400 italic">{aiAnswer.aviso_responsabilidade}</p>
                            </div>
                        )}
                    </div>
                )}

                {activeTab === 'historico' && (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                        <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-5 space-y-3">
                            <h3 className="text-xs font-black uppercase text-slate-500 flex items-center gap-1.5">
                                <History size={14} /> Histórico de Versões
                            </h3>
                            {versions.length === 0 ? (
                                <p className="text-xs text-slate-400">Versão inicial ativa (v{norma.versao_atual || 1}).</p>
                            ) : (
                                versions.map((v) => (
                                    <div key={v.id} className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs">
                                        <div className="font-black">Versão {v.versao} — {new Date(v.criado_em).toLocaleDateString('pt-BR')}</div>
                                        <p className="text-[11px] text-slate-500 mt-0.5">{v.observacao_alteracao || 'Atualização registrada'}</p>
                                    </div>
                                ))
                            )}
                        </div>

                        <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-5 space-y-3">
                            <h3 className="text-xs font-black uppercase text-slate-500 flex items-center gap-1.5">
                                <BookOpen size={14} /> Fundamentações em Relatórios do SIGERD
                            </h3>
                            {citations.length === 0 ? (
                                <p className="text-xs text-slate-400">Este documento ainda não foi citado em relatórios.</p>
                            ) : (
                                citations.map((c) => (
                                    <div key={c.id} className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs space-y-1">
                                        <div className="font-black uppercase text-indigo-600">
                                            {c.modulo_origem} • Versão {c.versao_citada || 1} {c.pagina_citada ? `• Pág. ${c.pagina_citada}` : ''}
                                        </div>
                                        {c.dispositivo_citado && <div className="font-semibold">{c.dispositivo_citado}</div>}
                                        {c.trecho_snapshot && <p className="text-[11px] text-slate-500 line-clamp-2">{c.trecho_snapshot}</p>}
                                    </div>
                                ))
                            )}
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
}
