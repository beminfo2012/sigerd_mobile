import { openDB } from 'idb'
import { supabase } from './supabase'
import { toast } from '../components/ToastNotification'
import { getActiveTenantSync, DEFAULT_TENANT_ID } from './tenantService'
import { getRecordExercicio, getDefaultExercicio } from '../utils/exercicioUtils'

const DB_NAME = 'defesa-civil-db'
const DB_VERSION = 36

export const safeToIsoString = (dateVal) => {
    if (!dateVal) return new Date().toISOString();
    if (dateVal instanceof Date) {
        return isNaN(dateVal.getTime()) ? new Date().toISOString() : dateVal.toISOString();
    }
    if (typeof dateVal === 'string') {
        let d = new Date(dateVal);
        if (!isNaN(d.getTime())) return d.toISOString();

        // Tentar formato PT-BR DD/MM/YYYY [HH:mm:ss]
        const match = dateVal.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:[,\s]+(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?)?/);
        if (match) {
            const [, day, month, year, hours = 0, minutes = 0, seconds = 0] = match;
            d = new Date(parseInt(year), parseInt(month) - 1, parseInt(day), parseInt(hours), parseInt(minutes), parseInt(seconds));
            if (!isNaN(d.getTime())) return d.toISOString();
        }
    }
    return new Date().toISOString();
};

let dbPromise = null;

export const initDB = async () => {
    if (dbPromise) return dbPromise;

    dbPromise = openDB(DB_NAME, DB_VERSION, {
        async upgrade(db, oldVersion, newVersion, transaction) {
            // Helper to ensure index exists safely during manual upgrades or version bumps
            const ensureSyncedIndex = (storeName) => {
                if (db.objectStoreNames.contains(storeName)) {
                    const store = transaction.objectStore(storeName);
                    if (!store.indexNames.contains('synced')) {
                        store.createIndex('synced', 'synced', { unique: false });
                    }
                }
            };

            // Notifications Store
            if (!db.objectStoreNames.contains('notifications')) {
                const store = db.createObjectStore('notifications', { keyPath: 'id' });
                store.createIndex('group_key', 'group_key', { unique: false });
                store.createIndex('read', 'read', { unique: false });
                store.createIndex('urgency', 'urgency', { unique: false });
                store.createIndex('created_at', 'created_at', { unique: false });
            }

            if (!db.objectStoreNames.contains('pending_notification_ops')) {
                db.createObjectStore('pending_notification_ops', { keyPath: 'id', autoIncrement: true });
            }

            // Core Stores
            if (!db.objectStoreNames.contains('vistorias')) {
                const store = db.createObjectStore('vistorias', { keyPath: 'id', autoIncrement: true });
                store.createIndex('synced', 'synced', { unique: false });
            } else {
                ensureSyncedIndex('vistorias');
            }

            if (!db.objectStoreNames.contains('interdicoes')) {
                const store = db.createObjectStore('interdicoes', { keyPath: 'id', autoIncrement: true });
                store.createIndex('synced', 'synced', { unique: false });
            } else {
                ensureSyncedIndex('interdicoes');
            }

            // GeoRescue / Cache
            if (!db.objectStoreNames.contains('installations')) {
                const installationStore = db.createObjectStore('installations', { keyPath: 'id' });
                installationStore.createIndex('installation_number', 'installation_number', { unique: true });
                installationStore.createIndex('uc_core', 'uc_core', { unique: false });
            }
            if (!db.objectStoreNames.contains('remote_vistorias_cache')) {
                db.createObjectStore('remote_vistorias_cache', { keyPath: 'id' });
            }

            // Humanitarian / Shelter Module
            const shelterStores = ['shelters', 'occupants', 'donations', 'inventory', 'distributions', 'shelter_history', 'desalojados'];
            shelterStores.forEach(name => {
                if (!db.objectStoreNames.contains(name)) {
                    const store = db.createObjectStore(name, { keyPath: 'id', autoIncrement: true });
                    store.createIndex('synced', 'synced', { unique: false });
                    // Add shelter_id index for donations, inventory, distributions, occupants
                    if (['occupants', 'donations', 'inventory', 'distributions', 'shelters', 'shelter_history'].includes(name)) {
                        store.createIndex('shelter_id', 'shelter_id', { unique: false });
                    }
                    if (name === 'inventory') {
                        store.createIndex('item_id', 'item_id', { unique: false });
                    }
                    if (name === 'shelters') {
                        store.createIndex('supabase_id', 'supabase_id', { unique: false });
                    }
                    if (name === 'desalojados') {
                        store.createIndex('desalojado_id', 'desalojado_id', { unique: false });
                        store.createIndex('status', 'status', { unique: false });
                        store.createIndex('operacao_id', 'operacao_id', { unique: false });
                    }
                } else {
                    ensureSyncedIndex(name);
                    // Ensure shelter_id index exists on humanitarian stores
                    if (['occupants', 'donations', 'inventory', 'distributions', 'shelters', 'shelter_history'].includes(name)) {
                        const store = transaction.objectStore(name);
                        if (!store.indexNames.contains('shelter_id')) {
                            store.createIndex('shelter_id', 'shelter_id', { unique: false });
                        }
                    }
                    if (name === 'inventory') {
                        const store = transaction.objectStore(name);
                        if (!store.indexNames.contains('item_id')) {
                            store.createIndex('item_id', 'item_id', { unique: false });
                        }
                    }
                    if (name === 'shelters') {
                        const store = transaction.objectStore(name);
                        if (!store.indexNames.contains('supabase_id')) {
                            store.createIndex('supabase_id', 'supabase_id', { unique: false });
                        }
                    }
                    if (name === 'desalojados') {
                        const store = transaction.objectStore(name);
                        if (!store.indexNames.contains('desalojado_id')) {
                            store.createIndex('desalojado_id', 'desalojado_id', { unique: false });
                        }
                        if (!store.indexNames.contains('status')) {
                            store.createIndex('status', 'status', { unique: false });
                        }
                        if (!store.indexNames.contains('operacao_id')) {
                            store.createIndex('operacao_id', 'operacao_id', { unique: false });
                        }
                    }
                }
            });

            // Audit Log Store (v13)
            if (!db.objectStoreNames.contains('audit_log')) {
                const auditStore = db.createObjectStore('audit_log', { keyPath: 'id', autoIncrement: true });
                auditStore.createIndex('entity_type', 'entity_type', { unique: false });
                auditStore.createIndex('entity_id', 'entity_id', { unique: false });
                auditStore.createIndex('timestamp', 'timestamp', { unique: false });
            }

            // Emergency Contracts
            if (!db.objectStoreNames.contains('emergency_contracts')) {
                const contractStore = db.createObjectStore('emergency_contracts', { keyPath: 'id', autoIncrement: true });
                contractStore.createIndex('contract_id', 'contract_id', { unique: true });
                contractStore.createIndex('synced', 'synced', { unique: false });
            } else {
                ensureSyncedIndex('emergency_contracts');
            }

            // Manual Rain Readings
            if (!db.objectStoreNames.contains('manual_readings')) {
                const store = db.createObjectStore('manual_readings', { keyPath: 'id', autoIncrement: true });
                store.createIndex('date', 'date', { unique: false });
                store.createIndex('synced', 'synced', { unique: false });
            } else {
                ensureSyncedIndex('manual_readings');
            }

            // REDAP Records (v14)
            if (!db.objectStoreNames.contains('redap_records')) {
                const redapStore = db.createObjectStore('redap_records', { keyPath: 'id', autoIncrement: true });
                redapStore.createIndex('synced', 'synced', { unique: false });
                redapStore.createIndex('status', 'status', { unique: false });
                redapStore.createIndex('created_at', 'created_at', { unique: false });
            }

            // [MIGRATION] S2ID to REDAP data rescue
            if (db.objectStoreNames.contains('s2id_records')) {
                try {
                    console.log('[Migration] Migrating S2ID records to REDAP...');
                    const oldStore = transaction.objectStore('s2id_records');
                    const newStore = transaction.objectStore('redap_records');
                    const allOld = await oldStore.getAll();

                    for (const item of allOld) {
                        // Adapt record to Redap format if needed
                        const adapted = {
                            ...item,
                            redap_id: item.redap_id || item.s2id_id
                        };
                        delete adapted.s2id_id;
                        await newStore.put(adapted);
                    }

                    db.deleteObjectStore('s2id_records');
                    console.log('[Migration] Redap migration complete, s2id_records deleted.');
                } catch (e) {
                    console.error('[Migration] Redap migration failed:', e);
                }
            }

            // REDAP NEW ARCHITECTURE (v30)
            if (!db.objectStoreNames.contains('redap_eventos')) {
                const eventStore = db.createObjectStore('redap_eventos', { keyPath: 'id' });
                eventStore.createIndex('synced', 'synced', { unique: false });
                eventStore.createIndex('data_inicio', 'data_inicio', { unique: false });
            }
            if (!db.objectStoreNames.contains('redap_registros')) {
                const regStore = db.createObjectStore('redap_registros', { keyPath: 'id', autoIncrement: true });
                regStore.createIndex('synced', 'synced', { unique: false });
                regStore.createIndex('evento_id', 'evento_id', { unique: false });
            }

            // Despachos (v15) - New Feature
            if (!db.objectStoreNames.contains('despachos')) {
                const despachoStore = db.createObjectStore('despachos', { keyPath: 'id', autoIncrement: true });
                despachoStore.createIndex('despacho_id', 'despacho_id', { unique: true });
                despachoStore.createIndex('vistoria_id', 'vistoria_id', { unique: false });
                despachoStore.createIndex('created_at', 'created_at', { unique: false });
                despachoStore.createIndex('synced', 'synced', { unique: false });
            }

            // Ocorrencias Operacionais (v21)
            if (!db.objectStoreNames.contains('ocorrencias_operacionais')) {
                const store = db.createObjectStore('ocorrencias_operacionais', { keyPath: 'id', autoIncrement: true });
                store.createIndex('ocorrencia_id', 'ocorrencia_id', { unique: true });
                store.createIndex('synced', 'synced', { unique: false });
                store.createIndex('created_at', 'created_at', { unique: false });
            } else {
                ensureSyncedIndex('ocorrencias_operacionais');
            }

            // Agenda Vistorias (v24)
            if (!db.objectStoreNames.contains('agenda_vistorias')) {
                const store = db.createObjectStore('agenda_vistorias', { keyPath: 'id', autoIncrement: true });
                store.createIndex('synced', 'synced', { unique: false });
                store.createIndex('numero_processo', 'numero_processo', { unique: false });
            } else {
                ensureSyncedIndex('agenda_vistorias');
            }

            // Desinterdicoes (v25)
            if (!db.objectStoreNames.contains('desinterdicoes')) {
                const store = db.createObjectStore('desinterdicoes', { keyPath: 'id', autoIncrement: true });
                store.createIndex('interdicao_id', 'interdicao_id', { unique: false });
                store.createIndex('synced', 'synced', { unique: false });
                store.createIndex('created_at', 'created_at', { unique: false });
                store.createIndex('supabase_id', 'supabase_id', { unique: false });
            } else {
                ensureSyncedIndex('desinterdicoes');
                const store = transaction.objectStore('desinterdicoes');
                if (!store.indexNames.contains('supabase_id')) {
                    store.createIndex('supabase_id', 'supabase_id', { unique: false });
                }
            }

            // Contingency Plans and SCO (v27)
            if (!db.objectStoreNames.contains('planos_contingencia')) {
                const store = db.createObjectStore('planos_contingencia', { keyPath: 'id', autoIncrement: true });
                store.createIndex('status', 'status', { unique: false });
                store.createIndex('synced', 'synced', { unique: false });
            }
            if (!db.objectStoreNames.contains('sco_estrutura')) {
                const store = db.createObjectStore('sco_estrutura', { keyPath: 'id', autoIncrement: true });
                store.createIndex('plano_id', 'plano_id', { unique: false });
                store.createIndex('sessao', 'sessao', { unique: false });
                store.createIndex('usuario_id', 'usuario_id', { unique: false });
                store.createIndex('synced', 'synced', { unique: false });
            }
            if (!db.objectStoreNames.contains('plano_atribuicoes')) {
                const store = db.createObjectStore('plano_atribuicoes', { keyPath: 'id', autoIncrement: true });
                store.createIndex('plano_id', 'plano_id', { unique: false });
                store.createIndex('synced', 'synced', { unique: false });
            }

            // Advanced SCO (v29)
            if (!db.objectStoreNames.contains('sco_setores')) {
                const store = db.createObjectStore('sco_setores', { keyPath: 'id', autoIncrement: true });
                store.createIndex('plano_id', 'plano_id', { unique: false });
                store.createIndex('parent_id', 'parent_id', { unique: false });
            }
            if (!db.objectStoreNames.contains('sco_recursos')) {
                const store = db.createObjectStore('sco_recursos', { keyPath: 'id', autoIncrement: true });
                store.createIndex('plano_id', 'plano_id', { unique: false });
                store.createIndex('setor_id', 'setor_id', { unique: false });
            }
            if (!db.objectStoreNames.contains('sco_tarefas')) {
                const store = db.createObjectStore('sco_tarefas', { keyPath: 'id', autoIncrement: true });
                store.createIndex('setor_id', 'setor_id', { unique: false });
            }
            if (!db.objectStoreNames.contains('sco_mensagens')) {
                const store = db.createObjectStore('sco_mensagens', { keyPath: 'id', autoIncrement: true });
                store.createIndex('setor_id', 'setor_id', { unique: false });
            }
            if (!db.objectStoreNames.contains('sco_logs')) {
                const store = db.createObjectStore('sco_logs', { keyPath: 'id', autoIncrement: true });
                store.createIndex('plano_id', 'plano_id', { unique: false });
            }

            // Novas tabelas para o Módulo REDAP Multi-Secretarial
            if (!db.objectStoreNames.contains('eventos_desastre')) {
                const store = db.createObjectStore('eventos_desastre', { keyPath: 'id' });
                store.createIndex('synced', 'synced', { unique: false });
                store.createIndex('status_geral', 'status_geral', { unique: false });
            }
            if (!db.objectStoreNames.contains('redap_secoes')) {
                const store = db.createObjectStore('redap_secoes', { keyPath: 'id' });
                store.createIndex('synced', 'synced', { unique: false });
                store.createIndex('evento_id', 'evento_id', { unique: false });
                store.createIndex('status_secao', 'status_secao', { unique: false });
            }
            if (!db.objectStoreNames.contains('redap_fluxo_aprovacao')) {
                const store = db.createObjectStore('redap_fluxo_aprovacao', { keyPath: 'id' });
                store.createIndex('synced', 'synced', { unique: false });
                store.createIndex('evento_id', 'evento_id', { unique: false });
            }
            if (!db.objectStoreNames.contains('redap_historico_acoes')) {
                const store = db.createObjectStore('redap_historico_acoes', { keyPath: 'id' });
                store.createIndex('synced', 'synced', { unique: false });
                store.createIndex('evento_id', 'evento_id', { unique: false });
            }
            if (!db.objectStoreNames.contains('redap_assinaturas')) {
                const store = db.createObjectStore('redap_assinaturas', { keyPath: 'id' });
                store.createIndex('synced', 'synced', { unique: false });
                store.createIndex('evento_id', 'evento_id', { unique: false });
            }
        },
    });
    return dbPromise;
}


