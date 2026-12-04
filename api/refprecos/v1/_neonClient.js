import pg from 'pg';

const { Pool } = pg;

const pools = new Map();

export const NEON_BANKS = {
    SINAPI: {
        envKey: 'NEON_SINAPI_URL',
        label: 'SINAPI (Caixa / IBGE)',
        tables: {
            catalogs: 'reference_catalogs',
            prices: 'reference_prices',
            master: 'reference_items_master',
            compositionItems: 'reference_composition_items',
        },
    },
    DER_ES_ROD: {
        envKey: 'NEON_DER_RODOVIAS_URL',
        label: 'DER-ES Rodovias',
        tables: {
            catalogs: 'der_rodovias_catalogs',
            prices: 'der_rodovias_prices',
            master: 'reference_items_master',
            compositionItems: 'der_rodovias_composition_items',
        },
    },
    DER_ES_EDIF: {
        envKey: 'NEON_DER_EDIFICACOES_URL',
        label: 'DER-ES Edificações',
        tables: {
            catalogs: 'reference_catalogs',
            prices: 'reference_prices',
            master: 'reference_items_master',
            compositionItems: 'reference_composition_items',
        },
    },
    SICRO: {
        envKey: 'NEON_SICRO_URL',
        label: 'SICRO (DNIT)',
        tables: {
            catalogs: 'reference_catalogs',
            prices: 'reference_prices',
            master: 'reference_items_master',
            compositionItems: 'reference_composition_items',
        },
    },
    ORSE: {
        envKey: 'NEON_ORSE_URL',
        label: 'ORSE',
        tables: {
            catalogs: 'reference_catalogs',
            prices: 'reference_prices',
            master: 'reference_items_master',
            compositionItems: 'reference_composition_items',
        },
    },
};

function getPool(bankKey) {
    const config = NEON_BANKS[bankKey];
    if (!config) {
        throw new Error(`Banco referencial desconhecido: ${bankKey}`);
    }
    const connStr = process.env[config.envKey];
    if (!connStr) {
        throw new Error(`Variável de ambiente ${config.envKey} não configurada.`);
    }
    if (!pools.has(bankKey)) {
        pools.set(
            bankKey,
            new Pool({
                connectionString: connStr,
                max: 3,
                idleTimeoutMillis: 15000,
                connectionTimeoutMillis: 8000,
            })
        );
    }
    return { pool: pools.get(bankKey), config };
}

/**
 * Consulta itens/preços sob demanda em um dos 5 bancos Neon externos (somente leitura).
 */
export async function consultarItensNeon({ banco, busca = '', codigo = '', limit = 30 }) {
    const { pool, config } = getPool(banco);
    const safeLimit = Math.min(Math.max(Number(limit) || 30, 1), 100);
    const masterTable = config.tables.master;

    const params = [];
    const where = [];

    if (codigo) {
        params.push(codigo.trim());
        where.push(`code ILIKE $${params.length}`);
    }
    if (busca) {
        params.push(`%${busca.trim()}%`);
        where.push(`(code ILIKE $${params.length} OR description ILIKE $${params.length})`);
    }

    const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
    params.push(safeLimit);

    const sql = `
        SELECT id, bank_name, code, type, description, unit,
               current_price::text AS current_price,
               current_base_date, current_is_desonerado, status,
               last_seen_base_date
        FROM public.${masterTable}
        ${whereSql}
        ORDER BY code ASC
        LIMIT $${params.length}
    `;

    const result = await pool.query(sql, params);
    return {
        banco,
        label: config.label,
        itens: result.rows,
    };
}

/**
 * Consulta itens filhos de uma composição no Neon (quando disponível).
 */
export async function consultarComposicaoNeon({ banco, parentCode }) {
    const { pool, config } = getPool(banco);
    const compTable = config.tables.compositionItems;
    const catTable = config.tables.catalogs;

    const sql = `
        SELECT ci.parent_code, ci.child_code, ci.description, ci.unit,
               ci.quantity::text AS quantity, ci.price::text AS price, ci.type,
               c.base_date, c.is_desonerado, c.description AS catalog_description
        FROM public.${compTable} ci
        JOIN public.${catTable} c ON c.id = ci.catalog_id
        WHERE ci.parent_code = $1 AND c.is_active = true
        ORDER BY ci.type, ci.child_code
        LIMIT 200
    `;
    const result = await pool.query(sql, [parentCode.trim()]);
    return {
        banco,
        parentCode,
        itens: result.rows,
    };
}
