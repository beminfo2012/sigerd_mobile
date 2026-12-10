import React, { useState, useEffect } from 'react';

/**
 * Exibe a logo do cliente (Defesa Civil ou Município) nos relatórios.
 * Quando não houver logo lançada ou ocorrer erro de carregamento, exibe apenas o texto padrão.
 */
export default function ReportLogo({
    slot = 'defesa',
    src = null,
    className = 'h-[85px] w-auto object-contain',
    fallbackClassName = '',
}) {
    const [failed, setFailed] = useState(false);

    useEffect(() => {
        setFailed(false);
    }, [src]);

    const label = slot === 'municipio' ? '(Logo Município)' : '(Logo Defesa)';
    const alt = slot === 'municipio' ? 'Logo Município' : 'Logo Defesa Civil';

    if (!src || failed) {
        return (
            <span
                className={`inline-flex items-center justify-center text-[11px] font-bold text-slate-500 text-center px-2 py-1 border border-dashed border-slate-300 rounded ${fallbackClassName}`}
            >
                {label}
            </span>
        );
    }

    return (
        <img
            src={src}
            alt={alt}
            className={className}
            onError={() => setFailed(true)}
        />
    );
}