// Helper to convert base64 to blob
const base64ToBlob = (base64) => {
    try {
        const parts = base64.split(';base64,')
        const contentType = parts[0].split(':')[1]
        const raw = window.atob(parts[1])
        const rawLength = raw.length
        const uInt8Array = new Uint8Array(rawLength)
        for (let i = 0; i < rawLength; ++i) {
            uInt8Array[i] = raw.charCodeAt(i)
        }
        return new Blob([uInt8Array], { type: contentType })
    } catch (e) {
        console.error('Base64 conversion error:', e)
        return null
    }
}

export const saveManualReading = async (volume, date, period = '1h') => {
    const db = await initDB()
    const activeTenantId = getActiveTenantSync()?.id || DEFAULT_TENANT_ID
    const reading = {
        station_id: 'MANUAL_SEDE',
        tenant_id: activeTenantId,
        volume: parseFloat(volume),
        date: date || new Date().toISOString(),
        period: period, // '1h', '24h', '48h', '96h'
        created_at: new Date().toISOString(),
        synced: false
    }

    // Save locally
    const id = await db.put('manual_readings', reading)

    // Try sync if online (Basic Implementation)
    if (navigator.onLine) {
        // In a real scenario, we'd sync to a Supabase table 'manual_readings'
        // For now, we keep it local-first and persistent.
        // await syncManualReadings(); 
    }
    return id
}

export const getManualReadings = async () => {
    const db = await initDB()
    const activeTenantId = getActiveTenantSync()?.id || DEFAULT_TENANT_ID
    const all = await db.getAll('manual_readings')
    const filtered = all.filter(r => {
        const rTenant = r?.tenant_id || DEFAULT_TENANT_ID
        return rTenant === activeTenantId
    })
    return filtered.sort((a, b) => new Date(b.date) - new Date(a.date))
}

export const deleteManualReading = async (id) => {
    const db = await initDB()
    await db.delete('manual_readings', id)
}

export const saveVistoriaOffline = async (data) => {
    const db = await initDB()

    const localId = await db.put('vistorias', {
        ...data,
        vistoria_id: data.vistoriaId || data.vistoria_id,
        vistoriaId: data.vistoriaId || data.vistoria_id,
        createdAt: data.createdAt || data.created_at || new Date().toISOString(),
        synced: false
    })

    // 2. Try to sync with Supabase immediately if online
    if (navigator.onLine) {
        const item = await db.get('vistorias', localId)
        await syncSingleItem('vistorias', item, db)
    }

    return localId
}

export const getPendingSyncCount = async () => {
    const db = await initDB()

    const stores = [
        'vistorias', 'interdicoes', 'shelters', 'occupants', 'donations', 
        'inventory', 'distributions', 'redap_records', 'ocorrencias_operacionais', 
        'despachos', 'emergency_contracts', 'agenda_vistorias',
        'eventos_desastre', 'redap_secoes', 'redap_fluxo_aprovacao', 'redap_historico_acoes', 'redap_assinaturas'
    ];
    let detail = {
        total: 0,
        vistorias: 0,
        interdicoes: 0,
        shelters: 0,
        occupants: 0,
        donations: 0,
        inventory: 0,
        distributions: 0,
        redap_records: 0,
        ocorrencias_operacionais: 0,
        despachos: 0,
        emergency_contracts: 0,
        agenda_vistorias: 0
    };

    for (const storeName of stores) {
        try {
            // [FIX] Correctly count ALL unsynced items
            // IndexedDB filtering can be tricky with mixed types (0 vs false), so we grab all and filter
            // This is safer for ensuring the "Badge" is always correct
            const allItems = await db.getAll(storeName).catch(() => []);
            const pendingItems = allItems.filter(v => v.synced === false || v.synced === 0 || v.synced === undefined);
            if (pendingItems.length > 0) {
                // Log removido para evitar excesso no console
            }
            const pending = pendingItems.length;

            detail[storeName] = pending;
            detail.total += pending;
        } catch (e) {
            console.warn(`Sync count failed for ${storeName}:`, e);
        }
    }

    return detail;
}

export const syncPendingData = async () => {
    const db = await initDB()
    const stores = [
        'vistorias', 'interdicoes', 'shelters', 'occupants', 'donations', 
        'inventory', 'distributions', 'redap_records', 'emergency_contracts', 
        'despachos', 'ocorrencias_operacionais', 'agenda_vistorias', 'redap_eventos', 'redap_registros',
        'eventos_desastre', 'redap_secoes', 'redap_fluxo_aprovacao', 'redap_historico_acoes', 'redap_assinaturas'
    ];
    let syncedCount = 0

    for (const storeName of stores) {
        try {
            const allItems = await db.getAll(storeName)
            const pendingItems = allItems.filter(v => v.synced === false || v.synced === undefined || v.synced === 0)

            for (const item of pendingItems) {
                const success = await syncSingleItem(storeName, item, db)
                if (success) syncedCount++
            }
        } catch (e) {
            console.error(`Sync loop failed for ${storeName}:`, e);
        }
    }

    return { success: true, count: syncedCount }
}

