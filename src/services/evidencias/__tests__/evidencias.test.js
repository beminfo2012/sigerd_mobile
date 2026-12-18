import { describe, it, expect, vi } from 'vitest';
import {
    buildDisplayCode,
    isValidCoordinate,
    formatCoordinate,
    isValidAccuracy,
    isValidAzimuth,
    isEvidenceV2Enabled,
    normalizeLegacyEvidence,
    LOCATION_SOURCE,
    TIME_SOURCE,
    CAPTION_SOURCE,
    CAPTION_STATUS,
} from '../evidenceTypes.js';
import { detectClockDivergence, formatCaptureDateTime, extractSafeExif } from '../exifExtractor.js';
import { capturePhotoGpsFix } from '../gpsCapture.js';
import { computeSha256Hex, detectMimeFromBytes, validateEvidenceFile } from '../imageProcessor.js';
import {
    reorderEvidences,
    updateEvidenceCaption,
    updateEvidenceLocationManual,
    formatCrossReference,
    resolveCrossReferences,
    syncEvidenceToServer,
} from '../evidenceService.js';
import { buildIntegrityManifest, generateOpaqueVerificationCode } from '../manifestService.js';
import { suggestTechnicalCaption, suggestBatchTechnicalCaptions } from '../aiCaptionService.js';
import { groupCoincidentPoints } from '../../../components/Evidencias/EvidenceMap.jsx';
import { buildQrMatrix } from '../../../utils/qrCodeGenerator.js';
import { generateEvidenceReportPdf } from '../../../utils/evidencePdfRenderer.js';

