export const OCORRENCIAS_SELECT_FIELDS = 'id, ocorrencia_id, ocorrencia_id_format, created_at, updated_at, data_ocorrencia, horario_ocorrencia, data_fim_ocorrencia, horario_fim_ocorrencia, solicitante, cpf, telefone, tem_solicitante_especifico, endereco, bairro, complemento, lat, lng, mortos, feridos, enfermos, desalojados, desabrigados, desaparecidos, outros_afetados, tem_danos_humanos, tipo_ocorrencia, nivel_gravidade, categoria_risco, nivel_risco, situacao_observada, area_estimada, subtipos_risco, descricao_danos, observacoes, encaminhada, status, orgao_solicitado, orgao_atendeu, risco_pessoas_estruturas, horario_encaminhamento, numero_ocorrencia_externa, observacao_encaminhamento, proxima_acao_providencia, proxima_acao_unidade, proxima_acao_prazo, historico_status, accuracy, gps_timestamp';
export const OCORRENCIAS_SELECT_FIELDS_LEGACY = 'id, ocorrencia_id, ocorrencia_id_format, created_at, updated_at, data_ocorrencia, horario_ocorrencia, solicitante, cpf, telefone, tem_solicitante_especifico, endereco, bairro, lat, lng, mortos, feridos, enfermos, desalojados, desabrigados, desaparecidos, outros_afetados, tem_danos_humanos, tipo_ocorrencia, nivel_gravidade, categoria_risco, nivel_risco, subtipos_risco, descricao_danos, observacoes, encaminhada, status, orgao_solicitado, orgao_atendeu, risco_pessoas_estruturas, horario_encaminhamento, numero_ocorrencia_externa, observacao_encaminhamento, historico_status, accuracy, gps_timestamp';

import { initDB, syncSingleItem } from './db'
import { supabase } from './supabase'

/**
 * Operational Occurrences Database Service
 * Handles CRUD and Sync for the dedicated 'ocorrencias_operacionais' table.
 */
// ... (Initial state remains same)
export const INITIAL_OCORRENCIA_STATE = {
    ocorrencia_id_format: '', // format: 001/2026
    agente: '',              // Responsável Técnico
    matricula: '',
    cargo: '',               // Cargo do Agente
    solicitante: '',
    solicitante_nome: '',
    telefone: '',
    solicitante_telefone: '',
    endereco: '',
    bairro: '',
    lat: null,
    lng: null,
    accuracy: null,
    gps_timestamp: null,

    // NOVO BLOCO OPERACIONAL
    orgao_solicitado: 'Defesa Civil',
    orgao_atendeu: 'Defesa Civil',
    tipo_ocorrencia: '',
    nivel_gravidade: '',
    descricao: '',
    risco_pessoas_estruturas: false,
    
    // ENCAMINHAMENTO
    encaminhada: false,
    orgao_destino: '',
    horario_encaminhamento: null,
    numero_ocorrencia_externa: '',
    observacao_encaminhamento: '',
    proxima_acao_providencia: '',
    proxima_acao_unidade: '',
    proxima_acao_prazo: '',

    data_ocorrencia: new Date().toISOString().split('T')[0],
    horario_ocorrencia: '',
    data_fim_ocorrencia: '',
    horario_fim_ocorrencia: '',
    situacao_observada: 'Estabilizado',
    area_estimada: '',
    complemento: '',
    tem_danos_humanos: false,
    data_chamado: new Date().toISOString(),
    data_atendimento: new Date().toISOString(),

    mortos: 0,
    feridos: 0,
    enfermos: 0,
    desalojados: 0,
    desabrigados: 0,
    desaparecidos: 0,
    outros_afetados: 0,
    vinculo_cvs: false,

    // COBRADE
    cobrade_grupo: '',
    cobrade_subgrupo: '',
    cobrade_tipo: '',
    cobrade_subtipo: '',
    categoriaRisco: '', // Legacy support

    // MATERIAIS
    danos_materiais: [],
    
    // MEDIDAS
    medidas_adotadas: '',
    medidasTomadas: [], // Legacy

    fotos: [],               // Photos array [ { id, data, legenda } ]
    assinaturaAgente: null,
    assinaturaAssistido: null,
    temApoioTecnico: false,
    apoioTecnico: {
        nome: '',
        crea: '',
        matricula: '',
        cargo: '',
        assinatura: null
    },
    status: 'Aberta',
    historico_status: [],
    synced: false,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString()
};