export const syncSingleItem = async (storeName, item, db) => {
    try {
        const uploadSignature = async (base64, folder, fileName) => {
            if (base64 && base64.startsWith('data:image')) {
                const blob = base64ToBlob(base64);
                if (blob) {
                    const { error: uploadError } = await supabase.storage
                        .from(folder)
                        .upload(fileName, blob, { upsert: true });
                    if (!uploadError) {
                        const { data: urlData } = supabase.storage
                            .from(folder)
                            .getPublicUrl(fileName);
                        return urlData.publicUrl;
                    } else {
                        console.error(`[Sync] Signature upload error for ${fileName}:`, uploadError);
                    }
                }
            }
            return base64;
        };

        let processedPhotos = []
        let processedDocuments = []
        // Upload Photos
        const hasSecaoFotos = storeName === 'redap_secoes' && Array.isArray(item.dados_json?.fotos);
        const fotosToUpload = hasSecaoFotos ? item.dados_json.fotos : (item.fotos || (item.data && item.data.evidencias) || []);
        if (fotosToUpload.length > 0) {
            console.log(`[Sync] Processing ${fotosToUpload.length} photos for ${storeName}/${item.id}...`);
            
            // [FIX] Sequential upload instead of Promise.all to avoid memory overhead
            const processed = [];
            for (const foto of fotosToUpload) {
                const imageData = foto.data || foto.url;
                if (imageData && imageData.startsWith('data:image')) {
                    const blob = base64ToBlob(imageData);
                    if (blob) {
                        const folderMap = {
                            'vistorias': 'vistorias_fotos', // [UPDATED] Use specific bucket
                            'interdicoes': 'interdicoes_fotos',
                            'desinterdicoes': 'interdicoes_fotos',
                            'shelters': 'shelters',
                            'occupants': 'occupants',
                            'donations': 'donations',
                            'redap_records': 'redap',
                            'redap_registros': 'redap_fotos',
                            'redap_secoes': 'redap_fotos',
                            'ocorrencias_operacionais': 'ocorrencias_fotos'
                        };
                        const folder = folderMap[storeName] || 'general';

                        const entityId = (item.vistoria_id || item.vistoriaId || item.interdicao_id || item.redap_id || item.ocorrencia_id || item.id);
                        const fileName = `${entityId}/foto_${foto.id || crypto.randomUUID().substring(0, 8)}.jpg`;
                        
                        const { error: uploadError } = await supabase.storage
                            .from(folder)
                            .upload(fileName, blob, { upsert: true });

                        if (!uploadError) {
                            const { data: urlData } = supabase.storage
                                .from(folder)
                                .getPublicUrl(fileName);
                            processed.push({ ...foto, data: urlData.publicUrl, url: urlData.publicUrl });
                        } else {
                            throw new Error(`Upload failed for ${fileName}: ${uploadError.message}`);
                        }
                    } else {
                        processed.push(foto);
                    }
                } else {
                    processed.push(foto);
                }
            }

            if (hasSecaoFotos) {
                item.dados_json.fotos = processed;
            } else {
                if (item.fotos) processedPhotos = processed;
                if (item.data && item.data.evidencias) item.data.evidencias = processed;
            }
        }

        // Upload Documents
        const docsToUpload = item.documentos || [];
        if (docsToUpload.length > 0) {
            console.log(`[Sync] Uploading ${docsToUpload.length} documents for ${storeName}/${item.id}...`);
            processedDocuments = await Promise.all(docsToUpload.map(async (doc) => {
                if (doc.data && doc.data.startsWith('data:')) {
                    const blob = base64ToBlob(doc.data)
                    if (blob) {
                        const folder = (storeName === 'desinterdicoes' || storeName === 'interdicoes') ? 'interdicoes_fotos' : (storeName || 'general')
                        const entityId = (item.interdicao_id || item.interdicaoId || item.id)
                        const fileName = `${entityId}/docs/${doc.id || crypto.randomUUID()}_${doc.name}`
                        const { error: uploadError } = await supabase.storage
                            .from(folder)
                            .upload(fileName, blob, { upsert: true })

                        if (!uploadError) {
                            const { data: urlData } = supabase.storage
                                .from(folder)
                                .getPublicUrl(fileName)
                            return { ...doc, data: urlData.publicUrl, url: urlData.publicUrl }
                        }
                    }
                }
                return doc
            }))
        }

        const tableMap = {
            'shelters': 'shelters',
            'occupants': 'shelter_occupants',
            'donations': 'shelter_donations',
            'inventory': 'shelter_inventory',
            'distributions': 'shelter_distributions',
            'redap_records': 'redap_records'
        };

        const table = tableMap[storeName] || storeName
        let payload = {}

        if (storeName === 'vistorias') {
            let officialId = item.vistoriaId || item.vistoria_id
            const targetYear = getRecordExercicio(item, 'vistorias') || getDefaultExercicio();

            // [NEW] Upload Signatures to Storage
            let signatureAgenteUrl = item.assinaturaAgente || item.assinatura_agente || null;
            let signatureApoioUrl = item.apoioTecnico?.assinatura || item.apoio_tecnico?.assinatura || null;

            const folder = 'vistorias_fotos'; // [UPDATED] Unified bucket
            const vid = officialId || item.id;

            if (signatureAgenteUrl && signatureAgenteUrl.startsWith('data:image')) {
                console.log(`[Sync] Uploading Agent signature for ${vid}...`);
                signatureAgenteUrl = await uploadSignature(signatureAgenteUrl, folder, `${vid}/signature_agente.png`);
            }

            if (signatureApoioUrl && signatureApoioUrl.startsWith('data:image')) {
                console.log(`[Sync] Uploading Tech Support signature for ${vid}...`);
                signatureApoioUrl = await uploadSignature(signatureApoioUrl, folder, `${vid}/signature_apoio.png`);
            }

            if (!officialId) {
                const activeTenantId = getActiveTenantSync()?.id || DEFAULT_TENANT_ID;
                let nextSeq = null;
                try {
                    const { data: rpcSeq, error: rpcErr } = await supabase.rpc('next_annual_sequence', {
                        p_tenant_id: activeTenantId,
                        p_modulo: 'vistorias',
                        p_ano: targetYear
                    });
                    if (!rpcErr && typeof rpcSeq === 'number' && rpcSeq > 0) {
                        nextSeq = rpcSeq;
                    }
                } catch {
                    // fallback to max scan below
                }

                if (!nextSeq) {
                    const { data: recentData } = await supabase
                        .from('vistorias')
                        .select('vistoria_id')
                        .eq('tenant_id', activeTenantId)
                        .filter('vistoria_id', 'like', `%/${targetYear}`)
                        .order('created_at', { ascending: false })
                        .limit(100);

                    let maxNum = 0;
                    if (recentData && recentData.length > 0) {
                        recentData.forEach(r => {
                            if (r.vistoria_id && r.vistoria_id.includes('/')) {
                                const num = parseInt(r.vistoria_id.split('/')[0]);
                                if (!isNaN(num)) maxNum = Math.max(maxNum, num);
                            }
                        });
                    }

                    const localItems = await db.getAll('vistorias');
                    localItems.forEach(vi => {
                        const vidLocal = vi.vistoriaId || vi.vistoria_id;
                        if (vidLocal && vidLocal.includes(`/${targetYear}`)) {
                            const n = parseInt(vidLocal.split('/')[0]);
                            if (!isNaN(n)) maxNum = Math.max(maxNum, n);
                        }
                    });
                    nextSeq = maxNum + 1;
                }

                officialId = `${nextSeq.toString().padStart(3, '0')}/${targetYear}`;
            }

            // Normalização e Higienização (Proteção Química)
            payload = {
                vistoria_id: officialId,
                ano_referencia: targetYear,
                processo: item.processo || '',
                agente: item.agente || '',
                matricula: item.matricula || '',
                cargo: item.cargo || '', // [ADDED]
                solicitante: item.solicitante || '',
                cpf: item.cpf || '',
                telefone: item.telefone || '',
                endereco: item.endereco || '',
                bairro: item.bairro || '',
                informacoes_complementares: item.informacoes_complementares || item.informacoesComplementares || '',
                latitude: (item.latitude === "" || item.latitude == null) ? null : Number(item.latitude),
                longitude: (item.longitude === "" || item.longitude == null) ? null : Number(item.longitude),
                coordenadas: item.coordenadas || (item.latitude && item.longitude ? `${item.latitude},${item.longitude}` : ''),
                polygon_coords: item.polygon_coords || item.polygonCoords || null,
                data_hora: item.dataHora || item.data_hora || new Date().toISOString(),
                tipo_info: item.tipo_info || item.tipoInfo || item.categoriaRisco || 'Vistoria Geral',

                categoria_risco: item.categoriaRisco || item.categoria_risco || 'Outros',
                subtipos_risco: Array.isArray(item.subtiposRisco) ? item.subtiposRisco : (Array.isArray(item.subtipos_risco) ? item.subtipos_risco : []),
                nivel_risco: item.nivelRisco || item.nivel_risco || 'Baixo',
                situacao_observada: item.situacaoObservada || item.situacao_observada || 'Estabilizado',

                populacao_estimada: item.populacaoEstimada || item.populacao_estimada || '',
                residencias_em_risco: (item.residenciasEmRisco === "" || item.residenciasEmRisco == null) ? null : Number(item.residenciasEmRisco),
                area_afetada: (item.areaAfetada === "" || item.areaAfetada == null) ? null : Number(item.areaAfetada),
                grupos_vulneraveis: Array.isArray(item.gruposVulneraveis) ? item.gruposVulneraveis : (Array.isArray(item.grupos_vulneraveis) ? item.grupos_vulneraveis : []),

                observacoes: item.observacoes || '',
                referencias_normativas: Array.isArray(item.referencias_normativas) ? item.referencias_normativas : (Array.isArray(item.referenciasNormativas) ? item.referenciasNormativas : []),
                medidas_tomadas: Array.isArray(item.medidasTomadas) ? item.medidasTomadas : (Array.isArray(item.medidas_tomadas) ? item.medidas_tomadas : []),
                encaminhamentos: Array.isArray(item.encaminhamentos) ? item.encaminhamentos : (Array.isArray(item.encaminhamentos) ? item.encaminhamentos : []),
                checklist_respostas: item.checklistRespostas || item.checklist_respostas || {},
                avaliacao_arborea: item.avaliacaoArborea || item.avaliacao_arborea || null,

                fotos: processedPhotos,
                documentos: Array.isArray(item.documentos) ? item.documentos : [],
                assinatura_agente: signatureAgenteUrl,
                apoio_tecnico: {
                    crea: item.apoio_tecnico?.crea || item.apoioTecnico?.crea || '',
                    nome: item.apoio_tecnico?.nome || item.apoioTecnico?.nome || '',
                    matricula: item.apoio_tecnico?.matricula || item.apoioTecnico?.matricula || '',
                    cargo: item.apoio_tecnico?.cargo || item.apoioTecnico?.cargo || '', // [ADDED]
                    assinatura: signatureApoioUrl
                },
                created_at: item.createdAt || item.created_at || new Date().toISOString()
            }
        } else if (storeName === 'interdicoes') {
            let officialId = item.interdicaoId || item.interdicao_id
            const targetYear = getRecordExercicio(item, 'interdicoes') || getDefaultExercicio();

            if (!officialId) {
                const activeTenantId = getActiveTenantSync()?.id || DEFAULT_TENANT_ID;
                let nextSeq = null;
                try {
                    const { data: rpcSeq, error: rpcErr } = await supabase.rpc('next_annual_sequence', {
                        p_tenant_id: activeTenantId,
                        p_modulo: 'interdicoes',
                        p_ano: targetYear
                    });
                    if (!rpcErr && typeof rpcSeq === 'number' && rpcSeq > 0) {
                        nextSeq = rpcSeq;
                    }
                } catch {
                    // fallback
                }

                if (!nextSeq) {
                    const { data: recentData, error: maxError } = await supabase
                        .from('interdicoes')
                        .select('interdicao_id')
                        .eq('tenant_id', activeTenantId)
                        .filter('interdicao_id', 'like', `%/${targetYear}`)
                        .order('created_at', { ascending: false })
                        .limit(100);

                    if (maxError) {
                        console.error(`[Sync] Error fetching max sequence for interdicoes:`, maxError);
                    }

                    let maxNum = 0;
                    if (recentData && recentData.length > 0) {
                        recentData.forEach(r => {
                            if (r.interdicao_id && r.interdicao_id.includes('/')) {
                                const num = parseInt(r.interdicao_id.split('/')[0]);
                                if (!isNaN(num)) maxNum = Math.max(maxNum, num);
                            }
                        });
                    }

                    const localItems = await db.getAll('interdicoes');
                    localItems.forEach(li => {
                        const lid = li.interdicaoId || li.interdicao_id;
                        if (lid && lid.includes(`/${targetYear}`)) {
                            const n = parseInt(lid.split('/')[0]);
                            if (!isNaN(n)) maxNum = Math.max(maxNum, n);
                        }
                    });
                    nextSeq = maxNum + 1;
                }

                officialId = `${nextSeq.toString().padStart(3, '0')}/${targetYear}`;
            }

            // [NEW] Upload Signatures to Storage for Interdicoes
            let signatureAgenteUrl = item.assinaturaAgente || item.assinatura_agente || null;
            let signatureApoioUrl = item.apoioTecnico?.assinatura || item.apoio_tecnico?.assinatura || null;

            const folder = 'interdicoes_fotos';
            const iid = officialId || item.id;

            if (signatureAgenteUrl && signatureAgenteUrl.startsWith('data:image')) {
                console.log(`[Sync] Uploading Agent signature for Interdicao ${iid}...`);
                signatureAgenteUrl = await uploadSignature(signatureAgenteUrl, folder, `${iid}/signature_agente.png`);
            }

            if (signatureApoioUrl && signatureApoioUrl.startsWith('data:image')) {
                console.log(`[Sync] Uploading Tech Support signature for Interdicao ${iid}...`);
                signatureApoioUrl = await uploadSignature(signatureApoioUrl, folder, `${iid}/signature_apoio.png`);
            }

            payload = {
                interdicao_id: officialId,
                ano_referencia: targetYear,
                data_hora: item.dataHora || item.data_hora || new Date().toISOString(),
                municipio: item.municipio || 'Santa Maria de Jetibá',
                bairro: item.bairro || '',
                endereco: item.endereco || '',
                informacoes_complementares: item.informacoes_complementares || item.informacoesComplementares || '',
                tipo_alvo: item.tipoAlvo || 'Imóvel',
                tipo_alvo_especificar: item.tipoAlvoEspecificar || '',
                latitude: item.latitude ? parseFloat(item.latitude) : null,
                longitude: item.longitude ? parseFloat(item.longitude) : null,
                coordenadas: item.coordenadas || (item.latitude && item.longitude ? `${item.latitude},${item.longitude}` : ''),
                responsavel_nome: item.responsavelNome || '',
                responsavel_cpf: item.responsavelCpf || '',
                responsavel_telefone: item.responsavelTelefone || '',
                responsavel_email: item.responsavelEmail || '',
                risco_tipo: Array.isArray(item.riscoTipo) ? item.riscoTipo : (Array.isArray(item.risco_tipo) ? item.risco_tipo : []),
                risco_grau: item.riscoGrau || item.risco_grau || 'Médio',
                situacao_observada: item.situacaoObservada || item.situacao_observada || '',
                medida_tipo: item.medidaTipo || item.medida_tipo || 'Total',
                medida_prazo: item.medidaPrazo || item.medida_prazo || 'Indeterminado',
                medida_prazo_data: item.medidaPrazoData || item.medida_prazo_data || null,
                evacuacao_necessaria: item.evacuacaoNecessaria ?? item.evacuacao_necessaria ?? false,
                fotos: processedPhotos,
                relatorio_tecnico: item.relatorioTecnico || item.relatorio_tecnico || '',
                recomendacoes: item.recomendacoes || '',
                orgaos_acionados: item.orgaosAcionados || item.orgaos_acionados || '',
                agente: item.agente || '',
                matricula: item.matricula || '',
                cargo: item.cargo || '', // [ADDED]
                assinatura_agente: signatureAgenteUrl,
                apoio_tecnico: {
                    nome: item.apoioTecnico?.nome || item.apoio_tecnico?.nome || '',
                    crea: item.apoioTecnico?.crea || item.apoio_tecnico?.crea || '',
                    matricula: item.apoioTecnico?.matricula || item.apoio_tecnico?.matricula || '',
                    cargo: item.apoioTecnico?.cargo || item.apoio_tecnico?.cargo || '', // [ADDED]
                    assinatura: signatureApoioUrl
                },
                created_at: item.createdAt || item.created_at || new Date().toISOString(),
                status: item.status || 'Interditado'
            }
        } else if (storeName === 'desinterdicoes') {
            payload = {
                interdicao_id: item.interdicao_id || item.interdicaoId,
                data_nova_vistoria: item.data_nova_vistoria || item.dataNovaVistoria || new Date().toISOString().split('T')[0],
                agente: item.agente || '',
                matricula: item.matricula || '',
                responsavel_nome: item.responsavel_nome || item.responsavelNome || '',
                endereco: item.endereco || '',
                bairro: item.bairro || '',
                medidas_corretivas_executadas: item.medidas_corretivas_executadas || item.medidasCorretivas || '',
                situacao_verificada: item.situacao_verificada || item.situacaoVerificada || '',
                tipo_desinterdicao: item.tipo_desinterdicao || item.tipoDesinterdicao || 'Total',
                status_anterior: item.status_anterior || 'Interditado',
                fotos: processedPhotos,
                documentos: processedDocuments,
                observacoes_tecnicas: item.observacoes_tecnicas || item.observacoes || '',
                created_at: item.createdAt || item.created_at || new Date().toISOString()
            }
            // Só inclui 'id' se for uma atualização (tem supabase_id)
            if (item.supabase_id) {
                payload.id = item.supabase_id;
            }
            // TODO: reativar após executar o SQL do supabase_update_desinterdicao.sql:
            // assinatura_agente: item.assinaturaAgente || item.assinatura_agente || null
        } else if (storeName === 'redap_records') {
            // REDAP Signatures: Handle main signature and sector-specific signatures
            const redapId = item.redap_id || crypto.randomUUID();
            const folder = 'redap';

            // 1. Process Main Signature
            if (item.data?.assinatura?.data_url?.startsWith('data:image')) {
                console.log(`[Sync] Uploading Main REDAP signature for ${redapId}...`);
                const url = await uploadSignature(item.data.assinatura.data_url, folder, `${redapId}/signature_main.png`);
                if (url) item.data.assinatura.data_url = url;
            }

            // 2. Process Sectoral Signatures
            if (item.data?.submissoes_setoriais) {
                for (const sector in item.data.submissoes_setoriais) {
                    const sub = item.data.submissoes_setoriais[sector];
                    if (sub.assinatura_url?.startsWith('data:image')) {
                        console.log(`[Sync] Uploading Sectoral REDAP signature (${sector}) for ${redapId}...`);
                        const url = await uploadSignature(sub.assinatura_url, folder, `${redapId}/signature_${sector}.png`);
                        if (url) sub.assinatura_url = url;
                    }
                }
            }

            // Clean payload to avoid schema errors
            payload = {
                redap_id: redapId,
                id_local: item.id.toString(),
                status: item.status,
                data: item.data,
                created_at: item.created_at,
                updated_at: item.updated_at
            };
        } else if (storeName === 'agenda_vistorias') {
            payload = {
                numero_processo: item.numero_processo || '',
                data_abertura: item.data_abertura || new Date().toISOString(),
                data_limite: item.data_limite || null,
                categoria_risco: item.categoria_risco || '',
                solicitante: item.solicitante || '',
                endereco: item.endereco || '',
                bairro: item.bairro || '',
                informacoes_complementares: item.informacoes_complementares || '',
                status: item.status || 'Protocolada',
                vistoria_id: item.vistoria_id || null,
                concluido: item.concluido || false,
                data_conclusao: item.data_conclusao || null,
                observacao_outro: item.observacao_outro || '',
                data_prevista: item.data_prevista || null,
                created_by: item.created_by || null,
                created_at: item.created_at || new Date().toISOString(),
                updated_at: item.updated_at || new Date().toISOString()
            }
            if (item.supabase_id) {
                payload.id = item.supabase_id;
            }
        } else if (storeName === 'ocorrencias_operacionais') {
            const folder = 'ocorrencias';
            const targetYear = getRecordExercicio(item, 'ocorrencias') || getDefaultExercicio();
            let officialIdFormat = item.ocorrencia_id_format;

            if (!officialIdFormat) {
                const activeTenantId = getActiveTenantSync()?.id || DEFAULT_TENANT_ID;
                let nextSeq = null;
                try {
                    const { data: rpcSeq, error: rpcErr } = await supabase.rpc('next_annual_sequence', {
                        p_tenant_id: activeTenantId,
                        p_modulo: 'ocorrencias',
                        p_ano: targetYear
                    });
                    if (!rpcErr && typeof rpcSeq === 'number' && rpcSeq > 0) {
                        nextSeq = rpcSeq;
                    }
                } catch {
                    // fallback
                }

                if (!nextSeq) {
                    const { data: recentData } = await supabase
                        .from('ocorrencias_operacionais')
                        .select('ocorrencia_id_format')
                        .eq('tenant_id', activeTenantId)
                        .ilike('ocorrencia_id_format', `%/${targetYear}`)
                        .order('created_at', { ascending: false })
                        .limit(100);

                    let maxNum = 0;
                    if (recentData && recentData.length > 0) {
                        recentData.forEach(r => {
                            if (r.ocorrencia_id_format && r.ocorrencia_id_format.includes('/')) {
                                const num = parseInt(r.ocorrencia_id_format.split('/')[0]);
                                if (!isNaN(num)) maxNum = Math.max(maxNum, num);
                            }
                        });
                    }

                    const localRecords = await db.getAll('ocorrencias_operacionais');
                    localRecords.forEach(r => {
                        const oidLocal = r.ocorrencia_id_format;
                        if (oidLocal && oidLocal.includes(`/${targetYear}`)) {
                            const num = parseInt(oidLocal.split('/')[0]);
                            if (!isNaN(num)) maxNum = Math.max(maxNum, num);
                        }
                    });
                    nextSeq = maxNum + 1;
                }

                officialIdFormat = `${nextSeq.toString().padStart(3, '0')}/${targetYear}`;
            }

            const oid = item.ocorrencia_id || crypto.randomUUID();

            let signatureAgenteUrl = item.assinaturaAgente || item.assinatura_agente || null;
            let signatureAssistidoUrl = item.assinaturaAssistido || item.assinatura_assistido || null;
            let signatureApoioUrl = item.apoioTecnico?.assinatura || item.apoio_tecnico?.assinatura || null;

            const sigFolder = 'ocorrencias_fotos';

            if (signatureAgenteUrl && signatureAgenteUrl.startsWith('data:image')) {
                signatureAgenteUrl = await uploadSignature(signatureAgenteUrl, sigFolder, `${oid}/signature_agente.png`);
            }
            if (signatureAssistidoUrl && signatureAssistidoUrl.startsWith('data:image')) {
                signatureAssistidoUrl = await uploadSignature(signatureAssistidoUrl, sigFolder, `${oid}/signature_assistido.png`);
            }
            if (signatureApoioUrl && signatureApoioUrl.startsWith('data:image')) {
                signatureApoioUrl = await uploadSignature(signatureApoioUrl, sigFolder, `${oid}/signature_apoio.png`);
            }

            const finalType = (item.tipo_ocorrencia && item.tipo_ocorrencia !== 'Outros') ? item.tipo_ocorrencia :
                            (item.tipoOcorrencia && item.tipoOcorrencia !== 'Outros') ? item.tipoOcorrencia :
                            (item.cobrade_subtipo && item.cobrade_subtipo !== 'Outros') ? item.cobrade_subtipo :
                            (item.categoria_risco && item.categoria_risco !== 'Outros') ? item.categoria_risco :
                            (item.categoriaRisco && item.categoriaRisco !== 'Outros') ? item.categoriaRisco :
                            item.tipo_ocorrencia || item.tipoOcorrencia || item.categoria_risco || item.categoriaRisco || '';

            const finalGrav = item.nivel_gravidade || item.nivelGravidade || item.nivel_risco || item.nivelRisco || '';
            const finalDesc = item.descricao || item.observacoes || item.informacoes_complementares || item.descricao_danos || '';

            payload = {
                ocorrencia_id: oid,
                ocorrencia_id_format: officialIdFormat,
                ano_referencia: targetYear,
                agente: item.agente || '',
                matricula: item.matricula || '',
                cargo: item.cargo || '',
                solicitante: item.solicitante_nome || item.solicitante || '',
                cpf: item.cpf || '',
                telefone: item.solicitante_telefone || item.telefone || '',
                tem_solicitante_especifico: item.temSolicitanteEspecifico || item.tem_solicitante_especifico || false,
                endereco: item.endereco || '',
                bairro: item.bairro || '',
                data_ocorrencia: item.data_ocorrencia || '',
                horario_ocorrencia: item.horario_ocorrencia || '',
                orgao_solicitado: item.orgao_solicitado || 'Defesa Civil',
                orgao_atendeu: item.orgao_atendeu || 'Defesa Civil',
                lat: item.lat ?? item.latitude ?? null,
                lng: item.lng ?? item.longitude ?? null,
                accuracy: item.accuracy || null,
                gps_timestamp: item.gps_timestamp || null,
                mortos: !item.mortos || item.mortos === "" ? 0 : Number(item.mortos),
                feridos: !item.feridos || item.feridos === "" ? 0 : Number(item.feridos),
                enfermos: !item.enfermos || item.enfermos === "" ? 0 : Number(item.enfermos),
                desalojados: !item.desalojados || item.desalojados === "" ? 0 : Number(item.desalojados),
                desabrigados: !item.desabrigados || item.desabrigados === "" ? 0 : Number(item.desabrigados),
                desaparecidos: !item.desaparecidos || item.desaparecidos === "" ? 0 : Number(item.desaparecidos),
                outros_afetados: !item.outros_afetados || item.outros_afetados === "" ? 0 : Number(item.outros_afetados),
                tem_danos_humanos: item.tem_danos_humanos || false,
                tipo_ocorrencia: finalType,
                categoria_risco: finalType || 'Outros',
                nivel_gravidade: finalGrav,
                nivel_risco: finalGrav || 'Baixo',
                subtipos_risco: Array.isArray(item.subtiposRisco) ? item.subtiposRisco : (Array.isArray(item.subtipos_risco) ? item.subtipos_risco : []),
                checklist_respostas: item.checklistRespostas || item.checklist_respostas || {},
                descricao_danos: item.descricao_danos || '',
                observacoes: finalDesc,
                medidas_tomadas: Array.isArray(item.medidas_adotadas) ? item.medidas_adotadas : (Array.isArray(item.medidas_tomadas) ? item.medidas_tomadas : []),
                encaminhada: item.encaminhada || false,
                horario_encaminhamento: item.horario_encaminhamento || null,
                numero_ocorrencia_externa: item.numero_ocorrencia_externa || '',
                observacao_encaminhamento: item.observacao_encaminhamento || '',
                fotos: processedPhotos,
                assinatura_agente: signatureAgenteUrl,
                assinatura_assistido: signatureAssistidoUrl,
                tem_apoio_tecnico: item.temApoioTecnico || item.tem_apoio_tecnico || false,
                apoio_tecnico: {
                    ...(item.apoioTecnico || item.apoio_tecnico || {}),
                    assinatura: signatureApoioUrl
                },
                status: item.status || 'Pendente',
                id_local: item.id_local === "" || item.id_local === undefined ? null : Number(item.id_local),
                updated_at: new Date().toISOString()
            };

            if (item.supabase_id) {
                payload.id = item.supabase_id;
            }

            // Remove unused keys from sub-objects if necessary
            if (payload.apoio_tecnico) delete payload.apoio_tecnico.assinatura_pad;

        } else if (storeName === 'shelters') {
            payload = {
                shelter_id: item.shelter_id || generateId('ABR'),
                name: item.name || '',
                address: item.address || '',
                bairro: item.bairro || '',
                coordenadas: item.coordenadas || '',
                current_occupancy: parseInt(item.current_occupancy) || 0,
                capacity: parseInt(item.capacity) || 0,
                responsible_name: item.responsible_name || item.contact_name || '',
                responsible_phone: item.responsible_phone || item.contact_phone || '',
                status: item.status === 'deleted' ? 'inactive' : (item.status || 'active'),
                observations: item.observations || '',
                created_at: item.created_at || new Date().toISOString(),
                updated_at: new Date().toISOString()
            };
        } else {
            // Generic payload for other tables
            payload = { ...item };
            
            // For new REDAP architecture, the 'id' IS the UUID used in Supabase
            // We only delete it if it's a local auto-increment integer
            if (!['redap_eventos', 'redap_registros', 'eventos_desastre', 'redap_secoes', 'redap_fluxo_aprovacao', 'redap_historico_acoes', 'redap_assinaturas'].includes(storeName)) {
                delete payload.id; // Remove local IDBK key
            }
            
            delete payload.synced; // Remove sync flag
            delete payload.supabase_id; // Clean up mapping field if any

            // Clean extraneous fields and map columns for specific tables
            if (storeName === 'donations') {
                delete payload.destination_type;
                delete payload.updated_at;
                delete payload.operacao_id;
            } else if (storeName === 'inventory') {
                if (payload.item_id) {
                    payload.inventory_id = payload.item_id;
                    delete payload.item_id;
                }
                delete payload.min_quantity;
                delete payload.status;
                delete payload.operacao_id;
                delete payload.updated_at;
                delete payload.inventoryId;
            } else if (storeName === 'distributions') {
                delete payload.category;
                delete payload.updated_at;
                delete payload.operacao_id;
                delete payload.min_quantity;
                delete payload.distributionId;
                delete payload.document;
                delete payload.destination_shelter_id;
                delete payload.type;
            } else if (storeName === 'occupants') {
                delete payload.operacao_id;
            }

            // Properly nullify central or empty shelter_id 
            if (payload.shelter_id === 'CENTRAL' || payload.shelter_id === 'SOLIDARY' || payload.shelter_id === '' || payload.shelter_id === 'null') {
                const hubType = payload.shelter_id === 'SOLIDARY' ? 'SOLIDARY' : 'CENTRAL';
                if (['donations', 'inventory', 'distributions'].includes(storeName)) {
                    payload.observations = payload.observations 
                        ? `${payload.observations} [HUB:${hubType}]`
                        : `[HUB:${hubType}]`;
                }
                payload.shelter_id = null;
            }

            // ID MAPPING: Fix foreign keys for humanitarian module
            if (payload.shelter_id) {
                let shelterSupabaseId = null;
                if (!isNaN(parseInt(payload.shelter_id)) && String(payload.shelter_id).length < 8) {
                    const shelter = await db.get('shelters', parseInt(payload.shelter_id));
                    if (shelter && shelter.supabase_id) shelterSupabaseId = shelter.supabase_id;
                } else if (String(payload.shelter_id).startsWith('ABR-')) {
                    const shelter = await db.getFromIndex('shelters', 'shelter_id', payload.shelter_id);
                    if (shelter && shelter.supabase_id) shelterSupabaseId = shelter.supabase_id;
                }
                if (shelterSupabaseId) payload.shelter_id = shelterSupabaseId;
            }
            if (payload.inventory_id && storeName !== 'inventory') {
                let invSupabaseId = null;
                const isNumericId = /^\d+$/.test(String(payload.inventory_id));
                
                if (isNumericId) {
                    const inv = await db.get('inventory', parseInt(payload.inventory_id));
                    if (inv && inv.supabase_id) invSupabaseId = inv.supabase_id;
                } else if (String(payload.inventory_id).startsWith('INV-')) {
                    const allInv = await db.getAll('inventory');
                    const inv = allInv.find(i => i.inventory_id === payload.inventory_id || i.item_id === payload.inventory_id);
                    if (inv && inv.supabase_id) invSupabaseId = inv.supabase_id;
                }
                
                if (invSupabaseId) {
                    payload.inventory_id = invSupabaseId;
                } else if (isNumericId) {
                    // console.log(`[Sync] Skipping ${storeName} because parent inventory item is not synced yet.`);
                    return false; // Return to avoid invalid UUID syntax error
                }
            }
        }
        if (storeName === 'donations') {
            delete payload.donation_subtype;
            delete payload.destination_type;
        }

        console.log(`[Sync] Upserting to Supabase table '${table}'...`, payload);

        const upsertOptions = {
            onConflict: storeName === 'vistorias' ? 'vistoria_id' :
                storeName === 'interdicoes' ? 'interdicao_id' :
                    storeName === 'shelters' ? 'shelter_id' :
                        storeName === 'occupants' ? 'occupant_id' :
                            storeName === 'donations' ? 'donation_id' :
                                storeName === 'inventory' ? 'inventory_id' :
                                    storeName === 'distributions' ? 'distribution_id' :
                                        storeName === 'redap_records' ? 'redap_id' :
                                            storeName === 'emergency_contracts' ? 'contract_id' :
                                                storeName === 'despachos' ? 'despacho_id' :
                                                    storeName === 'ocorrencias_operacionais' ? 'ocorrencia_id' :
                                                        (storeName === 'agenda_vistorias' && payload.id) ? 'id' :
                                                            (storeName === 'desinterdicoes' && payload.id) ? 'id' :
                                                                ['redap_eventos', 'redap_registros', 'eventos_desastre', 'redap_secoes', 'redap_fluxo_aprovacao', 'redap_historico_acoes', 'redap_assinaturas'].includes(storeName) ? 'id' :
                                                                    undefined
        };

        let { data: syncedItems, error } = await supabase.from(table).upsert([payload], upsertOptions).select();

        // Fallback seguro caso a coluna ano_referencia ainda não tenha sido aplicada no banco
        if (error && (error.code === '42703' || error.code === 'PGRST204' || String(error.message || '').includes('ano_referencia')) && 'ano_referencia' in payload) {
            const { ano_referencia: _omit, ...fallbackPayload } = payload;
            const retryRes = await supabase.from(table).upsert([fallbackPayload], upsertOptions).select();
            syncedItems = retryRes.data;
            error = retryRes.error;
        }

        if (error) {
            console.error(`[Sync] Supabase Upsert Error (${table}):`, error);
            
            // Handle foreign key violation (parent deleted in cloud), invalid uuid, missing table (404/PGRST204), or despachos table
            const isIgnorableError = table !== 'ocorrencias_operacionais' && (
                error.code === '23503' || 
                error.code === '22P02' || 
                error.code === '42P01' || 
                error.code === 'PGRST204' || 
                error.status === 404 || 
                String(error.status) === '404' ||
                (error.message && (error.message.includes('404') || error.message.includes('Not Found')))
            );

            if (isIgnorableError) {
                console.warn(`[Sync] Schema/Table bypass (${error.code || error.status || 'silenced'}) for ${table}. Marking as synced locally to prevent error toast.`);
                // Fall through to mark as synced locally
            } else {
                toast.error(`Erro de Sincronização: ${table}\n${error.message || 'Falha ao sincronizar item.'}`);
                return false;
            }
        }

        const tx = db.transaction(storeName, 'readwrite');
        const store = tx.objectStore(storeName);
        const record = await store.get(item.id);
        if (record) {
            record.synced = true;
            if (syncedItems && syncedItems[0]) {
                record.supabase_id = syncedItems[0].id;
            }
            if (storeName === 'vistorias') {
                const officialId = syncedItems?.[0]?.vistoria_id || payload.vistoria_id;
                record.vistoriaId = officialId;
                record.vistoria_id = officialId;
                if (payload.checklist_respostas) {
                    record.checklist_respostas = payload.checklist_respostas;
                    record.checklistRespostas = payload.checklist_respostas;
                }
            } else if (storeName === 'interdicoes') {
                const officialId = syncedItems?.[0]?.interdicao_id || payload.interdicao_id;
                record.interdicaoId = officialId;
                record.interdicao_id = officialId;
            } else if (storeName === 'redap_records') {
                record.redap_id = payload.redap_id;
            } else if (storeName === 'ocorrencias_operacionais') {
                record.ocorrencia_id_format = payload.ocorrencia_id_format;
                record.ocorrencia_id = payload.ocorrencia_id;
            }

            const updateTx = db.transaction(storeName, 'readwrite');
            await updateTx.objectStore(storeName).put(record);
            await updateTx.done;
        }
        console.log(`[Sync] Successfully synced ${storeName} item: ${item.id}`);
        return true;
    } catch (e) {
        console.error(`[Sync] Critical failure for ${storeName}:`, e);
        return false;
    }
}

