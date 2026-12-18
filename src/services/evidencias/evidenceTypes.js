/**
 * Tipos, constantes, validadores e adaptadores legados para
 * Evidências Fotográficas Georreferenciadas (SIGERD V2).
 */

export const EVIDENCE_MODULES = ['vistoria', 'ocorrencia', 'interdicao', 'desinterdicao', 'noprer', 'redap'];

export const EVIDENCE_STATUS = {
    RASCUNHO: 'rascunho',
    AGUARDANDO_ENVIO: 'aguardando_envio',
    PROCESSANDO: 'processando',
    SINCRONIZADO: 'sincronizado',
    FALHA_RECUPERAVEL: 'falha_recuperavel',
    INDISPONIVEL: 'indisponivel',
    ARQUIVADA: 'arquivada',
    REMOVIDA_RASCUNHO: 'removida_rascunho',
};

export const EVIDENCE_STATUS_LABELS = {
    rascunho: 'Rascunho local',
    aguardando_envio: 'Aguardando envio',
    processando: 'Processando',
    sincronizado: 'Sincronizado',
    falha_recuperavel: 'Falha recuperável (tentar novamente)',
    indisponivel: 'Indisponível',
    arquivada: 'Arquivada',
    removida_rascunho: 'Removida do rascunho',
};

export const LOCATION_SOURCE = {
    DEVICE: 'device',
    EXIF: 'exif',
    INSPECTION_REFERENCE: 'inspection_reference',
    MANUAL: 'manual',
    UNKNOWN: 'unknown',
};

export const LOCATION_SOURCE_LABELS = {
    device: 'Dispositivo (GPS da captura)',
    exif: 'EXIF do arquivo importado',
    inspection_reference: 'Referência geral do registro',
    manual: 'Informada manualmente',
    unknown: 'Não disponível',
};

export const TIME_SOURCE = {
    DEVICE: 'device',
    EXIF: 'exif',
    MANUAL: 'manual',
    UNKNOWN: 'unknown',
};

export const TIME_SOURCE_LABELS = {
    device: 'Relógio do dispositivo',
    exif: 'EXIF do arquivo',
    manual: 'Informada manualmente',
    unknown: 'Não disponível',
};

export const CAPTION_SOURCE = {
    MANUAL: 'manual',
    AI_SUGGESTED: 'ai_suggested',
    LEGACY: 'legacy',
};

export const CAPTION_STATUS = {
    DRAFT: 'draft',
    APPROVED: 'approved',
};

export const CAPTURE_CHANNEL = {
    CAMERA_APP: 'camera_app',
    IMPORTED_FILE: 'imported_file',
    LEGACY: 'legacy',
};

export const ALLOWED_MIME_TYPES = [
    'image/jpeg',
    'image/png',
    'image/webp',
    'image/heic',
    'image/heif',
    'application/pdf',
];

export const DEFAULT_MAX_FILE_BYTES = 25 * 1024 * 1024; // 25 MB
export const GPS_ACCURACY_WARNING_THRESHOLD_M = 30;
export const CLOCK_DIVERGENCE_THRESHOLD_MS = 10 * 60 * 1000; // 10 min

/**
 * Valida coordenadas WGS 84 sem aceitar NaN ou fora de faixa.
 */
export function isValidCoordinate(lat, lng) {
    if (lat === null || lat === undefined || lng === null || lng === undefined) return false;
    if (lat === '' || lng === '') return false;
    const nLat = Number(lat);
    const nLng = Number(lng);
    if (!Number.isFinite(nLat) || !Number.isFinite(nLng)) return false;
    if (nLat < -90 || nLat > 90) return false;
    if (nLng < -180 || nLng > 180) return false;
    return true;
}

/**
 * Formata coordenada com 6 casas decimais sem interpretar arredondamento como precisão GPS.
 */
export function formatCoordinate(value) {
    if (value === null || value === undefined || value === '') return null;
    const num = Number(value);
    if (!Number.isFinite(num)) return null;
    return num.toFixed(6);
}

/**
 * Valida precisão horizontal positiva (em metros).
 */
export function isValidAccuracy(accuracyM) {
    if (accuracyM === null || accuracyM === undefined || accuracyM === '') return false;
    const num = Number(accuracyM);
    return Number.isFinite(num) && num > 0;
}

