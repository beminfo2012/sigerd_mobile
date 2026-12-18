import { jsPDF } from 'jspdf';
import {
    formatCoordinate,
    isValidCoordinate,
    LOCATION_SOURCE,
    LOCATION_SOURCE_LABELS,
} from '../services/evidencias/evidenceTypes.js';
import { formatCaptureDateTime } from '../services/evidencias/exifExtractor.js';
import { normalizeEvidenceList } from '../services/evidencias/evidenceService.js';
import { renderStaticEvidenceMapDataUrl } from '../components/Evidencias/EvidenceMap.jsx';
import { renderQrCodeDataUrl } from './qrCodeGenerator.js';

const A4_WIDTH_MM = 210;
const A4_HEIGHT_MM = 297;
const MARGIN_X_MM = 15;
const MARGIN_TOP_MM = 18;
const MARGIN_BOTTOM_MM = 18;
const CONTENT_WIDTH_MM = A4_WIDTH_MM - MARGIN_X_MM * 2; // 180 mm

/**
 * Carrega imagem e retorna suas dimensões reais + DataURL JPEG para embutir no jsPDF.
 * Executa preflight: falha explícita se imagem estiver indisponível ou corrompida.
 */
async function preflightLoadImage(src) {
    if (!src) throw new Error('URL/dados da imagem ausentes.');
    const img = await new Promise((resolve, reject) => {
        const image = new Image();
        image.crossOrigin = 'anonymous';
        image.onload = () => resolve(image);
        image.onerror = () => reject(new Error('Falha ao carregar imagem para o PDF.'));
        image.src = src;
    });
    const w = img.naturalWidth || img.width;
    const h = img.naturalHeight || img.height;
    if (!w || !h) throw new Error('Dimensões inválidas da imagem.');

    let dataUrl = src;
    if (!String(src).startsWith('data:image/jpeg') && !String(src).startsWith('data:image/png')) {
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0);
        dataUrl = canvas.toDataURL('image/jpeg', 0.88);
    }

    return { dataUrl, width: w, height: h, aspect: w / h };
}

/**
 * Gera PDF A4 programático e pesquisável do Relatório de Evidências Fotográficas Georreferenciadas (Seção 7).
 * - A4 retrato (210x297 mm), margens 15 mm laterais e 18 mm superior/inferior
 * - Sem rodapé/cabeçalho automático do navegador
 * - Mede altura real antes de paginar: 2 fichas/página quando legível, 1 ficha para verticais/panorâmicas/legendas longas
 * - Preflight de imagens antes da emissão
 */
