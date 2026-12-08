import React, { useEffect, useState, useMemo, useContext } from 'react';
import { useSearchParams } from 'react-router-dom';
import { UserContext } from '../../App';
import { useTenant } from '../../contexts/TenantContext';
import { useExercicio } from '../../contexts/ExercicioContext';
import { exercicioReportService } from '../../services/exercicioReportService';
import PrintLayout from '../../components/PrintLayout';

const RelatorioAnualPrint = () => {
    const [searchParams] = useSearchParams();
    const userProfile = useContext(UserContext);
    const { tenant } = useTenant();
    const { exercicio, currentDefaultExercicio } = useExercicio();

    const targetYear = useMemo(() => {
        const paramYear = parseInt(searchParams.get('ano'), 10);
        if (!isNaN(paramYear) && paramYear >= 2000 && paramYear <= 2100) return paramYear;
        if (exercicio !== 'todos') return Number(exercicio);
        return currentDefaultExercicio;
    }, [searchParams, exercicio, currentDefaultExercicio]);

    const [loading, setLoading] = useState(true);
    const [datasets, setDatasets] = useState(null);

    useEffect(() => {
        let active = true;
        const load = async () => {
            setLoading(true);
            try {
                const res = await exercicioReportService.fetchAllHistoricalDatasets();
                if (active) setDatasets(res);
            } catch (e) {
                console.error('[RelatorioAnualPrint] Erro ao carregar dados:', e);
            } finally {
                if (active) setLoading(false);
            }
        };
        load();
        return () => {
            active = false;
        };
    }, [tenant?.id]);

    const report = useMemo(() => {
        if (!datasets) return null;
        return exercicioReportService.buildAnnualReportPayload(datasets, targetYear);
    }, [datasets, targetYear]);

    const orgaoNome = tenant?.orgao_nome || 'Coordenadoria Municipal de Proteção e Defesa Civil — COMPDEC';
    const sec = report?.secoes || {};
    const resumo = sec.apresentacaoGeral?.resumo || {};
    const danos = sec.danosEPrejuizos || {};
    const evolucaoMensal = sec.evolucaoMensal || [];
    const tipologias = sec.tipologiasVistorias || [];
    const cobrades = datasets ? exercicioReportService.buildYearAnalytics(datasets, targetYear).cobradeOcorrencias : [];
    const bairros = sec.distribuicaoTerritorial || [];
    const comparativo = sec.indicadoresConsolidados || [];

    return (
        <PrintLayout
            documentTitle={`Relatorio_Anual_Defesa_Civil_${targetYear}`}
            reportTitle={`RELATÓRIO ANUAL DE ATIVIDADES — EXERCÍCIO ${targetYear}`}
            subtitle={
                <span>
                    Exercício de Referência: <strong>{targetYear}</strong> • Gerado em {new Date().toLocaleDateString('pt-BR')}
                </span>
            }
            isLoading={loading}
        >
            {/* 1. Resumo Quantitativo do Exercício */}
            <section className="mb-6 avoid-break">
                <div className="section-header">
                    <span className="section-header-title">1. Resumo Quantitativo do Exercício ({targetYear})</span>
                    <div className="section-header-line" />
                </div>
                <table className="report-table">
                    <thead>
                        <tr>
                            <th>Vistorias Técnicas</th>
                            <th>Ocorrências Operacionais</th>
                            <th>Interdições Emitidas</th>
                            <th>Eventos REDAP</th>
                        </tr>
                    </thead>
                    <tbody>
                        <tr>
                            <td className="text-center text-base font-black text-[#0B1F3A]">{sec.quantitativoVistorias ?? 0}</td>
                            <td className="text-center text-base font-black text-[#0B1F3A]">{sec.quantitativoOcorrencias ?? 0}</td>
                            <td className="text-center text-base font-black text-[#0B1F3A]">{sec.interdicoesRealizadas ?? 0}</td>
                            <td className="text-center text-base font-black text-[#0B1F3A]">{sec.acoesDeResposta?.eventosRedap ?? 0}</td>
                        </tr>
                    </tbody>
                </table>

                <table className="report-table">
                    <thead>
                        <tr>
                            <th>Interdições Vigentes Anteriores</th>
                            <th>Operações Humanitárias</th>
                            <th>Desalojados</th>
                            <th>Desabrigados</th>
                        </tr>
                    </thead>
                    <tbody>
                        <tr>
                            <td className="text-center">{sec.interdicoesVigentesAnteriores ?? 0}</td>
                            <td className="text-center">{resumo.operacoes ?? 0}</td>
                            <td className="text-center">{danos.desalojados ?? 0}</td>
                            <td className="text-center">{danos.desabrigados ?? 0}</td>
                        </tr>
                    </tbody>
                </table>
            </section>

            {/* 2. Quadro Comparativo Multi-Exercício */}
            <section className="mb-6 avoid-break">
                <div className="section-header">
                    <span className="section-header-title">2. Comparativo Histórico Entre Exercícios</span>
                    <div className="section-header-line" />
                </div>
                <table className="report-table">
                    <thead>
                        <tr>
                            <th>Indicador</th>
                            {comparativo.map((c) => (
                                <th key={c.year} style={{ textAlign: 'right', width: 'auto' }}>{c.year}</th>
                            ))}
                        </tr>
                    </thead>
                    <tbody>
                        <tr>
                            <td>Vistorias Técnicas</td>
                            {comparativo.map((c) => (
                                <td key={c.year} style={{ textAlign: 'right' }}>{c.vistorias}</td>
                            ))}
                        </tr>
                        <tr>
                            <td>Ocorrências Operacionais</td>
                            {comparativo.map((c) => (
                                <td key={c.year} style={{ textAlign: 'right' }}>{c.ocorrencias}</td>
                            ))}
                        </tr>
                        <tr>
                            <td>Interdições Emitidas</td>
                            {comparativo.map((c) => (
                                <td key={c.year} style={{ textAlign: 'right' }}>{c.interdicoes}</td>
                            ))}
                        </tr>
                        <tr>
                            <td>Eventos REDAP</td>
                            {comparativo.map((c) => (
                                <td key={c.year} style={{ textAlign: 'right' }}>{c.redap}</td>
                            ))}
                        </tr>
                    </tbody>
                </table>
            </section>

            {/* 3. Distribuição Mensal */}
            <section className="mb-6 avoid-break">
                <div className="section-header">
                    <span className="section-header-title">3. Evolução Mensal das Atividades ({targetYear})</span>
                    <div className="section-header-line" />
                </div>
                <table className="report-table">
                    <thead>
                        <tr>
                            <th>Mês</th>
                            <th style={{ textAlign: 'right' }}>Vistorias</th>
                            <th style={{ textAlign: 'right' }}>Ocorrências</th>
                            <th style={{ textAlign: 'right' }}>Interdições</th>
                        </tr>
                    </thead>
                    <tbody>
                        {evolucaoMensal.map((m) => (
                            <tr key={m.mes}>
                                <td>{m.mes}</td>
                                <td style={{ textAlign: 'right' }}>{m.vistorias}</td>
                                <td style={{ textAlign: 'right' }}>{m.ocorrencias}</td>
                                <td style={{ textAlign: 'right' }}>{m.interdicoes}</td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </section>

            {/* 4. Tipologias de Vistorias */}
            <section className="mb-6 avoid-break">
                <div className="section-header">
                    <span className="section-header-title">4. Tipologias de Vistorias ({targetYear})</span>
                    <div className="section-header-line" />
                </div>
                <table className="report-table">
                    <thead>
                        <tr>
                            <th style={{ width: '75%' }}>Tipologia / Categoria de Risco</th>
                            <th style={{ textAlign: 'right', width: '25%' }}>Quantidade</th>
                        </tr>
                    </thead>
                    <tbody>
                        {tipologias.length > 0 ? tipologias.slice(0, 12).map((t) => (
                            <tr key={t.label}>
                                <td>{t.label}</td>
                                <td style={{ textAlign: 'right' }}>{t.count}</td>
                            </tr>
                        )) : (
                            <tr>
                                <td colSpan={2} className="text-slate-400 text-center">Sem registros no exercício.</td>
                            </tr>
                        )}
                    </tbody>
                </table>
            </section>

            {/* 5. Ocorrências por COBRADE / Tipo */}
            <section className="mb-6 avoid-break">
                <div className="section-header">
                    <span className="section-header-title">5. Ocorrências por COBRADE / Tipo ({targetYear})</span>
                    <div className="section-header-line" />
                </div>
                <table className="report-table">
                    <thead>
                        <tr>
                            <th style={{ width: '75%' }}>Classificação / Tipologia</th>
                            <th style={{ textAlign: 'right', width: '25%' }}>Quantidade</th>
                        </tr>
                    </thead>
                    <tbody>
                        {cobrades.length > 0 ? cobrades.slice(0, 12).map((c) => (
                            <tr key={c.label}>
                                <td>{c.label}</td>
                                <td style={{ textAlign: 'right' }}>{c.count}</td>
                            </tr>
                        )) : (
                            <tr>
                                <td colSpan={2} className="text-slate-400 text-center">Sem registros no exercício.</td>
                            </tr>
                        )}
                    </tbody>
                </table>
            </section>

            {/* 6. Distribuição Territorial */}
            <section className="mb-8 avoid-break">
                <div className="section-header">
                    <span className="section-header-title">6. Distribuição Territorial ({targetYear})</span>
                    <div className="section-header-line" />
                </div>
                <table className="report-table">
                    <thead>
                        <tr>
                            <th style={{ width: '75%' }}>Localidade / Bairro</th>
                            <th style={{ textAlign: 'right', width: '25%' }}>Total de Atendimentos</th>
                        </tr>
                    </thead>
                    <tbody>
                        {bairros.length > 0 ? bairros.map((b) => (
                            <tr key={b.label}>
                                <td>{b.label}</td>
                                <td style={{ textAlign: 'right' }}>{b.count}</td>
                            </tr>
                        )) : (
                            <tr>
                                <td colSpan={2} className="text-slate-400 text-center">Sem registros no exercício.</td>
                            </tr>
                        )}
                    </tbody>
                </table>
            </section>

            {/* Assinatura Institucional */}
            <footer className="pt-8 mt-8 border-t border-slate-300 avoid-break text-center text-[11px]">
                <div className="w-72 mx-auto border-t border-slate-800 pt-2 mt-8">
                    <p className="font-black uppercase text-[#0B1F3A]">
                        {userProfile?.full_name || 'Coordenadoria Municipal de Proteção e Defesa Civil'}
                    </p>
                    <p className="text-[10px] text-slate-600 font-bold">
                        {userProfile?.cargo || orgaoNome}
                    </p>
                </div>
            </footer>
        </PrintLayout>
    );
};

export default RelatorioAnualPrint;
