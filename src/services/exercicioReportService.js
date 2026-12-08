import { supabase } from './supabase';
import { getAllVistoriasLocal, getAllInterdicoesLocal } from './db';
import { getOcorrenciasLocal } from './ocorrenciasDb';
import { getActiveTenantSync, DEFAULT_TENANT_ID } from './tenantService';
import {
    getRecordExercicio,
    getAvailableExercicios,
    filterRecordsByExercicio,
    isActiveCrossYearRecord,
} from '../utils/exercicioUtils';

const safeQuery = async (promise, fallback = []) => {
    try {
        const res = await Promise.race([
            promise,
            new Promise((_, reject) => setTimeout(() => reject(new Error('Timeout')), 12000)),
        ]);
        if (res?.error) return fallback;
        return Array.isArray(res?.data) ? res.data : fallback;
    } catch {
        return fallback;
    }
};

const fetchTenantScoped = async (table, cols, tenantId, limitVal = 3000) => {
    const res = await safeQuery(
        supabase.from(table).select(cols).eq('tenant_id', tenantId).limit(limitVal),
        null
    );
    if (res !== null) return res;
    // Fallback if tenant_id column is missing in some legacy table
    return await safeQuery(supabase.from(table).select(cols).limit(limitVal), []);
};

const deduplicateByKey = (list, keyFields) => {
    const map = new Map();
    (list || []).forEach((item) => {
        if (!item) return;
        let k = null;
        for (const f of keyFields) {
            if (item[f]) {
                k = String(item[f]);
                break;
            }
        }
        if (!k) k = item.id ? `id-${item.id}` : null;
        if (k) map.set(k, item);
    });
    return Array.from(map.values());
};

const extractMonthIndex = (record, moduleType) => {
    const candidates = {
        vistorias: [record.data_hora, record.dataHora, record.created_at],
        ocorrencias: [record.data_ocorrencia, record.data_chamado, record.created_at],
        interdicoes: [record.data_hora, record.dataHora, record.created_at],
    }[moduleType] || [record.created_at];

    for (const c of candidates) {
        if (!c) continue;
        const str = String(c).trim();
        const iso = str.match(/^\d{4}-(\d{2})-\d{2}/);
        if (iso) {
            const m = parseInt(iso[1], 10) - 1;
            if (m >= 0 && m <= 11) return m;
        }
        const br = str.match(/^\d{2}\/(\d{2})\/\d{4}/);
        if (br) {
            const m = parseInt(br[1], 10) - 1;
            if (m >= 0 && m <= 11) return m;
        }
        const d = new Date(str);
        if (!isNaN(d.getTime())) return d.getMonth();
    }
    return 0;
};

const MONTH_LABELS = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];