/**
 * Delete Ocorrencia local (soft delete)
 */
/**
 * Delete Ocorrencia local (soft delete) e remota
 * @param {string|number} idOrUuid - ID numérico local ou UUID remoto
 */
export const deleteOcorrenciaLocal = async (idOrUuid) => {
    const db = await initDB();
    let record = null;

    console.log(`[Delete] Tentando deletar: ${idOrUuid} (Tipo: ${typeof idOrUuid})`);

    // 1. PESQUISA EXAUSTIVA LOCAL
    if (typeof idOrUuid === 'number') {
        record = await db.get('ocorrencias_operacionais', idOrUuid);
    } else if (typeof idOrUuid === 'string') {
        // Tenta por índice de UUID
        record = await db.getFromIndex('ocorrencias_operacionais', 'ocorrencia_id', idOrUuid);
        
        // Se não achou, tenta pelo ID numérico caso seja um UUID de chave primária local (raro mas possível)
        if (!record && !isNaN(parseInt(idOrUuid))) {
            record = await db.get('ocorrencias_operacionais', parseInt(idOrUuid));
        }

        // Último recurso: Busca manual se idOrUuid for uma string que não bateu nos índices
        if (!record) {
            const all = await db.getAll('ocorrencias_operacionais');
            record = all.find(r => r.ocorrencia_id === idOrUuid || r.id === parseInt(idOrUuid));
        }
    }

    const uuid = record?.ocorrencia_id || (typeof idOrUuid === 'string' && idOrUuid.includes('-') ? idOrUuid : null);

    // 2. EXCLUSÃO REMOTA (STORAGE E DB)
    if (navigator.onLine && uuid) {
        try {
            // Limpeza de Storage (Silenciosa)
            try {
                const { data: listData } = await supabase.storage.from('ocorrencias_fotos').list(uuid);
                if (listData && listData.length > 0) {
                    const filesToRemove = listData.map(f => `${uuid}/${f.name}`);
                    await supabase.storage.from('ocorrencias_fotos').remove(filesToRemove);
                }
            } catch (sE) { console.warn("Storage cleanup failed", sE); }

            // Exclui do Supabase
            const { error: dbError } = await supabase
                .from('ocorrencias_operacionais')
                .delete()
                .or(`ocorrencia_id.eq.${uuid},id.eq.${uuid}`);
                
            if (dbError) {
                console.error('Supabase delete error:', dbError);
                throw new Error(`Servidor: ${dbError.message}`);
            }
        } catch (err) {
            console.error('Falha na exclusão remota:', err);
            // Se o erro era apenas que o registro já não existia no banco, podemos continuar para limpar local
            if (!err.message?.includes('not found') && !err.message?.includes('404')) {
                throw err;
            }
        }
    }

    // 3. EXCLUSÃO LOCAL DEFINITIVA
    try {
        if (record && record.id) {
            console.log(`Excluindo registro local ID: ${record.id}`);
            await db.delete('ocorrencias_operacionais', record.id);
        } else if (!isNaN(parseInt(idOrUuid))) {
            // Se foi passado o ID numérico diretamente
            await db.delete('ocorrencias_operacionais', parseInt(idOrUuid));
        }
    } catch (localErr) {
        console.error("Erro na exclusão local:", localErr);
        throw localErr;
    }

    return { sucesso: true };
};

/**
 * Save Ocorrencia locally (IndexedDB)
 */
