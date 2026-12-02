import React, { useState, useEffect } from 'react';
import { useParams } from 'react-router-dom';
import PrintLayout from '../../components/PrintLayout';
import { getActiveTenantSync } from '../../services/tenantService';
import * as redapService from '../../services/redapService';
import * as redapV3 from '../../services/redapV3Service';
import {
    REDAP_REPORT_STATUS,
    SITUACAO_INFORMACAO,
    getModelForSecretaria,
    formatBRL,
} from '../../utils/redapModelsConfig';

const StatusAbsentBox = ({ situacao, absentLabel = 'Não houve ocorrência' }) => (
    <div className="border border-slate-300 bg-slate-50 px-3 py-2 text-[11px] font-bold text-slate-700">
        {situacao === SITUACAO_INFORMACAO.NAO_SE_APLICA
            ? 'Situação declarada: NÃO SE APLICA.'
            : `Situação declarada: ${absentLabel.toUpperCase()}.`}
    </div>
);

/**
 * Relatório Setorial REDAP para impressão / PDF (Seção 11 do Manual).
 * Numeração sequencial automática sem saltos + exibição fiel de todas as marcações
 * ("Não houve ocorrência" / "Não se aplica"), observações abaixo dos dados e ações estruturadas.
 */
const RedapSectorPrint = () => {
    const { relatorioId } = useParams();
    const [loading, setLoading] = useState(true);
    const [event, setEvent] = useState(null);
    const [bundle, setBundle] = useState(null);
    const [modelCfg, setModelCfg] = useState({});

    useEffect(() => {
        const load = async () => {
            const [data, models] = await Promise.all([
                redapV3.getRelatorioCompleto(relatorioId),
                redapV3.listRedapModels(),
            ]);
            if (data?.report) {
                const events = await redapService.getActiveEvents();
                setEvent((events || []).find(e => e.id === data.report.evento_id) || null);
                setBundle(data);
                const mod = getModelForSecretaria(data.report.secretaria_key, models);
                setModelCfg(mod?.configuracao_json || {});
                document.title = `REDAP Setorial - ${data.report.secretaria_nome}`;
            }
            setLoading(false);
        };
        load();
    }, [relatorioId]);

    if (loading) {
        return <PrintLayout isLoading={true} documentTitle="REDAP Setorial" reportTitle="Relatório Setorial de Danos e Prejuízos (REDAP)" />;
    }
    if (!bundle) return <div className="p-16 text-center text-xs font-bold text-rose-600">Relatório não encontrado.</div>;

    const { report, danos, prejuizos, equipes, recursos, despesas, anexos } = bundle;
    const comp = report.dados_complementares || {};
    const st = REDAP_REPORT_STATUS[report.status] || REDAP_REPORT_STATUS.NAO_INICIADO;

    const danosHumanos = danos.filter(d => d.secao === 'DANOS_HUMANOS');
    const danosInfra = danos.filter(d => d.secao !== 'DANOS_HUMANOS');
    const prejPublicos = prejuizos.filter(p => (p.tipo_prejuizo || 'PUBLICO') === 'PUBLICO');
    const prejPrivados = prejuizos.filter(p => p.tipo_prejuizo === 'PRIVADO');
    const acoesAtuacao = Array.isArray(comp.acoes_atuacao) ? comp.acoes_atuacao : [];

    const totalDanosInfra = danosInfra.reduce((a, d) => a + (Number(d.valor_estimado) || 0), 0);
    const totalPrejPub = prejPublicos.reduce((a, p) => a + (Number(p.valor_estimado) || 0), 0);
    const totalPrejPriv = prejPrivados.reduce((a, p) => a + (Number(p.valor_estimado) || 0), 0);
    const totalDesp = acoesAtuacao.length > 0
        ? acoesAtuacao.reduce((acc, a) => acc + (a.valores || []).reduce((s, v) => s + (Number(v.valor) || 0), 0), 0)
        : despesas.reduce((a, d) => a + (Number(d.valor) || 0), 0);

    const isAbsent = (val) =>
        val === SITUACAO_INFORMACAO.NAO_HOUVE_OCORRENCIA || val === SITUACAO_INFORMACAO.NAO_SE_APLICA;

    const showDanosHumanosSection =
        Boolean(modelCfg.has_danos_humanos) ||
        danosHumanos.length > 0 ||
        isAbsent(comp.situacao_danos_humanos) ||
        Boolean(comp.observacoes_danos_humanos?.trim());

    const ambRegistrosList = Object.values(comp.danos_ambientais_registros || {}).filter(
        r => r && (r.ocorreu === 'SIM' || r.ocorreu === 'NAO')
    );
    const showDanosAmbientaisSection =
        Boolean(modelCfg.has_danos_ambientais) ||
        ambRegistrosList.length > 0 ||
        isAbsent(comp.situacao_danos_ambientais) ||
        Boolean(comp.observacoes_danos_ambientais?.trim());

    // Contador sequencial dinâmico — garante que a numeração NUNCA pule (1, 2, 3...)
    let secNum = 0;
    const nextSec = () => {
        secNum += 1;
        return secNum;
    };

    const descricoesPrejPub = prejPublicos.filter(p => p.descricao && p.descricao.trim());
    const descricoesPrejPriv = prejPrivados.filter(p => p.descricao && p.descricao.trim());

    return (
        <PrintLayout
            documentTitle={`REDAP Setorial - ${report.secretaria_nome}`}
            reportTitle="Relatório Setorial de Danos e Prejuízos (REDAP)"
            subtitle={report.secretaria_nome}
        >
            <div className="space-y-6 text-xs text-slate-900 font-sans">

                {/* Identificação */}
                <section>
                    <h2 className="text-xs font-black uppercase text-[#0B1F3A] border-b border-slate-300 pb-1 mb-2">
                        {nextSec()}. Identificação do Evento e do Relatório
                    </h2>
                    <table className="w-full border-collapse border border-slate-300 text-[11px]">
                        <tbody>
                            <tr>
                                <td className="border border-slate-300 bg-slate-50 font-bold p-1.5 w-1/5">EVENTO</td>
                                <td className="border border-slate-300 p-1.5">{event?.nome_evento || '—'} ({event?.cobrade || '—'})</td>
                                <td className="border border-slate-300 bg-slate-50 font-bold p-1.5 w-1/5">STATUS</td>
                                <td className="border border-slate-300 p-1.5 font-bold">{st.label}</td>
                            </tr>
                            <tr>
                                <td className="border border-slate-300 bg-slate-50 font-bold p-1.5">SECRETARIA</td>
                                <td className="border border-slate-300 p-1.5">{report.secretaria_nome}</td>
                                <td className="border border-slate-300 bg-slate-50 font-bold p-1.5">RESPONSÁVEL</td>
                                <td className="border border-slate-300 p-1.5">{report.responsavel_nome || '—'} {report.responsavel_cargo ? `(${report.responsavel_cargo})` : ''}</td>
                            </tr>
                            <tr>
                                <td className="border border-slate-300 bg-slate-50 font-bold p-1.5">MODELO / VERSÃO</td>
                                <td className="border border-slate-300 p-1.5">v{report.modelo_versao || 1}</td>
                                <td className="border border-slate-300 bg-slate-50 font-bold p-1.5">EMISSÃO PDF</td>
                                <td className="border border-slate-300 p-1.5">{new Date().toLocaleString('pt-BR')}</td>
                            </tr>
                        </tbody>
                    </table>
                </section>

                {/* Introdução */}
                {report.introducao_texto && (
                    <section>
                        <h2 className="text-xs font-black uppercase text-[#0B1F3A] border-b border-slate-300 pb-1 mb-2">
                            {nextSec()}. Introdução
                        </h2>
                        <p className="whitespace-pre-line leading-relaxed text-[11px]">{report.introducao_texto}</p>
                    </section>
                )}

                {/* Danos Humanos */}
                {showDanosHumanosSection && (
                    <section>
                        <h2 className="text-xs font-black uppercase text-[#0B1F3A] border-b border-slate-300 pb-1 mb-2">
                            {nextSec()}. Danos Humanos
                        </h2>
                        {isAbsent(comp.situacao_danos_humanos) ? (
                            <StatusAbsentBox situacao={comp.situacao_danos_humanos} absentLabel="Não houve ocorrência de danos humanos" />
                        ) : (
                            <div className="space-y-2.5">
                                {danosHumanos.length === 0 ? (
                                    <p className="text-[11px] italic text-slate-500">Nenhum quantitativo informado.</p>
                                ) : (
                                    <table className="w-full border-collapse border border-slate-300 text-[10px]">
                                        <thead>
                                            <tr className="bg-slate-100">
                                                <th className="border border-slate-300 p-1.5 text-left">Indicador de Dano Humano</th>
                                                <th className="border border-slate-300 p-1.5 text-center w-32">Quantidade</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {danosHumanos.map((d, i) => (
                                                <tr key={i}>
                                                    <td className="border border-slate-300 p-1.5 font-bold">{d.item || d.categoria}</td>
                                                    <td className="border border-slate-300 p-1.5 text-center font-bold">
                                                        {d.quantidade === null || d.quantidade === undefined ? 'Não informado' : d.quantidade}
                                                    </td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                )}

                                {comp.observacoes_danos_humanos && comp.observacoes_danos_humanos.trim() && (
                                    <div className="border border-slate-300 bg-slate-50/70 p-2.5 text-[10px]">
                                        <div className="font-black uppercase text-slate-600 mb-1">Observações — Danos Humanos</div>
                                        <p className="whitespace-pre-line leading-relaxed text-slate-800">{comp.observacoes_danos_humanos}</p>
                                    </div>
                                )}
                            </div>
                        )}
                    </section>
                )}

                {/* Danos Ambientais */}
                {showDanosAmbientaisSection && (
                    <section>
                        <h2 className="text-xs font-black uppercase text-[#0B1F3A] border-b border-slate-300 pb-1 mb-2">
                            {nextSec()}. Danos Ambientais
                        </h2>
                        {isAbsent(comp.situacao_danos_ambientais) ? (
                            <StatusAbsentBox situacao={comp.situacao_danos_ambientais} absentLabel="Não houve ocorrência de danos ambientais" />
                        ) : (
                            <div className="space-y-2.5">
                                {ambRegistrosList.length === 0 ? (
                                    <p className="text-[11px] italic text-slate-500">Nenhum indicador ambiental informado.</p>
                                ) : (
                                    <table className="w-full border-collapse border border-slate-300 text-[10px]">
                                        <thead>
                                            <tr className="bg-slate-100">
                                                <th className="border border-slate-300 p-1.5 text-left">Indicador Ambiental</th>
                                                <th className="border border-slate-300 p-1.5 text-center w-20">Ocorreu</th>
                                                <th className="border border-slate-300 p-1.5 text-center w-36">População / Área Atingida</th>
                                                <th className="border border-slate-300 p-1.5 text-left">Localidade / Detalhamento</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {ambRegistrosList.map((r, i) => {
                                                let medicao = '—';
                                                if (r.ocorreu === 'SIM') {
                                                    if (r.tipo_medicao === 'area' && r.area_atingida) {
                                                        medicao = `${r.area_atingida} ${r.unidade_area || 'ha'}`;
                                                    } else if (r.tipo_medicao === 'percentual' && r.percentual_populacao) {
                                                        medicao = `${r.percentual_populacao}% da população`;
                                                    }
                                                }
                                                return (
                                                    <tr key={i}>
                                                        <td className="border border-slate-300 p-1.5 font-bold">{r.label || r.key}</td>
                                                        <td className="border border-slate-300 p-1.5 text-center font-bold">
                                                            {r.ocorreu === 'SIM' ? 'Sim' : 'Não'}
                                                        </td>
                                                        <td className="border border-slate-300 p-1.5 text-center font-bold">{medicao}</td>
                                                        <td className="border border-slate-300 p-1.5">{r.observacao || '—'}</td>
                                                    </tr>
                                                );
                                            })}
                                        </tbody>
                                    </table>
                                )}

                                {comp.observacoes_danos_ambientais && comp.observacoes_danos_ambientais.trim() && (
                                    <div className="border border-slate-300 bg-slate-50/70 p-2.5 text-[10px]">
                                        <div className="font-black uppercase text-slate-600 mb-1">Observações — Danos Ambientais</div>
                                        <p className="whitespace-pre-line leading-relaxed text-slate-800">{comp.observacoes_danos_ambientais}</p>
                                    </div>
                                )}
                            </div>
                        )}
                    </section>
                )}

                {/* Danos à Infraestrutura / Instalações */}
                <section>
                    <h2 className="text-xs font-black uppercase text-[#0B1F3A] border-b border-slate-300 pb-1 mb-2">
                        {nextSec()}. Danos à Infraestrutura / Instalações (Total: {formatBRL(totalDanosInfra)})
                    </h2>
                    {isAbsent(comp.situacao_danos_infraestrutura) ? (
                        <StatusAbsentBox situacao={comp.situacao_danos_infraestrutura} absentLabel="Não houve ocorrência de danos à infraestrutura" />
                    ) : danosInfra.length === 0 ? (
                        <p className="text-[11px] italic text-slate-500">Nenhum dano à infraestrutura registrado.</p>
                    ) : (
                        <table className="w-full border-collapse border border-slate-300 text-[10px]">
                            <thead>
                                <tr className="bg-slate-100">
                                    <th className="border border-slate-300 p-1.5 text-left">Categoria</th>
                                    <th className="border border-slate-300 p-1.5 text-left">Item</th>
                                    <th className="border border-slate-300 p-1.5 text-center w-24">Danificadas</th>
                                    <th className="border border-slate-300 p-1.5 text-center w-24">Destruídas</th>
                                    <th className="border border-slate-300 p-1.5 text-right w-28">Valor Estimado</th>
                                </tr>
                            </thead>
                            <tbody>
                                {danosInfra.map((d, i) => (
                                    <tr key={i}>
                                        <td className="border border-slate-300 p-1.5">{d.categoria || 'Infraestrutura'}</td>
                                        <td className="border border-slate-300 p-1.5">
                                            <div className="font-bold">{d.item}</div>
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

                {/* Prejuízos Econômicos Públicos (Descrição FORA da tabela, abaixo dos dados) */}
                <section>
                    <h2 className="text-xs font-black uppercase text-[#0B1F3A] border-b border-slate-300 pb-1 mb-2">
                        {nextSec()}. Prejuízos Econômicos Públicos (Total: {formatBRL(totalPrejPub)})
                    </h2>
                    {isAbsent(comp.situacao_prejuizos) ? (
                        <StatusAbsentBox situacao={comp.situacao_prejuizos} absentLabel="Não houve prejuízos econômicos públicos" />
                    ) : prejPublicos.length === 0 ? (
                        <p className="text-[11px] italic text-slate-500">Nenhum prejuízo econômico público registrado.</p>
                    ) : (
                        <div className="space-y-2.5">
                            <table className="w-full border-collapse border border-slate-300 text-[10px]">
                                <thead>
                                    <tr className="bg-slate-100">
                                        <th className="border border-slate-300 p-1.5 text-left">Serviço Público Essencial</th>
                                        <th className="border border-slate-300 p-1.5 text-left w-1/4">Localidade</th>
                                        <th className="border border-slate-300 p-1.5 text-right w-1/5">Valor Estimado</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {prejPublicos.map((p, i) => (
                                        <tr key={i}>
                                            <td className="border border-slate-300 p-1.5 font-bold">{p.servico}</td>
                                            <td className="border border-slate-300 p-1.5">{p.localidade || '—'}</td>
                                            <td className="border border-slate-300 p-1.5 text-right font-bold">{formatBRL(p.valor_estimado)}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>

                            {(descricoesPrejPub.length > 0 || (comp.descricao_prejuizos_publicos && comp.descricao_prejuizos_publicos.trim())) && (
                                <div className="border border-slate-300 bg-slate-50/70 p-2.5 text-[10px] space-y-1.5">
                                    <div className="font-black uppercase text-slate-600">Descrição / Observações — Prejuízos Públicos</div>
                                    {descricoesPrejPub.map((p, idx) => (
                                        <div key={idx} className="leading-relaxed">
                                            <strong>{p.servico}:</strong> {p.descricao}
                                        </div>
                                    ))}
                                    {comp.descricao_prejuizos_publicos && comp.descricao_prejuizos_publicos.trim() && (
                                        <p className="whitespace-pre-line leading-relaxed pt-1 border-t border-slate-200">
                                            {comp.descricao_prejuizos_publicos}
                                        </p>
                                    )}
                                </div>
                            )}
                        </div>
                    )}
                </section>

                {/* Prejuízos Econômicos Privados (Descrição FORA da tabela, abaixo dos dados) */}
                <section>
                    <h2 className="text-xs font-black uppercase text-[#0B1F3A] border-b border-slate-300 pb-1 mb-2">
                        {nextSec()}. Prejuízos Econômicos Privados (Total: {formatBRL(totalPrejPriv)})
                    </h2>
                    {isAbsent(comp.situacao_prejuizos_privados) ? (
                        <StatusAbsentBox situacao={comp.situacao_prejuizos_privados} absentLabel="Não houve prejuízos econômicos privados" />
                    ) : prejPrivados.length === 0 ? (
                        <p className="text-[11px] italic text-slate-500">Nenhum prejuízo econômico privado registrado.</p>
                    ) : (
                        <div className="space-y-2.5">
                            <table className="w-full border-collapse border border-slate-300 text-[10px]">
                                <thead>
                                    <tr className="bg-slate-100">
                                        <th className="border border-slate-300 p-1.5 text-left">Setor / Atividade Privada</th>
                                        <th className="border border-slate-300 p-1.5 text-left w-1/4">Localidade</th>
                                        <th className="border border-slate-300 p-1.5 text-right w-1/5">Valor Estimado</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {prejPrivados.map((p, i) => (
                                        <tr key={i}>
                                            <td className="border border-slate-300 p-1.5 font-bold">{p.servico}</td>
                                            <td className="border border-slate-300 p-1.5">{p.localidade || '—'}</td>
                                            <td className="border border-slate-300 p-1.5 text-right font-bold">{formatBRL(p.valor_estimado)}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>

                            {(descricoesPrejPriv.length > 0 || (comp.descricao_prejuizos_privados && comp.descricao_prejuizos_privados.trim())) && (
                                <div className="border border-slate-300 bg-slate-50/70 p-2.5 text-[10px] space-y-1.5">
                                    <div className="font-black uppercase text-slate-600">Descrição / Observações — Prejuízos Privados</div>
                                    {descricoesPrejPriv.map((p, idx) => (
                                        <div key={idx} className="leading-relaxed">
                                            <strong>{p.servico}:</strong> {p.descricao}
                                        </div>
                                    ))}
                                    {comp.descricao_prejuizos_privados && comp.descricao_prejuizos_privados.trim() && (
                                        <p className="whitespace-pre-line leading-relaxed pt-1 border-t border-slate-200">
                                            {comp.descricao_prejuizos_privados}
                                        </p>
                                    )}
                                </div>
                            )}
                        </div>
                    )}
                </section>

                {/* Atuação do Órgão */}
                <section>
                    <h2 className="text-xs font-black uppercase text-[#0B1F3A] border-b border-slate-300 pb-1 mb-2">
                        {nextSec()}. Atuação do Órgão (Despesas Realizadas: {formatBRL(totalDesp)})
                    </h2>
                    {isAbsent(comp.situacao_atuacao) ? (
                        <StatusAbsentBox situacao={comp.situacao_atuacao} absentLabel="Não houve atuação do órgão no evento" />
                    ) : acoesAtuacao.length > 0 ? (
                        <div className="space-y-4">
                            {acoesAtuacao.map((acao, idx) => {
                                const locs = Array.isArray(acao.localidades) ? acao.localidades : [];
                                const pessoas = Array.isArray(acao.pessoas) ? acao.pessoas : [];
                                const equips = Array.isArray(acao.equipamentos) ? acao.equipamentos : [];
                                const valores = Array.isArray(acao.valores) ? acao.valores : [];
                                const acaoTotalServ = pessoas.reduce((s, p) => s + (parseInt(p.quantidade, 10) || 0), 0);
                                const acaoTotalVal = valores.reduce((s, v) => s + (Number(v.valor) || 0), 0);
                                const isEmAndamento = acao.status_acao === 'EM_ANDAMENTO';
                                const periodoStr = acao.data_inicio
                                    ? `${acao.data_inicio.split('-').reverse().join('/')}${acao.data_fim ? ` a ${acao.data_fim.split('-').reverse().join('/')}` : ''}`
                                    : null;

                                return (
                                    <div key={acao.id || idx} className="border border-slate-300 rounded-lg overflow-hidden break-inside-avoid text-[10px]">
                                        {/* Cabeçalho Visual da Ação */}
                                        <div className="bg-[#0B1F3A] text-white px-3 py-2 flex items-center justify-between gap-2">
                                            <div className="flex items-center gap-2 min-w-0">
                                                <span className="px-2 py-0.5 rounded bg-white/15 text-[9px] font-black uppercase tracking-wider shrink-0">
                                                    Ação {idx + 1}
                                                </span>
                                                <span className="font-black text-[11px] truncate">
                                                    {acao.titulo || 'Ação Operacional'}
                                                </span>
                                            </div>
                                            <div className="flex items-center gap-2 shrink-0">
                                                {periodoStr && (
                                                    <span className="text-[9px] font-bold text-slate-200">
                                                        {periodoStr}
                                                    </span>
                                                )}
                                                <span className={`px-2 py-0.5 rounded text-[8.5px] font-black uppercase ${
                                                    isEmAndamento
                                                        ? 'bg-amber-400 text-slate-900'
                                                        : 'bg-emerald-400 text-slate-900'
                                                }`}>
                                                    {isEmAndamento ? 'Em andamento' : 'Realizada'}
                                                </span>
                                            </div>
                                        </div>

                                        {/* Faixa de Resumo (KPIs da Ação) */}
                                        <div className="grid grid-cols-3 border-b border-slate-300 bg-slate-50 text-center">
                                            <div className="p-2 border-r border-slate-300">
                                                <div className="text-[8.5px] font-bold uppercase text-slate-500">Servidores Mobilizados</div>
                                                <div className="text-xs font-black text-[#0B1F3A] mt-0.5">{acaoTotalServ}</div>
                                            </div>
                                            <div className="p-2 border-r border-slate-300">
                                                <div className="text-[8.5px] font-bold uppercase text-slate-500">Equipamentos / Materiais</div>
                                                <div className="text-xs font-black text-[#0B1F3A] mt-0.5">{equips.length} item(ns)</div>
                                            </div>
                                            <div className="p-2">
                                                <div className="text-[8.5px] font-bold uppercase text-slate-500">Custos / Despesas</div>
                                                <div className="text-xs font-black text-emerald-700 mt-0.5">{formatBRL(acaoTotalVal)}</div>
                                            </div>
                                        </div>

                                        <div className="p-3 space-y-3 bg-white">
                                            {/* Localidades (Pills) + Descrição */}
                                            {(locs.length > 0 || acao.descricao_atividade) && (
                                                <div className="space-y-2">
                                                    {locs.length > 0 && (
                                                        <div className="flex items-center flex-wrap gap-1.5">
                                                            <span className="text-[9px] font-black uppercase text-slate-500 mr-1">Localidades:</span>
                                                            {locs.map((loc, lIdx) => (
                                                                <span
                                                                    key={lIdx}
                                                                    className="px-2 py-0.5 rounded bg-blue-50 border border-blue-200 text-blue-900 font-bold text-[9.5px]"
                                                                >
                                                                    {loc}
                                                                </span>
                                                            ))}
                                                        </div>
                                                    )}
                                                    {acao.descricao_atividade && (
                                                        <div className="border-l-2 border-[#0B1F3A] bg-slate-50 px-2.5 py-1.5 text-[10px] text-slate-800 leading-relaxed">
                                                            <span className="font-black uppercase text-[8.5px] text-slate-500 block mb-0.5">Descrição da Atividade</span>
                                                            {acao.descricao_atividade}
                                                        </div>
                                                    )}
                                                </div>
                                            )}

                                            {/* Tabelas Estruturadas: Pessoas & Equipamentos lado a lado quando possível */}
                                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                                {/* Pessoas / Equipes */}
                                                <div>
                                                    <div className="text-[9px] font-black uppercase text-[#0B1F3A] mb-1">Pessoas / Equipes</div>
                                                    {pessoas.length === 0 ? (
                                                        <div className="border border-slate-200 bg-slate-50/50 p-1.5 text-[9.5px] italic text-slate-400">
                                                            Nenhuma equipe vinculada.
                                                        </div>
                                                    ) : (
                                                        <table className="w-full border-collapse border border-slate-300 text-[9.5px]">
                                                            <thead>
                                                                <tr className="bg-slate-100">
                                                                    <th className="border border-slate-300 px-2 py-1 text-left">Equipe / Função</th>
                                                                    <th className="border border-slate-300 px-2 py-1 text-center w-16">Serv.</th>
                                                                </tr>
                                                            </thead>
                                                            <tbody>
                                                                {pessoas.map((p, pIdx) => (
                                                                    <tr key={pIdx}>
                                                                        <td className="border border-slate-300 px-2 py-1 font-semibold">{p.descricao || 'Equipe mobilizada'}</td>
                                                                        <td className="border border-slate-300 px-2 py-1 text-center font-black">{p.quantidade || 0}</td>
                                                                    </tr>
                                                                ))}
                                                            </tbody>
                                                        </table>
                                                    )}
                                                </div>

                                                {/* Equipamentos / Materiais */}
                                                <div>
                                                    <div className="text-[9px] font-black uppercase text-[#0B1F3A] mb-1">Equipamentos / Materiais</div>
                                                    {equips.length === 0 ? (
                                                        <div className="border border-slate-200 bg-slate-50/50 p-1.5 text-[9.5px] italic text-slate-400">
                                                            Nenhum equipamento vinculado.
                                                        </div>
                                                    ) : (
                                                        <table className="w-full border-collapse border border-slate-300 text-[9.5px]">
                                                            <thead>
                                                                <tr className="bg-slate-100">
                                                                    <th className="border border-slate-300 px-2 py-1 text-left">Equipamento / Material</th>
                                                                    <th className="border border-slate-300 px-2 py-1 text-center w-20">Qtd.</th>
                                                                </tr>
                                                            </thead>
                                                            <tbody>
                                                                {equips.map((e, eIdx) => (
                                                                    <tr key={eIdx}>
                                                                        <td className="border border-slate-300 px-2 py-1">
                                                                            <span className="font-semibold">{e.nome || e.tipo}</span>
                                                                            {e.tipo && e.nome && <span className="text-[8.5px] text-slate-500 ml-1">({e.tipo})</span>}
                                                                        </td>
                                                                        <td className="border border-slate-300 px-2 py-1 text-center font-black">
                                                                            {e.quantidade || 0} {e.unidade || 'un.'}
                                                                        </td>
                                                                    </tr>
                                                                ))}
                                                            </tbody>
                                                        </table>
                                                    )}
                                                </div>
                                            </div>

                                            {/* Valores / Custos */}
                                            <div>
                                                <div className="text-[9px] font-black uppercase text-[#0B1F3A] mb-1">
                                                    Valores / Custos Empregados
                                                </div>
                                                {valores.length === 0 ? (
                                                    <div className="border border-slate-200 bg-slate-50/50 p-1.5 text-[9.5px] italic text-slate-400">
                                                        Nenhum custo financeiro vinculado.
                                                    </div>
                                                ) : (
                                                    <table className="w-full border-collapse border border-slate-300 text-[9.5px]">
                                                        <thead>
                                                            <tr className="bg-slate-100">
                                                                <th className="border border-slate-300 px-2 py-1 text-left">Tipo / Descrição da Despesa</th>
                                                                <th className="border border-slate-300 px-2 py-1 text-left w-1/4">Fonte de Recurso</th>
                                                                <th className="border border-slate-300 px-2 py-1 text-left w-24">Ref. / NF</th>
                                                                <th className="border border-slate-300 px-2 py-1 text-right w-24">Valor</th>
                                                            </tr>
                                                        </thead>
                                                        <tbody>
                                                            {valores.map((v, vIdx) => (
                                                                <tr key={vIdx}>
                                                                    <td className="border border-slate-300 px-2 py-1 font-semibold">{v.tipo_despesa || 'Despesa operacional'}</td>
                                                                    <td className="border border-slate-300 px-2 py-1">{v.fonte || 'Recursos Próprios Municipais'}</td>
                                                                    <td className="border border-slate-300 px-2 py-1">{v.documento_ref || '—'}</td>
                                                                    <td className="border border-slate-300 px-2 py-1 text-right font-black text-emerald-800">{formatBRL(v.valor)}</td>
                                                                </tr>
                                                            ))}
                                                        </tbody>
                                                    </table>
                                                )}
                                            </div>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    ) : (
                        <div className="space-y-2 text-[10px]">
                            <div><strong>Equipes ({equipes.length}):</strong> {equipes.length === 0 ? 'Nenhum registro.' : equipes.map(e => `${e.tipo_acao} (${e.quantidade_servidores} serv.)`).join('; ')}</div>
                            <div><strong>Materiais / Equipamentos ({recursos.length}):</strong> {recursos.length === 0 ? 'Nenhum registro.' : recursos.map(r => `${r.nome} (${r.quantidade} ${r.unidade})`).join('; ')}</div>
                            <div><strong>Recursos Financeiros ({despesas.length}):</strong> {despesas.length === 0 ? 'Nenhum registro.' : despesas.map(d => `${d.tipo_despesa}: ${formatBRL(d.valor)} (${d.fonte})`).join('; ')}</div>
                        </div>
                    )}
                </section>

                {/* Considerações Finais */}
                {report.consideracoes_texto && (
                    <section>
                        <h2 className="text-xs font-black uppercase text-[#0B1F3A] border-b border-slate-300 pb-1 mb-2">
                            {nextSec()}. Considerações Finais
                        </h2>
                        <p className="whitespace-pre-line leading-relaxed text-[11px]">{report.consideracoes_texto}</p>
                    </section>
                )}

                {/* Fotos */}
                {(anexos.length > 0 || comp.sem_fotos_justificativa) && (
                    <section>
                        <h2 className="text-xs font-black uppercase text-[#0B1F3A] border-b border-slate-300 pb-1 mb-2">
                            {nextSec()}. Relatório Fotográfico {anexos.length > 0 ? `(${anexos.length})` : ''}
                        </h2>
                        {anexos.length === 0 ? (
                            <div className="border border-slate-300 bg-slate-50 px-3 py-2 text-[11px] font-bold text-slate-700">
                                Situação declarada: NÃO HÁ REGISTROS FOTOGRÁFICOS DISPONÍVEIS PARA ESTE RELATÓRIO.
                            </div>
                        ) : (
                            <div className="grid grid-cols-2 gap-3">
                                {anexos.map((a, i) => (
                                    <div key={i} className="border border-slate-300 p-2 break-inside-avoid">
                                        {a.url_preview && <img src={a.url_preview} alt={a.descricao || 'Foto'} className="w-full h-40 object-cover mb-1.5" />}
                                        <div className="text-[10px] font-bold">{a.descricao || a.nome_arquivo}</div>
                                        <div className="text-[9px] text-slate-500">
                                            {a.data_foto ? new Date(a.data_foto).toLocaleDateString('pt-BR') : ''}
                                            {a.latitude ? ` • GPS: ${Number(a.latitude).toFixed(5)}, ${Number(a.longitude).toFixed(5)}` : ''}
                                        </div>
                                    </div>
                                ))}
                            </div>
                        )}
                    </section>
                )}

                <footer className="border-t border-slate-300 pt-3 text-center text-[9px] text-slate-500">
                    {getActiveTenantSync()?.orgao_sigla || 'COMPDEC'} / SIGERD — {getActiveTenantSync()?.nome_curto || 'Santa Maria de Jetibá'}/{getActiveTenantSync()?.uf || 'ES'} • Relatório Setorial ({report.secretaria_nome}) • Gerado em {new Date().toLocaleString('pt-BR')}
                </footer>
            </div>
        </PrintLayout>
    );
};

export default RedapSectorPrint;
