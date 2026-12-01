import { supabase } from './supabase';
import { generateRedapDocumentIa } from './ai';
import {
    DEFAULT_REDAP_MODELS,
    SECRETARIA_CATALOG,
    getModelForSecretaria,
    calculateReportProgress,
} from '../utils/redapModelsConfig';

/**
 * Serviço REDAP V3 — Alinhado ao Manual de Implementação REDAP v1.0.
 *
 * Opera diretamente sobre as tabelas relacionais `redap_relatorios`, `redap_danos`,
 * `redap_prejuizos`, `redap_equipes`, `redap_recursos`, `redap_despesas`,
 * `redap_anexos`, `redap_pendencias`, `redap_historico` e `redap_modelos`.
 *
 * Inclui fallback transparente em localStorage caso a migration SQL v3 ainda
 * não tenha sido executada no Supabase, permitindo uso imediato sem erros.
 */

const LOCAL_STORE_KEY = 'sigerd_redap_v3_fallback_v1';
const LOCAL_USER_LINKS_KEY = 'sigerd_redap_v3_user_secretaria_links';

const getLocalStore = () => {
    try {
        const raw = localStorage.getItem(LOCAL_STORE_KEY);
        if (raw) return JSON.parse(raw);
    } catch { /* ignore */ }
    return {
        relatorios: [],
        danos: [],
        prejuizos: [],
        equipes: [],
        recursos: [],
        despesas: [],
        anexos: [],
        pendencias: [],
        historico: [],
        modelos: Object.values(DEFAULT_REDAP_MODELS),
    };
};

const saveLocalStore = (store) => {
    try {
        localStorage.setItem(LOCAL_STORE_KEY, JSON.stringify(store));
    } catch (e) {
        console.warn('[redapV3] localStorage quota warning:', e);
    }
};

const isMissingTableError = (error) => {
    if (!error) return false;
    const msg = String(error.message || error.details || '').toLowerCase();
    return (
        error.code === '42P01' ||
        error.code === 'PGRST205' ||
        msg.includes('does not exist') ||
        msg.includes('could not find the table') ||
        msg.includes('schema cache')
    );
};

export const isDefesaCivilRole = (role) => {
    return [
        'Admin',
        'Administrador',
        'administrador',
        'admin',
        'Coordenador',
        'Coordenador de Proteção e Defesa Civil',
        'Agente de Defesa Civil',
        'Redap_Geral',
    ].includes(role);
};

// ─────────────────────────────────────────────────────────────────────────────
// MODELOS PARAMETRIZÁVEIS
// ─────────────────────────────────────────────────────────────────────────────

export const listRedapModels = async () => {
    const mergeWithDefaults = (customList = []) => {
        const map = new Map(Object.values(DEFAULT_REDAP_MODELS).map(m => [m.secretaria_key, m]));
        (customList || []).forEach(m => {
            const existing = map.get(m.secretaria_key);
            if (!existing || (Number(m.versao) || 1) >= (Number(existing.versao) || 1)) {
                map.set(m.secretaria_key, m);
            }
        });
        return Array.from(map.values()).sort((a, b) =>
            (a.secretaria_nome || '').localeCompare(b.secretaria_nome || '', 'pt-BR')
        );
    };

    try {
        const { data, error } = await supabase
            .from('redap_modelos')
            .select('*')
            .order('versao', { ascending: true });

        if (error) {
            if (isMissingTableError(error)) {
                return mergeWithDefaults(getLocalStore().modelos || []);
            }
            throw error;
        }

        return mergeWithDefaults(data || []);
    } catch (err) {
        console.warn('[redapV3] Fallback listRedapModels:', err.message);
        return mergeWithDefaults(getLocalStore().modelos || []);
    }
};

/**
 * Mescla o catálogo padrão de secretarias com quaisquer novas secretarias/modelos
 * criados dinamicamente pela tela de Modelos Parametrizáveis.
 */
export const getDynamicSecretariaCatalog = (models = []) => {
    const map = new Map(SECRETARIA_CATALOG.map(s => [s.key, { ...s }]));
    (models || []).forEach(m => {
        if (!m?.secretaria_key) return;
        const existing = map.get(m.secretaria_key);
        if (existing) {
            map.set(m.secretaria_key, {
                ...existing,
                nome: m.secretaria_nome || existing.nome,
                ativo: m.ativo !== false,
            });
        } else {
            const cleanSigla = (m.secretaria_nome || m.secretaria_key)
                .replace(/^Secretaria\s+(de\s+|Municipal\s+de\s+)?/i, '')
                .slice(0, 14)
                .toUpperCase();
            map.set(m.secretaria_key, {
                key: m.secretaria_key,
                nome: m.secretaria_nome || m.secretaria_key,
                sigla: cleanSigla,
                piloto: Boolean(m.piloto),
                ativo: m.ativo !== false,
                custom: true,
            });
        }
    });
    return Array.from(map.values()).filter(s => s.ativo !== false);
};

export const saveRedapModel = async (modelData) => {
    const payload = {
        secretaria_key: modelData.secretaria_key,
        secretaria_nome: modelData.secretaria_nome,
        nome: modelData.nome,
        versao: Number(modelData.versao) || 1,
        configuracao_json: modelData.configuracao_json || {},
        ativo: modelData.ativo !== false,
        updated_at: new Date().toISOString(),
    };

    try {
        const { data, error } = await supabase
            .from('redap_modelos')
            .upsert(payload, { onConflict: 'tenant_id,secretaria_key,versao' })
            .select()
            .single();

        if (error) {
            if (isMissingTableError(error)) {
                const store = getLocalStore();
                const saved = { id: modelData.id || crypto.randomUUID(), ...payload };
                const idx = store.modelos.findIndex(m => m.secretaria_key === saved.secretaria_key);
                if (idx >= 0) store.modelos[idx] = saved;
                else store.modelos.push(saved);
                saveLocalStore(store);
                return saved;
            }
            throw error;
        }
        return data;
    } catch (err) {
        console.error('[redapV3] saveRedapModel:', err);
        throw err;
    }
};

