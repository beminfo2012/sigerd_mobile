import { openDB } from 'idb';
import { supabase } from '../supabase.js';
import {
    EVIDENCE_STATUS,
    LOCATION_SOURCE,
    TIME_SOURCE,
    CAPTION_SOURCE,
    CAPTION_STATUS,
    CAPTURE_CHANNEL,
    buildDisplayCode,
    isValidCoordinate,
    normalizeLegacyEvidence,
} from './evidenceTypes.js';
import { extractSafeExif, detectClockDivergence } from './exifExtractor.js';
import { capturePhotoGpsFix } from './gpsCapture.js';
import { computeSha256Hex, validateEvidenceFile, generateCleanDerivative } from './imageProcessor.js';

const IDB_NAME = 'sigerd_evidencias_v2';
const IDB_STORE = 'evidencias_queue';

async function getEvidenceDb() {
    if (typeof indexedDB === 'undefined') return null;
    return openDB(IDB_NAME, 1, {
        upgrade(db) {
            if (!db.objectStoreNames.contains(IDB_STORE)) {
                const store = db.createObjectStore(IDB_STORE, { keyPath: 'id' });
                store.createIndex('by_parent', ['module', 'parent_id']);
                store.createIndex('by_status', 'status');
            }
        },
    });
}

function generateUuid() {
    if (typeof crypto !== 'undefined' && crypto.randomUUID) {
        return crypto.randomUUID();
    }
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
        const r = (Math.random() * 16) | 0;
        const v = c === 'x' ? r : (r & 0x3) | 0x8;
        return v.toString(16);
    });
}

/**
 * Cria evidência local a partir de arquivo capturado na câmera ou importado da galeria (CA-02, CA-04, CA-05, CA-06, CA-08).
 * - Valida arquivo real (magic bytes + limite)
 * - Calcula SHA-256 dos bytes originais antes de qualquer otimização
 * - Gera derivada limpa (sem tarja preta!)
 * - Captura GPS individual por fotografia (câmera) ou extrai EXIF seguro (galeria)
 */