export const exercicioReportService = {
    async fetchAllHistoricalDatasets() {
        const tenant = getActiveTenantSync();
        const tenantId = tenant?.id || DEFAULT_TENANT_ID;
        const isOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;

        const [
            vRemote,
            vLocal,
            oRemote,
            oLocal,
            iRemote,
            iLocal,
            redapEventos,
            redapPrejuizos,
            operacoes,
        ] = await Promise.all([
            isOnline
                ? fetchTenantScoped(
                    'vistorias',
                    'id, vistoria_id, created_at, data_hora, bairro, categoria_risco, tipo_info, nivel_risco, situacao_observada',
                    tenantId
                )
                : Promise.resolve([]),
            getAllVistoriasLocal().catch(() => []),
            isOnline
                ? fetchTenantScoped(
                    'ocorrencias_operacionais',
                    'id, ocorrencia_id, ocorrencia_id_format, created_at, data_ocorrencia, data_fim_ocorrencia, bairro, tipo_ocorrencia, categoria_risco, nivel_gravidade, cobrade_grupo, cobrade_subgrupo, cobrade_tipo, cobrade_subtipo, status, mortos, feridos, desalojados, desabrigados',
                    tenantId
                )
                : Promise.resolve([]),
            getOcorrenciasLocal().catch(() => []),
            isOnline
                ? fetchTenantScoped(
                    'interdicoes',
                    'id, interdicao_id, created_at, data_hora, bairro, risco_tipo, risco_grau, medida_tipo, status',
                    tenantId
                )
                : Promise.resolve([]),
            getAllInterdicoesLocal().catch(() => []),
            isOnline
                ? fetchTenantScoped('redap_eventos', 'id, nome_evento, cobrade, data_inicio, status, created_at', tenantId)
                : Promise.resolve([]),
            isOnline
                ? fetchTenantScoped('redap_prejuizos', 'id, relatorio_id, valor_estimado, created_at', tenantId)
                : Promise.resolve([]),
            isOnline
                ? fetchTenantScoped('operacao_assistencia_humanitaria', 'id, nome, data_hora_inicio, data_hora_encerramento, status, created_at', tenantId)
                : Promise.resolve([]),
        ]);

        const filterTenant = (arr) => (arr || []).filter((r) => !r?.tenant_id || r.tenant_id === tenantId);

        const vistorias = deduplicateByKey([...filterTenant(vRemote), ...filterTenant(vLocal)], ['vistoria_id', 'vistoriaId']);
        const ocorrencias = deduplicateByKey([...filterTenant(oRemote), ...filterTenant(oLocal)], ['ocorrencia_id_format', 'ocorrencia_id']);
        const interdicoes = deduplicateByKey([...filterTenant(iRemote), ...filterTenant(iLocal)], ['interdicao_id', 'interdicaoId']);

        const discoveredYears = new Set();
        vistorias.forEach((v) => discoveredYears.add(getRecordExercicio(v, 'vistorias')));
        ocorrencias.forEach((o) => discoveredYears.add(getRecordExercicio(o, 'ocorrencias')));
        interdicoes.forEach((i) => discoveredYears.add(getRecordExercicio(i, 'interdicoes')));
        (redapEventos || []).forEach((e) => discoveredYears.add(getRecordExercicio(e, 'redap')));
        (operacoes || []).forEach((op) => discoveredYears.add(getRecordExercicio(op, 'operacoes')));

        const availableYears = getAvailableExercicios(Array.from(discoveredYears)).sort((a, b) => a - b);

        return {
            tenant,
            availableYears,
            vistorias,
            ocorrencias,
            interdicoes,
            redapEventos: filterTenant(redapEventos),
            redapPrejuizos: filterTenant(redapPrejuizos),
            operacoes: filterTenant(operacoes),
        };
    },

    buildComparisonSummary(datasets) {
        const { availableYears, vistorias, ocorrencias, interdicoes, redapEventos, operacoes } = datasets;

        return availableYears.map((year) => {
            const vYear = filterRecordsByExercicio(vistorias, year, 'vistorias');
            const oYear = filterRecordsByExercicio(ocorrencias, year, 'ocorrencias');
            const iYear = filterRecordsByExercicio(interdicoes, year, 'interdicoes');
            const iActiveCarryOver = interdicoes.filter((i) => isActiveCrossYearRecord(i, year, 'interdicoes'));
            const rYear = filterRecordsByExercicio(redapEventos, year, 'redap');
            const opYear = filterRecordsByExercicio(operacoes, year, 'operacoes');

            const afetados = oYear.reduce(
                (acc, o) => ({
                    desalojados: acc.desalojados + (Number(o.desalojados) || 0),
                    desabrigados: acc.desabrigados + (Number(o.desabrigados) || 0),
                    feridos: acc.feridos + (Number(o.feridos) || 0),
                    mortos: acc.mortos + (Number(o.mortos) || 0),
                }),
                { desalojados: 0, desabrigados: 0, feridos: 0, mortos: 0 }
            );

            return {
                year,
                vistorias: vYear.length,
                ocorrencias: oYear.length,
                interdicoes: iYear.length,
                interdicoesVigentesAnteriores: iActiveCarryOver.length,
                redap: rYear.length,
                operacoes: opYear.length,
                ...afetados,
            };
        });
    },

    buildYearAnalytics(datasets, selectedYear) {
        const vList = filterRecordsByExercicio(datasets.vistorias, selectedYear, 'vistorias');
        const oList = filterRecordsByExercicio(datasets.ocorrencias, selectedYear, 'ocorrencias');
        const iList = filterRecordsByExercicio(datasets.interdicoes, selectedYear, 'interdicoes');
        const rList = filterRecordsByExercicio(datasets.redapEventos, selectedYear, 'redap');

        const monthly = MONTH_LABELS.map((mes) => ({ mes, vistorias: 0, ocorrencias: 0, interdicoes: 0 }));
        vList.forEach((v) => {
            const idx = extractMonthIndex(v, 'vistorias');
            monthly[idx].vistorias += 1;
        });
        oList.forEach((o) => {
            const idx = extractMonthIndex(o, 'ocorrencias');
            monthly[idx].ocorrencias += 1;
        });
        iList.forEach((i) => {
            const idx = extractMonthIndex(i, 'interdicoes');
            monthly[idx].interdicoes += 1;
        });

        const countBy = (arr, getter) => {
            const map = {};
            arr.forEach((item) => {
                const label = String(getter(item) || 'Não informado').trim() || 'Não informado';
                map[label] = (map[label] || 0) + 1;
            });
            return Object.entries(map)
                .map(([label, count]) => ({ label, count }))
                .sort((a, b) => b.count - a.count);
        };

        const tipologiasVistorias = countBy(vList, (v) => v.categoria_risco || v.tipo_info || 'Outros');
        const cobradeOcorrencias = countBy(
            oList,
            (o) => o.cobrade_subtipo || o.cobrade_tipo || o.tipo_ocorrencia || o.categoria_risco || 'Outros'
        );
        const distribuicaoGeografica = countBy(
            [...vList, ...oList, ...iList],
            (r) => r.bairro || 'Não informado'
        ).slice(0, 12);

        return {
            monthly,
            tipologiasVistorias,
            cobradeOcorrencias,
            distribuicaoGeografica,
            totals: {
                vistorias: vList.length,
                ocorrencias: oList.length,
                interdicoes: iList.length,
                redap: rList.length,
            },
        };
    },

    /**
     * Estrutura preparada para futura geração automatizada do:
     * RELATÓRIO ANUAL DE ATIVIDADES DA COORDENADORIA MUNICIPAL DE PROTEÇÃO E DEFESA CIVIL
     */
    buildAnnualReportPayload(datasets, year) {
        const analytics = this.buildYearAnalytics(datasets, year);
        const comparison = this.buildComparisonSummary(datasets);
        const yearRow = comparison.find((c) => Number(c.year) === Number(year)) || {};

        return {
            titulo: 'RELATÓRIO ANUAL DE ATIVIDADES DA COORDENADORIA MUNICIPAL DE PROTEÇÃO E DEFESA CIVIL',
            municipio: {
                id: datasets.tenant?.id,
                nome: datasets.tenant?.nome,
                uf: datasets.tenant?.uf,
                orgao: datasets.tenant?.orgao_nome || 'COMPDEC',
            },
            exercicio: year,
            geradoEm: new Date().toISOString(),
            secoes: {
                identificacao: { municipio: datasets.tenant?.nome, exercicio: year },
                apresentacaoGeral: { resumo: yearRow },
                quantitativoVistorias: analytics.totals.vistorias,
                quantitativoOcorrencias: analytics.totals.ocorrencias,
                interdicoesRealizadas: analytics.totals.interdicoes,
                interdicoesVigentesAnteriores: yearRow.interdicoesVigentesAnteriores || 0,
                tipologiasVistorias: analytics.tipologiasVistorias,
                distribuicaoTerritorial: analytics.distribuicaoGeografica,
                danosEPrejuizos: {
                    desalojados: yearRow.desalojados || 0,
                    desabrigados: yearRow.desabrigados || 0,
                    feridos: yearRow.feridos || 0,
                    mortos: yearRow.mortos || 0,
                },
                acoesDeResposta: { operacoesHumanitarias: yearRow.operacoes || 0, eventosRedap: analytics.totals.redap },
                atividadesPreventivas: { vistoriasPreventivas: analytics.totals.vistorias },
                indicadoresConsolidados: comparison,
                evolucaoMensal: analytics.monthly,
            },
        };
    },
};