// Pull all data from Supabase to local IndexedDB (for multi-device sync)
// Uses parallel fetches and a lock to prevent duplicate calls
let _pullLock = false;
let _lastPullTime = 0;
const PULL_COOLDOWN = 5 * 1000; // 5 seconds cooldown (Faster sync)

export const pullAllData = async (force = false) => {
    if (!navigator.onLine) return { success: false, reason: 'offline' };

    const now = Date.now();
    if (!force && (now - _lastPullTime < PULL_COOLDOWN)) {
        console.log(`[Pull] Cooldown active (${Math.round((PULL_COOLDOWN - (now - _lastPullTime)) / 1000)}s left). Skipping full pull.`);
        return { success: true, count: 0, skipped: true };
    }

    if (_pullLock) {
        console.log('[Pull] Already in progress, skipping.');
        return { success: true, count: 0, skipped: true };
    }
    _pullLock = true;

    try {
        const activeTenantId = getActiveTenantIdFromSession();
        const lastTenantId = localStorage.getItem('sigerd_last_tenant_id');
        if (lastTenantId && lastTenantId !== activeTenantId) {
            console.log(`[Pull] Troca de cliente detectada (${lastTenantId} -> ${activeTenantId}). Limpando cache local...`);
            await clearAllTenantLocalData();
        }
        localStorage.setItem('sigerd_last_tenant_id', activeTenantId);

        const db = await initDB();
        const modules = [
            { table: 'vistorias', store: 'vistorias', key: 'vistoria_id' },
            { table: 'interdicoes', store: 'interdicoes', key: 'interdicao_id' },
            { table: 'redap_records', store: 'redap_records', key: 'redap_id' },
            { table: 'shelters', store: 'shelters', key: 'shelter_id' },
            { table: 'shelter_occupants', store: 'occupants', key: 'occupant_id' },
            { table: 'shelter_donations', store: 'donations', key: 'donation_id' },
            { table: 'shelter_inventory', store: 'inventory', key: 'inventory_id' },
            { table: 'shelter_distributions', store: 'distributions', key: 'distribution_id' },
            { table: 'emergency_contracts', store: 'emergency_contracts', key: 'contract_id' },
            { table: 'despachos', store: 'despachos', key: 'despacho_id' },
            { table: 'ocorrencias_operacionais', store: 'ocorrencias_operacionais', key: 'ocorrencia_id' },
            { table: 'agenda_vistorias', store: 'agenda_vistorias', key: null },
            { table: 'desinterdicoes', store: 'desinterdicoes', key: null },
            { table: 'eventos_desastre', store: 'eventos_desastre', key: null },
            { table: 'redap_secoes', store: 'redap_secoes', key: null },
            { table: 'redap_fluxo_aprovacao', store: 'redap_fluxo_aprovacao', key: null },
            { table: 'redap_historico_acoes', store: 'redap_historico_acoes', key: null },
            { table: 'redap_assinaturas', store: 'redap_assinaturas', key: null }
        ];

        // Fetch tables sequentially to avoid overloading the DB pool and accurately identify bottlenecks
        let totalPulled = 0;
        const results = [];

        for (const mod of modules) {
            // console.log(`[Pull] Fetching ${mod.table}...`);
            const tableStartTime = Date.now();

            try {
                const selectFields = mod.table === 'ocorrencias_operacionais'
                    ? 'id, ocorrencia_id, ocorrencia_id_format, created_at, updated_at, data_ocorrencia, horario_ocorrencia, solicitante, cpf, telefone, tem_solicitante_especifico, endereco, bairro, lat, lng, mortos, feridos, enfermos, desalojados, desabrigados, desaparecidos, outros_afetados, tem_danos_humanos, tipo_ocorrencia, nivel_gravidade, categoria_risco, nivel_risco, subtipos_risco, descricao_danos, observacoes, encaminhada, status, orgao_solicitado, orgao_atendeu, risco_pessoas_estruturas, horario_encaminhamento, numero_ocorrencia_externa, observacao_encaminhamento, historico_status, accuracy, gps_timestamp'
                    : '*';
                let query = supabase.from(mod.table).select(selectFields).eq('tenant_id', activeTenantId);
                if (['vistorias', 'ocorrencias_operacionais', 'interdicoes', 'agenda_vistorias', 'redap_records', 'emergency_contracts', 'despachos', 'shelters', 'eventos_desastre', 'redap_secoes', 'redap_fluxo_aprovacao', 'redap_historico_acoes', 'redap_assinaturas'].includes(mod.table)) {
                    const limitVal = mod.table === 'vistorias' ? 25 : (mod.table === 'ocorrencias_operacionais' ? 60 : 200);
                    query = query.order('created_at', { ascending: false }).limit(limitVal);
                }

                // Individual timeout per table (30s each)
                const tablePromise = query;
                const tableTimeout = new Promise((_, reject) =>
                    setTimeout(() => reject(new Error(`Timeout fetching ${mod.table}`)), 30000)
                );

                let { data, error, status } = await Promise.race([tablePromise, tableTimeout]);

                // Fallback caso alguma tabela específica ainda não tenha a coluna tenant_id
                if (error && (error.code === '42703' || String(error.message || '').includes('tenant_id'))) {
                    let fallbackQuery = supabase.from(mod.table).select(selectFields);
                    if (['vistorias', 'ocorrencias_operacionais', 'interdicoes', 'agenda_vistorias', 'redap_records', 'emergency_contracts', 'despachos', 'shelters', 'eventos_desastre', 'redap_secoes', 'redap_fluxo_aprovacao', 'redap_historico_acoes', 'redap_assinaturas'].includes(mod.table)) {
                        const limitVal = mod.table === 'vistorias' ? 25 : (mod.table === 'ocorrencias_operacionais' ? 60 : 200);
                        fallbackQuery = fallbackQuery.order('created_at', { ascending: false }).limit(limitVal);
                    }
                    const retryRes = await fallbackQuery;
                    data = retryRes.data;
                    error = retryRes.error;
                    status = retryRes.status;
                }

                // Fallback para timeout de banco (statement timeout): tenta com limite reduzido para não travar o pull
                if (error && (String(error.message || '').includes('timeout') || String(error.message || '').includes('canceling statement'))) {
                    console.warn(`[Pull] Timeout em ${mod.table}, tentando fallback com limite reduzido...`);
                    try {
                        const fallbackRes = await supabase.from(mod.table).select(selectFields).eq('tenant_id', activeTenantId).limit(30);
                        if (!fallbackRes.error && fallbackRes.data) {
                            data = fallbackRes.data;
                            error = null;
                            status = 200;
                        }
                    } catch (fbErr) {
                        console.warn(`[Pull] Fallback para ${mod.table} falhou:`, fbErr);
                    }
                }

                if (status === 404) {
                    console.warn(`[Pull] Table ${mod.table} not found (404). Skipping.`);
                    continue;
                }

                if (error) {
                    console.warn(`[Pull] Table ${mod.table} not available or fetch skipped:`, error.message || error);
                    continue;
                }

                if (!data || data.length === 0) {
                    // Limpa registros sincronizados antigos desta store caso o cliente atual não possua registros
                    try {
                        if (db.objectStoreNames.contains(mod.store)) {
                            const txClean = db.transaction(mod.store, 'readwrite');
                            const cleanStore = txClean.objectStore(mod.store);
                            const existingLocal = await cleanStore.getAll();
                            for (const item of existingLocal) {
                                if (item.synced !== false) {
                                    const keyToDel = item.id ?? item.local_id ?? (mod.key ? item[mod.key] : null);
                                    if (keyToDel !== null && keyToDel !== undefined) {
                                        await cleanStore.delete(keyToDel);
                                    }
                                }
                            }
                            await txClean.done;
                        }
                    } catch {
                        // ignore
                    }
                    continue;
                }

                // console.log(`[Pull] ${mod.table}: Fetched ${data.length} records in ${Date.now() - tableStartTime}ms`);

                try {
                    const tx = db.transaction(mod.store, 'readwrite');
                    const store = tx.objectStore(mod.store);
                    const allLocal = await store.getAll();

                    const getKeyValue = (obj, key) => {
                        if (!key) return undefined;
                        if (obj[key] !== undefined) return obj[key];
                        const camelKey = key.replace(/_([a-z])/g, (g) => g[1].toUpperCase());
                        if (obj[camelKey] !== undefined) return obj[camelKey];
                        return undefined;
                    };

                    // Clean pre-existing local duplicates (by supabase_id or by business key)
                    const seenSupabaseIds = new Set();
                    const seenBusinessKeys = new Set();
                    const duplicateLocalIds = [];

                    for (const l of allLocal) {
                        let isDuplicate = false;
                        if (l.supabase_id) {
                            if (seenSupabaseIds.has(l.supabase_id)) {
                                isDuplicate = true;
                            } else {
                                seenSupabaseIds.add(l.supabase_id);
                            }
                        }
                        if (mod.key) {
                            const bKeyVal = getKeyValue(l, mod.key);
                            if (bKeyVal) {
                                if (seenBusinessKeys.has(bKeyVal)) {
                                    isDuplicate = true;
                                } else {
                                    seenBusinessKeys.add(bKeyVal);
                                }
                            }
                        }
                        if (isDuplicate && l.id) {
                            duplicateLocalIds.push(l.id);
                        }
                    }

                    if (duplicateLocalIds.length > 0) {
                        console.log(`[Pull] Cleaned ${duplicateLocalIds.length} pre-existing local duplicates from ${mod.store}.`);
                        for (const dupId of duplicateLocalIds) {
                            await store.delete(dupId);
                        }
                    }

                    // Reload clean list to build the maps
                    const cleanLocal = await store.getAll();
                    const localBySupId = new Map(cleanLocal.filter(l => l.supabase_id).map(l => [l.supabase_id, l]));
                    const localByKey = new Map(
                        mod.key 
                            ? cleanLocal.filter(l => getKeyValue(l, mod.key) !== undefined).map(l => [getKeyValue(l, mod.key), l]) 
                            : []
                    );

                    for (const item of data) {
                        const { id: supabaseId, ...rest } = item;
                        const itemKeyVal = getKeyValue(item, mod.key);
                        const localMatch = localBySupId.get(supabaseId) || (mod.key && itemKeyVal ? localByKey.get(itemKeyVal) : null);

                        if (localMatch) {
                            const remoteDate = new Date(item.updated_at || item.created_at || 0).getTime();
                            const localDate = new Date(localMatch.updated_at || localMatch.created_at || 0).getTime();

                            if (localMatch.synced === false) continue;
                            if (!force && remoteDate <= localDate) continue;
                        }

                        const toStore = {
                            ...localMatch,
                            ...rest,
                            id: localMatch ? localMatch.id : undefined,
                            supabase_id: supabaseId,
                            synced: true,
                            checklistRespostas: item.checklist_respostas || localMatch?.checklistRespostas || {},
                            checklist_respostas: item.checklist_respostas || localMatch?.checklist_respostas || {}
                        };

                        // Restore pseudo shelter_id from observations for humanitarian hubs
                        if (['donations', 'inventory', 'distributions'].includes(mod.store) && toStore.observations) {
                            if (toStore.observations.includes('[HUB:SOLIDARY]')) {
                                toStore.shelter_id = 'SOLIDARY';
                                toStore.observations = toStore.observations.replace('[HUB:SOLIDARY]', '').trim();
                            } else if (toStore.observations.includes('[HUB:CENTRAL]')) {
                                toStore.shelter_id = 'CENTRAL';
                                toStore.observations = toStore.observations.replace('[HUB:CENTRAL]', '').trim();
                            }
                        }

                        // Ensure we always save BOTH snake_case and camelCase for key identifiers
                        if (mod.key) {
                            const val = getKeyValue(item, mod.key);
                            toStore[mod.key] = val;
                            const camelKey = mod.key.replace(/_([a-z])/g, (g) => g[1].toUpperCase());
                            toStore[camelKey] = val;
                        }

                        if (!localMatch) {
                            if (['redap_eventos', 'redap_registros', 'eventos_desastre', 'redap_secoes', 'redap_fluxo_aprovacao', 'redap_historico_acoes', 'redap_assinaturas'].includes(mod.store)) {
                                toStore.id = supabaseId;
                            } else {
                                delete toStore.id;
                            }
                        }

                        store.put(toStore);
                        totalPulled++;
                    }

                    // Remove local items that were deleted on the server
                    // Only apply to tables where we fetched everything (no limit applied)
                    if (!['vistorias', 'ocorrencias_operacionais', 'interdicoes', 'agenda_vistorias', 'redap_records', 'emergency_contracts', 'shelters', 'eventos_desastre', 'redap_secoes', 'redap_fluxo_aprovacao', 'redap_historico_acoes', 'redap_assinaturas'].includes(mod.table)) {
                        const serverIds = new Set(data.map(d => d.id));
                        for (const l of cleanLocal) {
                            if (l.synced === true && l.supabase_id && !serverIds.has(l.supabase_id)) {
                                console.log(`[Pull] Deleting local record ${l.id} from ${mod.store} because it was deleted on the server.`);
                                store.delete(l.id);
                            }
                        }
                    }

                    await tx.done;
                } catch (e) {
                    console.warn(`[Pull] Write failed for ${mod.table}:`, e);
                }
            } catch (err) {
                console.error(`[Pull] Critical error processing ${mod.table}:`, err);
            }
        }

        console.log(`[Pull] Complete: ${totalPulled} records from ${modules.length} tables.`);
        _lastPullTime = Date.now();
        return { success: true, count: totalPulled };
    } finally {
        _pullLock = false;
    }
};


