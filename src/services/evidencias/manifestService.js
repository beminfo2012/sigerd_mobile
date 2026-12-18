import { supabase } from '../supabase.js';
import { computeSha256Hex } from './imageProcessor.js';

export const TEMPLATE_VERSION = 'RF-A4-V2.0';

/**
 * Gera código de verificação opaco e estável (sem CPF, endereço ou coordenadas no token).
 */
export function generateOpaqueVerificationCode() {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const bytes = new Uint8Array(12);
    if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
        crypto.getRandomValues(bytes);
    } else {
        for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
    }
    let token = '';
    for (let i = 0; i < bytes.length; i++) {
        token += chars[bytes[i] % chars.length];
    }
    return `SIG-${token.slice(0, 4)}-${token.slice(4, 8)}-${token.slice(8, 12)}`;
}

/**
 * Constrói o Manifesto de Integridade canônico e versionado (Seção 9).
 */
export async function buildIntegrityManifest({
    tenantId,
    module,
    parentId,
    parentCodigo,
    versionNumber = 1,
    evidences = [],
    issuedBy = null,
    issuedByName = null,
    templateVersion = TEMPLATE_VERSION,
}) {
    const issuedAt = new Date().toISOString();
    const activeEvidences = evidences
        .filter((e) => e.included_in_report !== false && e.status !== 'removida_rascunho' && e.status !== 'arquivada')
        .sort((a, b) => (a.sequence || 0) - (b.sequence || 0));

    const evidenceEntries = activeEvidences.map((ev, idx) => ({
        sequence: idx + 1,
        evidence_id: ev.id,
        display_code: ev.display_code,
        revision: ev.revision || 1,
        capture_channel: ev.capture_channel,
        captured_at_utc: ev.captured_at_utc || null,
        captured_local: ev.captured_local || null,
        capture_tz: ev.capture_tz || null,
        time_source: ev.time_source || 'unknown',
        uploaded_at: ev.uploaded_at || null,
        ingested_at: ev.ingested_at || null,
        latitude: ev.latitude ?? null,
        longitude: ev.longitude ?? null,
        crs: ev.crs || 'EPSG:4326',
        location_source: ev.location_source || 'unknown',
        horizontal_accuracy_m: ev.horizontal_accuracy_m ?? null,
        caption: ev.caption || '',
        caption_source: ev.caption_source || 'manual',
        caption_status: ev.caption_status || 'draft',
        original_sha256: ev.original_sha256 || null,
        derivative_sha256: ev.derivative_sha256 || null,
        transform_version: ev.transform_version || null,
    }));

    const manifestPayload = {
        schema: 'sigerd-integrity-manifest-v1',
        tenant_id: tenantId,
        module,
        parent_id: String(parentId || ''),
        parent_codigo: parentCodigo || null,
        version_number: versionNumber,
        template_version: templateVersion,
        issued_at: issuedAt,
        issued_by: issuedBy,
        issued_by_name: issuedByName,
        evidences_count: evidenceEntries.length,
        evidences: evidenceEntries,
    };

    const canonicalJson = JSON.stringify(manifestPayload);
    const manifestSha256 = await computeSha256Hex(canonicalJson);

    return {
        manifest: manifestPayload,
        manifestSha256,
        evidenceEntries,
        issuedAt,
    };
}

/**
 * Registra nova versão emitida em public.relatorios_versoes.
 */
export async function recordIssuedReportVersion({
    tenantId,
    module,
    parentId,
    parentCodigo,
    evidences = [],
    pdfBytes = null,
    status = 'emitido',
    issuedBy = null,
    issuedByName = null,
    signedAt = null,
}) {
    const verificationCode = generateOpaqueVerificationCode();

    // Descobre próximo número de versão para este registro
    let nextVersion = 1;
    try {
        const { data: prevVersions } = await supabase
            .from('relatorios_versoes')
            .select('id, version_number')
            .eq('tenant_id', tenantId)
            .eq('module', module)
            .eq('parent_id', String(parentId))
            .order('version_number', { ascending: false })
            .limit(1);

        if (prevVersions && prevVersions.length > 0) {
            nextVersion = (prevVersions[0].version_number || 0) + 1;
        }
    } catch {
        // fallback offline
    }

    const { manifest, manifestSha256, evidenceEntries, issuedAt } = await buildIntegrityManifest({
        tenantId,
        module,
        parentId,
        parentCodigo,
        versionNumber: nextVersion,
        evidences,
        issuedBy,
        issuedByName,
    });

    let pdfSha256 = null;
    if (pdfBytes) {
        pdfSha256 = await computeSha256Hex(pdfBytes);
    }

    const record = {
        tenant_id: tenantId,
        module,
        parent_id: String(parentId),
        parent_codigo: parentCodigo || null,
        version_number: nextVersion,
        verification_code: verificationCode,
        template_version: TEMPLATE_VERSION,
        evidences_snapshot: evidenceEntries,
        manifest_json: manifest,
        manifest_sha256: manifestSha256,
        pdf_sha256: pdfSha256,
        status,
        issued_by: issuedBy,
        issued_by_name: issuedByName,
        issued_at: issuedAt,
        signed_at: signedAt,
    };

    try {
        const { data, error } = await supabase
            .from('relatorios_versoes')
            .insert(record)
            .select()
            .single();

        if (!error && data) {
            return { ok: true, version: data, offline: false };
        }
    } catch (err) {
        console.warn('[manifestService] Persistência remota indisponível, retornando manifesto local:', err?.message);
    }

    return { ok: true, version: record, offline: true };
}

/**
 * Consulta verificação pública segura via RPC (sem expor PII ou coordenadas).
 */
export async function verifyDocumentByCode(verificationCode) {
    if (!verificationCode || !String(verificationCode).trim()) {
        return { found: false, status: 'invalido', error: 'Código de verificação não informado.' };
    }

    try {
        const { data, error } = await supabase.rpc('verificar_documento_publico', {
            p_code: String(verificationCode).trim(),
        });

        if (error) {
            return { found: false, status: 'erro', error: error.message };
        }

        if (!data || !data.found) {
            return { found: false, status: 'nao_encontrado' };
        }

        return data;
    } catch (err) {
        return { found: false, status: 'erro', error: err?.message || 'Erro de conexão.' };
    }
}