export const saveOcorrenciaLocal = async (data, skipSync = false) => {
    const db = await initDB();
    const toSave = {
        ...data,
        ocorrencia_id: data.ocorrencia_id || data.id_ocorrencia || crypto.randomUUID(),
        updated_at: new Date().toISOString(),
        synced: data.synced || false
    };

    // [FIX] Robustly prevent unique constraint violation on ocorrencia_id
    // We search by ocorrencia_id UNCONDITIONALLY if it exists
    if (toSave.ocorrencia_id && toSave.ocorrencia_id.trim() !== '') {
        const existing = await db.getFromIndex('ocorrencias_operacionais', 'ocorrencia_id', toSave.ocorrencia_id);
        if (existing) {
            toSave.id = existing.id; // Ensure we overwrite the local record matching this business key
        } else if (!toSave.id || isNaN(parseInt(toSave.id))) {
            // If it's a new business key but has a non-integer local ID (e.g. from a pull), clear ID to let autoIncrement handle it
            delete toSave.id;
        }
    } else if (!toSave.id || isNaN(parseInt(toSave.id))) {
        delete toSave.id;
    }

    const id = await db.put('ocorrencias_operacionais', toSave);

    if (navigator.onLine && !skipSync) {
        triggerOcorrenciaSync(toSave.ocorrencia_id).catch(err => console.error('Sync failed:', err));
    }
    return id;
};

/**
 * Get all local occurrences
 */
export const getOcorrenciasLocal = async () => {
    const db = await initDB();
    const records = await db.getAll('ocorrencias_operacionais');

    // Custom deduplication by ocorrencia_id_format / ocorrencia_id to avoid local double entries
    const dedupMap = new Map();
    records.sort((a, b) => new Date(a.created_at) - new Date(b.created_at)) // Sort ascending so newest overrides oldest in Map
        .forEach(r => {
            const key = r.ocorrencia_id || r.id;
            dedupMap.set(key, r);
        });

    const finalRecords = Array.from(dedupMap.values()).map(r => {
        const rawType = (r.tipo_ocorrencia && r.tipo_ocorrencia !== 'Outros') ? r.tipo_ocorrencia :
                        (r.tipoOcorrencia && r.tipoOcorrencia !== 'Outros') ? r.tipoOcorrencia :
                        (r.cobrade_subtipo && r.cobrade_subtipo !== 'Outros') ? r.cobrade_subtipo :
                        (r.categoria_risco && r.categoria_risco !== 'Outros') ? r.categoria_risco :
                        (r.categoriaRisco && r.categoriaRisco !== 'Outros') ? r.categoriaRisco :
                        r.tipo_ocorrencia || r.tipoOcorrencia || r.categoria_risco || r.categoriaRisco || '';

        const rawGrav = r.nivel_gravidade || r.nivelGravidade || r.nivel_risco || r.nivelRisco || '';
        const rawDesc = r.descricao || r.observacoes || r.informacoes_complementares || r.descricao_danos || '';

        return {
            ...r,
            tipo_ocorrencia: rawType,
            tipoOcorrencia: rawType,
            categoria_risco: rawType || 'Outros',
            categoriaRisco: rawType || 'Outros',
            nivel_gravidade: rawGrav,
            nivelGravidade: rawGrav,
            nivel_risco: rawGrav || 'Baixo',
            nivelRisco: rawGrav || 'Baixo',
            descricao: rawDesc,
            observacoes: rawDesc
        };
    });
    return finalRecords.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
};

/**
 * Get single occurrence (local and fallback to cloud)
 */