export async function createLocalEvidence(file, options = {}) {
    const {
        module = 'vistoria',
        parentId = '',
        parentCodigo = '',
        tenantId = null,
        sequence = 1,
        source = 'gallery', // 'camera' | 'gallery'
        capturedBy = null,
        capturedByName = null,
        maxBytes,
        geolocationProvider,
    } = options;

    // 1. Validação real do arquivo (CA-08)
    const validation = await validateEvidenceFile(file, { maxBytes });
    if (!validation.valid) {
        throw new Error(validation.error);
    }

    const arrayBuffer = await file.arrayBuffer();
    const originalSha256 = await computeSha256Hex(arrayBuffer);
    const idempotencyKey = `${module}_${parentId || 'draft'}_${originalSha256.slice(0, 16)}_${file.size}`;
    const isPdf = validation.detectedMime === 'application/pdf';

    // Lê DataURL do arquivo recebido
    const originalDataUrl = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = reject;
        reader.readAsDataURL(file);
    });

    const nowUtc = new Date();
    const tzOffsetMin = -nowUtc.getTimezoneOffset();
    const tzSign = tzOffsetMin >= 0 ? '+' : '-';
    const tzH = String(Math.floor(Math.abs(tzOffsetMin) / 60)).padStart(2, '0');
    const tzM = String(Math.abs(tzOffsetMin) % 60).padStart(2, '0');
    const localTz = `${tzSign}${tzH}:${tzM}`;

    let latitude = null;
    let longitude = null;
    let horizontalAccuracyM = null;
    let altitudeM = null;
    let gpsFixAt = null;
    let locationSource = LOCATION_SOURCE.UNKNOWN;
    let azimuthDeg = null;
    let azimuthRef = null;
    let capturedAtUtc = null;
    let capturedLocal = null;
    let captureTz = null;
    let timeSource = TIME_SOURCE.UNKNOWN;
    let gpsWarning = null;

    if (source === 'camera') {
        // Captura individual de GPS por foto (CA-02, CA-04)
        const gps = await capturePhotoGpsFix({ geolocationProvider });
        latitude = gps.latitude;
        longitude = gps.longitude;
        horizontalAccuracyM = gps.horizontal_accuracy_m;
        altitudeM = gps.altitude_m;
        gpsFixAt = gps.gps_fix_at;
        locationSource = gps.location_source;
        gpsWarning = gps.warning_message;

        capturedAtUtc = nowUtc.toISOString();
        const pad = (n) => String(n).padStart(2, '0');
        capturedLocal = `${nowUtc.getFullYear()}-${pad(nowUtc.getMonth() + 1)}-${pad(nowUtc.getDate())}T${pad(nowUtc.getHours())}:${pad(nowUtc.getMinutes())}:${pad(nowUtc.getSeconds())}`;
        captureTz = localTz;
        timeSource = TIME_SOURCE.DEVICE;
    } else if (!isPdf) {
        // Extração EXIF segura para arquivos importados (CA-05, CA-06)
        const exif = await extractSafeExif(arrayBuffer);
        latitude = exif.latitude;
        longitude = exif.longitude;
        altitudeM = exif.altitude_m;
        azimuthDeg = exif.azimuth_deg;
        azimuthRef = exif.azimuth_ref;
        locationSource = exif.location_source;
        capturedAtUtc = exif.captured_at_utc;
        capturedLocal = exif.captured_local;
        captureTz = exif.capture_tz;
        timeSource = exif.time_source;
    }

    const clockDivergent = detectClockDivergence(capturedAtUtc, nowUtc);

    // Gera derivada limpa (sem tarja preta!) quando imagem
    let deriv = {
        width: null,
        height: null,
        derivativeDataUrl: originalDataUrl,
        derivativeSha256: originalSha256,
        thumbDataUrl: originalDataUrl,
        transformVersion: isPdf ? 'pdf-passthrough-v1' : 'clean-derivative-v2.0',
    };

    if (!isPdf) {
        deriv = await generateCleanDerivative(originalDataUrl);
    }

    const evidenceId = generateUuid();
    const displayCode = buildDisplayCode(module, parentCodigo, sequence);

    const evidence = {
        id: evidenceId,
        tenant_id: tenantId,
        module,
        parent_id: String(parentId || ''),
        parent_codigo: parentCodigo || null,
        display_code: displayCode,
        sequence,
        is_featured: sequence === 1,
        included_in_report: true,
        created_by: capturedBy,
        created_by_name: capturedByName,
        captured_by: capturedBy,
        captured_by_name: capturedByName,
        capture_channel: source === 'camera' ? CAPTURE_CHANNEL.CAMERA_APP : CAPTURE_CHANNEL.IMPORTED_FILE,
        origin: source,
        captured_at_utc: capturedAtUtc,
        captured_local: capturedLocal,
        capture_tz: captureTz,
        time_source: timeSource,
        clock_divergent: clockDivergent,
        uploaded_at: null,
        ingested_at: null,
        created_at: nowUtc.toISOString(),
        updated_at: nowUtc.toISOString(),
        latitude,
        longitude,
        crs: 'EPSG:4326',
        location_source: locationSource,
        gps_fix_at: gpsFixAt,
        horizontal_accuracy_m: horizontalAccuracyM,
        altitude_m: altitudeM,
        azimuth_deg: azimuthDeg,
        azimuth_ref: azimuthRef,
        caption: '',
        caption_source: CAPTION_SOURCE.MANUAL,
        caption_status: CAPTION_STATUS.DRAFT,
        caption_reviewed_by: null,
        caption_reviewed_by_name: null,
        caption_reviewed_at: null,
        ai_model_version: null,
        original_sha256: originalSha256,
        original_data_url: originalDataUrl, // Mantido apenas em rascunho local antes do upload
        mime: validation.detectedMime,
        byte_size: validation.byteSize,
        width: deriv.width,
        height: deriv.height,
        derivative_sha256: deriv.derivativeSha256,
        transform_version: deriv.transformVersion,
        // Campos compatíveis com os formulários e Print atuais
        data: deriv.derivativeDataUrl,
        thumb: deriv.thumbDataUrl,
        name: file.name,
        legenda: '',
        isPdf,
        // Metadados de compatibilidade V1 para não quebrar componentes legados
        metadados_verificados: locationSource === LOCATION_SOURCE.DEVICE || locationSource === LOCATION_SOURCE.EXIF,
        fonte_metadados: locationSource === LOCATION_SOURCE.DEVICE
            ? 'gps_device'
            : (locationSource === LOCATION_SOURCE.EXIF ? 'exif_original' : 'ausente'),
        data_hora_captura: capturedAtUtc || capturedLocal || null,
        idempotency_key: idempotencyKey,
        revision: 1,
        status: EVIDENCE_STATUS.RASCUNHO,
        gps_warning: gpsWarning,
    };

    await saveLocalEvidence(evidence);
    return evidence;
}