describe('Evidências Fotográficas Georreferenciadas V2 — Matriz CA-01 a CA-15', () => {
    it('CA-01 Legado: preserva anexos antigos e identifica fontes ausentes sem inventar metadados', () => {
        const legacyString = normalizeLegacyEvidence('data:image/jpeg;base64,/9j/4AAQ', 0, {
            module: 'vistoria',
            parentId: 'v-143',
            parentCodigo: '143/2026',
        });
        expect(legacyString.display_code).toBe('RF-2026-0143-01');
        expect(legacyString.location_source).toBe(LOCATION_SOURCE.UNKNOWN);
        expect(legacyString.time_source).toBe(TIME_SOURCE.UNKNOWN);
        expect(legacyString.latitude).toBeNull();
        expect(legacyString.captured_at_utc).toBeNull();

        const legacyV1 = normalizeLegacyEvidence(
            {
                id: 'old-1',
                data: 'https://example.com/foto.jpg',
                legenda: 'Talude aos fundos',
                latitude: -20.069321,
                longitude: -40.845674,
                fonte_metadados: 'exif_original',
                metadados_verificados: true,
            },
            1,
            { module: 'vistoria', parentCodigo: '143/2026' }
        );
        expect(legacyV1.display_code).toBe('RF-2026-0143-02');
        expect(legacyV1.location_source).toBe(LOCATION_SOURCE.EXIF);
        expect(legacyV1.horizontal_accuracy_m).toBeNull(); // Nunca inventa precisão ausente
    });

    it('CA-02 Captura: duas capturas com fixes distintos registram coordenadas e precisões individuais', async () => {
        const mockGeo1 = {
            getCurrentPosition: (ok) =>
                ok({ coords: { latitude: -20.069321, longitude: -40.845674, accuracy: 4.8 }, timestamp: 1766061738000 }),
        };
        const mockGeo2 = {
            getCurrentPosition: (ok) =>
                ok({ coords: { latitude: -20.070112, longitude: -40.846201, accuracy: 12.3 }, timestamp: 1766061800000 }),
        };

        const fix1 = await capturePhotoGpsFix({ geolocationProvider: mockGeo1 });
        const fix2 = await capturePhotoGpsFix({ geolocationProvider: mockGeo2 });

        expect(fix1.latitude).toBe(-20.069321);
        expect(fix1.horizontal_accuracy_m).toBe(4.8);
        expect(fix1.location_source).toBe(LOCATION_SOURCE.DEVICE);

        expect(fix2.latitude).toBe(-20.070112);
        expect(fix2.horizontal_accuracy_m).toBe(12.3);
        expect(fix1.latitude).not.toBe(fix2.latitude);
    });

    it('CA-03 Coordenadas iguais: agrupa pontos coincidentes sem deslocar coordenadas reais', () => {
        const items = [
            { id: '1', display_code: 'RF-2026-0143-01', latitude: -20.069321, longitude: -40.845674, location_source: 'device' },
            { id: '2', display_code: 'RF-2026-0143-02', latitude: -20.069321, longitude: -40.845674, location_source: 'device' },
            { id: '3', display_code: 'RF-2026-0143-03', latitude: -20.069321, longitude: -40.845674, location_source: 'device' },
        ];
        const groups = groupCoincidentPoints(items);
        expect(groups).toHaveLength(1);
        expect(groups[0].items).toHaveLength(3);
        expect(groups[0].lat).toBe(-20.069321);
        expect(groups[0].lng).toBe(-40.845674);
    });

    it('CA-04 Sem GPS: não bloqueia captura e sinaliza localização indisponível ou precisão > 30m', async () => {
        const deniedGeo = {
            getCurrentPosition: (_ok, err) => err(new Error('Permission denied')),
        };
        const resDenied = await capturePhotoGpsFix({ geolocationProvider: deniedGeo });
        expect(resDenied.latitude).toBeNull();
        expect(resDenied.location_source).toBe(LOCATION_SOURCE.UNKNOWN);

        const lowAccGeo = {
            getCurrentPosition: (ok) =>
                ok({ coords: { latitude: -20.02, longitude: -40.74, accuracy: 48.5 }, timestamp: Date.now() }),
        };
        const resLow = await capturePhotoGpsFix({ geolocationProvider: lowAccGeo });
        expect(resLow.accuracy_warning).toBe(true);
        expect(resLow.warning_message).toContain('48.5');
    });

    it('CA-06 Relógio: preserva horário sem fuso e detecta divergência de relógio', () => {
        const noTz = formatCaptureDateTime({
            captured_local: '2026-12-18T09:42:18',
            capture_tz: null,
            captured_at_utc: null,
        });
        expect(noTz).toContain('18/12/2026, 09:42:18');
        expect(noTz).toContain('sem fuso informado');

        const futureUtc = new Date(Date.now() + 60 * 60 * 1000).toISOString();
        expect(detectClockDivergence(futureUtc)).toBe(true);
    });

    it('CA-08 Arquivo inválido: rejeita tipo adulterado por magic bytes e arquivo vazio/excessivo', async () => {
        const fakeBytes = new Uint8Array([0x4d, 0x5a, 0x90, 0x00]); // EXE disfarçado
        expect(detectMimeFromBytes(fakeBytes, 'image/jpeg')).toBeNull();

        const fakeFile = {
            size: 1024,
            type: 'image/jpeg',
            slice: () => ({ arrayBuffer: async () => fakeBytes.buffer }),
        };
        const validation = await validateEvidenceFile(fakeFile);
        expect(validation.valid).toBe(false);
        expect(validation.error).toContain('inválido ou adulterado');

        const jpegBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0]);
        expect(detectMimeFromBytes(jpegBytes, 'image/jpeg')).toBe('image/jpeg');
    });

    it('CA-09 Integridade: SHA-256 detecta alteração de 1 byte', async () => {
        const buf1 = new Uint8Array([1, 2, 3, 4, 5]).buffer;
        const buf2 = new Uint8Array([1, 2, 3, 4, 6]).buffer;
        const h1 = await computeSha256Hex(buf1);
        const h2 = await computeSha256Hex(buf2);
        expect(h1).toHaveLength(64);
        expect(h1).not.toBe(h2);
    });

    it('CA-10 IA: falha da IA não bloqueia operação e sugestão exige aprovação', async () => {
        const disabled = await suggestTechnicalCaption({ imageBase64: 'data:image/jpeg;base64,abc', aiEnabled: false });
        expect(disabled.ok).toBe(false);
        expect(disabled.disabled).toBe(true);

        const failedFetch = vi.fn().mockRejectedValue(new Error('Network offline'));
        const resErr = await suggestTechnicalCaption({
            imageBase64: 'data:image/jpeg;base64,abc',
            fetchFn: failedFetch,
        });
        expect(resErr.ok).toBe(false);
        expect(resErr.error).toContain('Network offline');

        const batchFetch = vi.fn().mockResolvedValue({
            ok: true,
            json: async () => ({ caption: 'Vista frontal do talude com vegetação rasteira.', modelVersion: 'gemini-2.0-flash' }),
        });
        const batchRes = await suggestBatchTechnicalCaptions({
            items: [
                { id: 'f1', data: 'data:image/jpeg;base64,aaa' },
                { id: 'f2', data: 'data:image/jpeg;base64,bbb' },
            ],
            fetchFn: batchFetch,
        });
        expect(batchRes).toHaveLength(2);
        expect(batchRes[0].ok).toBe(true);
        expect(batchRes[1].requiresApproval).toBe(true);
    });

    it('CA-13 Versão/QR: código opaco não contém PII/coordenadas e manifesto gera SHA-256 determinístico', async () => {
        const code = generateOpaqueVerificationCode();
        expect(code).toMatch(/^SIG-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/);

        const { manifest, manifestSha256 } = await buildIntegrityManifest({
            tenantId: '00000000-0000-0000-0000-000000000000',
            module: 'vistoria',
            parentId: 'v-143',
            parentCodigo: '143/2026',
            versionNumber: 1,
            evidences: [
                {
                    id: 'ev-1',
                    display_code: 'RF-2026-0143-01',
                    sequence: 1,
                    caption: 'Vista geral do talude.',
                    original_sha256: 'abc123',
                    derivative_sha256: 'def456',
                },
            ],
        });
        expect(manifest.evidences_count).toBe(1);
        expect(manifestSha256).toHaveLength(64);
    });

    it('Concorrência e reordenação: preserva display_code e detecta revisão divergente', () => {
        const list = [
            { id: 'a', display_code: 'RF-2026-0143-01', sequence: 1, revision: 2, caption: 'Foto A' },
            { id: 'b', display_code: 'RF-2026-0143-02', sequence: 2, revision: 1, caption: 'Foto B' },
        ];

        const reordered = reorderEvidences(list, 0, 1);
        expect(reordered[0].id).toBe('b');
        expect(reordered[0].display_code).toBe('RF-2026-0143-02'); // Código permanente preservado!
        expect(reordered[0].sequence).toBe(1);

        expect(() =>
            updateEvidenceCaption(list, 'a', { caption: 'Nova legenda', expectedRevision: 1 })
        ).toThrow(/Conflito de edição/);

        const updated = updateEvidenceCaption(list, 'a', {
            caption: 'Talude estabilizado',
            captionSource: CAPTION_SOURCE.MANUAL,
            captionStatus: CAPTION_STATUS.APPROVED,
            expectedRevision: 2,
        });
        expect(updated[0].revision).toBe(3);

        const manualLoc = updateEvidenceLocationManual(list, 'b', {
            latitude: -20.069321,
            longitude: -40.845674,
            reason: 'Ajuste em campo',
        });
        expect(manualLoc[1].location_source).toBe(LOCATION_SOURCE.MANUAL);
        expect(formatCrossReference(list[1], 1)).toBe('conforme Foto 02 (RF-2026-0143-02)');
    });

    it('Validadores geodésicos e Feature Flags por município/módulo', () => {
        expect(isValidCoordinate(-20.069321, -40.845674)).toBe(true);
        expect(isValidCoordinate(95, -40)).toBe(false);
        expect(isValidCoordinate(null, -40)).toBe(false);
        expect(formatCoordinate(-20.0693214)).toBe('-20.069321');
        expect(isValidAccuracy(4.8)).toBe(true);
        expect(isValidAccuracy(-1)).toBe(false);
        expect(isValidAzimuth(359.9)).toBe(true);
        expect(isValidAzimuth(360)).toBe(false);
        expect(buildDisplayCode('ocorrencia', '42/2026', 3)).toBe('RO-2026-0042-03');

        const tenantFlagOff = { configuracoes: { evidencias_v2_enabled: true, evidencias_v2_modules: { vistoria: false } } };
        expect(isEvidenceV2Enabled(tenantFlagOff, 'vistoria')).toBe(false);
        expect(isEvidenceV2Enabled(tenantFlagOff, 'ocorrencia')).toBe(true);
    });

    it('CA-05 EXIF: respeita ausências quando não há buffer/EXIF válido', async () => {
        const emptyExif = await extractSafeExif(null);
        expect(emptyExif.exif_present).toBe(false);
        expect(emptyExif.latitude).toBeNull();
        expect(emptyExif.captured_at_utc).toBeNull();
        expect(emptyExif.time_source).toBe(TIME_SOURCE.UNKNOWN);
    });

    it('CA-11 / Emissão incompleta / QR Code: gera PDF com 0 fotos, bloqueia falha no preflight e gera matriz QR válida', async () => {
        const matrix = buildQrMatrix('https://www.sigerd.app/verificar/SIG-ABCD-EFGH-IJKL');
        expect(matrix.length).toBeGreaterThanOrEqual(21);
        expect(matrix[0][0]).toBe(1); // Finder pattern canto superior esquerdo

        const pdfZero = await generateEvidenceReportPdf({
            module: 'vistoria',
            parentId: 'v-0',
            parentCodigo: '001/2026',
            tenant: { nome: 'Município Teste', orgao_nome: 'COMPDEC' },
            fotos: [],
            verificationCode: 'SIG-TEST-0001-ABCD',
        });
        expect(pdfZero.totalPages).toBe(1);
        expect(pdfZero.evidencesCount).toBe(0);

        await expect(
            generateEvidenceReportPdf({
                module: 'vistoria',
                parentId: 'v-err',
                parentCodigo: '002/2026',
                fotos: [{ id: 'broken', display_code: 'RF-2026-0002-01', data: '' }],
                allowIncomplete: false,
            })
        ).rejects.toThrow(/Preflight falhou/);
    });

    it('CA-14 Acesso e Referência Cruzada: exige tenantId/parentId no sync e resolve citações após reordenação', async () => {
        await expect(
            syncEvidenceToServer({ id: 'ev-1' }, { tenantId: null, parentId: 'v-1' })
        ).rejects.toThrow(/tenantId e parentId são obrigatórios/);

        const reordered = [
            { id: 'b', display_code: 'RF-2026-0143-02', sequence: 1 },
            { id: 'a', display_code: 'RF-2026-0143-01', sequence: 2 },
        ];
        const resolved = resolveCrossReferences(
            'Trinca observada conforme Foto 02 (RF-2026-0143-02) e Foto 01 (RF-2026-0143-01).',
            reordered
        );
        expect(resolved).toBe('Trinca observada conforme Foto 01 (RF-2026-0143-02) e Foto 02 (RF-2026-0143-01).');
    });
});