/**
 * Valida azimute em graus [0, 360).
 */
export function isValidAzimuth(azimuthDeg) {
    if (azimuthDeg === null || azimuthDeg === undefined || azimuthDeg === '') return false;
    const num = Number(azimuthDeg);
    return Number.isFinite(num) && num >= 0 && num < 360;
}

/**
 * Gera código estável de exibição por registro.
 * Ex: module='vistoria', parentCodigo='143/2026', sequence=1 -> 'RF-2026-0143-01'
 */
export function buildDisplayCode(module = 'vistoria', parentCodigo = '', sequence = 1) {
    const prefixMap = {
        vistoria: 'RF',
        ocorrencia: 'RO',
        interdicao: 'RI',
        desinterdicao: 'RD',
        noprer: 'RN',
        redap: 'RR',
    };
    const prefix = prefixMap[module] || 'RF';
    const seqStr = String(Math.max(1, Number(sequence) || 1)).padStart(2, '0');

    const raw = String(parentCodigo || '').trim();
    const match = raw.match(/(\d+)\s*\/\s*(\d{4})/);
    if (match) {
        const num = match[1].padStart(4, '0');
        const year = match[2];
        return `${prefix}-${year}-${num}-${seqStr}`;
    }

    const year = new Date().getFullYear();
    const sanitized = raw.replace(/[^a-zA-Z0-9]/g, '').slice(-6).toUpperCase() || '0000';
    return `${prefix}-${year}-${sanitized}-${seqStr}`;
}

/**
 * Verifica se a feature flag Evidências V2 está ativa para o município e módulo.
 * Permite rollback instantâneo por tenant ou módulo sem apagar dados.
 */
export function isEvidenceV2Enabled(tenant, moduleName = 'vistoria') {
    if (!tenant || !tenant.configuracoes) return true;
    const cfg = tenant.configuracoes;
    if (cfg.evidencias_v2_enabled === false) return false;
    if (cfg.evidencias_v2_modules && typeof cfg.evidencias_v2_modules === 'object') {
        if (cfg.evidencias_v2_modules[moduleName] === false) return false;
    }
    return true;
}

/**
 * Adapta um item legado do array `fotos` para o modelo estruturado V2,
 * sem inventar metadados históricos ausentes (CA-01).
 */