export async function saveLocalEvidence(evidence) {
    try {
        const db = await getEvidenceDb();
        if (db) {
            await db.put(IDB_STORE, evidence);
        }
    } catch (err) {
        console.warn('[evidenceService] Erro ao salvar rascunho local:', err?.message);
    }
    return evidence;
}

export async function getPendingLocalEvidences() {
    try {
        const db = await getEvidenceDb();
        if (!db) return [];
        const all = await db.getAll(IDB_STORE);
        return all.filter((e) =>
            [EVIDENCE_STATUS.RASCUNHO, EVIDENCE_STATUS.AGUARDANDO_ENVIO, EVIDENCE_STATUS.FALHA_RECUPERAVEL].includes(e.status)
        );
    } catch {
        return [];
    }
}

/**
 * Reordena evidências preservando display_code permanente (Seção 5).
 */
export function reorderEvidences(evidences, fromIndex, toIndex) {
    if (!Array.isArray(evidences)) return [];
    if (fromIndex < 0 || toIndex < 0 || fromIndex >= evidences.length || toIndex >= evidences.length) {
        return evidences;
    }
    const copy = [...evidences];
    const [moved] = copy.splice(fromIndex, 1);
    copy.splice(toIndex, 0, moved);
    return copy.map((ev, idx) => ({
        ...ev,
        sequence: idx + 1,
        updated_at: new Date().toISOString(),
    }));
}

/**
 * Atualiza legenda com controle de concorrência otimista (revision) e auditoria.
 */
export function updateEvidenceCaption(evidences, evidenceId, {
    caption,
    captionSource = CAPTION_SOURCE.MANUAL,
    captionStatus = CAPTION_STATUS.APPROVED,
    reviewerId = null,
    reviewerName = null,
    aiModelVersion = null,
    expectedRevision = null,
}) {
    const target = evidences.find((e) => String(e.id) === String(evidenceId));
    if (!target) {
        throw new Error('Evidência não encontrada.');
    }
    if (expectedRevision !== null && (target.revision || 1) !== expectedRevision) {
        throw new Error(`Conflito de edição detectado (revisão esperada ${expectedRevision}, atual ${target.revision || 1}). Recarregue antes de salvar.`);
    }

    const now = new Date().toISOString();
    return evidences.map((e) => {
        if (String(e.id) !== String(evidenceId)) return e;
        return {
            ...e,
            caption,
            legenda: caption,
            caption_source: captionSource,
            caption_status: captionStatus,
            caption_reviewed_by: reviewerId,
            caption_reviewed_by_name: reviewerName,
            caption_reviewed_at: captionStatus === CAPTION_STATUS.APPROVED ? now : null,
            ai_model_version: aiModelVersion || e.ai_model_version || null,
            revision: (e.revision || 1) + 1,
            updated_at: now,
        };
    });
}

/**
 * Atualiza localização manual com auditoria e preservação do motivo.
 */
