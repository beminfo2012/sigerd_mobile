/**
 * Gerador leve de QR Code (Byte mode, ECC-L, Versões 1 a 6 até 134 bytes) sem dependências externas.
 * Permite embutir QR Code escaneável no PDF A4 e na visualização offline.
 */

const EXP = new Uint8Array(512);
const LOG = new Uint8Array(256);
(() => {
    let x = 1;
    for (let i = 0; i < 255; i++) {
        EXP[i] = x;
        LOG[x] = i;
        x <<= 1;
        if (x & 0x100) x ^= 0x11d;
    }
    for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
})();

function gfMul(a, b) {
    if (a === 0 || b === 0) return 0;
    return EXP[LOG[a] + LOG[b]];
}

function rsGeneratorPoly(ecLen) {
    let poly = [1];
    for (let i = 0; i < ecLen; i++) {
        const next = new Array(poly.length + 1).fill(0);
        const factor = EXP[i];
        for (let j = 0; j < poly.length; j++) {
            next[j] ^= poly[j];
            next[j + 1] ^= gfMul(poly[j], factor);
        }
        poly = next;
    }
    return poly;
}

function rsEncode(data, ecLen) {
    const gen = rsGeneratorPoly(ecLen);
    const res = new Uint8Array(data.length + ecLen);
    res.set(data);
    for (let i = 0; i < data.length; i++) {
        const coef = res[i];
        if (coef !== 0) {
            for (let j = 0; j < gen.length; j++) {
                res[i + j] ^= gfMul(gen[j], coef);
            }
        }
    }
    return res.slice(data.length);
}

// Versões 1..6 ECC-L (1 bloco para 1..3, 2 blocos para 4..6)
const VERSION_SPEC = {
    1: { size: 21, totalCodewords: 26, dataCodewords: 19, ecPerBlock: 7, blocks: 1, align: [] },
    2: { size: 25, totalCodewords: 44, dataCodewords: 34, ecPerBlock: 10, blocks: 1, align: [6, 18] },
    3: { size: 29, totalCodewords: 70, dataCodewords: 55, ecPerBlock: 15, blocks: 1, align: [6, 22] },
    4: { size: 33, totalCodewords: 100, dataCodewords: 80, ecPerBlock: 20, blocks: 1, align: [6, 26] },
    5: { size: 37, totalCodewords: 134, dataCodewords: 108, ecPerBlock: 26, blocks: 1, align: [6, 30] },
    6: { size: 41, totalCodewords: 172, dataCodewords: 136, ecPerBlock: 18, blocks: 2, align: [6, 34] },
};

function chooseVersion(byteLen) {
    for (let v = 1; v <= 6; v++) {
        const cap = VERSION_SPEC[v].dataCodewords - 2; // 4 bits mode + 8 bits len + 4 bits term
        if (byteLen <= cap) return v;
    }
    return 6;
}

