import React, { useState, useEffect } from 'react';
import { useParams } from 'react-router-dom';
import { AlertTriangle } from 'lucide-react';
import PrintLayout from '../../components/PrintLayout';
import { getActiveTenantSync } from '../../services/tenantService';
import * as redapService from '../../services/redapService';
import * as redapV3 from '../../services/redapV3Service';
import { buscarValoracoesParaRedap, consolidarValoracoesRedap } from '../../services/redap/integracoes/refprecos/refprecosAdapter';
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
    const [refprecosCons, setRefprecosCons] = useState(null);

    const load = async (previewFlag) => {
        setLoading(true);
        const [events, data, refRes] = await Promise.all([
            redapService.getActiveEvents(),
            redapV3.getEventoConsolidado(eventoId, previewFlag),
            buscarValoracoesParaRedap({ tenantId: getActiveTenantSync()?.id, eventoId }),
        ]);
        const ev = (events || []).find(e => e.id === eventoId) || null;
        setEvent(ev);
        setCons(data);
        setRefprecosCons(consolidarValoracoesRedap(refRes?.valoracoes || []));
        if (ev) document.title = `REDAP Consolidado - ${ev.nome_evento}`;
        setLoading(false);
    };

    useEffect(() => {
        load(includePreview);
    }, [eventoId, includePreview]);

    if (loading || !cons) {
        return <PrintLayout isLoading={true} documentTitle="REDAP Consolidado" reportTitle="Relatório Consolidado Municipal — REDAP" />;
    }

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

    const previewCheckbox = (
        <label className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-200 cursor-pointer bg-white/5 border border-white/10 px-3 py-1.5 rounded-xl">
            <input
                type="checkbox"
                checked={includePreview}
                onChange={(e) => setIncludePreview(e.target.checked)}
                className="rounded accent-blue-500"
            />
            Incluir não aprovados (Prévia)
        </label>
    );

    const pendingBanner = (
        <div className="space-y-2">
            <div className="lg:hidden flex justify-center">
                <label className="flex items-center gap-2 text-xs font-bold text-slate-700 bg-white border border-slate-200 px-4 py-2 rounded-xl shadow-sm cursor-pointer">
                    <input
                        type="checkbox"
                        checked={includePreview}
                        onChange={(e) => setIncludePreview(e.target.checked)}
                        className="rounded accent-blue-600"
                    />
                    Incluir relatórios não aprovados (Prévia)
                </label>
            </div>
            {!includePreview && pendentes.length > 0 && (
                <div className="bg-amber-50 border border-amber-300 text-amber-900 px-4 py-3 rounded-xl flex items-start gap-2.5 text-xs shadow-sm">
                    <AlertTriangle size={16} className="shrink-0 mt-0.5 text-amber-600" />
                    <div>
                        <strong>Atenção:</strong> {pendentes.length} secretaria(s) convocada(s) ainda não foram aprovadas ({pendentes.map(p => p.secretaria_nome).join(', ')}) e não estão somadas nesta consolidação oficial.
                    </div>
                </div>
            )}
        </div>
    );

    return (
        <PrintLayout
            documentTitle={event ? `REDAP Consolidado - ${event.nome_evento}` : 'REDAP Consolidado'}
            reportTitle="Relatório Consolidado Municipal — REDAP"
            subtitle={
                includePreview
                    ? 'PRÉVIA DE CONSOLIDAÇÃO (INCLUI RELATÓRIOS NÃO APROVADOS)'
                    : 'CONSOLIDAÇÃO OFICIAL (SOMENTE RELATÓRIOS APROVADOS)'
            }
            toolbarExtras={previewCheckbox}
            topBanner={pendingBanner}
        >
            <div className="space-y-6 text-xs text-slate-900 font-sans">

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
                                    <th className="border border-slate-300 p-1.5 text-center w-20">Danificadas</th>
                                    <th className="border border-slate-300 p-1.5 text-center w-20">Destruídas</th>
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
                                        <td className="border border-slate-300 p-1.5 text-center font-bold">
                                            {d.quantidade_danificada !== null && d.quantidade_danificada !== undefined && d.quantidade_danificada !== '' ? d.quantidade_danificada : '—'}
                                        </td>
                                        <td className="border border-slate-300 p-1.5 text-center font-bold">
                                            {d.quantidade_destruida !== null && d.quantidade_destruida !== undefined && d.quantidade_destruida !== '' ? d.quantidade_destruida : '—'}
                                        </td>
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

                {/* Valorações Referenciadas (Módulo Referenciais de Preços) */}
                {refprecosCons && (refprecosCons.validadas.length > 0 || (includePreview && refprecosCons.nao_validadas.length > 0)) && (
                    <section>
                        <h2 className="text-xs font-black uppercase text-[#0B1F3A] border-b border-slate-300 pb-1 mb-2">
                            {nextSec()}. Consolidação de Custos e Danos Valorados (Memória Referenciada)
                        </h2>
                        <div className="grid grid-cols-4 gap-2 mb-3">
                            {['DANO', 'PREJ', 'RESP', 'DESP'].map((nat) => {
                                const b = refprecosCons.totais[nat] || { validado: '0.00', nao_validado: '0.00' };
                                return (
                                    <div key={nat} className="border border-slate-300 p-2">
                                        <div className="text-[9px] font-black uppercase text-slate-500">{nat} (Validado)</div>
                                        <div className="text-xs font-black text-slate-900">{formatBRL(Number(b.validado || 0))}</div>
                                        {includePreview && Number(b.nao_validado || 0) > 0 && (
                                            <div className="text-[9px] text-amber-700">Prévia/Pendente: {formatBRL(Number(b.nao_validado || 0))}</div>
                                        )}
                                    </div>
                                );
                            })}
                        </div>
                        <table className="w-full border-collapse text-[10px] mb-2">
                            <thead>
                                <tr className="bg-slate-100">
                                    <th className="border border-slate-300 px-2 py-1 text-left">Natureza</th>
                                    <th className="border border-slate-300 px-2 py-1 text-left">Composição / Descrição</th>
                                    <th className="border border-slate-300 px-2 py-1 text-left">Situação</th>
                                    <th className="border border-slate-300 px-2 py-1 text-right">Valor (R$)</th>
                                </tr>
                            </thead>
                            <tbody>
                                {[...refprecosCons.validadas, ...(includePreview ? refprecosCons.nao_validadas : [])].map((v) => (
                                    <tr key={v.id}>
                                        <td className="border border-slate-300 px-2 py-1 font-bold">{v.natureza}</td>
                                        <td className="border border-slate-300 px-2 py-1">{v.descricao || v.composicao_codigo}</td>
                                        <td className="border border-slate-300 px-2 py-1">{v.status_ciclo} ({v.maturidade})</td>
                                        <td className="border border-slate-300 px-2 py-1 text-right font-mono">{formatBRL(Number(v.valor_total || 0))}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </section>
                )}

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
                    {getActiveTenantSync()?.orgao_sigla || 'COMPDEC'} / SIGERD — {getActiveTenantSync()?.nome_curto || 'Santa Maria de Jetibá'}/{getActiveTenantSync()?.uf || 'ES'} • Consolidação Municipal REDAP • Gerado em {new Date().toLocaleString('pt-BR')}
                </footer>
            </div>
        </PrintLayout>
    );
};

export default RedapConsolidatedPrint;