// Global sync trigger for immediate use (with Debounce to prevent overload)
let syncTimeout = null;
export const triggerSync = async () => {
    if (syncTimeout) clearTimeout(syncTimeout);

    return new Promise((resolve) => {
        syncTimeout = setTimeout(async () => {
            if (navigator.onLine) {
                const result = await syncPendingData();
                resolve(result);
            } else {
                resolve({ success: false, reason: 'offline' });
            }
        }, 2000); // 2 second debounce
    });
}

export const getPendingVistorias = async () => {
    const db = await initDB()
    return db.getAllFromIndex('vistorias', 'synced', false)
}

export const deleteVistoriaLocal = async (id) => {
    const db = await initDB()
    // Find internal id if external id is provided
    let localId = id
    let vistoriaId = null

    // Get all records to find the specific one to delete from cache too
    const all = await db.getAll('vistorias')
    const found = all.find(v => v.id === id || v.vistoria_id === id || v.supabase_id === id)

    if (found) {
        localId = found.id
        vistoriaId = found.vistoria_id || found.vistoriaId
    }

    // 1. Delete from primary store
    await db.delete('vistorias', localId)

    // 2. [FIX] Also delete from Remote Cache to prevent ID sequence "jumping"
    if (vistoriaId) {
        const cacheTx = db.transaction('remote_vistorias_cache', 'readwrite')
        const cacheStore = cacheTx.objectStore('remote_vistorias_cache')
        const cacheItems = await cacheStore.getAll()

        // Match by any possible ID field (robust matching)
        const cacheTarget = cacheItems.find(v =>
            (v.vistoria_id || v.vistoriaId) === vistoriaId ||
            v.id === localId ||
            v.id === id ||
            v.supabase_id === id
        )

        if (cacheTarget) {
            await cacheStore.delete(cacheTarget.id)
        }
        await cacheTx.done
    }
}

