import React from 'react';

export function formatDecimalBR(val) {
    if (val === '' || val === null || val === undefined) return '';
    const num = Number(val);
    if (Number.isNaN(num)) return '';
    return num.toLocaleString('pt-BR', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
    });
}

/**
 * Input numérico com máscara automática brasileira em tempo real:
 * separador de milhar (.) e 2 casas decimais (,00).
 * Ex.: digitar "1000" -> "10,00"; "100000" -> "1.000,00".
 */
export default function DecimalMaskInput({
    value,
    onChange,
    disabled = false,
    placeholder = '0,00',
    className = '',
    allowEmpty = true,
}) {
    const displayValue = formatDecimalBR(value);

    const handleChange = (e) => {
        const digits = String(e.target.value || '').replace(/\D/g, '');
        if (!digits) {
            onChange(allowEmpty ? '' : '0.00');
            return;
        }
        const cents = parseInt(digits, 10);
        if (Number.isNaN(cents)) {
            onChange(allowEmpty ? '' : '0.00');
            return;
        }
        onChange((cents / 100).toFixed(2));
    };

    return (
        <input
            type="text"
            inputMode="numeric"
            disabled={disabled}
            placeholder={placeholder}
            value={displayValue}
            onChange={handleChange}
            className={className}
        />
    );
}
