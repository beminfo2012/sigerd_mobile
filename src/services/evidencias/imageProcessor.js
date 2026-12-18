import { ALLOWED_MIME_TYPES, DEFAULT_MAX_FILE_BYTES } from './evidenceTypes.js';

export const TRANSFORM_VERSION = 'clean-derivative-v2.0';

/**
 * Calcula hash SHA-256 hexadecimal de um ArrayBuffer/Uint8Array/Blob/string.
 */
export async function computeSha256Hex(input) {
    let buffer;
    if (input instanceof ArrayBuffer) {
        buffer = input;
    } else if (ArrayBuffer.isView(input)) {
        buffer = input.buffer.slice(input.byteOffset, input.byteOffset + input.byteLength);
    } else if (typeof Blob !== 'undefined' && input instanceof Blob) {
        buffer = await input.arrayBuffer();
    } else if (typeof input === 'string') {
        if (input.startsWith('data:')) {
            const base64 = input.split(',')[1] || '';
            const bin = atob(base64);
            const bytes = new Uint8Array(bin.length);
            for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
            buffer = bytes.buffer;
        } else {
            buffer = new TextEncoder().encode(input).buffer;
        }
    } else {
        throw new Error('Tipo de entrada não suportado para cálculo de SHA-256.');
    }

    const hashBuffer = await crypto.subtle.digest('SHA-256', buffer);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Valida tipo real pelos magic bytes do arquivo e limite de tamanho (CA-08).
 */
export async function validateEvidenceFile(file, options = {}) {
    const maxBytes = options.maxBytes || DEFAULT_MAX_FILE_BYTES;
    const allowedMimes = options.allowedMimes || ALLOWED_MIME_TYPES;

    if (!file) {
        return { valid: false, error: 'Nenhum arquivo informado.' };
    }

    if (file.size === 0) {
        return { valid: false, error: 'O arquivo selecionado está vazio (0 bytes).' };
    }

    if (file.size > maxBytes) {
        const maxMb = (maxBytes / (1024 * 1024)).toFixed(1);
        return {
            valid: false,
            error: `Arquivo excede o limite máximo permitido de ${maxMb} MB.`,
        };
    }

    const headerSlice = file.slice ? file.slice(0, 16) : file;
    const buf = new Uint8Array(await headerSlice.arrayBuffer());
    const detectedMime = detectMimeFromBytes(buf, file.type);

    if (!detectedMime || !allowedMimes.includes(detectedMime)) {
        return {
            valid: false,
            error: `Formato de arquivo inválido ou adulterado (${file.type || 'desconhecido'}). Envie apenas JPEG, PNG, WebP, HEIC ou PDF.`,
        };
    }

    return { valid: true, detectedMime, byteSize: file.size };
}

/**
 * Detecta MIME real a partir dos primeiros bytes (magic numbers).
 */
export function detectMimeFromBytes(bytes, declaredType = '') {
    if (!bytes || bytes.length < 4) return null;

    // JPEG: FF D8 FF
    if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
        return 'image/jpeg';
    }
    // PNG: 89 50 4E 47 0D 0A 1A 0A
    if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
        return 'image/png';
    }
    // PDF: %PDF (25 50 44 46)
    if (bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46) {
        return 'application/pdf';
    }
    // WebP: RIFF....WEBP
    if (
        bytes.length >= 12 &&
        bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
        bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50
    ) {
        return 'image/webp';
    }
    // HEIC/HEIF: ....ftypheic / ftypheif / ftypmif1
    if (bytes.length >= 12 && bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70) {
        const brand = String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]).toLowerCase();
        if (brand.startsWith('hei') || brand === 'mif1') {
            return 'image/heic';
        }
    }

    // Não confia cegamente em declaredType quando bytes não batem
    if (declaredType && bytes.length === 0) return declaredType;
    return null;
}

/**
 * Gera derivada limpa (SEM tarja preta, SEM texto sobreposto na foto)
 * preservando proporção original, orientação e alvo de 200-300 ppi para A4.
 */
export async function generateCleanDerivative(dataUrlOrBlob, options = {}) {
    const {
        maxDimension = 1600, // ~250 ppi em meia página A4
        thumbMaxDimension = 420,
        quality = 0.86,
        thumbQuality = 0.78,
    } = options;

    const srcUrl = typeof dataUrlOrBlob === 'string'
        ? dataUrlOrBlob
        : URL.createObjectURL(dataUrlOrBlob);

    const shouldRevoke = typeof dataUrlOrBlob !== 'string';

    try {
        const img = await new Promise((resolve, reject) => {
            const image = new Image();
            image.onload = () => resolve(image);
            image.onerror = (err) => reject(err);
            image.src = srcUrl;
        });

        const origWidth = img.naturalWidth || img.width;
        const origHeight = img.naturalHeight || img.height;

        const renderScaled = (maxDim, q) => {
            let scale = 1;
            if (origWidth >= origHeight && origWidth > maxDim) {
                scale = maxDim / origWidth;
            } else if (origHeight > origWidth && origHeight > maxDim) {
                scale = maxDim / origHeight;
            }
            // Evita upscaling inútil
            if (scale > 1) scale = 1;

            const w = Math.max(1, Math.round(origWidth * scale));
            const h = Math.max(1, Math.round(origHeight * scale));

            const canvas = document.createElement('canvas');
            canvas.width = w;
            canvas.height = h;
            const ctx = canvas.getContext('2d');
            ctx.fillStyle = '#FFFFFF';
            ctx.fillRect(0, 0, w, h);
            ctx.drawImage(img, 0, 0, w, h);
            return {
                dataUrl: canvas.toDataURL('image/jpeg', q),
                width: w,
                height: h,
            };
        };

        const derivative = renderScaled(maxDimension, quality);
        const thumbnail = renderScaled(thumbMaxDimension, thumbQuality);
        const derivativeSha256 = await computeSha256Hex(derivative.dataUrl);

        return {
            width: origWidth,
            height: origHeight,
            derivativeDataUrl: derivative.dataUrl,
            derivativeWidth: derivative.width,
            derivativeHeight: derivative.height,
            derivativeSha256,
            thumbDataUrl: thumbnail.dataUrl,
            transformVersion: TRANSFORM_VERSION,
        };
    } finally {
        if (shouldRevoke) {
            URL.revokeObjectURL(srcUrl);
        }
    }
}