// ─────────────────────────────────────────────────────────────────────────────
// RELATÓRIOS SETORIAIS (DISTRIBUIÇÃO E LISTAGEM)
// ─────────────────────────────────────────────────────────────────────────────

export const getRelatoriosByEvento = async (eventoId) => {
    try {
        const { data, error } = await supabase
            .from('redap_relatorios')
            .select('*')
            .eq('evento_id', eventoId)
            .order('secretaria_nome', { ascending: true });

        if (error) {
            if (isMissingTableError(error)) {
                const store = getLocalStore();
                return store.relatorios.filter(r => r.evento_id === eventoId);
            }
            throw error;
        }
        return data || [];
    } catch (err) {
        console.warn('[redapV3] Fallback getRelatoriosByEvento:', err.message);
        const store = getLocalStore();
        return store.relatorios.filter(r => r.evento_id === eventoId);
    }
};

export const getAllRelatorios = async () => {
    try {
        const { data, error } = await supabase
            .from('redap_relatorios')
            .select('*')
            .order('updated_at', { ascending: false });

        if (error) {
            if (isMissingTableError(error)) {
                return getLocalStore().relatorios;
            }
            throw error;
        }
        return data || [];
    } catch {
        return getLocalStore().relatorios;
    }
};

export const getRelatorioCompleto = async (relatorioId) => {
    try {
        const { data: report, error } = await supabase
            .from('redap_relatorios')
            .select('*')
            .eq('id', relatorioId)
            .single();

        if (error) {
            if (isMissingTableError(error)) {
                const store = getLocalStore();
                const localRep = store.relatorios.find(r => r.id === relatorioId);
                if (!localRep) return null;
                return {
                    report: localRep,
                    danos: store.danos.filter(d => d.relatorio_id === relatorioId),
                    prejuizos: store.prejuizos.filter(p => p.relatorio_id === relatorioId),
                    equipes: store.equipes.filter(e => e.relatorio_id === relatorioId),
                    recursos: store.recursos.filter(r => r.relatorio_id === relatorioId),
                    despesas: store.despesas.filter(d => d.relatorio_id === relatorioId),
                    anexos: store.anexos.filter(a => a.relatorio_id === relatorioId),
                    pendencias: store.pendencias.filter(p => p.relatorio_id === relatorioId),
                    historico: store.historico.filter(h => h.relatorio_id === relatorioId),
                };
            }
            throw error;
        }

        const [danosRes, prejRes, eqRes, recRes, despRes, anexRes, pendRes, histRes] = await Promise.all([
            supabase.from('redap_danos').select('*').eq('relatorio_id', relatorioId).order('created_at', { ascending: true }),
            supabase.from('redap_prejuizos').select('*').eq('relatorio_id', relatorioId).order('created_at', { ascending: true }),
            supabase.from('redap_equipes').select('*').eq('relatorio_id', relatorioId).order('created_at', { ascending: true }),
            supabase.from('redap_recursos').select('*').eq('relatorio_id', relatorioId).order('created_at', { ascending: true }),
            supabase.from('redap_despesas').select('*').eq('relatorio_id', relatorioId).order('created_at', { ascending: true }),
            supabase.from('redap_anexos').select('*').eq('relatorio_id', relatorioId).order('created_at', { ascending: true }),
            supabase.from('redap_pendencias').select('*').eq('relatorio_id', relatorioId).order('created_at', { ascending: false }),
            supabase.from('redap_historico').select('*').eq('relatorio_id', relatorioId).order('criado_em', { ascending: false }),
        ]);

        return {
            report,
            danos: danosRes.data || [],
            prejuizos: (() => {
                const dbPrej = (prejRes.data || []).map(p => ({
                    ...p,
                    tipo_prejuizo: p.tipo_prejuizo || 'PUBLICO',
                }));
                const hasPrivInDb = dbPrej.some(p => p.tipo_prejuizo === 'PRIVADO');
                const backupPriv = report?.dados_complementares?.prejuizos_privados_backup;
                if (!hasPrivInDb && Array.isArray(backupPriv) && backupPriv.length > 0) {
                    return [
                        ...dbPrej,
                        ...backupPriv.map(p => ({ ...p, tipo_prejuizo: 'PRIVADO' })),
                    ];
                }
                return dbPrej;
            })(),
            equipes: eqRes.data || [],
            recursos: recRes.data || [],
            despesas: despRes.data || [],
            anexos: anexRes.data || [],
            pendencias: pendRes.data || [],
            historico: histRes.data || [],
        };
    } catch (err) {
        console.warn('[redapV3] Fallback getRelatorioCompleto:', err.message);
        const store = getLocalStore();
        const localRep = store.relatorios.find(r => r.id === relatorioId);
        if (!localRep) return null;
        return {
            report: localRep,
            danos: store.danos.filter(d => d.relatorio_id === relatorioId),
            prejuizos: store.prejuizos.filter(p => p.relatorio_id === relatorioId),
            equipes: store.equipes.filter(e => e.relatorio_id === relatorioId),
            recursos: store.recursos.filter(r => r.relatorio_id === relatorioId),
            despesas: store.despesas.filter(d => d.relatorio_id === relatorioId),
            anexos: store.anexos.filter(a => a.relatorio_id === relatorioId),
            pendencias: store.pendencias.filter(p => p.relatorio_id === relatorioId),
            historico: store.historico.filter(h => h.relatorio_id === relatorioId),
        };
    }
};

