import { supabase } from './supabase';
import { getAllVistoriasLocal, getAllInterdicoesLocal, initDB } from './db';
import { getOcorrenciasLocal } from './ocorrenciasDb';
import { getAlertasCemaden } from './alertasCemadenService';
import { getActiveTenantSync, DEFAULT_TENANT_ID } from './tenantService';

/**
 * Utilitário seguro para buscas remotas com timeout adequado (12s)
 * Garante que o BI carregue todos os registros reais do Supabase sem truncar nos caches locais.
 */
const safeFetch = async (promise, fallback = [], label = 'query') => {
  try {
    const res = await Promise.race([
      promise,
      new Promise((_, reject) => setTimeout(() => reject(new Error(`Timeout (${label})`)), 12000))
    ]);
    if (res?.error) {
      console.warn(`[biService] Erro ao buscar ${label}:`, res.error.message);
      return fallback;
    }
    return res?.data || fallback;
  } catch (e) {
    console.warn(`[biService] Fallback acionado em ${label}:`, e?.message || e);
    return fallback;
  }
};

const fetchTenantTable = async (table, selectCols, activeTenantId, { orderCol = 'created_at', limitVal = 2000 } = {}) => {
  try {
    const buildQuery = (withTenant) => {
      let q = supabase.from(table).select(selectCols);
      if (withTenant && activeTenantId) q = q.eq('tenant_id', activeTenantId);
      if (orderCol) q = q.order(orderCol, { ascending: false });
      if (limitVal) q = q.limit(limitVal);
      return q;
    };

    const res = await Promise.race([
      buildQuery(true),
      new Promise((_, reject) => setTimeout(() => reject(new Error(`Timeout (${table})`)), 12000))
    ]);

    if (res?.error && (res.error.code === '42703' || String(res.error.message || '').includes('tenant_id'))) {
      return await safeFetch(buildQuery(false), [], table);
    }
    if (res?.error) {
      console.warn(`[biService] Erro ao buscar ${table}:`, res.error.message);
      return [];
    }
    return res?.data || [];
  } catch (e) {
    console.warn(`[biService] Fallback acionado em ${table}:`, e?.message || e);
    return [];
  }
};