export function updateEvidenceLocationManual(evidences, evidenceId, {
    latitude,
    longitude,
    locationSource = LOCATION_SOURCE.MANUAL,
    reason = '',
    actorName = null,
}) {
    if (locationSource !== LOCATION_SOURCE.UNKNOWN && !isValidCoordinate(latitude, longitude)) {
        throw new Error('Coordenadas inválidas. Latitude deve estar entre -90 e 90 e longitude entre -180 e 180.');
    }

    const now = new Date().toISOString();
    return evidences.map((e) => {
        if (String(e.id) !== String(evidenceId)) return e;
        return {
            ...e,
            latitude: locationSource === LOCATION_SOURCE.UNKNOWN ? null : Number(Number(latitude).toFixed(6)),
            longitude: locationSource === LOCATION_SOURCE.UNKNOWN ? null : Number(Number(longitude).toFixed(6)),
            location_source: locationSource,
            horizontal_accuracy_m: locationSource === LOCATION_SOURCE.INSPECTION_REFERENCE ? null : e.horizontal_accuracy_m,
            manual_edit_reason: reason,
            manual_edit_by: actorName,
            revision: (e.revision || 1) + 1,
            updated_at: now,
        };
    });
}

/**
 * Sincroniza uma evidência de forma idempotente para o Storage privado e tabela evidencias_fotograficas (CA-07, CA-09).
 */
export async function syncEvidenceToServer(evidence, { tenantId, parentId, parentCodigo, module = 'vistoria' }) {
    if (!evidence || !tenantId || !parentId) {
        throw new Error('tenantId e parentId são obrigatórios para sincronização.');
    }

    // Verifica idempotência no servidor
    if (evidence.idempotency_key) {
        const { data: existing } = await supabase
            .from('evidencias_fotograficas')
            .select('id, original_key, derivative_key, status')
            .eq('tenant_id', tenantId)
            .eq('module', module)
            .eq('parent_id', String(parentId))
            .eq('idempotency_key', evidence.idempotency_key)
            .maybeSingle();

        if (existing && existing.status === EVIDENCE_STATUS.SINCRONIZADO) {
            return { ...evidence, ...existing, status: EVIDENCE_STATUS.SINCRONIZADO, deduplicated: true };
        }
    }

    const bucket = 'evidencias_privadas';
    const baseFolder = `${tenantId}/${module}/${String(parentId).replace(/[^a-zA-Z0-9_-]/g, '_')}`;
    const ext = evidence.isPdf ? 'pdf' : 'jpg';
    let originalKey = evidence.original_key || null;
    let derivativeKey = evidence.derivative_key || null;

    if (evidence.original_data_url && String(evidence.original_data_url).startsWith('data:')) {
        const res = await fetch(evidence.original_data_url);
        const blob = await res.blob();
        originalKey = `${baseFolder}/${evidence.id}_orig.${ext}`;
        const { error: upErr } = await supabase.storage.from(bucket).upload(originalKey, blob, {
            contentType: evidence.mime || blob.type,
            upsert: false,
        });
        if (upErr && !String(upErr.message).includes('already exists')) {
            throw new Error(`Falha ao enviar original: ${upErr.message}`);
        }
    }

    if (evidence.data && String(evidence.data).startsWith('data:image')) {
        const res = await fetch(evidence.data);
        const blob = await res.blob();
        derivativeKey = `${baseFolder}/${evidence.id}_deriv.jpg`;
        const { error: derivErr } = await supabase.storage.from(bucket).upload(derivativeKey, blob, {
            contentType: 'image/jpeg',
            upsert: true,
        });
        if (derivErr) {
            throw new Error(`Falha ao enviar derivada: ${derivErr.message}`);
        }
    }

    const nowUtc = new Date().toISOString();
    const row = {
        id: evidence.id,
        tenant_id: tenantId,
        module,
        parent_id: String(parentId),
        parent_codigo: parentCodigo || evidence.parent_codigo || null,
        display_code: evidence.display_code,
        sequence: evidence.sequence || 1,
        is_featured: Boolean(evidence.is_featured),
        included_in_report: evidence.included_in_report !== false,
        created_by: evidence.created_by || null,
        created_by_name: evidence.created_by_name || null,
        captured_by: evidence.captured_by || null,
        captured_by_name: evidence.captured_by_name || null,
        capture_channel: evidence.capture_channel || CAPTURE_CHANNEL.IMPORTED_FILE,
        origin: evidence.origin || null,
        captured_at_utc: evidence.captured_at_utc || null,
        captured_local: evidence.captured_local || null,
        capture_tz: evidence.capture_tz || null,
        time_source: evidence.time_source || TIME_SOURCE.UNKNOWN,
        clock_divergent: Boolean(evidence.clock_divergent),
        uploaded_at: nowUtc,
        ingested_at: nowUtc,
        latitude: evidence.latitude ?? null,
        longitude: evidence.longitude ?? null,
        crs: evidence.crs || 'EPSG:4326',
        location_source: evidence.location_source || LOCATION_SOURCE.UNKNOWN,
        gps_fix_at: evidence.gps_fix_at || null,
        horizontal_accuracy_m: evidence.horizontal_accuracy_m ?? null,
        altitude_m: evidence.altitude_m ?? null,
        azimuth_deg: evidence.azimuth_deg ?? null,
        azimuth_ref: evidence.azimuth_ref || null,
        caption: evidence.caption || '',
        caption_source: evidence.caption_source || CAPTION_SOURCE.MANUAL,
        caption_status: evidence.caption_status || CAPTION_STATUS.DRAFT,
        caption_reviewed_by: evidence.caption_reviewed_by || null,
        caption_reviewed_by_name: evidence.caption_reviewed_by_name || null,
        caption_reviewed_at: evidence.caption_reviewed_at || null,
        ai_model_version: evidence.ai_model_version || null,
        original_key: originalKey,
        original_sha256: evidence.original_sha256 || null,
        mime: evidence.mime || 'image/jpeg',
        byte_size: evidence.byte_size || null,
        width: evidence.width || null,
        height: evidence.height || null,
        derivative_key: derivativeKey,
        derivative_sha256: evidence.derivative_sha256 || null,
        transform_version: evidence.transform_version || null,
        idempotency_key: evidence.idempotency_key || null,
        revision: evidence.revision || 1,
        status: EVIDENCE_STATUS.SINCRONIZADO,
    };

    const { error: dbErr } = await supabase
        .from('evidencias_fotograficas')
        .upsert(row, { onConflict: 'id' });

    if (dbErr) {
        throw new Error(`Falha ao gravar metadados da evidência: ${dbErr.message}`);
    }

    // Registra auditoria
    await supabase.from('evidencias_auditoria').insert({
        tenant_id: tenantId,
        evidence_id: evidence.id,
        module,
        parent_id: String(parentId),
        action: 'SYNC_EVIDENCE',
        actor_id: evidence.created_by || null,
        actor_name: evidence.created_by_name || null,
        new_value: {
            display_code: evidence.display_code,
            original_sha256: evidence.original_sha256,
            derivative_sha256: evidence.derivative_sha256,
        },
    }).catch(() => null);

    return {
        ...evidence,
        ...row,
        original_data_url: undefined, // Limpeza segura do rascunho pesado após confirmação
    };
}