/**
 * RF02 & RF03: Distribui um evento para as secretarias selecionadas,
 * evitando duplicidade para a mesma combinação evento + secretaria ativa.
 */
export const distributeEventToSecretarias = async (eventoId, secretariaKeys, prazoEnvio = null, user = null) => {
    const [existing, customModels] = await Promise.all([
        getRelatoriosByEvento(eventoId),
        listRedapModels(),
    ]);
    const dynamicCatalog = getDynamicSecretariaCatalog(customModels);
    const activeKeys = new Set(
        existing.filter(r => r.status !== 'CANCELADO').map(r => r.secretaria_key)
    );

    const toCreate = secretariaKeys.filter(k => !activeKeys.has(k));
    if (toCreate.length === 0) return [];

    const nowIso = new Date().toISOString();
    const created = [];

    for (const secKey of toCreate) {
        const cat = dynamicCatalog.find(s => s.key === secKey);
        const model = getModelForSecretaria(secKey, customModels);
        const row = {
            evento_id: eventoId,
            secretaria_key: secKey,
            secretaria_nome: cat?.nome || model.secretaria_nome || secKey,
            modelo_versao: model.versao || 1,
            status: 'NAO_INICIADO',
            progresso: 0,
            prazo_envio: prazoEnvio || null,
            dados_complementares: {},
            created_at: nowIso,
            updated_at: nowIso,
        };

        try {
            const { data, error } = await supabase
                .from('redap_relatorios')
                .insert([row])
                .select()
                .single();

            if (error) {
                if (isMissingTableError(error)) {
                    const store = getLocalStore();
                    const localRow = { id: crypto.randomUUID(), ...row };
                    store.relatorios.push(localRow);
                    store.historico.unshift({
                        id: crypto.randomUUID(),
                        relatorio_id: localRow.id,
                        evento_id: eventoId,
                        usuario_id: user?.id || null,
                        usuario_nome: user?.full_name || 'Defesa Civil',
                        acao: 'DISTRIBUICAO',
                        status_anterior: null,
                        status_novo: 'NAO_INICIADO',
                        observacao: `Relatório disponibilizado para ${localRow.secretaria_nome}.`,
                        criado_em: nowIso,
                    });
                    saveLocalStore(store);
                    created.push(localRow);
                    continue;
                }
                throw error;
            }

            created.push(data);
            await addHistoricoEntry({
                relatorio_id: data.id,
                evento_id: eventoId,
                usuario_id: user?.id || null,
                usuario_nome: user?.full_name || 'Defesa Civil',
                acao: 'DISTRIBUICAO',
                status_anterior: null,
                status_novo: 'NAO_INICIADO',
                observacao: `Relatório disponibilizado para ${data.secretaria_nome}.`,
            });
        } catch (err) {
            console.error('[redapV3] Error creating report for', secKey, err);
            throw err;
        }
    }

    return created;
};

// ─────────────────────────────────────────────────────────────────────────────
// SALVAMENTO DO RELATÓRIO E TABELAS FILHAS (RASCUNHO / AUTO-SAVE)
// ─────────────────────────────────────────────────────────────────────────────

