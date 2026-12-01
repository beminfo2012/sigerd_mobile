import React, { useState, useEffect } from 'react';
import { useParams } from 'react-router-dom';
import { Printer, X, AlertTriangle } from 'lucide-react';
import * as redapService from '../../services/redapService';
import * as redapV3 from '../../services/redapV3Service';
import { REDAP_REPORT_STATUS, formatBRL } from '../../utils/redapModelsConfig';

/**
 * Relatório Consolidado Municipal REDAP (Seção 11 & RF12 do Manual).
 * Consolida todos os dados dos relatórios APROVADOS (com opção explícita de prévia),
 * com numeração sequencial automática e rastreabilidade por secretaria de origem.
 */
const RedapConsolidatedPrint = () => {
    const { eventoId } = useParams();
    const [loading, setLoading] = useState(true);
    const [includePreview, setIncludePreview] = useState(false);
    const [event, setEvent] = useState(null);
    const [cons, setCons] = useState(null);

    const load = async (previewFlag) => {
        setLoading(true);
        const [events, data] = await Promise.all([
            redapService.getActiveEvents(),
            redapV3.getEventoConsolidado(eventoId, previewFlag),
        ]);
        const ev = (events || []).find(e => e.id === eventoId) || null;
        setEvent(ev);
        setCons(data);
        if (ev) document.title = `REDAP Consolidado - ${ev.nome_evento}`;
        setLoading(false);
    };

    useEffect(() => {
        load(includePreview);
    }, [eventoId, includePreview]);

    if (loading || !cons) return <div className="p-16 text-center text-xs font-bold">Consolidando relatórios...</div>;

    const pendentes = cons.relatoriosPendentes || [];
    const ativos = cons.relatoriosAtivos || [];
    const incluidosIds = new Set((cons.relatoriosIncluidos || []).map(r => r.id));

    const danosHumanosTotais = cons.danosHumanosTotais || [];
    const danosInfra = cons.danosInfraestrutura || [];
    const prejPub = cons.prejuizosPublicos || [];
    const prejPriv = cons.prejuizosPrivados || [];
    const acoes = cons.acoes || [];
    const anexos = cons.anexos || [];
    const obs = cons.observacoes || { danosHumanos: [], prejuizosPublicos: [], prejuizosPrivados: [] };

    const descPrejPub = prejPub.filter(p => p.descricao && p.descricao.trim());
    const descPrejPriv = prejPriv.filter(p => p.descricao && p.descricao.trim());

    // Relatórios legados incluídos que não possuem acoes_atuacao
    const legacyEquipes = (cons.equipes || []).filter(e => !acoes.some(a => a._origem?.relatorio_id === e._origem?.relatorio_id));
    const legacyRecursos = (cons.recursos || []).filter(r => !acoes.some(a => a._origem?.relatorio_id === r._origem?.relatorio_id));
    const legacyDespesas = (cons.despesas || []).filter(d => !acoes.some(a => a._origem?.relatorio_id === d._origem?.relatorio_id));

    let secNum = 0;
    const nextSec = () => {
        secNum += 1;
        return secNum;
    };

    return (
        <div className="min-h-screen bg-slate-100 print:bg-white p-6 print:p-0 text-slate-900 font-sans">
            <style>{`@media print { .no-print { display: none !important; } @page { margin: 14mm; size: A4; } * { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; } }`}</style>

            {/* Barra de Controle (não sai na impressão) */}
            <div className="no-print max-w-[210mm] mx-auto mb-3 space-y-2">
                <div className="flex flex-wrap justify-between items-center gap-3 bg-slate-900 text-white px-5 py-3 rounded-xl">
                    <div className="flex items-center gap-4 flex-wrap">
                        <span className="text-xs font-black uppercase">Consolidado Municipal REDAP</span>
                        <label className="flex items-center gap-1.5 text-[11px] font-semibold cursor-pointer">
                            <input
                                type="checkbox"
                                checked={includePreview}
                                onChange={(e) => setIncludePreview(e.target.checked)}
                                className="rounded accent-blue-500"
                            />
                            Incluir relatórios não aprovados (Prévia)
                        </label>
                    </div>
                    <div className="flex gap-2">
                        <button onClick={() => window.close()} className="px-3 py-1.5 rounded-lg bg-white/10 text-xs font-bold flex items-center gap-1"><X size={14} /> Fechar</button>
                        <button onClick={() => window.print()} className="px-4 py-1.5 rounded-lg bg-emerald-600 text-xs font-black flex items-center gap-1"><Printer size={14} /> Imprimir / PDF</button>
                    </div>
                </div>

                {!includePreview && pendentes.length > 0 && (
                    <div className="bg-amber-50 border border-amber-300 text-amber-900 px-4 py-3 rounded-xl flex items-start gap-2.5 text-xs">
                        <AlertTriangle size={16} className="shrink-0 mt-0.5 text-amber-600" />
                        <div>
                            <strong>Atenção:</strong> {pendentes.length} secretaria(s) convocada(s) ainda não foram aprovadas ({pendentes.map(p => p.secretaria_nome).join(', ')}) e não estão somadas nesta consolidação oficial.
                        </div>
                    </div>
                )}
            </div>

            <div className="max-w-[210mm] mx-auto bg-white p-10 print:p-0 shadow-xl print:shadow-none space-y-6 text-xs">
                {/* Cabeçalho Oficial */}
                <header className="border-b-2 border-[#0B1F3A] pb-4 flex items-center justify-between gap-4">
                    <img src="/logo_defesa_civil.png" alt="Defesa Civil" className="h-14 object-contain" />
                    <div className="text-center flex-1">
                        <div className="text-[11px] font-bold uppercase text-slate-600">Prefeitura Municipal de Santa Maria de Jetibá — ES</div>
                        <div className="text-sm font-black uppercase text-[#0B1F3A]">Relatório Consolidado Municipal — REDAP</div>
                        <div className="text-[10px] font-bold text-blue-700 uppercase mt-0.5">
                            {includePreview
                                ? 'PRÉVIA DE CONSOLIDAÇÃO (INCLUI RELATÓRIOS NÃO APROVADOS)'
                                : 'CONSOLIDAÇÃO OFICIAL (SOMENTE RELATÓRIOS APROVADOS)'}
                        </div>
                    </div>
                    <img src="/logo_prefeitura.png" alt="Prefeitura" className="h-14 object-contain" />
                </header>

                {/* Identificação do Evento */}
                <section>
                    <table className="w-full border-collapse border border-slate-300 text-[11px]">
                        <tbody>
                            <tr>
                                <td className="border border-slate-300 bg-slate-50 font-bold p-1.5 w-1/5">DESASTRE</td>
                                <td className="border border-slate-300 p-1.5 font-bold">{event?.nome_evento || '—'}</td>
                                <td className="border border-slate-300 bg-slate-50 font-bold p-1.5 w-1/5">COBRADE</td>
                                <td className="border border-slate-300 p-1.5">{event?.cobrade || '—'}</td>
                            </tr>
                            <tr>
                                <td className="border border-slate-300 bg-slate-50 font-bold p-1.5">SECRETARIAS INCLUÍDAS</td>
                                <td className="border border-slate-300 p-1.5 font-bold">
                                    {cons.relatoriosIncluidos.length} de {cons.relatoriosTotal} convocada(s)
                                    {pendentes.length > 0 && !includePreview ? ` (${pendentes.length} pendente(s))` : ''}
                                </td>
                                <td className="border border-slate-300 bg-slate-50 font-bold p-1.5">GERADO EM</td>
                                <td className="border border-slate-300 p-1.5">{new Date().toLocaleString('pt-BR')}</td>
                            </tr>
                        </tbody>
                    </table>
                </section>

                {/* 1. Quadro Resumo Financeiro e Operacional */}
                <section>
                    <h2 className="text-xs font-black uppercase text-[#0B1F3A] border-b border-slate-300 pb-1 mb-2">
                        {nextSec()}. Quadro Resumo Financeiro e Operacional Consolidado
                    </h2>
                    <table className="w-full border-collapse border border-slate-300 text-center text-[10px]">
                        <thead>
                            <tr className="bg-slate-100">
                                <th className="border border-slate-300 p-2">Danos Estimados</th>
                                <th className="border border-slate-300 p-2">Prejuízos Públicos</th>
                                <th className="border border-slate-300 p-2">Prejuízos Privados</th>
                                <th className="border border-slate-300 p-2">Total Geral (Danos + Prejuízos)</th>
                                <th className="border border-slate-300 p-2">Despesas de Atuação</th>
                            </tr>
                        </thead>
                        <tbody>
                            <tr className="font-black text-xs">
                                <td className="border border-slate-300 p-2">{formatBRL(cons.totais.totalValorDanos)}</td>
                                <td className="border border-slate-300 p-2">{formatBRL(cons.totais.totalValorPrejuizosPublicos)}</td>
                                <td className="border border-slate-300 p-2">{formatBRL(cons.totais.totalValorPrejuizosPrivados)}</td>
                                <td className="border border-slate-300 p-2 text-blue-800">{formatBRL(cons.totais.totalGeral)}</td>
                                <td className="border border-slate-300 p-2 text-emerald-700">
                                    {formatBRL(cons.totais.totalValorDespesas)}
                                    <div className="text-[9px] font-bold text-slate-500 mt-0.5">
                                        {cons.totais.totalServidores || 0} servidor(es)
                                    </div>
                                </td>
                            </tr>
                        </tbody>
                    </table>
                </section>

                {/* 2. Situação das Secretarias Convocadas */}
                <section>
                    <h2 className="text-xs font-black uppercase text-[#0B1F3A] border-b border-slate-300 pb-1 mb-2">
                        {nextSec()}. Situação das Secretarias Convocadas ({ativos.length})
                    </h2>
                    {ativos.length === 0 ? (
                        <p className="text-[11px] italic text-slate-500">Nenhuma secretaria convocada neste evento.</p>
                    ) : (
                        <table className="w-full border-collapse border border-slate-300 text-[10px]">
                            <thead>
                                <tr className="bg-slate-100">
                                    <th className="border border-slate-300 p-1.5 text-left">Secretaria / Órgão</th>
                                    <th className="border border-slate-300 p-1.5 text-left">Responsável</th>
                                    <th className="border border-slate-300 p-1.5 text-center w-28">Status</th>
                                    <th className="border border-slate-300 p-1.5 text-center w-28">Na Consolidação</th>
                                </tr>
                            </thead>
                            <tbody>
                                {ativos.map((r, idx) => {
                                    const st = REDAP_REPORT_STATUS[r.status] || REDAP_REPORT_STATUS.NAO_INICIADO;
                                    const included = incluidosIds.has(r.id);
                                    return (
                                        <tr key={r.id || idx}>
                                            <td className="border border-slate-300 p-1.5 font-bold">{r.secretaria_nome}</td>
                                            <td className="border border-slate-300 p-1.5">{r.responsavel_nome || '—'}</td>
                                            <td className="border border-slate-300 p-1.5 text-center font-bold">{st.label}</td>
                                            <td className={`border border-slate-300 p-1.5 text-center font-black ${included ? 'text-emerald-700' : 'text-amber-700'}`}>
                                                {included ? 'Incluída' : 'Não incluída'}
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    )}
                </section>

                {/* 3. Danos Humanos Consolidados */}
                <section>
                    <h2 className="text-xs font-black uppercase text-[#0B1F3A] border-b border-slate-300 pb-1 mb-2">
                        {nextSec()}. Danos Humanos Consolidados
                    </h2>
                    {danosHumanosTotais.length === 0 ? (
                        <p className="text-[11px] italic text-slate-500">Nenhum dano humano registrado nos relatórios incluídos.</p>
                    ) : (
                        <div className="space-y-2.5">
                            <table className="w-full border-collapse border border-slate-300 text-[10px]">
                                <thead>
                                    <tr className="bg-slate-100">
                                        <th className="border border-slate-300 p-1.5 text-left">Indicador de Dano Humano</th>
                                        <th className="border border-slate-300 p-1.5 text-left">Detalhamento por Secretaria</th>
                                        <th className="border border-slate-300 p-1.5 text-center w-24">Total</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {danosHumanosTotais.map((h, i) => (
                                        <tr key={i}>
                                            <td className="border border-slate-300 p-1.5 font-bold">{h.label}</td>
                                            <td className="border border-slate-300 p-1.5">
                                                {h.origens.map(o => `${o.secretaria_nome}: ${o.quantidade}`).join(' • ')}
                                            </td>
                                            <td className="border border-slate-300 p-1.5 text-center font-black text-xs">{h.total}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>

                            {obs.danosHumanos.length > 0 && (
                                <div className="border border-slate-300 bg-slate-50/70 p-2.5 text-[10px] space-y-1">
                                    <div className="font-black uppercase text-slate-600">Observações — Danos Humanos</div>
                                    {obs.danosHumanos.map((o, idx) => (
                                        <div key={idx}><strong>{o.secretaria_nome}:</strong> {o.texto}</div>
                                    ))}
                                </div>
                            )}
                        </div>
                    )}
                </section>

                {/* 4. Danos à Infraestrutura / Instalações */}
                <section>
                    <h2 className="text-xs font-black uppercase text-[#0B1F3A] border-b border-slate-300 pb-1 mb-2">
                        {nextSec()}. Danos à Infraestrutura / Instalações ({danosInfra.length} registro(s) — {formatBRL(cons.totais.totalValorDanos)})
                    </h2>
                    {danosInfra.length === 0 ? (
                        <p className="text-[11px] italic text-slate-500">Nenhum dano à infraestrutura consolidado.</p>
                    ) : (
                        <table className="w-full border-collapse border border-slate-300 text-[10px]">
                            <thead>
                                <tr className="bg-slate-100">
                                    <th className="border border-slate-300 p-1.5 text-left">Secretaria</th>
                                    <th className="border border-slate-300 p-1.5 text-left">Item / Categoria</th>
                                    <th className="border border-slate-300 p-1.5 text-center w-24">Danif. / Destr.</th>
                                    <th className="border border-slate-300 p-1.5 text-left">Localidade</th>
                                    <th className="border border-slate-300 p-1.5 text-right w-24">Valor Estimado</th>
                                </tr>
                            </thead>
                            <tbody>
                                {danosInfra.map((d, i) => (
                                    <tr key={i}>
                                        <td className="border border-slate-300 p-1.5 font-bold">{d._origem.secretaria_nome}</td>
                                        <td className="border border-slate-300 p-1.5">
                                            <div className="font-bold">{d.item}</div>
                                            {d.categoria && <div className="text-[9px] text-slate-500">{d.categoria}</div>}
                                            {d.descricao && <div className="text-[9px] text-slate-600 mt-0.5">{d.descricao}</div>}
                                        </td>
                                        <td className="border border-slate-300 p-1.5 text-center">
                                            {`${d.quantidade_danificada ?? '—'} / ${d.quantidade_destruida ?? '—'}`}
                                        </td>
                                        <td className="border border-slate-300 p-1.5">{d.localidade || '—'}</td>
                                        <td className="border border-slate-300 p-1.5 text-right font-bold">{formatBRL(d.valor_estimado)}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    )}
                </section>

                {/* 5. Prejuízos Econômicos Públicos */}
                <section>
                    <h2 className="text-xs font-black uppercase text-[#0B1F3A] border-b border-slate-300 pb-1 mb-2">
                        {nextSec()}. Prejuízos Econômicos Públicos ({prejPub.length} registro(s) — {formatBRL(cons.totais.totalValorPrejuizosPublicos)})
                    </h2>
                    {prejPub.length === 0 ? (
                        <p className="text-[11px] italic text-slate-500">Nenhum prejuízo econômico público consolidado.</p>
                    ) : (
                        <div className="space-y-2.5">
                            <table className="w-full border-collapse border border-slate-300 text-[10px]">
                                <thead>
                                    <tr className="bg-slate-100">
                                        <th className="border border-slate-300 p-1.5 text-left">Secretaria Origem</th>
                                        <th className="border border-slate-300 p-1.5 text-left">Serviço Público Essencial</th>
                                        <th className="border border-slate-300 p-1.5 text-left">Localidade</th>
                                        <th className="border border-slate-300 p-1.5 text-right w-24">Valor Estimado</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {prejPub.map((p, i) => (
                                        <tr key={i}>
                                            <td className="border border-slate-300 p-1.5 font-bold">{p._origem.secretaria_nome}</td>
                                            <td className="border border-slate-300 p-1.5">{p.servico}</td>
                                            <td className="border border-slate-300 p-1.5">{p.localidade || '—'}</td>
                                            <td className="border border-slate-300 p-1.5 text-right font-bold">{formatBRL(p.valor_estimado)}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>

                            {(descPrejPub.length > 0 || obs.prejuizosPublicos.length > 0) && (
                                <div className="border border-slate-300 bg-slate-50/70 p-2.5 text-[10px] space-y-1">
                                    <div className="font-black uppercase text-slate-600">Descrição / Observações — Prejuízos Públicos</div>
                                    {descPrejPub.map((p, idx) => (
                                        <div key={idx}><strong>{p._origem.secretaria_nome} ({p.servico}):</strong> {p.descricao}</div>
                                    ))}
                                    {obs.prejuizosPublicos.map((o, idx) => (
                                        <div key={`obs-${idx}`} className="pt-1 border-t border-slate-200">
                                            <strong>{o.secretaria_nome}:</strong> {o.texto}
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>
                    )}
                </section>

                {/* 6. Prejuízos Econômicos Privados */}
                <section>
                    <h2 className="text-xs font-black uppercase text-[#0B1F3A] border-b border-slate-300 pb-1 mb-2">
                        {nextSec()}. Prejuízos Econômicos Privados ({prejPriv.length} registro(s) — {formatBRL(cons.totais.totalValorPrejuizosPrivados)})
                    </h2>
                    {prejPriv.length === 0 ? (
                        <p className="text-[11px] italic text-slate-500">Nenhum prejuízo econômico privado consolidado.</p>
                    ) : (
                        <div className="space-y-2.5">
                            <table className="w-full border-collapse border border-slate-300 text-[10px]">
                                <thead>
                                    <tr className="bg-slate-100">
                                        <th className="border border-slate-300 p-1.5 text-left">Secretaria Origem</th>
                                        <th className="border border-slate-300 p-1.5 text-left">Setor / Atividade Privada</th>
                                        <th className="border border-slate-300 p-1.5 text-left">Localidade</th>
                                        <th className="border border-slate-300 p-1.5 text-right w-24">Valor Estimado</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {prejPriv.map((p, i) => (
                                        <tr key={i}>
                                            <td className="border border-slate-300 p-1.5 font-bold">{p._origem.secretaria_nome}</td>
                                            <td className="border border-slate-300 p-1.5">{p.servico}</td>
                                            <td className="border border-slate-300 p-1.5">{p.localidade || '—'}</td>
                                            <td className="border border-slate-300 p-1.5 text-right font-bold">{formatBRL(p.valor_estimado)}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>

                            {(descPrejPriv.length > 0 || obs.prejuizosPrivados.length > 0) && (
                                <div className="border border-slate-300 bg-slate-50/70 p-2.5 text-[10px] space-y-1">
                                    <div className="font-black uppercase text-slate-600">Descrição / Observações — Prejuízos Privados</div>
                                    {descPrejPriv.map((p, idx) => (
                                        <div key={idx}><strong>{p._origem.secretaria_nome} ({p.servico}):</strong> {p.descricao}</div>
                                    ))}
                                    {obs.prejuizosPrivados.map((o, idx) => (
                                        <div key={`obs-${idx}`} className="pt-1 border-t border-slate-200">
                                            <strong>{o.secretaria_nome}:</strong> {o.texto}
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>
                    )}
                </section>

                {/* 7. Atuação Integrada dos Órgãos */}
                <section>
                    <h2 className="text-xs font-black uppercase text-[#0B1F3A] border-b border-slate-300 pb-1 mb-2">
                        {nextSec()}. Atuação Integrada dos Órgãos (Despesas: {formatBRL(cons.totais.totalValorDespesas)} • {cons.totais.totalServidores || 0} servidor(es))
                    </h2>
                    {acoes.length === 0 && legacyEquipes.length === 0 && legacyRecursos.length === 0 && legacyDespesas.length === 0 ? (
                        <p className="text-[11px] italic text-slate-500">Nenhuma atuação operacional consolidada.</p>
                    ) : (
                        <div className="space-y-3">
                            {acoes.map((acao, idx) => {
                                const locs = Array.isArray(acao.localidades) ? acao.localidades : [];
                                const pessoas = Array.isArray(acao.pessoas) ? acao.pessoas : [];
                                const equips = Array.isArray(acao.equipamentos) ? acao.equipamentos : [];
                                const valores = Array.isArray(acao.valores) ? acao.valores : [];
                                const acaoServ = pessoas.reduce((s, p) => s + (parseInt(p.quantidade, 10) || 0), 0);
                                const acaoVal = valores.reduce((s, v) => s + (Number(v.valor) || 0), 0);
                                const isEmAndamento = acao.status_acao === 'EM_ANDAMENTO';
                                const periodoStr = acao.data_inicio
                                    ? `${acao.data_inicio.split('-').reverse().join('/')}${acao.data_fim ? ` a ${acao.data_fim.split('-').reverse().join('/')}` : ''}`
                                    : null;

                                return (
                                    <div key={acao.id || idx} className="border border-slate-300 rounded-lg overflow-hidden break-inside-avoid text-[10px]">
                                        <div className="bg-[#0B1F3A] text-white px-3 py-2 flex items-center justify-between gap-2">
                                            <div className="flex items-center gap-2 min-w-0">
                                                <span className="px-2 py-0.5 rounded bg-blue-500/30 text-blue-100 text-[9px] font-black uppercase shrink-0">
                                                    {acao._origem?.secretaria_nome}
                                                </span>
                                                <span className="font-black text-[11px] truncate">
                                                    {acao.titulo || `Ação ${idx + 1}`}
                                                </span>
                                            </div>
                                            <div className="flex items-center gap-2 shrink-0">
                                                {periodoStr && <span className="text-[9px] text-slate-200 font-bold">{periodoStr}</span>}
                                                <span className={`px-2 py-0.5 rounded text-[8.5px] font-black uppercase ${
                                                    isEmAndamento ? 'bg-amber-400 text-slate-900' : 'bg-emerald-400 text-slate-900'
                                                }`}>
                                                    {isEmAndamento ? 'Em andamento' : 'Realizada'}
                                                </span>
                                            </div>
                                        </div>

                                        <div className="grid grid-cols-3 border-b border-slate-300 bg-slate-50 text-center">
                                            <div className="p-1.5 border-r border-slate-300">
                                                <div className="text-[8.5px] font-bold uppercase text-slate-500">Servidores</div>
                                                <div className="text-xs font-black text-[#0B1F3A]">{acaoServ}</div>
                                            </div>
                                            <div className="p-1.5 border-r border-slate-300">
                                                <div className="text-[8.5px] font-bold uppercase text-slate-500">Equipamentos</div>
                                                <div className="text-xs font-black text-[#0B1F3A]">{equips.length} item(ns)</div>
                                            </div>
                                            <div className="p-1.5">
                                                <div className="text-[8.5px] font-bold uppercase text-slate-500">Custos</div>
                                                <div className="text-xs font-black text-emerald-700">{formatBRL(acaoVal)}</div>
                                            </div>
                                        </div>

                                        <div className="p-2.5 space-y-2 bg-white">
                                            {locs.length > 0 && (
                                                <div className="flex items-center flex-wrap gap-1">
                                                    <span className="text-[9px] font-black uppercase text-slate-500 mr-1">Localidades:</span>
                                                    {locs.map((loc, lIdx) => (
                                                        <span key={lIdx} className="px-2 py-0.5 rounded bg-blue-50 border border-blue-200 text-blue-900 font-bold text-[9px]">
                                                            {loc}
                                                        </span>
                                                    ))}
                                                </div>
                                            )}
                                            {acao.descricao_atividade && (
                                                <div className="border-l-2 border-[#0B1F3A] bg-slate-50 px-2.5 py-1 text-[9.5px] text-slate-800">
                                                    {acao.descricao_atividade}
                                                </div>
                                            )}
                                            {(pessoas.length > 0 || equips.length > 0) && (
                                                <div className="grid grid-cols-2 gap-2.5 text-[9.5px]">
                                                    <div>
                                                        <strong>Equipes:</strong>{' '}
                                                        {pessoas.length === 0 ? '—' : pessoas.map(p => `${p.descricao || 'Equipe'} (${p.quantidade || 0})`).join('; ')}
                                                    </div>
                                                    <div>
                                                        <strong>Equipamentos:</strong>{' '}
                                                        {equips.length === 0 ? '—' : equips.map(e => `${e.nome || e.tipo} (${e.quantidade || 0} ${e.unidade || 'un.'})`).join('; ')}
                                                    </div>
                                                </div>
                                            )}
                                            {valores.length > 0 && (
                                                <div className="text-[9.5px]">
                                                    <strong>Custos:</strong>{' '}
                                                    {valores.map(v => `${v.tipo_despesa || 'Despesa'}: ${formatBRL(v.valor)} (${v.fonte})`).join('; ')}
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                );
                            })}

                            {/* Compatibilidade com relatórios legados sem acoes_atuacao */}
                            {(legacyEquipes.length > 0 || legacyRecursos.length > 0 || legacyDespesas.length > 0) && (
                                <div className="border border-slate-300 p-2.5 space-y-1.5 text-[10px]">
                                    <div className="font-black uppercase text-slate-600">Outros Registros de Atuação</div>
                                    {legacyEquipes.length > 0 && (
                                        <div><strong>Equipes:</strong> {legacyEquipes.map(e => `${e._origem.secretaria_nome} — ${e.tipo_acao} (${e.quantidade_servidores} serv.)`).join('; ')}</div>
                                    )}
                                    {legacyRecursos.length > 0 && (
                                        <div><strong>Equipamentos:</strong> {legacyRecursos.map(r => `${r._origem.secretaria_nome} — ${r.nome} (${r.quantidade} ${r.unidade})`).join('; ')}</div>
                                    )}
                                    {legacyDespesas.length > 0 && (
                                        <div><strong>Despesas:</strong> {legacyDespesas.map(d => `${d._origem.secretaria_nome} — ${d.tipo_despesa}: ${formatBRL(d.valor)}`).join('; ')}</div>
                                    )}
                                </div>
                            )}
                        </div>
                    )}
                </section>

                {/* 8. Relatório Fotográfico Consolidado */}
                {anexos.length > 0 && (
                    <section>
                        <h2 className="text-xs font-black uppercase text-[#0B1F3A] border-b border-slate-300 pb-1 mb-2">
                            {nextSec()}. Relatório Fotográfico Consolidado ({anexos.length})
                        </h2>
                        <div className="grid grid-cols-2 gap-3">
                            {anexos.map((a, i) => (
                                <div key={i} className="border border-slate-300 p-2 break-inside-avoid">
                                    <div className="text-[9px] font-black uppercase text-blue-700 mb-1">{a._origem?.secretaria_nome}</div>
                                    {a.url_preview && <img src={a.url_preview} alt={a.descricao || 'Foto'} className="w-full h-36 object-cover mb-1.5" />}
                                    <div className="text-[10px] font-bold">{a.descricao || a.nome_arquivo}</div>
                                    <div className="text-[9px] text-slate-500">
                                        {a.data_foto ? new Date(a.data_foto).toLocaleDateString('pt-BR') : ''}
                                        {a.latitude ? ` • GPS: ${Number(a.latitude).toFixed(5)}, ${Number(a.longitude).toFixed(5)}` : ''}
                                    </div>
                                </div>
                            ))}
                        </div>
                    </section>
                )}

                <footer className="border-t border-slate-300 pt-3 text-center text-[9px] text-slate-500">
                    COMPDEC / SIGERD — Santa Maria de Jetibá/ES • Consolidação Municipal REDAP • Gerado em {new Date().toLocaleString('pt-BR')}
                </footer>
            </div>
        </div>
    );
};

export default RedapConsolidatedPrint;