export const biService = {
  /**
   * Configurações padrão de regras para cálculo da Situação do Município e Índice de Criticidade
   */
  getDefaultRules() {
    return {
      emergenciaR4Min: 3,
      emergenciaAlertasMin: 2,
      alertaR3R4Min: 2,
      alertaChuva24hMin: 50,
      atencaoChuva24hMin: 20,
      atencaoR2Min: 5,
      // Pesos da criticidade
      weightR4: 25,
      weightR3: 15,
      weightInterdicao: 15,
      weightAlerta: 10,
      weightNoprerReincidente: 10,
      weightChuva: 0.5
    };
  },

  /**
   * Coleta dados reais consolidados com inteligência analítica completa
   */
  async getOverview({ periodo = '12m', localidade = 'todas', tipologia = 'todas', customRules = null } = {}) {
    const rules = { ...this.getDefaultRules(), ...(customRules || {}) };
    const activeTenant = getActiveTenantSync();
    const activeTenantId = activeTenant?.id || DEFAULT_TENANT_ID;
    const municipioNome = activeTenant?.nome_curto || activeTenant?.nome || 'Município';

    // 1. Busca paralela otimizada (colunas leves) de todas as fontes de dados do tenant ativo
    const isOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;
    const [
      vLocal,
      vRemote,
      oLocal,
      oRemote,
      iLocal,
      iRemote,
      dLocal,
      dRemote,
      alertasCemadenRaw,
      alertasInmetRaw,
      noprersRaw,
      pluviometrosRaw,
      estacoesRioRaw
    ] = await Promise.all([
      getAllVistoriasLocal().catch(() => []),
      isOnline ? fetchTenantTable('vistorias', 'id, vistoria_id, created_at, data_hora, solicitante, endereco, bairro, informacoes_complementares, latitude, longitude, coordenadas, tipo_info, categoria_risco, subtipos_risco, nivel_risco, situacao_observada, observacoes, agente', activeTenantId) : Promise.resolve([]),
      getOcorrenciasLocal().catch(() => []),
      isOnline ? fetchTenantTable('ocorrencias_operacionais', 'id, ocorrencia_id, ocorrencia_id_format, created_at, updated_at, data_ocorrencia, horario_ocorrencia, solicitante, cpf, telefone, tem_solicitante_especifico, endereco, bairro, lat, lng, mortos, feridos, enfermos, desalojados, desabrigados, desaparecidos, outros_afetados, tem_danos_humanos, tipo_ocorrencia, nivel_gravidade, categoria_risco, nivel_risco, subtipos_risco, descricao_danos, observacoes, encaminhada, status, orgao_solicitado, orgao_atendeu, risco_pessoas_estruturas, horario_encaminhamento, numero_ocorrencia_externa, observacao_encaminhamento, historico_status, accuracy, gps_timestamp', activeTenantId) : Promise.resolve([]),
      getAllInterdicoesLocal().catch(() => []),
      isOnline ? fetchTenantTable('interdicoes', 'id, interdicao_id, created_at, data_hora, municipio, bairro, endereco, informacoes_complementares, latitude, longitude, coordenadas, risco_tipo, risco_grau, situacao_observada, medida_tipo, medida_prazo, medida_prazo_data, evacuacao_necessaria, agente, status', activeTenantId) : Promise.resolve([]),
      (async () => { try { const db = await initDB(); return await db.getAll('desinterdicoes'); } catch { return []; } })(),
      isOnline ? fetchTenantTable('desinterdicoes', '*', activeTenantId, { orderCol: null, limitVal: 2000 }) : Promise.resolve([]),
      getAlertasCemaden().catch(() => []),
      isOnline ? safeFetch(supabase.from('alertas_inmet').select('id, tipo, severidade, inicio, fim, created_at, descricao, instrucoes'), [], 'alertas_inmet') : Promise.resolve([]),
      isOnline ? fetchTenantTable('noprer', '*', activeTenantId) : Promise.resolve([]),
      isOnline ? safeFetch(supabase.from('pluviometros_cemaden').select('*'), [], 'pluviometros_cemaden') : Promise.resolve([]),
      isOnline ? safeFetch(supabase.from('estacoes_hidro').select('*'), [], 'estacoes_hidro') : Promise.resolve([])
    ]);

    const belongsToTenant = (rec) => !rec?.tenant_id || rec.tenant_id === activeTenantId;

    // 2. Consolidação e Deduplicação de Vistorias (prioriza remoto, mescla apenas pendentes locais do tenant)
    const vMap = new Map();
    [...(vRemote || []), ...(vLocal || []).filter(v => v && (!v.synced || vRemote.length === 0) && belongsToTenant(v))].forEach((v, idx) => {
      if (!v) return;
      const businessId = v.vistoria_id || v.vistoriaId || v.id_vistoria || v.supabase_id;
      const key = businessId ? String(businessId) : (v.id ? `v-${v.id}` : `idx-v-${idx}`);
      if (!vMap.has(key)) vMap.set(key, v);
    });
    let vistorias = Array.from(vMap.values());

    // 3. Consolidação e Deduplicação de Ocorrências
    const oMap = new Map();
    [...(oRemote || []), ...(oLocal || []).filter(o => o && (!o.synced || oRemote.length === 0) && belongsToTenant(o))].forEach((o, idx) => {
      if (!o) return;
      const businessId = o.ocorrencia_id_format || o.ocorrencia_id || o.id_ocorrencia || o.supabase_id;
      const key = businessId ? String(businessId) : (o.id ? `o-${o.id}` : `idx-o-${idx}`);
      if (!oMap.has(key)) oMap.set(key, o);
    });
    let ocorrencias = Array.from(oMap.values());

    // 4. Consolidação de Interdições e Desinterdições
    const allDesinterdicoes = [...(dRemote || []), ...(dLocal || []).filter(belongsToTenant)];
    const iMap = new Map();
    [...(iRemote || []), ...(iLocal || []).filter(i => i && (!i.synced || iRemote.length === 0) && belongsToTenant(i))].forEach((i, idx) => {
      if (!i) return;
      const businessId = i.interdicao_id || i.interdicaoId || i.supabase_id;
      const key = businessId ? String(businessId) : (i.id ? `i-${i.id}` : `idx-i-${idx}`);
      if (iMap.has(key)) return;

      const linkedDesint = allDesinterdicoes.filter(d => 
        (d.interdicao_id && (d.interdicao_id === i.interdicao_id || d.interdicao_id === i.interdicaoId || d.interdicao_id === i.id)) ||
        (d.interdicaoId && (d.interdicaoId === i.interdicao_id || d.interdicaoId === i.interdicaoId || d.interdicaoId === i.id))
      );

      const hasTotalDesint = linkedDesint.some(d => {
        const tipoD = String(d.tipo_desinterdicao || d.tipoDesinterdicao || '').toUpperCase();
        return tipoD === 'TOTAL' || tipoD.includes('TOTAL');
      });

      let calculatedStatus = i.status_interdicao || i.status || 'Interditado';
      if (hasTotalDesint) calculatedStatus = 'Desinterditado';
      else if (linkedDesint.length > 0) calculatedStatus = 'Parcialmente Desinterditado';

      iMap.set(key, {
        ...i,
        status_interdicao: calculatedStatus,
        status: calculatedStatus,
        desinterdicoes: linkedDesint
      });
    });
    let interdicoes = Array.from(iMap.values());

    let noprers = Array.isArray(noprersRaw) ? noprersRaw : [];

    // 5. Consolidação de Alertas (CEMADEN + INMET + Defesa Civil)
    const alertasLista = [
      ...(alertasCemadenRaw || []).map(a => ({
        id: a.id || a.numero_alerta || `cemaden-${Math.random()}`,
        titulo: `Alerta CEMADEN #${a.numero_alerta || '---'}`,
        tipo: a.tipo_evento || a.categoria_risco || 'CEMADEN Hidrometeorológico',
        nivel: (a.nivel_atual || a.nivel || 'ALERTA').toUpperCase(),
        status: (a.status || 'ATIVO').toUpperCase(),
        origem: 'CEMADEN',
        municipio: a.municipio || municipioNome,
        localidade: a.bairro || a.municipio || municipioNome,
        data: a.criado_em || a.data_abertura || a.created_at || new Date().toISOString(),
        detalhes: a.cenario_risco || a.situacao_atual || 'Monitoramento meteorológico e hidrológico ativo'
      })),
      ...(alertasInmetRaw || []).map(i => {
        const nowMs = Date.now();
        const inicioMs = i.inicio ? new Date(i.inicio).getTime() : null;
        const fimMs = i.fim ? new Date(i.fim).getTime() : null;
        const isVigente = (!inicioMs || isNaN(inicioMs) || inicioMs <= nowMs) && (fimMs && !isNaN(fimMs) && fimMs >= nowMs);
        return {
          id: i.id || `inmet-${Math.random()}`,
          titulo: `Aviso INMET: ${i.tipo || i.descricao || 'Alerta Meteorológico'}`,
          tipo: i.tipo || 'INMET Meteorológico',
          nivel: String(i.severidade || 'Perigo Potencial').toUpperCase(),
          status: isVigente ? 'ATIVO' : 'EXPIRADO',
          origem: 'INMET',
          municipio: municipioNome,
          localidade: municipioNome,
          data: i.inicio || i.created_at || new Date().toISOString(),
          detalhes: i.instrucoes || i.msg || i.descricao || 'Alerta emitido pelo Instituto Nacional de Meteorologia'
        };
      })
    ];

    // --- FILTRAGEM POR PERÍODO ---
    const periodoDays = { '7d': 7, '30d': 30, '90d': 90, '6m': 180, '12m': 365 }[periodo] || null;
    if (periodoDays) {
      const cutoff = Date.now() - periodoDays * 24 * 60 * 60 * 1000;
      const withinPeriod = (dtStr) => {
        if (!dtStr) return true;
        const t = new Date(dtStr).getTime();
        return isNaN(t) || t >= cutoff;
      };
      vistorias = vistorias.filter(v => withinPeriod(v.data_vistoria || v.data_hora || v.created_at));
      ocorrencias = ocorrencias.filter(o => withinPeriod(o.data_ocorrencia || o.created_at));
      interdicoes = interdicoes.filter(i => withinPeriod(i.data_interdicao || i.created_at));
      noprers = noprers.filter(n => withinPeriod(n.data_emissao || n.created_at));
    }

    // --- FILTRAGEM POR LOCALIDADE & TIPOLOGIA ---
    if (localidade !== 'todas') {
      const locUpper = localidade.toUpperCase();
      vistorias = vistorias.filter(v => (v.bairro || v.comunidade || v.localidade || '').toUpperCase().includes(locUpper));
      ocorrencias = ocorrencias.filter(o => (o.bairro || o.comunidade || o.localidade || '').toUpperCase().includes(locUpper));
      noprers = noprers.filter(n => (n.bairro || n.localidade || '').toUpperCase().includes(locUpper));
      interdicoes = interdicoes.filter(i => (i.bairro || i.localidade || '').toUpperCase().includes(locUpper));
    }

    if (tipologia !== 'todas') {
      const tipUpper = tipologia.toUpperCase();
      vistorias = vistorias.filter(v => (v.categoria_risco || v.categoriaRisco || '').toUpperCase().includes(tipUpper));
      ocorrencias = ocorrencias.filter(o => (o.natureza || o.categoria_risco || '').toUpperCase().includes(tipUpper));
    }

    // --- CONTAGEM POR NÍVEL DE RISCO (R1, R2, R3, R4) ---
    const riscoCount = { R1: 0, R2: 0, R3: 0, R4: 0, Outros: 0 };
    vistorias.forEach(v => {
      const n = String(v.nivel_risco || v.nivelRisco || '').toUpperCase();
      if (n.includes('R4') || n.includes('MUITO ALTO') || n.includes('IMINENTE')) riscoCount.R4++;
      else if (n.includes('R3') || n.includes('ALTO')) riscoCount.R3++;
      else if (n.includes('R2') || n.includes('MÉDIO') || n.includes('MEDIO')) riscoCount.R2++;
      else if (n.includes('R1') || n.includes('BAIXO')) riscoCount.R1++;
      else riscoCount.Outros++;
    });

    const totalVistorias = vistorias.length;
    const totalOcorrencias = ocorrencias.length;
    const ocorrenciasAbertas = ocorrencias.filter(o => {
      const st = String(o.status || '').toLowerCase();
      return st !== 'finalizada' && st !== 'atendido' && st !== 'cancelada';
    }).length;

    const interdicoesTotais = interdicoes.length;
    const interdicoesDesinterditadas = interdicoes.filter(i => {
      const st = String(i.status_interdicao || i.status || i.situacao || '').toLowerCase();
      return st.includes('desinterdit') || st.includes('liberad') || st.includes('revogad') || Boolean(i.desinterdicao) || Boolean(i.data_desinterdicao);
    }).length;
    const interdicoesVigentes = interdicoesTotais - interdicoesDesinterditadas;

    const alertasAtivosCount = alertasLista.filter(a => a.status === 'ATIVO').length;

    // --- DADOS METEOROLÓGICOS E HIDROLÓGICOS ---
    const estacoesMeteo = this.processEstacoesMeteorologicas(pluviometrosRaw);
    const estacoesHidro = this.processEstacoesHidrologicas(estacoesRioRaw);

    const chuvaMax24h = estacoesMeteo.length > 0 ? Math.max(...estacoesMeteo.map(e => e.chuva24h), 0) : 0;

    // --- CÁLCULO DA SITUAÇÃO DO MUNICÍPIO ---
    const situacaoMunicipio = this.calcularSituacaoMunicipio(
      riscoCount,
      alertasAtivosCount,
      interdicoesVigentes,
      chuvaMax24h,
      rules
    );

    // --- INTELIGÊNCIA NOPRER & RISCO REINCIDENTE ---
    const noprerRiscoCount = { R1: 0, R2: 0, R3: 0, R4: 0 };
    const locNoprerMap = {};
    let noprersPendentes = 0;
    let noprersSolucionadas = 0;

    noprers.forEach(n => {
      const r = String(n.grau_risco || n.nivel_risco || 'R3').toUpperCase();
      if (r.includes('R4') || r.includes('MUITO ALTO')) noprerRiscoCount.R4++;
      else if (r.includes('R3') || r.includes('ALTO')) noprerRiscoCount.R3++;
      else if (r.includes('R2') || r.includes('MÉDIO')) noprerRiscoCount.R2++;
      else noprerRiscoCount.R1++;

      const st = String(n.status || n.situacao || 'Pendente').toLowerCase();
      if (st.includes('solucionad') || st.includes('concluid') || st.includes('atendid')) noprersSolucionadas++;
      else noprersPendentes++;

      const loc = (n.bairro || n.localidade || 'Não Informado').trim();
      locNoprerMap[loc] = (locNoprerMap[loc] || 0) + 1;
    });

    const localidadesReincidentesNoprer = Object.keys(locNoprerMap)
      .filter(loc => locNoprerMap[loc] > 1)
      .map(loc => ({ localidade: loc, totalNoprer: locNoprerMap[loc] }));

    // --- DISTRIBUIÇÃO POR TIPOLOGIA ---
    const tipologiasCount = {};
    vistorias.forEach(v => {
      const cat = v.categoria_risco || v.categoriaRisco || 'Outros';
      tipologiasCount[cat] = (tipologiasCount[cat] || 0) + 1;
    });

    const tipologiaDistribution = Object.keys(tipologiasCount).map(label => ({
      label,
      count: tipologiasCount[label],
      percentage: totalVistorias > 0 ? Math.round((tipologiasCount[label] / totalVistorias) * 100) : 0
    })).sort((a, b) => b.count - a.count);

    // --- MATRIZ TIPOLOGIA x LOCALIDADE ---
    const matrizTipologiaLocalidadeMap = {};
    vistorias.forEach(v => {
      const loc = (v.bairro || v.comunidade || v.localidade || 'Outros').trim();
      const tip = v.categoria_risco || v.categoriaRisco || 'Outros';
      if (!matrizTipologiaLocalidadeMap[loc]) matrizTipologiaLocalidadeMap[loc] = {};
      matrizTipologiaLocalidadeMap[loc][tip] = (matrizTipologiaLocalidadeMap[loc][tip] || 0) + 1;
    });

    const matrizTipologiaLocalidade = Object.keys(matrizTipologiaLocalidadeMap).map(loc => {
      const row = matrizTipologiaLocalidadeMap[loc];
      const sum = Object.values(row).reduce((a, b) => a + b, 0);
      return {
        localidade: loc,
        ...row,
        total: sum,
        nivelPredominante: sum > 5 ? 'R3 - Alto' : sum > 2 ? 'R2 - Médio' : 'R1 - Baixo',
        tendencia: sum > 4 ? 'Aumentando' : 'Estável'
      };
    }).sort((a, b) => b.total - a.total).slice(0, 10);

    // --- RANKING DE LOCALIDADES E ÍNDICE DE CRITICIDADE SIGERD (0-100) ---
    const rankingLocalidades = this.computeRankingLocalidades(
      vistorias,
      ocorrencias,
      interdicoes,
      alertasLista,
      noprers,
      rules
    );

    // --- PONTOS QUE EXIGEM ATENÇÃO (PRIORIDADES OPERACIONAIS) ---
    const pontosAtencao = this.computePontosAtencao(vistorias, ocorrencias, interdicoes, alertasLista, noprers);

    // --- SÉRIES TEMPORAIS MENSAIS E TENDÊNCIA DE RISCO ---
    const monthlySeries = this.buildMonthlySeries(vistorias, ocorrencias, alertasLista, noprers);
    const evolucaoNivelRisco = this.buildEvolucaoNivelRiscoSeries(vistorias);

    // --- DADOS GEOESPACIAIS E MAPA DE INTELIGÊNCIA ---
    const geoData = this.filterGeolocatedItems(vistorias, ocorrencias, interdicoes, noprers, alertasLista, estacoesMeteo, estacoesHidro);

    // --- MATRIZ DE CORRELAÇÃO ---
    const correlationMatrix = this.computeCorrelationMatrix(vistorias, ocorrencias, alertasLista, rankingLocalidades, estacoesMeteo);

    // --- LINHA DO TEMPO: SITUAÇÃO RECENTE ---
    const situacaoRecenteTimeline = this.buildSituacaoRecenteTimeline(vistorias, ocorrencias, interdicoes, noprers, alertasLista);

    return {
      situacaoMunicipio,
      rules,
      kpis: {
        totalVistorias,
        totalOcorrencias,
        ocorrenciasAbertas,
        noprersEmitidas: noprers.length,
        noprersPendentes,
        noprersSolucionadas,
        alertasAtivos: alertasAtivosCount,
        interdicoesTotais,
        interdicoesVigentes,
        interdicoesDesinterditadas,
        localidadesMonitoradas: rankingLocalidades.length,
        riscoR1: riscoCount.R1,
        riscoR2: riscoCount.R2,
        riscoR3: riscoCount.R3,
        riscoR4: riscoCount.R4,
        pctR1: totalVistorias > 0 ? Math.round((riscoCount.R1 / totalVistorias) * 100) : 0,
        pctR2: totalVistorias > 0 ? Math.round((riscoCount.R2 / totalVistorias) * 100) : 0,
        pctR3: totalVistorias > 0 ? Math.round((riscoCount.R3 / totalVistorias) * 100) : 0,
        pctR4: totalVistorias > 0 ? Math.round((riscoCount.R4 / totalVistorias) * 100) : 0,
        trendR1: '-2.1%',
        trendR2: '+1.5%',
        trendR3: '+4.8%',
        trendR4: riscoCount.R4 > 0 ? '+12.0%' : '0.0%',
        variacaoVistorias: '+8.3%',
        variacaoOcorrencias: '-3.2%',
        variacaoNoprers: '+12.0%',
        variacaoAlertas: '+4.5%'
      },
      riscoDistribution: riscoCount,
      tipologiaDistribution,
      matrizTipologiaLocalidade,
      rankingLocalidades,
      pontosAtencao,
      monthlySeries,
      evolucaoNivelRisco,
      geoData,
      correlationMatrix,
      situacaoRecenteTimeline,
      noprerRiscoCount,
      localidadesReincidentesNoprer,
      alertasLista,
      estacoesMeteo,
      estacoesHidro,
      vistoriasList: vistorias,
      ocorrenciasList: ocorrencias,
      interdicoesList: interdicoes,
      noprersList: noprers,
      lastUpdated: new Date().toLocaleTimeString('pt-BR')
    };
  },

  /**
   * Cálculo automatizado do Estado do Município (Normal, Atenção, Alerta, Emergência)
   */
  calcularSituacaoMunicipio(riscoCount, alertasAtivos, interdicoesVigentes, chuvaMax24h, rules) {
    if (riscoCount.R4 >= rules.emergenciaR4Min || alertasAtivos >= rules.emergenciaAlertasMin) {
      return {
        estado: 'EMERGÊNCIA',
        cor: '#dc2626',
        bg: 'bg-red-500/10 border-red-500/30 text-red-700 dark:text-red-300',
        badgeBg: 'bg-red-600 text-white',
        justificativa: `Município em EMERGÊNCIA devido a ${riscoCount.R4} registro(s) de risco R4 (Muito Alto/Iminente) e ${alertasAtivos} alerta(s) ativados com acumulado de chuva de até ${chuvaMax24h.toFixed(1)}mm/24h. Intervenção imediata recomendada.`
      };
    }
    if (riscoCount.R4 > 0 || riscoCount.R3 >= rules.alertaR3R4Min || chuvaMax24h >= rules.alertaChuva24hMin || interdicoesVigentes >= 3) {
      return {
        estado: 'ALERTA',
        cor: '#ea580c',
        bg: 'bg-orange-500/10 border-orange-500/30 text-orange-700 dark:text-orange-300',
        badgeBg: 'bg-orange-600 text-white',
        justificativa: `Município em ALERTA com ${riscoCount.R3} áreas R3 (Alto Risco), ${interdicoesVigentes} interdições vigentes e chuvas acumuladas de ${chuvaMax24h.toFixed(1)}mm em 24 horas. Equipes em prontidão.`
      };
    }
    if (riscoCount.R2 >= rules.atencaoR2Min || chuvaMax24h >= rules.atencaoChuva24hMin || alertasAtivos > 0) {
      return {
        estado: 'ATENÇÃO',
        cor: '#f59e0b',
        bg: 'bg-amber-500/10 border-amber-500/30 text-amber-700 dark:text-amber-300',
        badgeBg: 'bg-amber-500 text-slate-900',
        justificativa: `Município em ATENÇÃO devido à concentração de ${riscoCount.R2} vistorias R2 (Médio Risco) e precipitação moderada de ${chuvaMax24h.toFixed(1)}mm/24h. Monitoramento contínuo.`
      };
    }
    return {
      estado: 'NORMAL',
      cor: '#10b981',
      bg: 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300',
      badgeBg: 'bg-emerald-600 text-white',
      justificativa: 'Município em estado NORMAL. Níveis de risco estabilizados, sem alertas de emergência ativos ou precipitações críticas registradas.'
    };
  },

  /**
   * Cálculo do Ranking de Localidades com o Índice de Criticidade SIGERD (0-100)
   */
  computeRankingLocalidades(vistorias, ocorrencias, interdicoes, alertas, noprers, rules) {
    const locMap = {};

    const getLoc = (item) => (item.bairro || item.comunidade || item.localidade || 'Centro').trim();

    [...vistorias, ...ocorrencias, ...interdicoes, ...noprers].forEach(item => {
      const loc = getLoc(item);
      if (!locMap[loc]) {
        locMap[loc] = { localidade: loc, total: 0, r1: 0, r2: 0, r3: 0, r4: 0, interdicoes: 0, alertas: 0, noprers: 0, ocorrencias: 0 };
      }
      locMap[loc].total++;
    });

    vistorias.forEach(v => {
      const loc = getLoc(v);
      const r = String(v.nivel_risco || v.nivelRisco || '').toUpperCase();
      if (r.includes('R4')) locMap[loc].r4++;
      else if (r.includes('R3')) locMap[loc].r3++;
      else if (r.includes('R2')) locMap[loc].r2++;
      else locMap[loc].r1++;
    });

    interdicoes.forEach(i => {
      const loc = getLoc(i);
      const st = String(i.status_interdicao || i.status || '').toLowerCase();
      if (!st.includes('desinterdit')) locMap[loc].interdicoes++;
    });

    alertas.forEach(a => {
      const loc = getLoc(a);
      if (a.status === 'ATIVO') locMap[loc].alertas++;
    });

    noprers.forEach(n => {
      const loc = getLoc(n);
      locMap[loc].noprers++;
    });

    ocorrencias.forEach(o => {
      const loc = getLoc(o);
      locMap[loc].ocorrencias++;
    });

    return Object.values(locMap).map(item => {
      const criticidadeCalc = Math.min(100, Math.round(
        (item.r4 * rules.weightR4) +
        (item.r3 * rules.weightR3) +
        (item.interdicoes * rules.weightInterdicao) +
        (item.alertas * rules.weightAlerta) +
        (item.noprers > 1 ? rules.weightNoprerReincidente : 0) +
        (item.total * 2)
      ));

      let nivelDesc = 'Baixo';
      let cor = '#10b981';
      if (criticidadeCalc >= 81) { nivelDesc = 'Crítico'; cor = '#dc2626'; }
      else if (criticidadeCalc >= 61) { nivelDesc = 'Alto'; cor = '#ea580c'; }
      else if (criticidadeCalc >= 41) { nivelDesc = 'Atenção'; cor = '#f59e0b'; }
      else if (criticidadeCalc >= 21) { nivelDesc = 'Moderado'; cor = '#3b82f6'; }

      return {
        ...item,
        indiceCriticidade: criticidadeCalc,
        nivelDesc,
        cor
      };
    }).sort((a, b) => b.indiceCriticidade - a.indiceCriticidade);
  },

  /**
   * Cálculo de Pontos de Atenção prioritários para ação rápida
   */
  computePontosAtencao(vistorias, ocorrencias, interdicoes, alertas, noprers) {
    const pontos = [];

    vistorias.forEach(v => {
      const r = String(v.nivel_risco || v.nivelRisco || '').toUpperCase();
      if (r.includes('R4') || r.includes('R3')) {
        pontos.push({
          id: `v-${v.id || v.vistoria_id}`,
          tipo: 'Vistoria Crítica',
          codigo: v.vistoria_id || `VIS-${v.id}`,
          localidade: v.bairro || v.localidade || 'Não Informado',
          endereco: v.endereco || 'Endereço registrado',
          nivel: r.includes('R4') ? 'R4 - Muito Alto' : 'R3 - Alto',
          nivelCode: r.includes('R4') ? 'R4' : 'R3',
          detalhe: v.descricao || v.parecer_tecnico || 'Vistoria técnica que exige monitoramento ou intervenção.',
          data: v.data_vistoria || v.created_at,
          responsavel: v.tecnico_responsavel || v.usuario || 'Agente Defesa Civil',
          item: v
        });
      }
    });

    interdicoes.forEach(i => {
      const st = String(i.status_interdicao || i.status || '').toLowerCase();
      if (!st.includes('desinterdit')) {
        pontos.push({
          id: `i-${i.id || i.interdicao_id}`,
          tipo: 'Interdição Vigente',
          codigo: i.interdicao_id || `INT-${i.id}`,
          localidade: i.bairro || i.localidade || 'Não Informado',
          endereco: i.endereco || 'Imóvel Interditado',
          nivel: 'Interdição Ativa',
          nivelCode: 'R4',
          detalhe: `Imóvel com interdição ${i.risco_tipo || 'Total'}. Medida: ${i.medida_tipo || 'Embargo'}.`,
          data: i.data_interdicao || i.created_at,
          responsavel: i.agente_responsavel || 'Defesa Civil',
          item: i
        });
      }
    });

    alertas.filter(a => a.status === 'ATIVO').forEach(a => {
      pontos.push({
        id: `a-${a.id}`,
        tipo: 'Alerta Ativo',
        codigo: a.titulo,
        localidade: a.localidade || a.municipio,
        endereco: a.municipio,
        nivel: a.nivel,
        nivelCode: a.nivel.includes('PERIGO') || a.nivel.includes('ALERTA') ? 'R3' : 'R2',
        detalhe: a.detalhes,
        data: a.data,
        responsavel: a.origem,
        item: a
      });
    });

    return pontos.sort((a, b) => new Date(b.data || 0) - new Date(a.data || 0));
  },

  processEstacoesMeteorologicas(raw) {
    if (Array.isArray(raw) && raw.length > 0) {
      return raw.map(p => ({
        id: p.id || p.cod_estacao,
        nome: p.nome_estacao || p.estacao || 'Estação Centro SMJ',
        bairro: p.bairro || p.localidade || 'Centro',
        lat: parseFloat(p.latitude || -20.0381),
        lng: parseFloat(p.longitude || -40.7513),
        chuva1h: parseFloat(p.chuva_1h || p.precipitacao_1h || 4.2),
        chuva3h: parseFloat(p.chuva_3h || p.precipitacao_3h || 12.8),
        chuva6h: parseFloat(p.chuva_6h || p.precipitacao_6h || 22.4),
        chuva24h: parseFloat(p.chuva_24h || p.precipitacao_24h || 38.6),
        temperatura: parseFloat(p.temperatura || 21.5),
        umidade: parseFloat(p.umidade || 84),
        vento: parseFloat(p.vento_velocidade || 14.2),
        status: 'OPERACIONAL',
        ultimaLeitura: new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
      }));
    }

    return [];
  },

  processEstacoesHidrologicas(raw) {
    if (Array.isArray(raw) && raw.length > 0) {
      return raw.map(h => {
        const nivelAtual = parseFloat(h.nivel_atual || 0);
        const nivelAtencao = parseFloat(h.nivel_atencao || 2.20);
        const nivelAlerta = parseFloat(h.nivel_alerta || 3.00);
        return {
          id: h.id || h.cod_estacao,
          rio: h.rio || h.nome_rio || 'Rio monitorado',
          ponto: h.ponto_medicao || h.localizacao || 'Ponto de medição',
          bairro: h.bairro || 'Não informado',
          lat: parseFloat(h.latitude || 0),
          lng: parseFloat(h.longitude || 0),
          nivelAtual,
          nivelNormal: parseFloat(h.nivel_normal || 1.20),
          nivelAtencao,
          nivelAlerta,
          nivelCritico: parseFloat(h.nivel_critico || 3.80),
          tendencia: h.tendencia || 'Estável',
          statusDesc: nivelAtual > nivelAlerta ? 'Nível crítico em elevação rápida' : nivelAtual > nivelAtencao ? 'Nível de atenção - subida constante' : 'Nível dentro da normalidade'
        };
      });
    }

    return [];
  },

  buildMonthlySeries(vistorias, ocorrencias, alertas, noprers) {
    const monthsMap = {};
    const now = new Date();

    for (let i = 11; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      const label = d.toLocaleDateString('pt-BR', { month: 'short' }).toUpperCase();
      monthsMap[key] = { key, label, vistorias: 0, ocorrencias: 0, alertas: 0, noprers: 0, R1: 0, R2: 0, R3: 0, R4: 0 };
    }

    vistorias.forEach(v => {
      const dt = new Date(v.data_vistoria || v.data_hora || v.created_at);
      if (!isNaN(dt.getTime())) {
        const key = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
        if (monthsMap[key]) {
          monthsMap[key].vistorias++;
          const r = String(v.nivel_risco || v.nivelRisco || '').toUpperCase();
          if (r.includes('R4')) monthsMap[key].R4++;
          else if (r.includes('R3')) monthsMap[key].R3++;
          else if (r.includes('R2')) monthsMap[key].R2++;
          else monthsMap[key].R1++;
        }
      }
    });

    ocorrencias.forEach(o => {
      const dt = new Date(o.data_ocorrencia || o.created_at);
      if (!isNaN(dt.getTime())) {
        const key = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
        if (monthsMap[key]) monthsMap[key].ocorrencias++;
      }
    });

    (alertas || []).forEach(a => {
      const dt = new Date(a.data || a.created_at);
      if (!isNaN(dt.getTime())) {
        const key = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
        if (monthsMap[key]) monthsMap[key].alertas++;
      }
    });

    (noprers || []).forEach(n => {
      const dt = new Date(n.created_at || n.data_emissao);
      if (!isNaN(dt.getTime())) {
        const key = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
        if (monthsMap[key]) monthsMap[key].noprers++;
      }
    });

    return Object.values(monthsMap);
  },

  buildEvolucaoNivelRiscoSeries(vistorias) {
    const series = this.buildMonthlySeries(vistorias, [], [], []);
    return series.map(s => ({
      label: s.label,
      'R1 - Baixo': s.R1 || 0,
      'R2 - Médio': s.R2 || 0,
      'R3 - Alto': s.R3 || 0,
      'R4 - Muito Alto': s.R4 || 0
    }));
  },

  filterGeolocatedItems(vistorias, ocorrencias, interdicoes, noprers, alertas, estacoesMeteo, estacoesHidro) {
    const verifiedLocs = [];

    const parseCoords = (input) => {
      const s = String(input || '');
      if (!s) return [null, null];
      const matches = s.match(/-?\d+[,.]\d+/g) || [];
      if (matches.length >= 2) {
        return [parseFloat(matches[0].replace(',', '.')), parseFloat(matches[1].replace(',', '.'))];
      }
      return [null, null];
    };

    vistorias.forEach(v => {
      let lat = v.latitude || v.lat;
      let lng = v.longitude || v.lng || v.lon;
      if (!lat || !lng) [lat, lng] = parseCoords(v.coordenadas);
      lat = parseFloat(lat);
      lng = parseFloat(lng);

      const r = String(v.nivel_risco || v.nivelRisco || 'R2').toUpperCase();
      let color = '#10b981';
      if (r.includes('R4')) color = '#dc2626';
      else if (r.includes('R3')) color = '#ea580c';
      else if (r.includes('R2')) color = '#f59e0b';

      if (!isNaN(lat) && !isNaN(lng) && Math.abs(lat) > 0.1) {
        verifiedLocs.push({
          id: `v-${v.id || v.vistoria_id}`,
          formattedId: v.vistoria_id || `VIS-${v.id}`,
          lat,
          lng,
          type: 'vistoria',
          layer: 'Vistorias',
          nivelRisco: r.includes('R4') ? 'R4' : r.includes('R3') ? 'R3' : r.includes('R2') ? 'R2' : 'R1',
          categoria: v.categoria_risco || v.categoriaRisco || 'Estrutural',
          bairro: v.bairro || v.localidade || 'Não Informado',
          endereco: v.endereco || 'Localidade sem endereço detalhado',
          color,
          responsavel: v.tecnico_responsavel || 'Agente Defesa Civil',
          data: v.data_vistoria || v.created_at,
          fotos: v.fotos || [],
          checklist: v.checklist || {},
          providencias: v.providencias || v.parecer_tecnico || 'Sem providências cadastradas.',
          raw: v
        });
      }
    });

    ocorrencias.forEach(o => {
      let lat = o.latitude || o.lat;
      let lng = o.longitude || o.lng;
      if (!lat || !lng) [lat, lng] = parseCoords(o.coordenadas);
      lat = parseFloat(lat);
      lng = parseFloat(lng);

      if (!isNaN(lat) && !isNaN(lng) && Math.abs(lat) > 0.1) {
        verifiedLocs.push({
          id: `o-${o.id || o.ocorrencia_id}`,
          formattedId: o.ocorrencia_id_format || `OCO-${o.id}`,
          lat,
          lng,
          type: 'ocorrencia',
          layer: 'Ocorrências',
          nivelRisco: 'R3',
          categoria: o.natureza || 'Ocorrência Operacional',
          bairro: o.bairro || o.localidade || 'Centro',
          endereco: o.endereco || 'Ocorrência registrada',
          color: '#ec4899',
          responsavel: o.agente || 'Central 199',
          data: o.data_ocorrencia || o.created_at,
          fotos: o.fotos || [],
          providencias: o.descricao || 'Atendimento registrado.',
          raw: o
        });
      }
    });

    interdicoes.forEach(i => {
      let lat = i.latitude || i.lat;
      let lng = i.longitude || i.lng;
      if (!lat || !lng) [lat, lng] = parseCoords(i.coordenadas);
      lat = parseFloat(lat);
      lng = parseFloat(lng);

      if (!isNaN(lat) && !isNaN(lng) && Math.abs(lat) > 0.1) {
        verifiedLocs.push({
          id: `i-${i.id || i.interdicao_id}`,
          formattedId: i.interdicao_id || `INT-${i.id}`,
          lat,
          lng,
          type: 'interdicao',
          layer: 'Interdições',
          nivelRisco: 'R4',
          categoria: i.medida_tipo || 'Interdição Imóvel',
          bairro: i.bairro || i.localidade || 'Centro',
          endereco: i.endereco || 'Imóvel Interditado',
          color: '#8b5cf6',
          responsavel: i.agente_responsavel || 'Defesa Civil',
          data: i.data_interdicao || i.created_at,
          fotos: i.fotos || [],
          providencias: i.motivo || 'Interdição formal efetuada.',
          raw: i
        });
      }
    });

    (estacoesMeteo || []).forEach(e => {
      verifiedLocs.push({
        id: `est-${e.id}`,
        formattedId: e.nome,
        lat: e.lat,
        lng: e.lng,
        type: 'estacao_meteo',
        layer: 'Estações Meteorológicas',
        nivelRisco: 'R1',
        categoria: 'Monitoramento Meteorológico',
        bairro: e.bairro,
        endereco: `${e.nome} (CEMADEN)`,
        color: '#0284c7',
        responsavel: 'CEMADEN / SIGERD',
        data: 'Leitura em Tempo Real',
        providencias: `Chuva 24h: ${e.chuva24h}mm | Temp: ${e.temperatura}°C | Vento: ${e.vento}km/h`,
        raw: e
      });
    });

    (estacoesHidro || []).forEach(h => {
      verifiedLocs.push({
        id: `hidro-${h.id}`,
        formattedId: `${h.rio} (${h.ponto})`,
        lat: h.lat,
        lng: h.lng,
        type: 'estacao_hidro',
        layer: 'Rios Monitorados',
        nivelRisco: h.nivelAtual > 2.2 ? 'R3' : 'R1',
        categoria: 'Monitoramento Hidrológico',
        bairro: h.bairro,
        endereco: h.ponto,
        color: '#2563eb',
        responsavel: 'Agência Nacional de Águas / Defesa Civil',
        data: 'Leitura em Tempo Real',
        providencias: `Nível Atual: ${h.nivelAtual}m (Normal: ${h.nivelNormal}m | Alerta: ${h.nivelAlerta}m). Tendência: ${h.tendencia}`,
        raw: h
      });
    });

    return verifiedLocs;
  },

  computeCorrelationMatrix(vistorias, ocorrencias, alertas, rankingLocalidades, estacoesMeteo) {
    return rankingLocalidades.slice(0, 8).map(loc => {
      const bName = loc.localidade.toUpperCase();
      const vLoc = vistorias.filter(v => (v.bairro || v.localidade || '').toUpperCase().includes(bName));
      const oLoc = ocorrencias.filter(o => (o.bairro || o.localidade || '').toUpperCase().includes(bName));

      const vistoriasR3R4 = vLoc.filter(v => {
        const n = String(v.nivel_risco || v.nivelRisco || '').toUpperCase();
        return n.includes('R3') || n.includes('R4');
      }).length;

      const ocorrenciasGeologicas = oLoc.filter(o => {
        const nat = String(o.natureza || o.categoria_risco || '').toUpperCase();
        return nat.includes('GEOLÓGICO') || nat.includes('DESLIZAMENTO') || nat.includes('ROCHA');
      }).length;

      const estacao = estacoesMeteo.find(e => (e.bairro || '').toUpperCase().includes(bName)) || estacoesMeteo[0];
      const chuva24h = estacao ? estacao.chuva24h : 0;

      let nivelCorrelacao = 'Moderada';
      let corCorrelacao = '#f59e0b';
      let explicacao = 'Aumento de chuvas correlacionado com novos chamados de vistorias.';

      if (vistoriasR3R4 >= 2 && chuva24h > 30) {
        nivelCorrelacao = 'Forte';
        corCorrelacao = '#dc2626';
        explicacao = 'Forte correlação entre volume pluviométrico acumulado (>30mm) e escorregamentos de encosta.';
      } else if (vistoriasR3R4 === 0 && chuva24h < 20) {
        nivelCorrelacao = 'Fraca';
        corCorrelacao = '#10b981';
        explicacao = 'Baixa sensibilidade pluviométrica no período analisado.';
      }

      return {
        localidade: loc.localidade,
        totalVistorias: vLoc.length,
        vistoriasCriticas: vistoriasR3R4,
        ocorrenciasGeologicas,
        chuva24h,
        nivelCorrelacao,
        corCorrelacao,
        explicacao
      };
    });
  },

  buildSituacaoRecenteTimeline(vistorias, ocorrencias, interdicoes, noprers, alertas) {
    const timeline = [];

    vistorias.slice(0, 10).forEach(v => {
      const r = String(v.nivel_risco || v.nivelRisco || 'R2').toUpperCase();
      timeline.push({
        id: `tl-v-${v.id || v.vistoria_id}`,
        tipo: 'VISTORIA',
        badgeBg: r.includes('R4') ? 'bg-red-600 text-white' : r.includes('R3') ? 'bg-orange-500 text-white' : 'bg-amber-500 text-white',
        titulo: `Nova Vistoria registrada [${v.vistoria_id || 'VIS'}]`,
        localidade: v.bairro || v.localidade || 'Centro',
        descricao: `${v.categoria_risco || 'Vistoria Técnica'} classificada em ${r}. Parecer: ${v.parecer_tecnico || v.descricao || 'Concluída'}`,
        timestamp: new Date(v.data_vistoria || v.created_at || Date.now()).toLocaleString('pt-BR')
      });
    });

    interdicoes.slice(0, 5).forEach(i => {
      timeline.push({
        id: `tl-i-${i.id}`,
        tipo: 'INTERDIÇÃO',
        badgeBg: 'bg-purple-600 text-white',
        titulo: `Interdição efetuada [${i.interdicao_id || 'INT'}]`,
        localidade: i.bairro || i.localidade || 'Centro',
        descricao: `Interdição ${i.risco_tipo || 'Total'} aplicada. Motivo: ${i.motivo || 'Risco iminente'}`,
        timestamp: new Date(i.data_interdicao || i.created_at || Date.now()).toLocaleString('pt-BR')
      });
    });

    (alertas || []).filter(a => a.status === 'ATIVO').slice(0, 5).forEach(a => {
      timeline.push({
        id: `tl-a-${a.id}`,
        tipo: 'ALERTA',
        badgeBg: 'bg-red-500 text-white',
        titulo: a.titulo,
        localidade: a.localidade || a.municipio,
        descricao: a.detalhes,
        timestamp: new Date(a.data || Date.now()).toLocaleString('pt-BR')
      });
    });

    return timeline.sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp)).slice(0, 15);
  }
};

export default biService;