export const saveRelatorioDraft = async (relatorioId, bundle, modelConfig = {}) => {
    const {
        report,
        danos = [],
        prejuizos = [],
        equipes = [],
        recursos = [],
        despesas = [],
        anexos = [],
    } = bundle;

    const progresso = calculateReportProgress({
        report,
        danos,
        prejuizos,
        equipes,
        recursos,
        despesas,
        anexos,
        modelConfig,
    });

    const nextStatus = report.status === 'NAO_INICIADO' ? 'EM_PREENCHIMENTO' : report.status;
    const nowIso = new Date().toISOString();

    const reportUpdate = {
        status: nextStatus,
        progresso,
        responsavel_nome: report.responsavel_nome || null,
        responsavel_cargo: report.responsavel_cargo || null,
        responsavel_telefone: report.responsavel_telefone || null,
        responsavel_email: report.responsavel_email || null,
        introducao_texto: report.introducao_texto || null,
        introducao_ia_gerada: Boolean(report.introducao_ia_gerada),
        introducao_confirmada_por: report.introducao_confirmada_por || null,
        introducao_confirmada_em: report.introducao_confirmada_em || null,
        consideracoes_texto: report.consideracoes_texto || null,
        consideracoes_ia_gerada: Boolean(report.consideracoes_ia_gerada),
        consideracoes_confirmada_por: report.consideracoes_confirmada_por || null,
        consideracoes_confirmada_em: report.consideracoes_confirmada_em || null,
        declaracao_responsabilidade: Boolean(report.declaracao_responsabilidade),
        dados_complementares: report.dados_complementares || {},
        updated_at: nowIso,
    };

    const syncChildTable = async (tableName, items, mapper) => {
        await supabase.from(tableName).delete().eq('relatorio_id', relatorioId);
        if (items.length > 0) {
            const rows = items.map(item => mapper(item, relatorioId));
            const { error } = await supabase.from(tableName).insert(rows);
            if (error) throw error;
        }
    };

    try {
        const { data: updatedReport, error } = await supabase
            .from('redap_relatorios')
            .update(reportUpdate)
            .eq('id', relatorioId)
            .select()
            .single();

        if (error) {
            if (isMissingTableError(error)) {
                return saveDraftLocal(relatorioId, reportUpdate, { danos, prejuizos, equipes, recursos, despesas, anexos });
            }
            throw error;
        }

        await Promise.all([
            syncChildTable('redap_danos', danos, (d, rid) => ({
                relatorio_id: rid,
                secao: d.secao || 'DANOS_INFRAESTRUTURA',
                categoria: d.categoria || null,
                item: d.item || 'Item',
                quantidade: d.quantidade === '' || d.quantidade === undefined ? null : (d.quantidade === null ? null : parseInt(d.quantidade, 10)),
                quantidade_danificada: d.quantidade_danificada === '' || d.quantidade_danificada === undefined ? null : (d.quantidade_danificada === null ? null : parseInt(d.quantidade_danificada, 10)),
                quantidade_destruida: d.quantidade_destruida === '' || d.quantidade_destruida === undefined ? null : (d.quantidade_destruida === null ? null : parseInt(d.quantidade_destruida, 10)),
                valor_estimado: d.valor_estimado === '' || d.valor_estimado === undefined ? null : (d.valor_estimado === null ? null : Number(d.valor_estimado)),
                localidade: d.localidade || null,
                endereco: d.endereco || null,
                latitude: d.latitude || null,
                longitude: d.longitude || null,
                descricao: d.descricao || null,
                situacao_informacao: d.situacao_informacao || 'INFORMADO',
            })),
            (async () => {
                await supabase.from('redap_prejuizos').delete().eq('relatorio_id', relatorioId);
                if (prejuizos.length > 0) {
                    const rowsWithTipo = prejuizos.map(p => ({
                        relatorio_id: relatorioId,
                        tipo_prejuizo: p.tipo_prejuizo || 'PUBLICO',
                        servico: p.servico || (p.tipo_prejuizo === 'PRIVADO' ? 'Setor Privado' : 'Serviço Público'),
                        valor_estimado: p.valor_estimado === '' || p.valor_estimado === undefined ? null : (p.valor_estimado === null ? null : Number(p.valor_estimado)),
                        localidade: p.localidade || null,
                        descricao: p.descricao || null,
                        situacao_informacao: p.situacao_informacao || 'INFORMADO',
                    }));
                    const { error: prejErr } = await supabase.from('redap_prejuizos').insert(rowsWithTipo);
                    if (prejErr) {
                        const msg = String(prejErr.message || '').toLowerCase();
                        if (msg.includes('tipo_prejuizo') || msg.includes('column')) {
                            // Fallback seguro antes da migração SQL: salva públicos na tabela e mantém privados em dados_complementares
                            const pubRows = rowsWithTipo
                                .filter(r => r.tipo_prejuizo !== 'PRIVADO')
                                .map(({ tipo_prejuizo, ...rest }) => rest);
                            if (pubRows.length > 0) {
                                const { error: fallbackErr } = await supabase.from('redap_prejuizos').insert(pubRows);
                                if (fallbackErr) throw fallbackErr;
                            }
                            const privBackup = prejuizos.filter(p => p.tipo_prejuizo === 'PRIVADO');
                            await supabase
                                .from('redap_relatorios')
                                .update({
                                    dados_complementares: {
                                        ...(reportUpdate.dados_complementares || {}),
                                        prejuizos_privados_backup: privBackup,
                                    },
                                })
                                .eq('id', relatorioId);
                        } else {
                            throw prejErr;
                        }
                    }
                }
            })(),
            syncChildTable('redap_equipes', equipes, (e, rid) => ({
                relatorio_id: rid,
                tipo_acao: e.tipo_acao || 'Atuação Operacional',
                quantidade_servidores: parseInt(e.quantidade_servidores, 10) || 0,
                descricao_atividade: e.descricao_atividade || null,
                local: e.local || null,
                data_inicio: e.data_inicio || null,
                data_fim: e.data_fim || null,
                status_acao: e.status_acao || 'REALIZADA',
            })),
            syncChildTable('redap_recursos', recursos, (r, rid) => ({
                relatorio_id: rid,
                tipo: r.tipo || 'Equipamento',
                nome: r.nome || 'Recurso',
                quantidade: Number(r.quantidade) || 0,
                unidade: r.unidade || 'un.',
                local: r.local || null,
                finalidade: r.finalidade || null,
                periodo: r.periodo || null,
            })),
            syncChildTable('redap_despesas', despesas, (d, rid) => ({
                relatorio_id: rid,
                fonte: d.fonte || 'Recursos Próprios',
                tipo_despesa: d.tipo_despesa || 'Despesa Emergencial',
                valor: Number(d.valor) || 0,
                descricao: d.descricao || null,
                documento_ref: d.documento_ref || null,
            })),
            syncChildTable('redap_anexos', anexos, (a, rid) => ({
                relatorio_id: rid,
                registro_relacionado_id: a.registro_relacionado_id || null,
                secao: a.secao || 'GERAL',
                storage_path: a.storage_path || null,
                url_preview: a.url_preview || a.data || null,
                nome_arquivo: a.nome_arquivo || 'evidencia.jpg',
                tipo_mime: a.tipo_mime || 'image/jpeg',
                tamanho_bytes: a.tamanho_bytes || null,
                data_foto: a.data_foto || new Date().toISOString(),
                latitude: a.latitude || null,
                longitude: a.longitude || null,
                descricao: a.descricao || null,
            })),
        ]);

        return updatedReport;
    } catch (err) {
        if (isMissingTableError(err)) {
            return saveDraftLocal(relatorioId, reportUpdate, { danos, prejuizos, equipes, recursos, despesas, anexos });
        }
        console.error('[redapV3] saveRelatorioDraft:', err);
        throw err;
    }
};

