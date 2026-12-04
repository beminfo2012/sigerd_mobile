/**
 * Aritmética monetária determinística sem ponto flutuante (NUMERIC / BigInt).
 * Escala interna de 8 casas decimais para cálculos intermediários e
 * arredondamento meio para cima (ROUND_HALF_UP) na saída.
 */

const INTERNAL_SCALE = 8;
const SCALE_FACTOR = 10n ** BigInt(INTERNAL_SCALE);

/**
 * Converte string/number/BigInt para inteiro escalado (10^8).
 * Aceita formato brasileiro ("1.234,56") ou padrão ("1234.56").
 */
export function parseDecimalToScaled(value) {
    if (value === null || value === undefined || value === '') {
        throw new Error('Valor numérico ausente.');
    }
    if (typeof value === 'bigint') {
        return value * SCALE_FACTOR;
    }
    let str = String(value).trim();
    if (!str) throw new Error('Valor numérico vazio.');

    // Normaliza formato PT-BR quando houver vírgula decimal
    if (str.includes(',')) {
        str = str.replace(/\./g, '').replace(',', '.');
    }

    if (!/^-?\d+(\.\d+)?$/.test(str)) {
        throw new Error(`Valor numérico inválido: "${value}"`);
    }

    const negative = str.startsWith('-');
    const unsigned = negative ? str.slice(1) : str;
    const [intPart, fracPart = ''] = unsigned.split('.');
    const paddedFrac = (fracPart + '0'.repeat(INTERNAL_SCALE + 1)).slice(0, INTERNAL_SCALE + 1);
    const mainFrac = paddedFrac.slice(0, INTERNAL_SCALE);
    const guardDigit = Number(paddedFrac[INTERNAL_SCALE]);

    let scaled = BigInt(intPart) * SCALE_FACTOR + BigInt(mainFrac);
    if (guardDigit >= 5) {
        scaled += 1n;
    }
    return negative ? -scaled : scaled;
}

/**
 * Arredonda um inteiro escalado (10^8) para N casas decimais usando ROUND_HALF_UP,
 * mantendo o resultado na escala interna (10^8) para composição segura.
 */
export function roundScaledHalfUp(scaled, decimals = 2) {
    if (decimals < 0 || decimals > INTERNAL_SCALE) {
        throw new Error(`Casas decimais inválidas: ${decimals}`);
    }
    const dropDigits = INTERNAL_SCALE - decimals;
    if (dropDigits === 0) return scaled;

    const divisor = 10n ** BigInt(dropDigits);
    const negative = scaled < 0n;
    const abs = negative ? -scaled : scaled;
    const quotient = abs / divisor;
    const remainder = abs % divisor;
    const half = divisor / 2n;

    const rounded = (remainder >= half ? quotient + 1n : quotient) * divisor;
    return negative ? -rounded : rounded;
}

/**
 * Formata inteiro escalado (10^8) para string decimal fixa (ex.: "12160.00").
 */
export function formatScaled(scaled, decimals = 2) {
    const rounded = roundScaledHalfUp(scaled, decimals);
    const negative = rounded < 0n;
    const abs = negative ? -rounded : rounded;
    const dropDigits = INTERNAL_SCALE - decimals;
    const unitVal = abs / (10n ** BigInt(dropDigits));
    const factor = 10n ** BigInt(decimals);
    const intPart = unitVal / factor;
    if (decimals === 0) {
        return `${negative ? '-' : ''}${intPart.toString()}`;
    }
    const fracPart = (unitVal % factor).toString().padStart(decimals, '0');
    return `${negative ? '-' : ''}${intPart.toString()}.${fracPart}`;
}

/**
 * Multiplica dois valores decimais e retorna inteiro escalado (10^8).
 */
export function multiplyDecimal(a, b) {
    const sa = typeof a === 'bigint' ? a : parseDecimalToScaled(a);
    const sb = typeof b === 'bigint' ? b : parseDecimalToScaled(b);
    const prod = sa * sb;
    const negative = prod < 0n;
    const abs = negative ? -prod : prod;
    const q = abs / SCALE_FACTOR;
    const r = abs % SCALE_FACTOR;
    const rounded = r >= SCALE_FACTOR / 2n ? q + 1n : q;
    return negative ? -rounded : rounded;
}

/**
 * Soma um array de valores decimais (strings, numbers ou BigInt escalado).
 */
export function sumDecimals(values) {
    return values.reduce((acc, v) => {
        const sv = typeof v === 'bigint' ? v : parseDecimalToScaled(v);
        return acc + sv;
    }, 0n);
}

/**
 * Converte string/number para número decimal seguro de 2 ou 4 casas (string) para persistência NUMERIC.
 */
export function toNumericString(value, decimals = 4) {
    const scaled = typeof value === 'bigint' ? value : parseDecimalToScaled(value);
    return formatScaled(scaled, decimals);
}