export function buildQrMatrix(text) {
    const bytes = new TextEncoder().encode(String(text || ''));
    const version = chooseVersion(bytes.length);
    const spec = VERSION_SPEC[version];
    const maxBytes = spec.dataCodewords - 2;
    const payload = bytes.slice(0, maxBytes);

    // 1. Bitstream: Mode 0100 (Byte), Count (8 bits), Data, Terminator, Pad
    const bits = [];
    const pushBits = (val, len) => {
        for (let i = len - 1; i >= 0; i--) bits.push((val >> i) & 1);
    };
    pushBits(0b0100, 4);
    pushBits(payload.length, 8);
    for (const b of payload) pushBits(b, 8);
    pushBits(0, Math.min(4, spec.dataCodewords * 8 - bits.length));
    while (bits.length % 8 !== 0) bits.push(0);

    const dataCw = [];
    for (let i = 0; i < bits.length; i += 8) {
        let byte = 0;
        for (let j = 0; j < 8; j++) byte = (byte << 1) | bits[i + j];
        dataCw.push(byte);
    }
    const padBytes = [0xec, 0x11];
    let pIdx = 0;
    while (dataCw.length < spec.dataCodewords) {
        dataCw.push(padBytes[pIdx % 2]);
        pIdx++;
    }

    // 2. ECC blocks & interleaving
    const blockSize = Math.floor(spec.dataCodewords / spec.blocks);
    const dataBlocks = [];
    const ecBlocks = [];
    for (let b = 0; b < spec.blocks; b++) {
        const slice = new Uint8Array(dataCw.slice(b * blockSize, (b + 1) * blockSize));
        dataBlocks.push(slice);
        ecBlocks.push(rsEncode(slice, spec.ecPerBlock));
    }
    const finalCw = [];
    for (let i = 0; i < blockSize; i++) {
        for (let b = 0; b < spec.blocks; b++) finalCw.push(dataBlocks[b][i]);
    }
    for (let i = 0; i < spec.ecPerBlock; i++) {
        for (let b = 0; b < spec.blocks; b++) finalCw.push(ecBlocks[b][i]);
    }

    // 3. Matrix initialization
    const n = spec.size;
    const matrix = Array.from({ length: n }, () => new Int8Array(n).fill(-1));
    const isFunc = Array.from({ length: n }, () => new Uint8Array(n));

    const setMod = (r, c, val, fn = true) => {
        if (r < 0 || r >= n || c < 0 || c >= n) return;
        matrix[r][c] = val ? 1 : 0;
        if (fn) isFunc[r][c] = 1;
    };

    const drawFinder = (r0, c0) => {
        for (let dr = -1; dr <= 7; dr++) {
            for (let dc = -1; dc <= 7; dc++) {
                const r = r0 + dr;
                const c = c0 + dc;
                if (r < 0 || r >= n || c < 0 || c >= n) continue;
                const inOuter = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
                const isBorder = dr === 0 || dr === 6 || dc === 0 || dc === 6;
                const isInner = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
                setMod(r, c, inOuter && (isBorder || isInner), true);
            }
        }
    };

    drawFinder(0, 0);
    drawFinder(0, n - 7);
    drawFinder(n - 7, 0);

    // Alignment pattern
    if (spec.align.length >= 2) {
        const cr = spec.align[1];
        const cc = spec.align[1];
        for (let dr = -2; dr <= 2; dr++) {
            for (let dc = -2; dc <= 2; dc++) {
                const dark = Math.abs(dr) === 2 || Math.abs(dc) === 2 || (dr === 0 && dc === 0);
                setMod(cr + dr, cc + dc, dark, true);
            }
        }
    }

    // Timing patterns
    for (let i = 8; i < n - 8; i++) {
        setMod(6, i, i % 2 === 0, true);
        setMod(i, 6, i % 2 === 0, true);
    }

    // Dark module & reserve format info
    setMod(n - 8, 8, 1, true);
    for (let i = 0; i < 9; i++) {
        if (i !== 6) {
            isFunc[8][i] = 1;
            isFunc[i][8] = 1;
        }
    }
    for (let i = 0; i < 8; i++) {
        isFunc[8][n - 1 - i] = 1;
        isFunc[n - 1 - i][8] = 1;
    }

    // 4. Data placement (zigzag)
    const allBits = [];
    for (const cw of finalCw) {
        for (let i = 7; i >= 0; i--) allBits.push((cw >> i) & 1);
    }
    let bitIdx = 0;
    let up = true;
    for (let col = n - 1; col >= 1; col -= 2) {
        if (col === 6) col--;
        for (let i = 0; i < n; i++) {
            const row = up ? n - 1 - i : i;
            for (let dc = 0; dc < 2; dc++) {
                const c = col - dc;
                if (!isFunc[row][c]) {
                    const bit = bitIdx < allBits.length ? allBits[bitIdx++] : 0;
                    // Mask 0: (row + c) % 2 === 0
                    const masked = bit ^ ((row + c) % 2 === 0 ? 1 : 0);
                    matrix[row][c] = masked;
                }
            }
        }
        up = !up;
    }

    // 5. Format info for ECC-L (01) + Mask 0 (000) -> 01000 -> BCH 15-bit: 111011111000100
    const fmt = 0b111011111000100;
    for (let i = 0; i < 6; i++) setMod(8, i, (fmt >> (14 - i)) & 1, true);
    setMod(8, 7, (fmt >> 8) & 1, true);
    setMod(8, 8, (fmt >> 7) & 1, true);
    setMod(7, 8, (fmt >> 6) & 1, true);
    for (let i = 0; i < 6; i++) setMod(5 - i, 8, (fmt >> (5 - i)) & 1, true);

    for (let i = 0; i < 8; i++) setMod(8, n - 1 - i, (fmt >> i) & 1, true);
    for (let i = 0; i < 7; i++) setMod(n - 7 + i, 8, (fmt >> (14 - i)) & 1, true);

    return matrix;
}

/**
 * Renderiza o QR Code como DataURL PNG para uso direto em <img> ou jsPDF.
 */
export function renderQrCodeDataUrl(text, modulePx = 6, quietZone = 2) {
    if (typeof document === 'undefined') return null;
    const matrix = buildQrMatrix(text);
    const n = matrix.length;
    const total = (n + quietZone * 2) * modulePx;
    const canvas = document.createElement('canvas');
    canvas.width = total;
    canvas.height = total;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, total, total);
    ctx.fillStyle = '#0F172A';
    for (let r = 0; r < n; r++) {
        for (let c = 0; c < n; c++) {
            if (matrix[r][c] === 1) {
                ctx.fillRect((c + quietZone) * modulePx, (r + quietZone) * modulePx, modulePx, modulePx);
            }
        }
    }
    return canvas.toDataURL('image/png');
}