const saveDraftLocal = (relatorioId, reportUpdate, children) => {
    const store = getLocalStore();
    const idx = store.relatorios.findIndex(r => r.id === relatorioId);
    if (idx < 0) return null;
    store.relatorios[idx] = { ...store.relatorios[idx], ...reportUpdate };

    const replace = (key, list) => {
        store[key] = [
            ...store[key].filter(i => i.relatorio_id !== relatorioId),
            ...list.map(i => ({ id: i.id || crypto.randomUUID(), ...i, relatorio_id: relatorioId })),
        ];
    };
    replace('danos', children.danos);
    replace('prejuizos', children.prejuizos);
    replace('equipes', children.equipes);
    replace('recursos', children.recursos);
    replace('despesas', children.despesas);
    replace('anexos', children.anexos);
    saveLocalStore(store);
    return store.relatorios[idx];
};

// ─────────────────────────────────────────────────────────────────────────────
// WORKFLOW DE STATUS, PENDÊNCIAS E AUDITORIA IMUTÁVEL
// ─────────────────────────────────────────────────────────────────────────────

export const addHistoricoEntry = async (entry) => {
    const row = {
        relatorio_id: entry.relatorio_id || null,
        evento_id: entry.evento_id || null,
        usuario_id: entry.usuario_id || null,
        usuario_nome: entry.usuario_nome || 'Sistema',
        acao: entry.acao,
        status_anterior: entry.status_anterior || null,
        status_novo: entry.status_novo || null,
        observacao: entry.observacao || null,
        criado_em: new Date().toISOString(),
    };
    try {
        const { error } = await supabase.from('redap_historico').insert([row]);
        if (error && isMissingTableError(error)) {
            const store = getLocalStore();
            store.historico.unshift({ id: crypto.randomUUID(), ...row });
            saveLocalStore(store);
        }
    } catch {
        const store = getLocalStore();
        store.historico.unshift({ id: crypto.randomUUID(), ...row });
        saveLocalStore(store);
    }
};

export const transitionRelatorioStatus = async ({
    relatorioId,
    eventoId,
    statusAnterior,
    statusNovo,
    acao,
    observacao = '',
    user = null,
    extraFields = {},
}) => {
    const nowIso = new Date().toISOString();
    const updatePayload = {
        status: statusNovo,
        updated_at: nowIso,
        ...extraFields,
    };

    if (statusNovo === 'ENVIADO') {
        updatePayload.enviado_em = nowIso;
        updatePayload.enviado_por = user?.full_name || 'Secretaria';
        updatePayload.declaracao_responsabilidade = true;
    }
    if (statusNovo === 'APROVADO') {
        updatePayload.aprovado_em = nowIso;
        updatePayload.aprovado_por = user?.full_name || 'Defesa Civil';
    }

    try {
        const { data, error } = await supabase
            .from('redap_relatorios')
            .update(updatePayload)
            .eq('id', relatorioId)
            .select()
            .single();

        if (error) {
            if (isMissingTableError(error)) {
                const store = getLocalStore();
                const idx = store.relatorios.findIndex(r => r.id === relatorioId);
                if (idx >= 0) {
                    store.relatorios[idx] = { ...store.relatorios[idx], ...updatePayload };
                }
                store.historico.unshift({
                    id: crypto.randomUUID(),
                    relatorio_id: relatorioId,
                    evento_id: eventoId,
                    usuario_id: user?.id || null,
                    usuario_nome: user?.full_name || 'Sistema',
                    acao,
                    status_anterior: statusAnterior,
                    status_novo: statusNovo,
                    observacao,
                    criado_em: nowIso,
                });
                saveLocalStore(store);
                return store.relatorios[idx];
            }
            throw error;
        }

        await addHistoricoEntry({
            relatorio_id: relatorioId,
            evento_id: eventoId || data?.evento_id,
            usuario_id: user?.id || null,
            usuario_nome: user?.full_name || 'Sistema',
            acao,
            status_anterior: statusAnterior,
            status_novo: statusNovo,
            observacao,
        });

        return data;
    } catch (err) {
        console.error('[redapV3] transitionRelatorioStatus:', err);
        throw err;
    }
};

export const addPendencia = async ({ relatorioId, secao, campoOuRegistroId = null, descricao, user = null }) => {
    const row = {
        relatorio_id: relatorioId,
        secao,
        campo_ou_registro_id: campoOuRegistroId,
        descricao,
        situacao: 'ABERTA',
        criado_por: user?.id || null,
        criado_por_nome: user?.full_name || 'Defesa Civil',
        created_at: new Date().toISOString(),
    };

    try {
        const { data, error } = await supabase
            .from('redap_pendencias')
            .insert([row])
            .select()
            .single();

        if (error) {
            if (isMissingTableError(error)) {
                const store = getLocalStore();
                const local = { id: crypto.randomUUID(), ...row };
                store.pendencias.unshift(local);
                saveLocalStore(store);
                return local;
            }
            throw error;
        }
        return data;
    } catch (err) {
        console.error('[redapV3] addPendencia:', err);
        throw err;
    }
};