export async function generateEvidenceReportPdf({
    module = 'vistoria',
    parentId = '',
    parentCodigo = '---',
    tenant = {},
    fotos = [],
    referenceLat = null,
    referenceLng = null,
    agentName = '---',
    verificationCode = null,
    manifestSha256 = null,
    versionNumber = 1,
    allowIncomplete = false,
    allowExternalMapLink = true,
}) {
    const evidences = normalizeEvidenceList(fotos, {
        module,
        parentId,
        parentCodigo,
        tenantId: tenant?.id || null,
    }).filter(
        (e) =>
            e.included_in_report !== false &&
            e.status !== 'removida_rascunho' &&
            e.status !== 'arquivada' &&
            !e.isPdf
    );

    // Preflight de todas as imagens
    const preflightResults = [];
    const failedEvidences = [];

    for (let i = 0; i < evidences.length; i++) {
        const ev = evidences[i];
        try {
            const loaded = await preflightLoadImage(ev.data || ev.url);
            preflightResults.push({ ev, loaded, index: i });
        } catch (err) {
            failedEvidences.push({ display_code: ev.display_code, error: err.message });
            if (allowIncomplete) {
                preflightResults.push({ ev, loaded: null, error: err.message, index: i });
            }
        }
        // Evita travamento da UI em lotes de 30 ou 100 fotos
        if (i % 10 === 9) {
            await new Promise((r) => setTimeout(r, 0));
        }
    }

    if (failedEvidences.length > 0 && !allowIncomplete) {
        const codes = failedEvidences.map((f) => f.display_code).join(', ');
        throw new Error(
            `Preflight falhou: ${failedEvidences.length} evidência(s) indisponível(is) (${codes}). Emissão bloqueada.`
        );
    }

    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    const orgaoNome = tenant?.orgao_nome || 'Coordenadoria Municipal de Proteção e Defesa Civil';
    const municipioNome = tenant?.nome || 'Município';
    const moduleLabel = String(module || 'vistoria').toUpperCase();
    const emittedAtStr = new Date().toLocaleString('pt-BR');

    const drawPageHeader = (isFirstPage) => {
        if (isFirstPage) {
            doc.setFillColor(11, 31, 58); // #0B1F3A
            doc.rect(MARGIN_X_MM, 8, CONTENT_WIDTH_MM, 14, 'F');
            doc.setTextColor(255, 255, 255);
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(11);
            doc.text(municipioNome.toUpperCase(), MARGIN_X_MM + 4, 13.5);
            doc.setFont('helvetica', 'normal');
            doc.setFontSize(8.5);
            doc.text(orgaoNome, MARGIN_X_MM + 4, 18.5);

            doc.setTextColor(15, 23, 42);
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(13);
            doc.text('RELATÓRIO DE EVIDÊNCIAS FOTOGRÁFICAS GEORREFERENCIADAS', MARGIN_X_MM, 29);

            doc.setFont('helvetica', 'normal');
            doc.setFontSize(9);
            doc.setTextColor(71, 85, 105);
            doc.text(
                `Módulo: ${moduleLabel} • Documento Nº ${parentCodigo || '---'} • Versão v${versionNumber} • Emissão: ${emittedAtStr}`,
                MARGIN_X_MM,
                34.5
            );
            return 39;
        } else {
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(8);
            doc.setTextColor(71, 85, 105);
            doc.text(
                `${orgaoNome} • ${moduleLabel} Nº ${parentCodigo || '---'} • v${versionNumber}`,
                MARGIN_X_MM,
                12
            );
            doc.setDrawColor(203, 213, 225);
            doc.line(MARGIN_X_MM, 14, A4_WIDTH_MM - MARGIN_X_MM, 14);
            return MARGIN_TOP_MM;
        }
    };

    let y = drawPageHeader(true);

    if (preflightResults.length === 0) {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(10);
        doc.setTextColor(71, 85, 105);
        doc.text('Nenhuma evidência fotográfica vinculada a este registro.', MARGIN_X_MM, y + 8);
        y += 18;
    } else {
        // Mapa estático na abertura quando disponível
        const mapDataUrl =
            typeof document !== 'undefined'
                ? renderStaticEvidenceMapDataUrl({ evidences, referenceLat, referenceLng })
                : null;
        if (mapDataUrl) {
            const mapH = 56;
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(9.5);
            doc.setTextColor(15, 23, 42);
            doc.text('Mapa de Distribuição Espacial das Evidências (WGS 84 / EPSG:4326)', MARGIN_X_MM, y + 3);
            doc.addImage(mapDataUrl, 'PNG', MARGIN_X_MM, y + 5, CONTENT_WIDTH_MM, mapH);
            y += mapH + 10;
        }

        for (let i = 0; i < preflightResults.length; i++) {
            const { ev, loaded, error, index } = preflightResults[i];
            const numStr = String(index + 1).padStart(2, '0');
            const captionText = ev.caption || ev.legenda || 'Sem descrição técnica registrada.';

            doc.setFont('helvetica', 'normal');
            doc.setFontSize(9.5);
            const captionLines = doc.splitTextToSize(captionText, CONTENT_WIDTH_MM - 8);

            // Decide altura da foto com base na orientação/proporção
            const isVerticalOrPanoramic = loaded ? loaded.aspect < 0.85 || loaded.aspect > 2.1 : false;
            const isLongCaption = captionLines.length > 3;
            const maxImgHeightMm = isVerticalOrPanoramic || isLongCaption ? 105 : 68;
            const maxImgWidthMm = CONTENT_WIDTH_MM - 8;

            let drawW = maxImgWidthMm;
            let drawH = 52;
            if (loaded) {
                const ratio = Math.min(maxImgWidthMm / loaded.width, maxImgHeightMm / loaded.height);
                drawW = loaded.width * ratio;
                drawH = loaded.height * ratio;
            }

            const headerH = 7;
            const captionBoxH = 8 + captionLines.length * 4.2;
            const metaBoxH = 26;
            const cardH = headerH + drawH + 6 + captionBoxH + metaBoxH;

            // Quebra de página se a ficha inteira não couber na área útil
            if (y + cardH > A4_HEIGHT_MM - MARGIN_BOTTOM_MM) {
                doc.addPage();
                y = drawPageHeader(false);
            }

            // Borda da ficha
            doc.setDrawColor(203, 213, 225);
            doc.setFillColor(255, 255, 255);
            doc.rect(MARGIN_X_MM, y, CONTENT_WIDTH_MM, cardH, 'FD');

            // Cabeçalho da ficha
            doc.setFillColor(241, 245, 249);
            doc.rect(MARGIN_X_MM, y, CONTENT_WIDTH_MM, headerH, 'F');
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(9.5);
            doc.setTextColor(11, 31, 58);
            doc.text(`REGISTRO FOTOGRÁFICO ${numStr}`, MARGIN_X_MM + 3, y + 4.8);
            doc.setFont('courier', 'bold');
            doc.setFontSize(9);
            doc.text(ev.display_code || `RF-${numStr}`, A4_WIDTH_MM - MARGIN_X_MM - 3, y + 4.8, { align: 'right' });

            // Imagem limpa (sem faixas pretas)
            const imgY = y + headerH + 3;
            if (loaded) {
                const imgX = MARGIN_X_MM + (CONTENT_WIDTH_MM - drawW) / 2;
                doc.addImage(loaded.dataUrl, 'JPEG', imgX, imgY, drawW, drawH);
            } else {
                doc.setTextColor(185, 28, 28);
                doc.setFont('helvetica', 'bold');
                doc.setFontSize(9);
                doc.text(`Evidência indisponível: ${error || 'Erro de leitura'}`, MARGIN_X_MM + 4, imgY + 20);
            }

            // Descrição técnica
            const capY = imgY + drawH + 3;
            doc.setDrawColor(226, 232, 240);
            doc.line(MARGIN_X_MM, capY, A4_WIDTH_MM - MARGIN_X_MM, capY);
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(8);
            doc.setTextColor(100, 116, 139);
            doc.text('DESCRIÇÃO TÉCNICA', MARGIN_X_MM + 3, capY + 4);
            doc.setFont('helvetica', 'normal');
            doc.setFontSize(9.5);
            doc.setTextColor(15, 23, 42);
            doc.text(captionLines, MARGIN_X_MM + 3, capY + 8.5);

            // Metadados em duas colunas
            const metaY = capY + captionBoxH;
            doc.line(MARGIN_X_MM, metaY, A4_WIDTH_MM - MARGIN_X_MM, metaY);
            const col1X = MARGIN_X_MM + 3;
            const col2X = MARGIN_X_MM + CONTENT_WIDTH_MM / 2 + 2;
            const hasCoords = isValidCoordinate(ev.latitude, ev.longitude);
            const isRef = ev.location_source === LOCATION_SOURCE.INSPECTION_REFERENCE;

            const drawMetaField = (x, rowY, label, val) => {
                doc.setFont('helvetica', 'bold');
                doc.setFontSize(7.5);
                doc.setTextColor(100, 116, 139);
                doc.text(label.toUpperCase(), x, rowY);
                doc.setFont('helvetica', 'normal');
                doc.setFontSize(8.5);
                doc.setTextColor(15, 23, 42);
                doc.text(String(val || 'Não disponível').slice(0, 56), x, rowY + 3.5);
            };

            drawMetaField(col1X, metaY + 4, 'Data e hora da captura', formatCaptureDateTime(ev));
            drawMetaField(
                col2X,
                metaY + 4,
                'Latitude / longitude',
                hasCoords ? `${formatCoordinate(ev.latitude)}° / ${formatCoordinate(ev.longitude)}°` : 'Não disponível'
            );

            const origLabel = hasCoords
                ? `${LOCATION_SOURCE_LABELS[ev.location_source] || 'Informada'}${
                      ev.horizontal_accuracy_m ? `; ± ${ev.horizontal_accuracy_m} m` : ''
                  }`
                : LOCATION_SOURCE_LABELS[ev.location_source] || 'Não disponível';

            drawMetaField(col1X, metaY + 12, 'Origem / precisão horizontal', origLabel);
            drawMetaField(
                col2X,
                metaY + 12,
                'Referencial / posição',
                hasCoords ? `WGS 84 (EPSG:4326); ${isRef ? 'referência geral' : 'posição da captura'}` : 'Não aplicável'
            );

            drawMetaField(col1X, metaY + 20, 'Agente / registro', ev.captured_by_name || agentName || '---');

            if (hasCoords && allowExternalMapLink) {
                doc.setFont('helvetica', 'bold');
                doc.setFontSize(7.5);
                doc.setTextColor(100, 116, 139);
                doc.text('LOCALIZAÇÃO', col2X, metaY + 20);
                doc.setTextColor(29, 78, 216);
                doc.setFontSize(8.5);
                doc.textWithLink('Abrir mapa (WGS 84)', col2X, metaY + 23.5, {
                    url: `https://www.openstreetmap.org/?mlat=${ev.latitude}&mlon=${ev.longitude}#map=18/${ev.latitude}/${ev.longitude}`,
                });
            } else {
                drawMetaField(col2X, metaY + 20, 'Localização', hasCoords ? 'Link restrito' : 'Não disponível');
            }

            y += cardH + 5;
        }
    }

    // Bloco de integridade, QR Code de verificação e assinatura no final (sem cortar)
    const verifyBaseUrl = typeof window !== 'undefined' && window.location?.origin
        ? window.location.origin
        : 'https://www.sigerd.app';
    const verifyUrl = verificationCode ? `${verifyBaseUrl}/verificar/${verificationCode}` : null;
    const qrDataUrl = verifyUrl ? renderQrCodeDataUrl(verifyUrl, 5, 2) : null;

    if (y + 32 > A4_HEIGHT_MM - MARGIN_BOTTOM_MM) {
        doc.addPage();
        y = drawPageHeader(false);
    }
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(203, 213, 225);
    doc.rect(MARGIN_X_MM, y, CONTENT_WIDTH_MM, 26, 'FD');

    const textWidthLimit = qrDataUrl ? CONTENT_WIDTH_MM - 30 : CONTENT_WIDTH_MM - 6;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(11, 31, 58);
    doc.text('MANIFESTO DE INTEGRIDADE E VERIFICAÇÃO DOCUMENTAL', MARGIN_X_MM + 3, y + 5.5);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(51, 65, 85);
    doc.text(
        `Código: ${verificationCode || 'RASCUNHO-LOCAL'} | Versão: v${versionNumber} | Status: ${
            failedEvidences.length > 0 ? 'INCOMPLETO' : 'EMITIDO'
        }`,
        MARGIN_X_MM + 3,
        y + 10.5
    );
    if (manifestSha256) {
        doc.setFont('courier', 'normal');
        doc.setFontSize(7);
        const shaLines = doc.splitTextToSize(`SHA-256 Manifesto: ${manifestSha256}`, textWidthLimit);
        doc.text(shaLines, MARGIN_X_MM + 3, y + 15.5);
    }
    if (verifyUrl) {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7.5);
        doc.setTextColor(29, 78, 216);
        doc.textWithLink('Verificar autenticidade online', MARGIN_X_MM + 3, y + 23, { url: verifyUrl });
    }
    if (qrDataUrl) {
        doc.addImage(qrDataUrl, 'PNG', A4_WIDTH_MM - MARGIN_X_MM - 23, y + 2, 21, 21);
    }

    // Rodapé Página X de Y em todas as páginas (substitui rodapé do navegador)
    const totalPages = doc.getNumberOfPages();
    for (let p = 1; p <= totalPages; p++) {
        doc.setPage(p);
        doc.setDrawColor(203, 213, 225);
        doc.line(MARGIN_X_MM, A4_HEIGHT_MM - 12, A4_WIDTH_MM - MARGIN_X_MM, A4_HEIGHT_MM - 12);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8);
        doc.setTextColor(100, 116, 139);
        doc.text(`${municipioNome} • ${orgaoNome}`, MARGIN_X_MM, A4_HEIGHT_MM - 7.5);
        doc.text(`Página ${p} de ${totalPages} • v${versionNumber}`, A4_WIDTH_MM - MARGIN_X_MM, A4_HEIGHT_MM - 7.5, {
            align: 'right',
        });
    }

    return {
        doc,
        arrayBuffer: doc.output('arraybuffer'),
        totalPages,
        evidencesCount: preflightResults.length,
        incomplete: failedEvidences.length > 0,
    };
}