export const deleteInterdicaoLocal = async (id) => {
    const db = await initDB()
    let localId = id
    if (typeof id === 'string') {
        const all = await db.getAll('interdicoes')
        const found = all.find(i => i.id === id || i.interdicao_id === id || i.supabase_id === id)
        if (found) localId = found.id
    }
    if (navigator.onLine) {
        try {
            const all = await db.getAll('interdicoes')
            const item = all.find(i => i.id === id || i.interdicao_id === id || i.supabase_id === id)
            const uuid = item?.interdicao_id || item?.supabase_id || (typeof id === 'string' && id.includes('-') ? id : null)
            
            if (uuid) {
                const { data: listData } = await supabase.storage.from('interdicoes_fotos').list(uuid)
                if (listData && listData.length > 0) {
                    const filesToRemove = listData.map(f => `${uuid}/${f.name}`)
                    await supabase.storage.from('interdicoes_fotos').remove(filesToRemove)
                }
            }
        } catch (sE) { console.warn("Interdicao storage cleanup failed", sE) }
    }
    await db.delete('interdicoes', localId)
}

export const getAllVistoriasLocal = async () => {
    const db = await initDB()
    const all = await db.getAll('vistorias')
    // Ensure normalization for display mapping
    return all.map(v => ({
        ...v,
        tipo_info: v.tipo_info || v.tipoInfo || v.categoriaRisco || 'Vistoria Geral'
    }))
}