export const resolvePendencia = async (pendenciaId, user = null) => {
    const update = {
        situacao: 'RESOLVIDA',
        resolvido_em: new Date().toISOString(),
        resolvido_por: user?.full_name || 'Responsável',
    };

    try {
        const { data, error } = await supabase
            .from('redap_pendencias')
            .update(update)
            .eq('id', pendenciaId)
            .select()
            .single();

        if (error) {
            if (isMissingTableError(error)) {
                const store = getLocalStore();
                const idx = store.pendencias.findIndex(p => p.id === pendenciaId);
                if (idx >= 0) store.pendencias[idx] = { ...store.pendencias[idx], ...update };
                saveLocalStore(store);
                return store.pendencias[idx];
            }
            throw error;
        }
        return data;
    } catch (err) {
        console.error('[redapV3] resolvePendencia:', err);
        throw err;
    }
};

// ─────────────────────────────────────────────────────────────────────────────
// GERAÇÃO ASSISTIDA POR IA (SEÇÃO 9 DO MANUAL)
// ─────────────────────────────────────────────────────────────────────────────

export const generateRedapSectionWithIA = async (sectionType, { event, report, danos, prejuizos, equipes, recursos, despesas }) => {
    const hasSomeData =
        danos.length > 0 ||
        prejuizos.length > 0 ||
        equipes.length > 0 ||
        recursos.length > 0 ||
        despesas.length > 0;

    if (!hasSomeData) {
        return {
            error: 'Não há dados estruturados preenchidos suficientes (danos, prejuízos ou atuação) para gerar o texto com segurança.',
            text: null,
        };
    }

    const totalDanosValor = danos.reduce((acc, d) => acc + (Number(d.valor_estimado) || 0), 0);
    const totalPrejValor = prejuizos.reduce((acc, p) => acc + (Number(p.valor_estimado) || 0), 0);
    const totalDespValor = despesas.reduce((acc, d) => acc + (Number(d.valor) || 0), 0);

    const summary = {
        evento: event?.nome_evento || 'Desastre Municipal',
        cobrade: event?.cobrade || 'Não informado',
        data_inicio: event?.data_inicio || '',
        secretaria: report?.secretaria_nome || '',
        danos_registrados: danos.map(d => ({
            secao: d.secao,
            categoria: d.categoria,
            item: d.item,
            quantidade: d.quantidade,
            danificada: d.quantidade_danificada,
            destruida: d.quantidade_destruida,
            valor_estimado: d.valor_estimado,
            localidade: d.localidade,
            descricao: d.descricao,
        })),
        prejuizos_registrados: prejuizos.map(p => ({
            tipo: p.tipo_prejuizo || 'PUBLICO',
            servico: p.servico,
            valor_estimado: p.valor_estimado,
            descricao: p.descricao,
        })),
        observacoes_danos_humanos: report?.dados_complementares?.observacoes_danos_humanos || null,
        acoes_atuacao: (report?.dados_complementares?.acoes_atuacao || []).map(a => ({
            titulo: a.titulo,
            status: a.status_acao,
            localidades: a.localidades,
            pessoas: a.pessoas,
            equipamentos: a.equipamentos,
            valores: a.valores,
            descricao: a.descricao_atividade,
        })),
        atuacao_equipes: equipes.map(e => ({
            acao: e.tipo_acao,
            servidores: e.quantidade_servidores,
            local: e.local,
            status: e.status_acao,
        })),
        atuacao_recursos: recursos.map(r => ({
            tipo: r.tipo,
            nome: r.nome,
            quantidade: r.quantidade,
            unidade: r.unidade,
        })),
        totais: {
            valor_danos_brl: totalDanosValor,
            valor_prejuizos_brl: totalPrejValor,
            valor_despesas_brl: totalDespValor,
        },
    };

    const goal =
        sectionType === 'introducao'
            ? 'Redija a INTRODUÇÃO técnica formal de um relatório setorial REDAP (2 parágrafos objetivos).'
            : 'Redija as CONSIDERAÇÕES FINAIS técnicas de um relatório setorial REDAP (2 parágrafos objetivos), ressaltando as ações realizadas ou em andamento.';

    const prompt = `${goal}
REGRAS OBRIGATÓRIAS (Manual REDAP SIGERD):
- Utilize EXCLUSIVAMENTE os dados JSON fornecidos abaixo.
- NUNCA invente números, causas, datas, localidades ou ações que não estejam nos dados.
- NUNCA transforme campos nulos ou vazios em zero.
- NUNCA afirme que uma ação foi concluída se o status indicar EM_ANDAMENTO.
- Use linguagem técnica, institucional, impessoal e objetiva em português do Brasil.

DADOS ESTRUTURADOS DO RELATÓRIO:
${JSON.stringify(summary, null, 2)}`;

    const generated = await generateRedapDocumentIa(prompt);
    if (!generated) {
        return { error: 'Serviço de IA indisponível no momento. Você pode redigir o texto manualmente.', text: null };
    }
    return { error: null, text: generated.trim() };
};

// ─────────────────────────────────────────────────────────────────────────────
// CONSOLIDAÇÃO MUNICIPAL (SEÇÃO 11 & RF12)
// ─────────────────────────────────────────────────────────────────────────────