export const getOcorrenciaById = async (id) => {
    const db = await initDB();
    // Tenta primeiro no DB local (pode ser id numérico gerado pelo indexedDB ou uuid salvo como id)
    let localRecord = null;
    if (!isNaN(parseInt(id)) && String(parseInt(id)) === String(id)) {
        localRecord = await db.get('ocorrencias_operacionais', parseInt(id));
    }
    if (!localRecord) {
        // Tenta achar buscando de outra forma no DB local
        const allLocal = await db.getAll('ocorrencias_operacionais');
        localRecord = allLocal.find(r => 
            String(r.id) === String(id) || 
            r.ocorrencia_id === id || 
            r.ocorrencia_id_format === id
        );
    }

    const normalizeRecord = (r) => {
        if (!r) return null;
        const rawType = (r.tipo_ocorrencia && r.tipo_ocorrencia !== 'Outros') ? r.tipo_ocorrencia :
                        (r.tipoOcorrencia && r.tipoOcorrencia !== 'Outros') ? r.tipoOcorrencia :
                        (r.cobrade_subtipo && r.cobrade_subtipo !== 'Outros') ? r.cobrade_subtipo :
                        (r.categoria_risco && r.categoria_risco !== 'Outros') ? r.categoria_risco :
                        (r.categoriaRisco && r.categoriaRisco !== 'Outros') ? r.categoriaRisco :
                        r.tipo_ocorrencia || r.tipoOcorrencia || r.categoria_risco || r.categoriaRisco || '';

        const rawGrav = r.nivel_gravidade || r.nivelGravidade || r.nivel_risco || r.nivelRisco || '';
        const rawDesc = r.descricao || r.observacoes || r.informacoes_complementares || r.descricao_danos || '';

        return {
            ...r,
            tipo_ocorrencia: rawType,
            tipoOcorrencia: rawType,
            categoria_risco: rawType || 'Outros',
            categoriaRisco: rawType || 'Outros',
            nivel_gravidade: rawGrav,
            nivelGravidade: rawGrav,
            nivel_risco: rawGrav || 'Baixo',
            nivelRisco: rawGrav || 'Baixo',
            descricao: rawDesc,
            observacoes: rawDesc,
            solicitante_nome: r.solicitante_nome || r.solicitante || '',
            solicitante: r.solicitante || r.solicitante_nome || '',
            telefone: r.telefone || r.solicitante_telefone || '',
            solicitante_telefone: r.solicitante_telefone || r.telefone || '',
            assinaturaAgente: r.assinaturaAgente || r.assinatura_agente || null,
            assinatura_agente: r.assinatura_agente || r.assinaturaAgente || null
        };
    };

    // Se não encontrou ou onLine, vamos sempre tentar puxar o online para garantir dados completos se não for registro 100% não syncado
    if (navigator.onLine && (!localRecord || localRecord.synced)) {
        try {
            const { supabase } = await import('./supabase');
            const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-5][0-9a-f]{3}-[089ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id);
            
            let query = supabase.from('ocorrencias_operacionais').select('*');
            if (isUuid) {
                query = query.or(`id.eq.${id},ocorrencia_id.eq.${id}`);
            } else {
                query = query.eq('ocorrencia_id_format', id);
            }
            
            const { data } = await query.single();
            if (data) return normalizeRecord(data);
        } catch (e) {
            console.warn('Erro ao buscar ocorrencia remotamente, usando fallback', e);
        }
    }

    if (localRecord) {
        return normalizeRecord(localRecord);
    }

    return null;
};

/**
 * Sync single occurrence to Supabase using centralized syncSingleItem
 */
export const triggerOcorrenciaSync = async (idOrUuid) => {
    const db = await initDB();
    let record = null;
    if (typeof idOrUuid === 'number' || (!isNaN(parseInt(idOrUuid)) && String(parseInt(idOrUuid)) === String(idOrUuid))) {
        record = await db.get('ocorrencias_operacionais', parseInt(idOrUuid));
    }
    if (!record && typeof idOrUuid === 'string') {
        record = await db.getFromIndex('ocorrencias_operacionais', 'ocorrencia_id', idOrUuid);
    }
    if (!record) {
        const all = await db.getAll('ocorrencias_operacionais');
        record = all.find(r => r.ocorrencia_id === idOrUuid || r.ocorrencia_id_format === idOrUuid || String(r.id) === String(idOrUuid));
    }
    if (!record) {
        console.warn(`[triggerOcorrenciaSync] ⚠️ Registro não encontrado no localDB para sync: ${idOrUuid}`);
        return false;
    }

    try {
        const { syncSingleItem } = await import('./db');
        return await syncSingleItem('ocorrencias_operacionais', record, db);
    } catch (err) {
        console.error('[triggerOcorrenciaSync] Erro no sync:', err);
        return false;
    }
};