export const getLightweightVistoriasLocal = async () => {
    const db = await initDB()
    const tx = db.transaction('vistorias', 'readonly')
    const store = tx.objectStore('vistorias')
    let cursor = await store.openCursor()
    const items = []

    while (cursor) {
        const v = cursor.value
        // Only select lightweight fields needed for the list
        items.push({
            id: v.id,
            vistoria_id: v.vistoria_id || v.vistoriaId,
            supabase_id: v.supabase_id,
            created_at: v.created_at || v.createdAt,
            solicitante: v.solicitante,
            endereco: v.endereco,
            bairro: v.bairro,
            nivelRisco: v.nivelRisco || v.nivel_risco,
            categoriaRisco: v.categoriaRisco || v.categoria_risco,
            tipo_info: v.tipo_info || v.tipoInfo || v.categoriaRisco || 'Vistoria Geral',
            synced: v.synced,
            // Exclude heavy fields: fotos, documentos, etc.
        })
        cursor = await cursor.continue()
    }
    return items
}

export const getVistoriaFull = async (id) => {
    const db = await initDB()
    const tx = db.transaction(['vistorias', 'remote_vistorias_cache'], 'readonly')

    // 1. Try Local Store
    const vStore = tx.objectStore('vistorias')
    // Support finding by various ID types
    let item = await vStore.get(id)
    if (!item) {
        // Try scanning if ID is a string but key is auto-increment
        // Or if ID is the vistoria_id string
        const all = await vStore.getAll()
        item = all.find(v => v.id === id || v.vistoria_id === id || v.supabase_id === id)
    }

    // 2. Try Cache if not in local
    if (!item) {
        const cStore = tx.objectStore('remote_vistorias_cache')
        item = await cStore.get(id)
        if (!item) {
            const allCache = await cStore.getAll()
            item = allCache.find(v => v.id === id || v.vistoria_id === id || v.id === parseInt(id))
        }
    }

    await tx.done
    return item
}

export const getAllInterdicoesLocal = async () => {
    const db = await initDB()
    const all = await db.getAll('interdicoes')
    return all.map(i => ({
        ...i,
        tipo_info: i.tipo_info || i.tipoInfo || i.riscoTipo || 'Interdição'
    }))
}

export const getInterdicaoFull = async (id) => {
    const db = await initDB()
    const tx = db.transaction(['interdicoes'], 'readonly')
    const store = tx.objectStore('interdicoes')

    let item = await store.get(id)
    if (!item) {
        const all = await store.getAll()
        item = all.find(v => v.id === id || v.id === parseInt(id) || v.interdicao_id === id || v.supabase_id === id)
    }

    await tx.done
    return item
}

export const saveInterdicaoOffline = async (data) => {
    const db = await initDB()
    // Use .put instead of .add
    const localId = await db.put('interdicoes', {
        ...data,
        interdicao_id: data.interdicaoId || data.interdicao_id,
        interdicaoId: data.interdicaoId || data.interdicao_id,
        createdAt: data.createdAt || new Date().toISOString(),
        synced: false
    })

    if (navigator.onLine) {
        const item = await db.get('interdicoes', localId)
        await syncSingleItem('interdicoes', item, db)
    }

    return localId
}

export const getActiveTenantIdFromSession = () => {
    try {
        const raw = localStorage.getItem('userProfile');
        if (raw) {
            const parsed = JSON.parse(raw);
            if (parsed?.tenant_id) return parsed.tenant_id;
        }
    } catch {
        // ignore
    }
    return '00000000-0000-0000-0000-000000000000';
};

export const clearAllTenantLocalData = async () => {
    try {
        const db = await initDB();
        const allStores = Array.from(db.objectStoreNames);
        if (allStores.length > 0) {
            const tx = db.transaction(allStores, 'readwrite');
            for (const s of allStores) {
                await tx.objectStore(s).clear();
            }
            await tx.done;
        }
    } catch (err) {
        console.warn('[DB] Erro ao limpar IndexedDB na troca de cliente:', err);
    }

    try {
        localStorage.removeItem('sigerd_cache_bairros_v1');
        localStorage.removeItem('sigerd_cache_logradouros_v1');
        localStorage.removeItem('sigerd_active_tenant_v1');
    } catch {
        // ignore
    }
    _lastPullTime = 0;
};

export const clearLocalData = async () => {
    const db = await initDB()
    const targetStores = ['vistorias', 'interdicoes', 'remote_vistorias_cache', 'ocorrencias_operacionais', 'agenda_vistorias', 'desinterdicoes']
    const stores = targetStores.filter(s => db.objectStoreNames.contains(s))

    if (stores.length > 0) {
        const tx = db.transaction(stores, 'readwrite')
        for (const s of stores) {
            await tx.objectStore(s).clear()
        }
        await tx.done
    }
}

export const resetDatabase = async () => {
    const db = await initDB()
    db.close()

    return new Promise((resolve, reject) => {
        const req = indexedDB.deleteDatabase(DB_NAME)
        req.onsuccess = () => resolve()
        req.onerror = () => reject()
        req.onblocked = () => {
            console.warn('DB delete blocked, reloading page...')
            window.location.reload()
            resolve()
        }
    })
}

// GeoRescue Logic
let cachedInstallationsList = null

export const clearInstallationsCache = () => {
    cachedInstallationsList = null
}

export const getCachedInstallations = async () => {
    if (cachedInstallationsList && cachedInstallationsList.length > 0) {
        return cachedInstallationsList
    }
    const db = await initDB()
    const all = await db.getAll('installations')
    cachedInstallationsList = all
        .map(item => {
            const lat = parseFloat(item.lat || item.LATITUDE || item.Latitude || item.pee_lat || item.client_lat)
            const lng = parseFloat(item.lng || item.LONGITUDE || item.Longitude || item.pee_lng || item.client_lng)
            return {
                ...item,
                lat,
                lng,
                bairro: item.bairro || item.NOME_BAIRRO || '',
                status: item.status || item['Status da UC'] || ''
            }
        })
        .filter(item => !isNaN(item.lat) && !isNaN(item.lng) && item.lat !== 0 && item.lng !== 0)
    return cachedInstallationsList
}

export const getInstallationsInBounds = async (bounds, limit = 1500) => {
    if (!bounds) return []
    const list = await getCachedInstallations()
    const { south, north, west, east } = bounds

    const results = []
    for (let i = 0; i < list.length; i++) {
        const item = list[i]
        if (item.lat >= south && item.lat <= north && item.lng >= west && item.lng <= east) {
            results.push(item)
            if (results.length >= limit) break
        }
    }
    return results
}

export const importInstallations = async (data, onProgress) => {
    clearInstallationsCache()
    const db = await initDB()

    // 1. Clear existing store first (single transaction)
    {
        const tx = db.transaction('installations', 'readwrite')
        await tx.objectStore('installations').clear()
        await tx.done
    }

    // 2. Process in chunks to avoid blocking the main thread and crashing IDB
    const CHUNK_SIZE = 1000
    const total = data.length
    let processed = 0

    for (let i = 0; i < total; i += CHUNK_SIZE) {
        const chunk = data.slice(i, i + CHUNK_SIZE)
        const tx = db.transaction('installations', 'readwrite')
        const store = tx.objectStore('installations')

        for (const item of chunk) {
            // Fix: Case sensitivity for UC codes
            const fullUC = item["Código Unidade Consumidora"] || item["CODIGO UNIDADE CONSUMIDORA"] || ""
            let ucCore = ""

            if (fullUC) {
                const parts = fullUC.split('.')
                if (parts.length >= 4) {
                    ucCore = parts[2] + parts[3]
                }
            }

            // Fix: Clean number for searching
            // Remove . and - from full UC to allow searching "0002..."
            const cleanFullUC = fullUC.replace(/\D/g, '')

            const doc = {
                ...item,
                id: item.id || (item["Instalação"] || Math.random().toString(36).substr(2, 9)),
                installation_number: item["Instalação"] ? String(item["Instalação"]) : String(item.installation_number || ''),
                full_uc: fullUC,
                clean_full_uc: cleanFullUC, // New field for search
                uc_core: ucCore,
                name: item.name || item.NOME || item.NOME_BAIRRO || '',
                address: item.address || item.LOGRADOURO || item.NOME_LOGRADOURO || '',
                bairro: item.bairro || item.NOME_BAIRRO || '',
                status: item.status || item["Status da UC"] || '',
                // Fix: Flexible Latitude/Longitude keys
                lat: parseFloat(item.LATITUDE || item.Latitude || item.lat || item.pee_lat || item.client_lat || 0),
                lng: parseFloat(item.LONGITUDE || item.Longitude || item.lng || item.pee_lng || item.client_lng || 0)
            }
            store.put(doc)
        }
        await tx.done
        processed += chunk.length
        if (onProgress) onProgress(processed, total)

        // Small yield to UI
        await new Promise(r => setTimeout(r, 10))
    }
    clearInstallationsCache()
}

export const searchInstallations = async (query) => {
    const db = await initDB()
    if (!query) return []

    const cleanQuery = query.replace(/\D/g, '') // Remove dots, dashes, etc.

    // 1. If length is 6, search in uc_core index
    if (cleanQuery.length === 6) {
        const matches = await db.getAllFromIndex('installations', 'uc_core', cleanQuery)
        if (matches && matches.length > 0) return matches
    }

    // 2. If length is large, try to extract core and search
    if (cleanQuery.length >= 10) {
        // Pattern: 000221764205414 (extracted digits from 0.002.217.642.054-14)
        // Core digits: index 4 to 10 (217642)
        const core = cleanQuery.substring(4, 10)
        const matches = await db.getAllFromIndex('installations', 'uc_core', core)
        if (matches && matches.length > 0) return matches
    }

    // 3. Exact index match for old installation number
    const exactMatch = await db.getFromIndex('installations', 'installation_number', query)
    if (exactMatch) return [exactMatch]

    // 4. Exact index match for installation_number but as string if query is numeric
    if (/^\d+$/.test(query)) {
        const numMatch = await db.getFromIndex('installations', 'installation_number', query)
        if (numMatch) return [numMatch]
    }

    // 5. Fallback search (names, addresses, full UC)
    const all = await db.getAll('installations')
    const lowerQuery = query.toLowerCase()

    return all.filter(item => {
        return (
            (item.name && item.name.toLowerCase().includes(lowerQuery)) ||
            (item.address && item.address.toLowerCase().includes(lowerQuery)) ||
            (item.full_uc && item.full_uc.includes(query)) ||
            (item.clean_full_uc && item.clean_full_uc.includes(cleanQuery)) || // Search by raw numbers
            (item.installation_number && String(item.installation_number).includes(query)) ||
            (item.uc_core && item.uc_core === cleanQuery)
        )
    }).slice(0, 50)
}

export const getInstallationsCount = async () => {
    const db = await initDB()
    return db.count('installations')
}

// Remote Vistorias Cache Helpers

// --- Despacho Feature Functions ---

export const saveDespachoOffline = async (data) => {
    const db = await initDB()
    const record = {
        ...data,
        despacho_id: data.despachoId || data.despacho_id,
        vistoria_id: data.vistoriaRef || data.vistoria_id,
        createdAt: data.createdAt || new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        synced: false
    }
    const id = await db.put('despachos', record)
    return id
}

export const deleteDespachoLocal = async (idOrDespacho) => {
    const db = await initDB();
    const isObj = idOrDespacho && typeof idOrDespacho === 'object';
    const targetId = isObj ? idOrDespacho.id : idOrDespacho;
    const targetDespachoCode = isObj ? (idOrDespacho.despacho_id || idOrDespacho.despachoId) : null;

    const all = await db.getAll('despachos');
    for (const item of all) {
        const itemCode = item.despacho_id || item.despachoId;
        if (
            (targetId !== undefined && targetId !== null && item.id === targetId) ||
            (targetDespachoCode && itemCode === targetDespachoCode)
        ) {
            await db.delete('despachos', item.id);
        }
    }

    if (typeof navigator !== 'undefined' && navigator.onLine && targetDespachoCode) {
        try {
            const activeTenant = getActiveTenantSync();
            const tenantId = activeTenant?.id || DEFAULT_TENANT_ID;
            await supabase
                .from('despachos')
                .delete()
                .eq('tenant_id', tenantId)
                .eq('despacho_id', targetDespachoCode);
        } catch (err) {
            console.warn('[Despachos] Falha ao excluir despacho na nuvem:', err?.message);
        }
    }
}