export const getEventoConsolidado = async (eventoId, includePreview = false) => {
    const relatorios = await getRelatoriosByEvento(eventoId);
    const ativos = relatorios.filter(r => r.status !== 'CANCELADO');
    const aprovados = ativos.filter(r => r.status === 'APROVADO');
    const pendentes = ativos.filter(r => r.status !== 'APROVADO');

    const filtrados = includePreview ? ativos : aprovados;

    const completos = await Promise.all(filtrados.map(r => getRelatorioCompleto(r.id)));
    const valid = completos.filter(Boolean);

    const danos = [];
    const danosHumanos = [];
    const danosInfraestrutura = [];
    const prejuizos = [];
    const prejuizosPublicos = [];
    const prejuizosPrivados = [];
    const equipes = [];
    const recursos = [];
    const despesas = [];
    const acoes = [];
    const anexos = [];
    const observacoes = {
        danosHumanos: [],
        prejuizosPublicos: [],
        prejuizosPrivados: [],
    };

    valid.forEach(item => {
        const comp = item.report?.dados_complementares || {};
        const origin = {
            relatorio_id: item.report.id,
            secretaria_nome: item.report.secretaria_nome,
            secretaria_key: item.report.secretaria_key,
            status: item.report.status,
            responsavel_nome: item.report.responsavel_nome || null,
        };

        (item.danos || []).forEach(d => {
            const enriched = { ...d, _origem: origin };
            danos.push(enriched);
            if (d.secao === 'DANOS_HUMANOS') {
                danosHumanos.push(enriched);
            } else {
                danosInfraestrutura.push(enriched);
            }
        });

        (item.prejuizos || []).forEach(p => {
            const tipo = p.tipo_prejuizo || 'PUBLICO';
            const enriched = { ...p, tipo_prejuizo: tipo, _origem: origin };
            prejuizos.push(enriched);
            if (tipo === 'PRIVADO') {
                prejuizosPrivados.push(enriched);
            } else {
                prejuizosPublicos.push(enriched);
            }
        });

        (item.equipes || []).forEach(e => equipes.push({ ...e, _origem: origin }));
        (item.recursos || []).forEach(r => recursos.push({ ...r, _origem: origin }));
        (item.despesas || []).forEach(d => despesas.push({ ...d, _origem: origin }));
        (item.anexos || []).forEach(a => anexos.push({ ...a, _origem: origin }));

        if (Array.isArray(comp.acoes_atuacao) && comp.acoes_atuacao.length > 0) {
            comp.acoes_atuacao.forEach(a => acoes.push({ ...a, _origem: origin }));
        }

        if (comp.observacoes_danos_humanos && comp.observacoes_danos_humanos.trim()) {
            observacoes.danosHumanos.push({ secretaria_nome: origin.secretaria_nome, texto: comp.observacoes_danos_humanos.trim() });
        }
        if (comp.descricao_prejuizos_publicos && comp.descricao_prejuizos_publicos.trim()) {
            observacoes.prejuizosPublicos.push({ secretaria_nome: origin.secretaria_nome, texto: comp.descricao_prejuizos_publicos.trim() });
        }
        if (comp.descricao_prejuizos_privados && comp.descricao_prejuizos_privados.trim()) {
            observacoes.prejuizosPrivados.push({ secretaria_nome: origin.secretaria_nome, texto: comp.descricao_prejuizos_privados.trim() });
        }
    });

    // Agrupamento de Danos Humanos por indicador (ex: Mortos, Feridos, Enfermos, Desalojados...)
    const humanosMap = new Map();
    danosHumanos.forEach(d => {
        if (d.quantidade === null || d.quantidade === undefined || d.quantidade === '') return;
        const label = (d.item || d.categoria || 'Indicador').trim();
        const key = label.toLowerCase();
        const current = humanosMap.get(key) || { label, total: 0, origens: [] };
        current.total += parseInt(d.quantidade, 10) || 0;
        current.origens.push({ secretaria_nome: d._origem.secretaria_nome, quantidade: parseInt(d.quantidade, 10) || 0 });
        humanosMap.set(key, current);
    });
    const danosHumanosTotais = Array.from(humanosMap.values());

    const totalValorDanos = danosInfraestrutura.reduce((acc, d) => acc + (Number(d.valor_estimado) || 0), 0);
    const totalValorPrejuizosPublicos = prejuizosPublicos.reduce((acc, p) => acc + (Number(p.valor_estimado) || 0), 0);
    const totalValorPrejuizosPrivados = prejuizosPrivados.reduce((acc, p) => acc + (Number(p.valor_estimado) || 0), 0);
    const totalValorPrejuizos = totalValorPrejuizosPublicos + totalValorPrejuizosPrivados;

    // Calcula despesas e servidores sem duplicar entre acoes_atuacao e tabelas legadas
    let totalValorDespesas = 0;
    let totalServidores = 0;
    valid.forEach(item => {
        const comp = item.report?.dados_complementares || {};
        if (Array.isArray(comp.acoes_atuacao) && comp.acoes_atuacao.length > 0) {
            comp.acoes_atuacao.forEach(a => {
                totalServidores += (a.pessoas || []).reduce((s, p) => s + (parseInt(p.quantidade, 10) || 0), 0);
                totalValorDespesas += (a.valores || []).reduce((s, v) => s + (Number(v.valor) || 0), 0);
            });
        } else {
            totalServidores += (item.equipes || []).reduce((s, e) => s + (parseInt(e.quantidade_servidores, 10) || 0), 0);
            totalValorDespesas += (item.despesas || []).reduce((s, d) => s + (Number(d.valor) || 0), 0);
        }
    });

    return {
        relatoriosTotal: ativos.length,
        relatoriosAtivos: ativos,
        relatoriosAprovados: aprovados,
        relatoriosPendentes: pendentes,
        relatoriosIncluidos: valid.map(v => v.report),
        danos,
        danosHumanos,
        danosHumanosTotais,
        danosInfraestrutura,
        prejuizos,
        prejuizosPublicos,
        prejuizosPrivados,
        equipes,
        recursos,
        despesas,
        acoes,
        anexos,
        observacoes,
        totais: {
            totalValorDanos,
            totalValorPrejuizosPublicos,
            totalValorPrejuizosPrivados,
            totalValorPrejuizos,
            totalGeral: totalValorDanos + totalValorPrejuizos,
            totalValorDespesas,
            totalServidores,
            totalAcoes: acoes.length,
        },
    };
};