/**
 * Resolve referências cruzadas de texto como "conforme Foto 03 (RF-2026-0143-03)".
 */
export function formatCrossReference(evidence, index) {
    const num = String(index + 1).padStart(2, '0');
    const code = evidence?.display_code || `RF-${num}`;
    return `conforme Foto ${num} (${code})`;
}

/**
 * Resolve referências cruzadas no snapshot de emissão para que reordenações
 * nunca quebrem a numeração exibida (Seção 5).
 */
export function resolveCrossReferences(text, evidences = []) {
    if (!text || !Array.isArray(evidences) || evidences.length === 0) return text;
    const byCode = new Map();
    evidences.forEach((ev, idx) => {
        if (ev?.display_code) {
            byCode.set(ev.display_code, String(idx + 1).padStart(2, '0'));
        }
    });
    return String(text).replace(/Foto\s+\d{1,3}\s*\(([A-Z]{2}-\d{4}-[A-Z0-9]+-\d{2})\)/gi, (full, code) => {
        const resolvedNum = byCode.get(code.toUpperCase()) || byCode.get(code);
        return resolvedNum ? `Foto ${resolvedNum} (${code})` : full;
    });
}

/**
 * Normaliza um array misto (legado + V2) de fotos para uso unificado na UI e no PDF.
 */
export function normalizeEvidenceList(fotos = [], context = {}) {
    if (!Array.isArray(fotos)) return [];
    return fotos
        .map((item, idx) => normalizeLegacyEvidence(item, idx, context))
        .filter(Boolean);
}