export const getNextDespachoId = async () => {
    const db = await initDB()
    const currentYear = new Date().getFullYear()

    // 1. Get max from local
    const all = await db.getAll('despachos')
    let maxNum = 0

    all.forEach(d => {
        const idStr = d.despacho_id || d.despachoId;
        if (idStr && idStr.includes(`/${currentYear}`)) {
            const num = parseInt(idStr.split('/')[0])
            if (!isNaN(num) && num > maxNum) maxNum = num
        }
    })

    return `${(maxNum + 1).toString().padStart(3, '0')}/${currentYear}`
}

export const getDespachosByVistoriaId = async (vistoriaId, processo) => {
    const db = await initDB();
    let all = await db.getAll('despachos');

    if (typeof navigator !== 'undefined' && navigator.onLine) {
        try {
            const activeTenant = getActiveTenantSync();
            const tenantId = activeTenant?.id || DEFAULT_TENANT_ID;
            const { data: remoteDespachos, error } = await supabase
                .from('despachos')
                .select('*')
                .eq('tenant_id', tenantId)
                .order('created_at', { ascending: false })
                .limit(200);

            if (!error && Array.isArray(remoteDespachos) && remoteDespachos.length > 0) {
                const byCode = new Map();
                for (const localItem of all) {
                    const code = localItem.despacho_id || localItem.despachoId || String(localItem.id);
                    byCode.set(code, localItem);
                }
                for (const rem of remoteDespachos) {
                    const code = rem.despacho_id || rem.despachoId || String(rem.id);
                    if (!byCode.has(code)) {
                        byCode.set(code, { ...rem, synced: true });
                    }
                }
                all = Array.from(byCode.values());
            }
        } catch (err) {
            console.warn('[Despachos] Falha ao buscar despachos na nuvem:', err?.message);
        }
    }

    if (!vistoriaId && !processo) {
        return all.sort((a, b) => new Date(b.createdAt || b.created_at || 0) - new Date(a.createdAt || a.created_at || 0));
    }

    const clean = (val) => val ? String(val).replace(/[^\w]/g, '').toLowerCase() : '';
    const targetVistoria = clean(vistoriaId);
    const targetProcesso = clean(processo);

    return all.filter(d => {
        const dVistoria = clean(d.vistoriaRef || d.vistoria_id);
        const dProcesso = clean(d.processo);

        if (targetVistoria && dVistoria && (dVistoria === targetVistoria || dVistoria.includes(targetVistoria) || targetVistoria.includes(dVistoria))) return true;
        if (targetProcesso && dProcesso && (dProcesso === targetProcesso || dProcesso.includes(targetProcesso) || targetProcesso.includes(dProcesso))) return true;
        return false;
    }).sort((a, b) => new Date(b.createdAt || b.created_at || 0) - new Date(a.createdAt || a.created_at || 0));
}

export const getRemoteVistoriasCache = async () => {
    const db = await initDB()
    return db.getAll('remote_vistorias_cache')
}

export const saveRemoteVistoriasCache = async (data) => {
    const db = await initDB()
    const tx = db.transaction('remote_vistorias_cache', 'readwrite')
    const store = tx.objectStore('remote_vistorias_cache')

    // [DEFINITIVE FIX] Clear old cache completely to remove ghost records (deleted items)
    await store.clear()

    for (const item of data) {
        await store.put(item)
    }
    await tx.done
}
// --- EMERGENCY CONTRACTS ---

export const getContracts = async () => {
    const db = await initDB();
    const all = await db.getAll('emergency_contracts');
    const active = all.filter(c => c.status !== 'deleted');

    // Fallback: Smart Seed (Check and add missing seed items)
    const seedData = [
        { contract_id: 'CTR-SEED-001', contract_number: '2025-1V6400', object_description: 'Filtros', start_date: '2025-06-19', end_date: '2026-06-18', total_value: 18250.00, status: 'active', synced: true },
        { contract_id: 'CTR-SEED-002', contract_number: '2025-XVC15', object_description: 'Cestas Básicas', start_date: '2025-06-02', end_date: '2026-06-01', total_value: 210600.00, status: 'active', synced: true },
        { contract_id: 'CTR-SEED-003', contract_number: '2025-9J0PF', object_description: 'Cestas de Limpeza', start_date: '2025-06-02', end_date: '2026-06-01', total_value: 31122.00, status: 'active', synced: true },
        { contract_id: 'CTR-SEED-004', contract_number: '2025-VW0H6', object_description: 'Colchões', start_date: '2025-06-02', end_date: '2026-06-05', total_value: 41660.00, status: 'active', synced: true },
        { contract_id: 'CTR-SEED-005', contract_number: '2025-LXCTX', object_description: 'Mantas', start_date: '2025-06-10', end_date: '2026-06-09', total_value: 12975.00, status: 'active', synced: true },
        { contract_id: 'CTR-SEED-006', contract_number: '2025-LXSOQ', object_description: 'Higiene e Limpeza', start_date: '2025-08-15', end_date: '2026-08-15', total_value: 1138.00, status: 'active', synced: true },
        { contract_id: 'CTR-SEED-007', contract_number: '2025-L1F26', object_description: 'Marmitas', start_date: '2025-09-25', end_date: '2026-09-24', total_value: 2756.80, status: 'active', synced: true }
    ];

    const missingItems = seedData.filter(seed =>
        !active.some(existing => existing.contract_number === seed.contract_number)
    );

    // Data Fix: If Filtros (2025-1V6400) exists but has the wrong value (18.25), update it
    const filtros = active.find(c => c.contract_number === '2025-1V6400');
    if (filtros && (filtros.total_value === 18.25 || filtros.total_value < 100)) {
        const tx = db.transaction('emergency_contracts', 'readwrite');
        const updated = { ...filtros, total_value: 18250.00, synced: false };
        await tx.store.put(updated);
        await tx.done;
        // Update local list for immediate return
        const idx = active.findIndex(c => c.contract_number === '2025-1V6400');
        active[idx] = updated;
    }

    if (missingItems.length > 0) {
        const tx = db.transaction('emergency_contracts', 'readwrite');
        for (const item of missingItems) {
            await tx.store.put(item);
            active.push(item); // Update local list for immediate return
        }
        await tx.done;
    }

    return active;
}

export const addContract = async (contractData) => {
    const db = await initDB();
    const newContract = {
        ...contractData,
        contract_id: contractData.contract_id || `CTR-${Date.now()}`,
        status: 'active',
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        synced: false
    };
    const id = await db.add('emergency_contracts', newContract);
    triggerSync();
    return id;
}

export const getContract = async (id) => {
    const db = await initDB();
    // Support numeric ID (manual) or string ID (seeded/uuid)
    return db.getAll('emergency_contracts').then(all =>
        all.find(c => c.id == id || c.contract_id === id)
    );
}

export const updateContract = async (id, updates) => {
    const db = await initDB();
    const tx = db.transaction('emergency_contracts', 'readwrite');
    const store = tx.objectStore('emergency_contracts');

    // Find record by multiple possible IDs
    const all = await store.getAll();
    const record = all.find(c => c.id == id || c.contract_id === id);

    if (record) {
        const updatedRecord = { ...record, ...updates, synced: false, updated_at: new Date().toISOString() };
        await store.put(updatedRecord);
        await tx.done;
        triggerSync();
        return true;
    }
    return false;
}

export const deleteContract = async (id) => {
    const db = await initDB();
    // Support both ID types
    let contract = null;
    if (typeof id === 'number') {
        contract = await db.get('emergency_contracts', id);
    } else {
        const all = await db.getAll('emergency_contracts');
        contract = all.find(c => c.contract_id === id);
    }

    if (contract) {
        contract.status = 'deleted';
        contract.synced = false;
        await db.put('emergency_contracts', contract);
        triggerSync();
    }
}

// --- AGENDA VISTORIAS ---
export const getAllAgendaLocal = async () => {
    const db = await initDB();
    const all = await db.getAll('agenda_vistorias');
    return all.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
}

export const saveAgendaOffline = async (data) => {
    const db = await initDB();
    const isUpdate = !!data.id;
    const savePayload = {
        ...data,
        supabase_id: data.supabase_id || data.id_supabase || (typeof data.id === 'string' && data.id.includes('-') ? data.id : undefined) || crypto.randomUUID(),
        updated_at: new Date().toISOString(),
        synced: false
    };

    if (!isUpdate) {
        savePayload.created_at = new Date().toISOString();
        const localId = await db.add('agenda_vistorias', savePayload);
        triggerSync();
        return localId;
    } else {
        // Ensure we don't overwrite with a partial record if possible
        await db.put('agenda_vistorias', savePayload);
        triggerSync();
        return data.id;
    }
}

export const deleteAgendaLocal = async (id) => {
    const db = await initDB();
    const item = await db.get('agenda_vistorias', id);

    // Attempt remote delete if it has a supabase_id or if the id itself is a UUID (linked directly)
    const remoteId = item?.supabase_id || (typeof id === 'string' && id.includes('-') ? id : null);

    if (remoteId && navigator.onLine) {
        try {
            console.log(`[Sync] Deleting agenda item ${remoteId} from Supabase...`);
            await supabase.from('agenda_vistorias').delete().eq('id', remoteId);
        } catch (e) {
            console.error('[Sync] Error deleting agenda item from Supabase:', e);
        }
    }

    await db.delete('agenda_vistorias', id);
    triggerSync();
}

export const saveDesinterdicaoOffline = async (data) => {
    const db = await initDB();

    // Prepare a clean payload — strip UUID strings from 'id' for IndexedDB autoIncrement
    const { id: rawId, supabase_id: rawSupId, ...rest } = data;

    // Determine if this is an edit (has a local numeric id) or a new record
    const isEdit = rawId && typeof rawId === 'number';
    // If rawId is a UUID (string with length > 20), it's a supabase ID, not local
    const localNumericId = isEdit ? rawId : undefined;
    const supabaseId = rawSupId || (typeof rawId === 'string' && rawId.length > 20 ? rawId : undefined);

    const payload = {
        ...rest,
        ...(localNumericId ? { id: localNumericId } : {}), // Only set id for edits
        supabase_id: supabaseId || undefined,
        interdicao_id: data.interdicao_id || data.interdicaoId,
        createdAt: data.createdAt || new Date().toISOString(),
        synced: false
    };

    const savedId = await db.put('desinterdicoes', payload);

    if (navigator.onLine) {
        const item = await db.get('desinterdicoes', savedId);
        await syncSingleItem('desinterdicoes', item, db);
    }

    return savedId;
}

export const deleteDesinterdicaoLocal = async (id, supabase_id = null) => {
    const db = await initDB();

    // 1. Find the record reliably
    let desint = null;
    if (id) desint = await db.get('desinterdicoes', id);
    if (!desint && supabase_id) desint = await db.getFromIndex('desinterdicoes', 'supabase_id', supabase_id);
    if (!desint && id && typeof id === 'string') desint = await db.getFromIndex('desinterdicoes', 'supabase_id', id);

    const targetSupId = desint?.supabase_id || supabase_id || (typeof id === 'string' && id.length > 20 ? id : null);

    // 2. Delete from Supabase
    if (targetSupId && navigator.onLine) {
        try {
            console.log(`[Sync] Deleting desinterdicao ${targetSupId} from Supabase...`);
            await supabase.from('desinterdicoes').delete().eq('id', targetSupId);
        } catch (e) {
            console.error('[Sync] Error deleting from Supabase:', e);
        }
    }

    // 3. Delete from Local DB
    if (desint) {
        await db.delete('desinterdicoes', desint.id);
    } else if (id && typeof id === 'number') {
        await db.delete('desinterdicoes', id);
    }

    triggerSync();
    return true;
}

export const updateInterdicaoStatus = async (id, newStatus) => {
    const db = await initDB();
    const tx = db.transaction('interdicoes', 'readwrite');
    const store = tx.objectStore('interdicoes');
    const record = await store.get(id);

    if (record) {
        record.status = newStatus;
        record.synced = false;
        record.updated_at = new Date().toISOString();
        await store.put(record);
        await tx.done;
        triggerSync();
        return true;
    }
    return false;
}