// ─────────────────────────────────────────────────────────────────────────────
// VÍNCULO DE USUÁRIOS × SECRETARIAS (PERMISSÃO EDITÁVEL EM TELA)
// ─────────────────────────────────────────────────────────────────────────────

const getLocalUserLinks = () => {
    try {
        const raw = localStorage.getItem(LOCAL_USER_LINKS_KEY);
        if (raw) return JSON.parse(raw);
    } catch {
        // ignore
    }
    return {}; // { [userId]: string[] }
};

const saveLocalUserLinks = (map) => {
    try {
        localStorage.setItem(LOCAL_USER_LINKS_KEY, JSON.stringify(map || {}));
    } catch {
        // ignore
    }
};

export const listAllUsersForRedap = async () => {
    try {
        const { data, error } = await supabase
            .from('profiles')
            .select('id, full_name, email, role, cargo, is_active')
            .order('full_name', { ascending: true });
        if (error) throw error;
        return (data || []).filter(u => u.is_active !== false);
    } catch (err) {
        console.warn('[redapV3] Erro ao listar usuários:', err?.message);
        return [];
    }
};

/**
 * Retorna mapa { [userId]: string[] } com os vínculos explícitos de todos os usuários.
 */
export const listRedapUserLinksMap = async () => {
    try {
        const { data, error } = await supabase
            .from('redap_usuario_secretaria')
            .select('user_id, secretaria_key');
        if (error) {
            if (isMissingTableError(error)) return getLocalUserLinks();
            throw error;
        }
        const map = {};
        (data || []).forEach(row => {
            if (!map[row.user_id]) map[row.user_id] = [];
            if (!map[row.user_id].includes(row.secretaria_key)) {
                map[row.user_id].push(row.secretaria_key);
            }
        });
        return map;
    } catch {
        return getLocalUserLinks();
    }
};

/**
 * Retorna as chaves de secretarias (ex: ['Redap_ServicosUrbanos', 'Redap_Obras'])
 * que o usuário está autorizado a preencher no REDAP.
 * - Se houver vínculos explícitos cadastrados na tela de Vínculos, usa exatamente esses.
 * - Caso contrário, faz fallback para o perfil (user.role) se corresponder a uma secretaria.
 */
export const getUserSecretariaKeys = async (user) => {
    if (!user) return [];
    if (isDefesaCivilRole(user.role)) {
        return SECRETARIA_CATALOG.map(s => s.key);
    }

    const userId = user.id;
    let explicitKeys = null;

    if (userId) {
        try {
            const { data, error } = await supabase
                .from('redap_usuario_secretaria')
                .select('secretaria_key')
                .eq('user_id', userId);
            if (error) {
                if (isMissingTableError(error)) {
                    const localMap = getLocalUserLinks();
                    if (Array.isArray(localMap[userId])) {
                        explicitKeys = localMap[userId];
                    }
                }
            } else if (Array.isArray(data) && data.length > 0) {
                explicitKeys = data.map(r => r.secretaria_key);
            }
        } catch {
            const localMap = getLocalUserLinks();
            if (Array.isArray(localMap[userId])) {
                explicitKeys = localMap[userId];
            }
        }
    }

    if (Array.isArray(explicitKeys) && explicitKeys.length > 0) {
        return explicitKeys;
    }

    // Fallback retrocompatível: usa user.role se for uma secretaria cadastrada
    const roleMatch = SECRETARIA_CATALOG.find(s => s.key === user.role);
    return roleMatch ? [roleMatch.key] : (user.role ? [user.role] : []);
};

/**
 * Salva os vínculos de secretarias de um usuário (substitui os anteriores).
 */
export const saveUserSecretariaLinks = async (userId, secretariaKeys = [], currentUser = null) => {
    const cleanKeys = Array.from(new Set((secretariaKeys || []).filter(Boolean)));

    try {
        const { error: delErr } = await supabase
            .from('redap_usuario_secretaria')
            .delete()
            .eq('user_id', userId);

        if (delErr) {
            if (isMissingTableError(delErr)) {
                const map = getLocalUserLinks();
                map[userId] = cleanKeys;
                saveLocalUserLinks(map);
                return cleanKeys;
            }
            throw delErr;
        }

        if (cleanKeys.length > 0) {
            const rows = cleanKeys.map(k => ({
                user_id: userId,
                secretaria_key: k,
                created_by: currentUser?.id || null,
            }));
            const { error: insErr } = await supabase
                .from('redap_usuario_secretaria')
                .insert(rows);
            if (insErr) throw insErr;
        }

        // Espelha também no cache local
        const map = getLocalUserLinks();
        map[userId] = cleanKeys;
        saveLocalUserLinks(map);

        return cleanKeys;
    } catch (err) {
        console.error('[redapV3] Erro ao salvar vínculo usuário-secretaria:', err);
        throw err;
    }
};
