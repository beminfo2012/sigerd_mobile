import { supabase } from './supabase';
import { getActiveTenantSync, DEFAULT_TENANT_ID } from './tenantService';
import {
    validateNortisFile,
    computeFileSha256,
    chunkPlainText,
    classifySourceConfidence,
} from '../utils/nortisDocumentProcessor';

const getTenantId = () => getActiveTenantSync()?.id || DEFAULT_TENANT_ID;

const getCurrentUserId = async () => {
    try {
        const { data } = await supabase.auth.getUser();
        return data?.user?.id || null;
    } catch {
        return null;
    }
};

const isMissingSchemaError = (err) => {
    const msg = String(err?.message || '').toLowerCase();
    return err?.code === '42703' || err?.code === '42P01' || err?.code === 'PGRST204' || msg.includes('column') || msg.includes('does not exist');
};

export const nortisService = {
    async logAudit(acao, entidade = 'nortis_normas', entidadeId = null, detalhes = {}) {
        try {
            const tenantId = getTenantId();
            const userId = await getCurrentUserId();
            await supabase.from('nortis_audit_logs').insert([{
                tenant_id: tenantId,
                usuario_id: userId,
                acao,
                entidade,
                entidade_id: entidadeId,
                detalhes,
            }]);
        } catch {
            // Não interrompe fluxo caso a tabela de auditoria ainda não esteja migrada
        }
    },

    async logSearch(termo, contextoModulo = 'nortis_busca', normaId = null) {
        try {
            const tenantId = getTenantId();
            const userId = await getCurrentUserId();
            if (!userId) return;
            await supabase.from('nortis_consultas_log').insert([{
                tenant_id: tenantId,
                usuario_id: userId,
                termo_busca: termo || null,
                norma_id: normaId,
                contexto_modulo: contextoModulo,
            }]);
        } catch {
            // Silencioso
        }
    },

    async checkDuplicate({ hash_arquivo, tipo, numero, ano }) {
        const duplicates = [];
        try {
            if (hash_arquivo) {
                const { data: byHash } = await supabase
                    .from('nortis_normas')
                    .select('id, titulo_oficial, tipo, numero, ano')
                    .eq('hash_arquivo', hash_arquivo)
                    .limit(5);
                if (byHash?.length) duplicates.push(...byHash.map((d) => ({ ...d, motivo: 'Arquivo idêntico (SHA-256)' })));
            }
            if (tipo && numero) {
                let q = supabase
                    .from('nortis_normas')
                    .select('id, titulo_oficial, tipo, numero, ano')
                    .eq('tipo', tipo)
                    .ilike('numero', numero.trim());
                if (ano) q = q.eq('ano', Number(ano));
                const { data: byMeta } = await q.limit(5);
                if (byMeta?.length) {
                    byMeta.forEach((d) => {
                        if (!duplicates.some((x) => x.id === d.id)) {
                            duplicates.push({ ...d, motivo: 'Mesmo tipo, número e ano' });
                        }
                    });
                }
            }
        } catch {
            // Ignora erro se hash_arquivo ainda não existir
        }
        return duplicates;
    },

    async search(params = {}) {
        const res = await this.searchAdvanced({ ...params, pageSize: 100 });
        return res.items;
    },

    async searchAdvanced({
        termo = '',
        tipo = '',
        ambito = '',
        situacao = '',
        area_tematica = '',
        nivel_confianca = '',
        status_validacao = '',
        includeArchived = false,
        page = 1,
        pageSize = 20,
    } = {}) {
        let query = supabase
            .from('nortis_normas')
            .select('*', { count: 'exact' })
            .order('ano', { ascending: false, nullsFirst: false })
            .order('criado_em', { ascending: false });

        if (!includeArchived) {
            query = query.or('arquivado.is.null,arquivado.eq.false');
        }
        if (termo && termo.trim()) {
            const clean = termo.trim();
            query = query.or(
                `titulo_oficial.ilike.%${clean}%,numero.ilike.%${clean}%,ementa.ilike.%${clean}%,orgao_emissor.ilike.%${clean}%,texto_integral.ilike.%${clean}%`
            );
        }
        if (tipo) query = query.eq('tipo', tipo);
        if (ambito) query = query.eq('ambito', ambito);
        if (situacao) query = query.eq('situacao', situacao);
        if (area_tematica) query = query.eq('area_tematica', area_tematica);
        if (nivel_confianca) query = query.eq('nivel_confianca', nivel_confianca);
        if (status_validacao) query = query.eq('status_validacao', status_validacao);

        const from = (Math.max(1, page) - 1) * pageSize;
        const to = from + pageSize - 1;
        query = query.range(from, to);

        let { data, error, count } = await query;

        // Fallback seguro caso colunas v2 ainda não existam no banco
        if (error && isMissingSchemaError(error)) {
            let fallbackQ = supabase
                .from('nortis_normas')
                .select('*', { count: 'exact' })
                .order('ano', { ascending: false, nullsFirst: false });
            if (termo && termo.trim()) {
                const clean = termo.trim();
                fallbackQ = fallbackQ.or(`numero.ilike.%${clean}%,ementa.ilike.%${clean}%,texto_integral.ilike.%${clean}%`);
            }
            if (tipo) fallbackQ = fallbackQ.eq('tipo', tipo);
            if (ambito) fallbackQ = fallbackQ.eq('ambito', ambito);
            if (situacao) fallbackQ = fallbackQ.eq('situacao', situacao);
            const fb = await fallbackQ.range(from, to);
            if (fb.error) throw fb.error;
            data = fb.data;
            count = fb.count;
        } else if (error) {
            throw error;
        }

        // Busca por trechos/chunks quando há termo de consulta
        let chunkMatches = [];
        if (termo && termo.trim().length >= 3) {
            try {
                const { data: rpcChunks, error: rpcErr } = await supabase.rpc('nortis_search_chunks', {
                    p_query: termo.trim(),
                    p_tenant_id: getTenantId(),
                    p_limit: 30,
                });
                if (!rpcErr && Array.isArray(rpcChunks)) {
                    chunkMatches = rpcChunks;
                }
            } catch {
                // RPC opcional
            }
            this.logSearch(termo.trim(), 'nortis_busca');
        }

        return {
            items: data || [],
            total: count ?? (data?.length || 0),
            page,
            pageSize,
            chunkMatches,
        };
    },

    async getById(id) {
        const { data, error } = await supabase.from('nortis_normas').select('*').eq('id', id).single();
        if (error) throw error;
        return data;
    },

    async getFileUrl(filePath) {
        if (!filePath) return null;
        const { data } = supabase.storage.from('nortis_arquivos').getPublicUrl(filePath);
        return data?.publicUrl || null;
    },

    async save(norma, file = null, options = {}) {
        const tenantId = norma.tenant_id || getTenantId();
        const userId = norma.criado_por || (await getCurrentUserId()) || tenantId;
        let filePath = norma.arquivo_pdf_path || null;
        let hashArquivo = norma.hash_arquivo || null;
        let nomeOriginal = norma.nome_arquivo_original || null;
        let mimeType = norma.mime_type || null;
        let tamanhoBytes = norma.tamanho_bytes || null;

        if (file) {
            const validation = validateNortisFile(file);
            if (!validation.valid) {
                throw new Error(validation.error);
            }
            hashArquivo = await computeFileSha256(file);
            nomeOriginal = file.name;
            mimeType = file.type || 'application/pdf';
            tamanhoBytes = file.size;

            const safeExt = validation.ext;
            const fileName = `${tenantId}/${Date.now()}_${Math.random().toString(36).substring(2, 8)}.${safeExt}`;
            const { data: uploadData, error: uploadError } = await supabase.storage
                .from('nortis_arquivos')
                .upload(fileName, file, { upsert: false });

            if (uploadError) {
                console.error('Upload error:', uploadError);
                throw new Error('Falha ao enviar o arquivo original para o armazenamento seguro.');
            }
            filePath = uploadData.path;
        }

        const isEdit = Boolean(norma.id);
        const nextVersion = isEdit ? (Number(norma.versao_atual || 1) + 1) : 1;

        const payload = {
            ...norma,
            tenant_id: tenantId,
            criado_por: userId,
            arquivo_pdf_path: filePath,
            situacao: norma.situacao || 'nao_verificado',
            nivel_confianca: norma.nivel_confianca || classifySourceConfidence(norma.url_fonte_oficial),
            status_validacao: norma.status_validacao || 'pendente',
            escopo_acesso: norma.escopo_acesso || 'municipal',
            hash_arquivo: hashArquivo,
            nome_arquivo_original: nomeOriginal,
            mime_type: mimeType,
            tamanho_bytes: tamanhoBytes,
            versao_atual: nextVersion,
            atualizado_em: new Date().toISOString(),
        };

        // Remove campos auxiliares que não pertencem à tabela
        const chunksToSave = options.chunks || (payload.texto_integral ? chunkPlainText(payload.texto_integral) : []);
        delete payload._chunks;

        let savedNorma = null;
        const saveOp = isEdit
            ? supabase.from('nortis_normas').update(payload).eq('id', payload.id).select()
            : supabase.from('nortis_normas').insert([payload]).select();

        let { data, error } = await saveOp;

        // Fallback caso colunas v2 ainda não estejam aplicadas no banco
        if (error && isMissingSchemaError(error)) {
            const legacyPayload = {
                id: payload.id,
                tenant_id: payload.tenant_id,
                tipo: payload.tipo,
                numero: payload.numero,
                ano: payload.ano,
                ambito: payload.ambito,
                orgao_emissor: payload.orgao_emissor,
                ementa: payload.ementa,
                texto_integral: payload.texto_integral,
                situacao: ['vigente', 'revogada', 'alterada', 'em_analise'].includes(payload.situacao)
                    ? payload.situacao
                    : 'em_analise',
                data_publicacao: payload.data_publicacao || null,
                url_fonte_oficial: payload.url_fonte_oficial || null,
                arquivo_pdf_path: payload.arquivo_pdf_path || null,
                criado_por: payload.criado_por,
                atualizado_em: payload.atualizado_em,
            };
            if (!legacyPayload.id) delete legacyPayload.id;
            const fbRes = isEdit
                ? await supabase.from('nortis_normas').update(legacyPayload).eq('id', legacyPayload.id).select()
                : await supabase.from('nortis_normas').insert([legacyPayload]).select();
            if (fbRes.error) throw fbRes.error;
            savedNorma = fbRes.data[0];
        } else if (error) {
            throw error;
        } else {
            savedNorma = data[0];
        }

        // Registra versão e chunks (best-effort)
        if (savedNorma?.id) {
            try {
                await supabase.from('nortis_norma_versoes').insert([{
                    norma_id: savedNorma.id,
                    tenant_id: tenantId,
                    versao: nextVersion,
                    titulo_oficial: savedNorma.titulo_oficial || savedNorma.ementa,
                    ementa: savedNorma.ementa,
                    texto_integral: savedNorma.texto_integral,
                    arquivo_pdf_path: savedNorma.arquivo_pdf_path,
                    hash_arquivo: hashArquivo,
                    situacao: savedNorma.situacao,
                    observacao_alteracao: options.observacao_alteracao || (isEdit ? 'Atualização de documento' : 'Inclusão inicial'),
                    criado_por: userId,
                }]);
            } catch {
                // tabela opcional antes da migration
            }

            if (chunksToSave.length > 0) {
                try {
                    const chunkRows = chunksToSave.map((c, idx) => ({
                        norma_id: savedNorma.id,
                        tenant_id: tenantId,
                        versao: nextVersion,
                        ordem: c.ordem ?? idx,
                        pagina_inicial: c.pagina_inicial ?? 1,
                        pagina_final: c.pagina_final ?? c.pagina_inicial ?? 1,
                        dispositivo_ref: c.dispositivo_ref || null,
                        localizacao: c.localizacao || `Página ${c.pagina_inicial ?? 1}`,
                        conteudo: c.conteudo,
                    }));
                    await supabase.from('nortis_document_chunks').insert(chunkRows);
                } catch {
                    // tabela opcional antes da migration
                }
            }

            await this.logAudit(isEdit ? 'atualizar' : 'incluir', 'nortis_normas', savedNorma.id, {
                versao: nextVersion,
                situacao: savedNorma.situacao,
                qualidade_extracao: payload.qualidade_extracao,
            });
        }

        return savedNorma;
    },

    async validateNorma(normaId, { situacao, nivel_confianca, status_validacao = 'validado' }) {
        const userId = await getCurrentUserId();
        const now = new Date().toISOString();
        const { data, error } = await supabase
            .from('nortis_normas')
            .update({
                situacao,
                nivel_confianca,
                status_validacao,
                validado_por: userId,
                validado_em: now,
                ultima_verificacao_vigencia: now,
                atualizado_em: now,
            })
            .eq('id', normaId)
            .select()
            .single();
        if (error) throw error;
        await this.logAudit('validar', 'nortis_normas', normaId, { situacao, nivel_confianca, status_validacao });
        return data;
    },

    async archiveOrDelete(id) {
        // Verifica se a norma já foi citada em relatórios
        const { data: citations } = await supabase
            .from('nortis_citacoes_internas')
            .select('id')
            .eq('norma_id', id)
            .limit(1);

        if (citations && citations.length > 0) {
            const { error } = await supabase
                .from('nortis_normas')
                .update({ arquivado: true, atualizado_em: new Date().toISOString() })
                .eq('id', id);
            if (error) throw error;
            await this.logAudit('arquivar', 'nortis_normas', id, { motivo: 'Preservação histórica por citações existentes' });
            return { archived: true };
        }

        const { error } = await supabase.from('nortis_normas').delete().eq('id', id);
        if (error) throw error;
        await this.logAudit('excluir', 'nortis_normas', id, {});
        return { archived: false };
    },

    async delete(id) {
        return this.archiveOrDelete(id);
    },

    async getTemas() {
        const { data, error } = await supabase.from('nortis_temas').select('*').order('nome');
        if (error) throw error;
        return data || [];
    },

    async getVersions(normaId) {
        try {
            const { data, error } = await supabase
                .from('nortis_norma_versoes')
                .select('*')
                .eq('norma_id', normaId)
                .order('versao', { ascending: false });
            if (error) return [];
            return data || [];
        } catch {
            return [];
        }
    },

    async getChunks(normaId) {
        try {
            const { data, error } = await supabase
                .from('nortis_document_chunks')
                .select('*')
                .eq('norma_id', normaId)
                .order('ordem', { ascending: true })
                .limit(200);
            if (error) return [];
            return data || [];
        } catch {
            return [];
        }
    },

    async getInternalCitations(normaId) {
        try {
            const { data, error } = await supabase
                .from('nortis_citacoes_internas')
                .select('*')
                .eq('norma_id', normaId)
                .order('criado_em', { ascending: false });
            if (error) return [];
            return data || [];
        } catch {
            return [];
        }
    },

    async getAllFundamentacoes() {
        try {
            const { data, error } = await supabase
                .from('nortis_citacoes_internas')
                .select('*, norma:nortis_normas(id, titulo_oficial, tipo, numero, ano, situacao, nivel_confianca)')
                .order('criado_em', { ascending: false })
                .limit(200);
            if (error) return [];
            return data || [];
        } catch {
            return [];
        }
    },

    async getStats() {
        const stats = {
            totalNormas: 0,
            validadas: 0,
            aguardandoValidacao: 0,
            alertasMonitoramento: 0,
            fundamentacoes: 0,
            recentes: [],
            pendentesList: [],
            categoriasTop: [],
        };

        try {
            const { data: normas } = await supabase
                .from('nortis_normas')
                .select('id, titulo_oficial, tipo, numero, ano, situacao, status_validacao, nivel_confianca, area_tematica, ementa, criado_em, arquivado')
                .order('criado_em', { ascending: false })
                .limit(500);

            const active = (normas || []).filter((n) => !n.arquivado);
            stats.totalNormas = active.length;
            stats.validadas = active.filter((n) => n.status_validacao === 'validado' || n.situacao === 'vigente').length;
            const pendentes = active.filter((n) => n.status_validacao === 'pendente' || n.situacao === 'nao_verificado' || n.situacao === 'em_analise');
            stats.aguardandoValidacao = pendentes.length;
            stats.recentes = active.slice(0, 5);
            stats.pendentesList = pendentes.slice(0, 5);

            const catMap = {};
            active.forEach((n) => {
                const c = n.area_tematica || n.tipo || 'Outros';
                catMap[c] = (catMap[c] || 0) + 1;
            });
            stats.categoriasTop = Object.entries(catMap)
                .map(([nome, total]) => ({ nome, total }))
                .sort((a, b) => b.total - a.total)
                .slice(0, 5);
        } catch {
            // mantém zeros reais
        }

        try {
            const { count: monCount } = await supabase
                .from('nortis_monitoring_events')
                .select('id', { count: 'exact', head: true })
                .eq('status', 'possivel_atualizacao_aguardando_validacao');
            stats.alertasMonitoramento = monCount || 0;
        } catch {
            // opcional
        }

        try {
            const { count: citCount } = await supabase
                .from('nortis_citacoes_internas')
                .select('id', { count: 'exact', head: true });
            stats.fundamentacoes = citCount || 0;
        } catch {
            // opcional
        }

        return stats;
    },

    async getAuditLogs(limitVal = 50) {
        try {
            const { data, error } = await supabase
                .from('nortis_audit_logs')
                .select('*')
                .order('criado_em', { ascending: false })
                .limit(limitVal);
            if (error) return [];
            return data || [];
        } catch {
            return [];
        }
    },

    async getMonitoringSources() {
        try {
            const { data, error } = await supabase
                .from('nortis_fontes_monitoradas')
                .select('*')
                .order('criado_em', { ascending: false });
            if (error) return [];
            return data || [];
        } catch {
            return [];
        }
    },

    async saveMonitoringSource(source) {
        const tenantId = getTenantId();
        const userId = await getCurrentUserId();
        const payload = {
            ...source,
            tenant_id: tenantId,
            criado_por: userId,
        };
        const { data, error } = await supabase
            .from('nortis_fontes_monitoradas')
            .insert([payload])
            .select()
            .single();
        if (error) throw error;
        await this.logAudit('monitorar', 'nortis_fontes_monitoradas', data.id, { nome: source.nome, url: source.url });
        return data;
    },

    async getMonitoringEvents() {
        try {
            const { data, error } = await supabase
                .from('nortis_monitoring_events')
                .select('*, fonte:nortis_fontes_monitoradas(nome, url), norma:nortis_normas(id, titulo_oficial, tipo, numero, ano)')
                .order('criado_em', { ascending: false })
                .limit(50);
            if (error) return [];
            return data || [];
        } catch {
            return [];
        }
    },

    async resolveMonitoringEvent(eventId, status = 'validado') {
        const userId = await getCurrentUserId();
        const { error } = await supabase
            .from('nortis_monitoring_events')
            .update({ status, revisado_por: userId, revisado_em: new Date().toISOString() })
            .eq('id', eventId);
        if (error) throw error;
        await this.logAudit('validar_monitoramento', 'nortis_monitoring_events', eventId, { status });
    },
};
