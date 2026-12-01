import React from 'react';

const formatCurrencyBRL = (val) => {
    if (val === '' || val === null || val === undefined) return '';
    const num = Number(val);
    if (Number.isNaN(num)) return '';
    return num.toLocaleString('pt-BR', {
        style: 'currency',
        currency: 'BRL',
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
    });
};

/**
 * Campo de entrada monetária (BRL) com máscara automática de moeda e separador de milhar.
 * Exibe formatado ("R$ 1.234,56") e devolve valor numérico limpo (ou '' se vazio) no onChange.
 */
const CurrencyInput = ({
    value,
    onChange,
    disabled = false,
    placeholder = 'R$ 0,00',
    className = '',
    allowEmpty = true,
}) => {
    const displayValue = formatCurrencyBRL(value);

    const handleChange = (e) => {
        const digits = String(e.target.value || '').replace(/\D/g, '');
        if (!digits) {
            onChange(allowEmpty ? '' : 0);
            return;
        }
        const cents = parseInt(digits, 10);
        if (Number.isNaN(cents)) {
            onChange(allowEmpty ? '' : 0);
            return;
        }
        const numericValue = Number((cents / 100).toFixed(2));
        onChange(numericValue);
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
};

export default CurrencyInput;