/**
 * Sync all pending occurrences
 */
export const syncAllOcorrencias = async () => {
    const db = await initDB();
    const records = await db.getAll('ocorrencias_operacionais');
    const pending = records.filter(r => !r.synced);

    for (const r of pending) {
        await triggerOcorrenciaSync(r.ocorrencia_id);
    }
};
/**
 * Função Blindada para Salvar Ocorrências Operacionais
 * @param {Object} ocorrencia - O objeto da ocorrência preenchido no formulário do celular
 */
export async function salvarOcorrenciaOperacional(ocorrencia) {
    try {
        console.log("Iniciando salvamento blindado da ocorrência...");
        const fotosProcessadas = [];
        
        // 1. UPLOAD DE FOTOS PARA O STORAGE
        if (ocorrencia.fotos && ocorrencia.fotos.length > 0) {
            for (const foto of ocorrencia.fotos) {
                // Se a foto tiver o prefixo gigante "data:image/...", ela precisa ir pro Storage
                if (foto.data && String(foto.data).startsWith('data:image')) {
                    console.log(`Enviando foto ${foto.id} para a nuvem...`);
                    
                    // Converte o texto Base64 em um Arquivo Binário (Blob)
                    const base64Response = await fetch(foto.data);
                    const blob = await base64Response.blob();
                    
                    // Caminho no bucket: pasta com o ID da ocorrência para manter organizado
                    const caminhoStorage = `${ocorrencia.ocorrencia_id || ocorrencia.id}/${foto.id}.jpg`;
                    
                    // Bate na porta do Supabase Storage
                    const { error: uploadError } = await supabase
                        .storage
                        .from('ocorrencias_fotos') // <-- NOME DO SEU BUCKET
                        .upload(caminhoStorage, blob, {
                            contentType: blob.type,
                            upsert: true // Se a foto já existir lá, apenas substitui para evitar erros
                        });
                    
                    if (uploadError) {
                        throw new Error(`Falha no upload da foto ${foto.id}: ${uploadError.message}`);
                    }
                    
                    // Puxa o Link (URL) limpo gerado
                    const { data: linkInfo } = supabase
                        .storage
                        .from('ocorrencias_fotos')
                        .getPublicUrl(caminhoStorage);
                    
                    // Salva apenas o Link no array novo!
                    fotosProcessadas.push({
                        id: foto.id,
                        data: linkInfo.publicUrl // Ex: https://..../foto.jpg
                    });
                } else {
                    // Se não for Base64 (ex: já era um Link de uma foto antiga editada), mantém como está
                    fotosProcessadas.push(foto);
                }
            }
        }
        
        // 2. HIGIENIZAÇÃO DE DADOS MATEMÁTICOS PARA O SUPABASE
        const ocorrenciaHigienizada = {
            ...ocorrencia,
            
            // Substitui as imagens gigantes pelas fotos tratadas acima
            fotos: fotosProcessadas, 
            
            // Limpa textos vazios que virariam Crach de Syntax no Banco e converte pra Null ou 0
            mortos: !ocorrencia.mortos || ocorrencia.mortos === "" ? 0 : Number(ocorrencia.mortos),
            feridos: !ocorrencia.feridos || ocorrencia.feridos === "" ? 0 : Number(ocorrencia.feridos),
            desalojados: !ocorrencia.desalojados || ocorrencia.desalojados === "" ? 0 : Number(ocorrencia.desalojados),
            desabrigados: !ocorrencia.desabrigados || ocorrencia.desabrigados === "" ? 0 : Number(ocorrencia.desabrigados),
            enfermos: !ocorrencia.enfermos || ocorrencia.enfermos === "" ? 0 : Number(ocorrencia.enfermos),
            desaparecidos: !ocorrencia.desaparecidos || ocorrencia.desaparecidos === "" ? 0 : Number(ocorrencia.desaparecidos),
            outros_afetados: !ocorrencia.outros_afetados || ocorrencia.outros_afetados === "" ? 0 : Number(ocorrencia.outros_afetados),
            
            // Trata as posições GPS para evitar o Erro Decimal Vazio
            lat: ocorrencia.lat === "" || ocorrencia.lat === undefined ? null : Number(ocorrencia.lat),
            lng: ocorrencia.lng === "" || ocorrencia.lng === undefined ? null : Number(ocorrencia.lng),
            id_local: ocorrencia.id_local === "" || ocorrencia.id_local === undefined ? null : Number(ocorrencia.id_local)
        };
        
        const finalType = (ocorrenciaHigienizada.tipo_ocorrencia && ocorrenciaHigienizada.tipo_ocorrencia !== 'Outros') ? ocorrenciaHigienizada.tipo_ocorrencia :
                        (ocorrenciaHigienizada.tipoOcorrencia && ocorrenciaHigienizada.tipoOcorrencia !== 'Outros') ? ocorrenciaHigienizada.tipoOcorrencia :
                        (ocorrenciaHigienizada.cobrade_subtipo && ocorrenciaHigienizada.cobrade_subtipo !== 'Outros') ? ocorrenciaHigienizada.cobrade_subtipo :
                        (ocorrenciaHigienizada.categoria_risco && ocorrenciaHigienizada.categoria_risco !== 'Outros') ? ocorrenciaHigienizada.categoria_risco :
                        (ocorrenciaHigienizada.categoriaRisco && ocorrenciaHigienizada.categoriaRisco !== 'Outros') ? ocorrenciaHigienizada.categoriaRisco :
                        ocorrenciaHigienizada.tipo_ocorrencia || ocorrenciaHigienizada.tipoOcorrencia || ocorrenciaHigienizada.categoria_risco || ocorrenciaHigienizada.categoriaRisco || '';

        const finalGrav = ocorrenciaHigienizada.nivel_gravidade || ocorrenciaHigienizada.nivelGravidade || ocorrenciaHigienizada.nivel_risco || ocorrenciaHigienizada.nivelRisco || '';
        const finalDesc = ocorrenciaHigienizada.descricao || ocorrenciaHigienizada.observacoes || ocorrenciaHigienizada.informacoes_complementares || ocorrenciaHigienizada.descricao_danos || '';

        // Ensure snake_case and camelCase compatibility for database columns
        const payload = {
            ...ocorrenciaHigienizada,
            tipo_ocorrencia: finalType,
            nivel_gravidade: finalGrav,
            nivel_risco: finalGrav || 'Baixo',
            descricao: finalDesc,
            observacoes: finalDesc,
            categoria_risco: finalType || 'Outros',
            tem_apoio_tecnico: ocorrenciaHigienizada.temApoioTecnico || ocorrenciaHigienizada.tem_apoio_tecnico,
            apoio_tecnico: ocorrenciaHigienizada.apoioTecnico || ocorrenciaHigienizada.apoio_tecnico,
            medidas_tomadas: ocorrenciaHigienizada.medidas_adotadas || ocorrenciaHigienizada.medidasTomadas || ocorrenciaHigienizada.medidas_tomadas,
            assinatura_agente: ocorrenciaHigienizada.assinaturaAgente || ocorrenciaHigienizada.assinatura_agente,
            assinatura_assistido: ocorrenciaHigienizada.assinaturaAssistido || ocorrenciaHigienizada.assinatura_assistido,
            solicitante: ocorrenciaHigienizada.solicitante_nome || ocorrenciaHigienizada.solicitante,
            telefone: ocorrenciaHigienizada.solicitante_telefone || ocorrenciaHigienizada.telefone,
            data_fim_ocorrencia: ocorrenciaHigienizada.data_fim_ocorrencia || null,
            horario_ocorrencia: ocorrenciaHigienizada.horario_ocorrencia || null,
            horario_fim_ocorrencia: ocorrenciaHigienizada.horario_fim_ocorrencia || null,
            complemento: ocorrenciaHigienizada.complemento || null,
            situacao_observada: ocorrenciaHigienizada.situacao_observada || 'Estabilizado',
            area_estimada: ocorrenciaHigienizada.area_estimada || null,
            tem_danos_humanos: Boolean(
                ocorrenciaHigienizada.tem_danos_humanos ||
                ocorrenciaHigienizada.mortos > 0 ||
                ocorrenciaHigienizada.feridos > 0 ||
                ocorrenciaHigienizada.enfermos > 0 ||
                ocorrenciaHigienizada.desalojados > 0 ||
                ocorrenciaHigienizada.desabrigados > 0 ||
                ocorrenciaHigienizada.desaparecidos > 0 ||
                ocorrenciaHigienizada.outros_afetados > 0
            )
        };
        
        // Delete only frontend temporary keys (keep DB columns like tipo_ocorrencia, nivel_gravidade, descricao)
        const keysToDelete = [
            'categoriaRisco', 'subtiposRisco', 'subtipoRiscoOutros', 'nivelRisco', 'nivelGravidade', 'tipoOcorrencia',
            'temApoioTecnico', 'apoioTecnico', 'temSolicitanteEspecifico', 'tipo_periodo',
            'checklistRespostas', 'medidasTomadas', 'assinaturaAgente', 
            'assinaturaAssistido', 'id', 'synced', 'solicitante_nome', 'solicitante_telefone'
        ];
        
        keysToDelete.forEach(key => delete payload[key]);

        // 3. O INSERT / UPSERT FINAL NO BANCO DE DADOS
        console.log("Salvando formulário no banco de dados...");
        
        const { data: dbData, error: dbError } = await supabase
            .from('ocorrencias_operacionais')
            .upsert(payload, {
                // onConflict barra o Erro de "Ocorrência Duplicada" se o Agente clicar 2x sem querer!
                onConflict: 'ocorrencia_id' 
            })
            .select();
        
        if (dbError) {
            throw new Error(`Erro fatal no Supabase Database: ${dbError.message}`);
        }
        
        console.log("Ocorrência salva com Sucesso Absoluto!");
        return { sucesso: true, mensagem: "Salvo com sucesso", dados: dbData };
    } catch (erro) {
        // Se a Internet cair em qualquer etapa, a foto ou a ocorrência paralisam aqui de forma segura
        console.error("Operação abortada. Erro encontrado:", erro.message);
        
        let userMessage = erro.message;
        if (erro.message.includes('upload') || erro.message.includes('storage')) {
            userMessage = "Ocorreu um problema ao enviar as fotos para a nuvem. A ocorrência foi salva apenas no seu celular e precisará ser sincronizada manualmente mais tarde quando a conexão estiver melhor.";
        } else if (erro.message.includes('Database') || erro.message.includes('column') || erro.message.includes('synced')) {
            userMessage = "Problema técnico na sincronização dos dados com o servidor. A ocorrência está salva com segurança no seu celular.";
        }

        return { sucesso: false, mensagem: userMessage };
    }
}

/**
 * Exclui uma foto permanentemente do Storage para liberar espaço
 * @param {string} ocorrencia_id - UUID da ocorrência
 * @param {string} foto_id - ID único da foto
 */
export async function deletarFotoStorage(ocorrencia_id, foto_id) {
    if (!navigator.onLine || !ocorrencia_id || !foto_id) return { sucesso: false, erro: "offline ou dados insuficientes" };
    
    try {
        const caminhoStorage = `${ocorrencia_id}/${foto_id}.jpg`;
        console.log(`Deletando foto ${caminhoStorage} do Storage para liberar espaço...`);
        
        const { error } = await supabase.storage
            .from('ocorrencias_fotos')
            .remove([caminhoStorage]);

        if (error) throw error;
        return { sucesso: true };
    } catch (err) {
        console.error("Erro ao deletar foto do storage:", err.message);
        return { sucesso: false, erro: err.message };
    }
}