export function normalizeLegacyEvidence(rawItem, index = 0, context = {}) {
    const {
        module = 'vistoria',
        parentId = '',
        parentCodigo = '',
        tenantId = null,
    } = context;

    if (!rawItem) return null;

    if (typeof rawItem === 'string') {
        const isPdf = rawItem.startsWith('data:application/pdf');
        return {
            id: `legacy_${index + 1}`,
            tenant_id: tenantId,
            module,
            parent_id: String(parentId || ''),
            parent_codigo: parentCodigo || null,
            display_code: buildDisplayCode(module, parentCodigo, index + 1),
            sequence: index + 1,
            is_featured: index === 0,
            included_in_report: true,
            capture_channel: CAPTURE_CHANNEL.LEGACY,
            origin: 'legacy_array',
            captured_at_utc: null,
            captured_local: null,
            capture_tz: null,
            time_source: TIME_SOURCE.UNKNOWN,
            clock_divergent: false,
            latitude: null,
            longitude: null,
            crs: 'EPSG:4326',
            location_source: LOCATION_SOURCE.UNKNOWN,
            gps_fix_at: null,
            horizontal_accuracy_m: null,
            altitude_m: null,
            azimuth_deg: null,
            azimuth_ref: null,
            caption: '',
            caption_source: CAPTION_SOURCE.LEGACY,
            caption_status: CAPTION_STATUS.APPROVED,
            data: rawItem,
            url: rawItem,
            isPdf,
            mime: isPdf ? 'application/pdf' : 'image/jpeg',
            legacy_ref: `legacy_idx_${index}`,
            revision: 1,
            status: EVIDENCE_STATUS.SINCRONIZADO,
            is_legacy: true,
        };
    }

    // Se já está no formato V2
    if (rawItem.display_code && rawItem.location_source && rawItem.time_source) {
        const mergedCaption = String(rawItem.caption || rawItem.legenda || '').trim();
        return {
            ...rawItem,
            caption: mergedCaption,
            legenda: mergedCaption,
            sequence: rawItem.sequence || index + 1,
            included_in_report: rawItem.included_in_report !== false,
        };
    }

    // Formato intermediário (V1 com fonte_metadados / metadados_verificados)
    const hasValidCoords = isValidCoordinate(rawItem.latitude, rawItem.longitude);
    let mappedLocationSource = LOCATION_SOURCE.UNKNOWN;
    if (hasValidCoords) {
        if (rawItem.fonte_metadados === 'exif_original') mappedLocationSource = LOCATION_SOURCE.EXIF;
        else if (rawItem.fonte_metadados === 'gps_device') mappedLocationSource = LOCATION_SOURCE.DEVICE;
        else if (rawItem.fonte_metadados === 'manual') mappedLocationSource = LOCATION_SOURCE.MANUAL;
        else if (rawItem.fonte_metadados === 'inspection_reference') mappedLocationSource = LOCATION_SOURCE.INSPECTION_REFERENCE;
    }

    const rawTime = rawItem.data_hora_captura || rawItem.captured_at_utc || null;
    let mappedTimeSource = TIME_SOURCE.UNKNOWN;
    if (rawTime) {
        mappedTimeSource = rawItem.fonte_metadados === 'exif_original' ? TIME_SOURCE.EXIF : TIME_SOURCE.DEVICE;
    }

    const urlOrData = rawItem.data || rawItem.url || '';
    const isPdf = Boolean(rawItem.isPdf || (typeof urlOrData === 'string' && urlOrData.startsWith('data:application/pdf')));

    return {
        ...rawItem,
        id: rawItem.id || `legacy_${index + 1}`,
        tenant_id: rawItem.tenant_id || tenantId,
        module: rawItem.module || module,
        parent_id: String(rawItem.parent_id || parentId || ''),
        parent_codigo: rawItem.parent_codigo || parentCodigo || null,
        display_code: rawItem.display_code || buildDisplayCode(module, parentCodigo, index + 1),
        sequence: rawItem.sequence || index + 1,
        is_featured: Boolean(rawItem.is_featured ?? (index === 0)),
        included_in_report: rawItem.included_in_report !== false,
        capture_channel: rawItem.capture_channel || (rawItem.tipo_captura === 'camera' ? CAPTURE_CHANNEL.CAMERA_APP : CAPTURE_CHANNEL.LEGACY),
        origin: rawItem.origin || rawItem.tipo_captura || 'legacy',
        captured_at_utc: rawTime,
        captured_local: rawItem.captured_local || null,
        capture_tz: rawItem.capture_tz || null,
        time_source: rawItem.time_source || mappedTimeSource,
        clock_divergent: Boolean(rawItem.clock_divergent),
        latitude: hasValidCoords ? Number(rawItem.latitude) : null,
        longitude: hasValidCoords ? Number(rawItem.longitude) : null,
        crs: rawItem.crs || 'EPSG:4326',
        location_source: rawItem.location_source || mappedLocationSource,
        gps_fix_at: rawItem.gps_fix_at || null,
        horizontal_accuracy_m: isValidAccuracy(rawItem.horizontal_accuracy_m) ? Number(rawItem.horizontal_accuracy_m) : null,
        altitude_m: rawItem.altitude_m !== undefined && rawItem.altitude_m !== null ? Number(rawItem.altitude_m) : null,
        azimuth_deg: isValidAzimuth(rawItem.azimuth_deg) ? Number(rawItem.azimuth_deg) : null,
        azimuth_ref: rawItem.azimuth_ref || null,
        caption: String(rawItem.caption || rawItem.legenda || '').trim(),
        caption_source: rawItem.caption_source || CAPTION_SOURCE.LEGACY,
        caption_status: rawItem.caption_status || CAPTION_STATUS.APPROVED,
        data: urlOrData,
        url: rawItem.url || urlOrData,
        isPdf,
        mime: rawItem.mime || (isPdf ? 'application/pdf' : 'image/jpeg'),
        legacy_ref: rawItem.legacy_ref || `legacy_v1_${rawItem.id || index}`,
        revision: rawItem.revision || 1,
        status: rawItem.status || EVIDENCE_STATUS.SINCRONIZADO,
        is_legacy: rawItem.is_legacy ?? true,
    };
}
