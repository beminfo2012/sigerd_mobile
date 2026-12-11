import pg from 'pg';
import { createClient } from '@supabase/supabase-js';
import { totalizarPorNatureza } from '../src/services/refprecos/totalizador.js';

const { Pool } = pg;
const pools = new Map();

export const SCHEMA_VERSION = '1.0.0';

function gerarCorrelationId() {
    return `ref-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function sendJsonError(response, status, errorCode, message, { correlationId = gerarCorrelationId(), detalhe = null, fonte = null } = {}) {
    console.error(`[refprecos][${correlationId}][${errorCode}] ${message}`, detalhe || '');
    return response.status(status).json({
        error: message,
        error_code: errorCode,
        correlation_id: correlationId,
        ...(fonte ? { fonte } : {}),
        ...(detalhe ? { detalhe } : {}),
    });
}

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

export const OPENAPI_SPEC = {
    openapi: '3.0.3',
    info: {
        title: 'SIGERD — API do Módulo de Referenciais de Preços e Composições',
        version: SCHEMA_VERSION,
        description: 'Contrato versionado (/api/refprecos/v1) desacoplado do REDAP.',
    },
    servers: [{ url: '/api/refprecos/v1' }],
    paths: {
        '/health': { get: { summary: 'Status e versão do schema do módulo' } },
        '/contrato': { get: { summary: 'Especificação OpenAPI do contrato vigente' } },
        '/referenciais': { get: { summary: 'Listar referenciais ativos e históricos (com RLS por tenant)' } },
        '/composicoes': { get: { summary: 'Listar ou detalhar composições do catálogo' } },
        '/parametros': { get: { summary: 'Consultar parâmetros técnicos (empolamento, BDI, índices, custo-hora)' } },
        '/valoracoes': { get: { summary: 'Consultar valorações por origem externa e totais por natureza' } },
        '/valoracoes-memoria': { get: { summary: 'Obter memória de cálculo e snapshot de uma valoração' } },
        '/promocoes': { get: { summary: 'Listar promoções de composições municipais a padrão' } },
        '/neon-consulta': { get: { summary: 'Consultar insumos/composições sob demanda nos bancos Neon' } },
    },
};

function setCorsHeaders(response) {
    response.setHeader('Access-Control-Allow-Credentials', true);
    response.setHeader('Access-Control-Allow-Origin', '*');
    response.setHeader('Access-Control-Allow-Methods', 'GET,OPTIONS,POST,PATCH,PUT');
    response.setHeader(
        'Access-Control-Allow-Headers',
        'Authorization, X-CSRF-Token, X-Requested-With, Accept, Content-Type'
    );
}

function getSupabaseForRequest(request) {
    const url = process.env.VITE_SUPABASE_URL || 'https://flsppiyjmcrjqulosrqs.supabase.co';
    const key = process.env.VITE_SUPABASE_ANON_KEY || '';
    const authHeader = request.headers?.authorization || '';
    return createClient(url, key, {
        global: { headers: authHeader ? { Authorization: authHeader } : {} },
    });
}

function getNeonPool(bankKey) {
    const config = NEON_BANKS[bankKey];
    if (!config) {
        const err = new Error(`Banco referencial desconhecido: ${bankKey}`);
        err.code = 'INVALID_BANK';
        err.status = 400;
        throw err;
    }
    const connStr = process.env[config.envKey];
    if (!connStr) {
        const err = new Error(`Fonte ${config.label} não configurada neste ambiente (variável ${config.envKey} ausente).`);
        err.code = 'MISSING_CONFIG';
        err.status = 503;
        throw err;
    }
    if (!pools.has(bankKey)) {
        pools.set(
            bankKey,
            new Pool({ connectionString: connStr, max: 3, idleTimeoutMillis: 15000, connectionTimeoutMillis: 8000 })
        );
    }
    return { pool: pools.get(bankKey), config };
}

function listarStatusFontesNeon() {
    return Object.entries(NEON_BANKS).map(([id, cfg]) => ({
        id,
        label: cfg.label,
        envKey: cfg.envKey,
        configured: Boolean(process.env[cfg.envKey]),
    }));
}

export default async function handler(request, response) {
    const correlationId = gerarCorrelationId();
    try {
        setCorsHeaders(response);
        if (request.method === 'OPTIONS') return response.status(200).end();

        const query = request.query || {};
        const endpoint = String(query.endpoint || 'health').replace(/^\/+/, '');

        if (endpoint === 'health') {
            return response.status(200).json({
                status: 'ok',
                module: 'refprecos',
                schema_version: SCHEMA_VERSION,
                timestamp: new Date().toISOString(),
                fontes_neon: listarStatusFontesNeon(),
            });
        }

        if (endpoint === 'contrato') {
            return response.status(200).json(OPENAPI_SPEC);
        }

        if (endpoint === 'neon-fontes') {
            return response.status(200).json({
                schema_version: SCHEMA_VERSION,
                fontes: listarStatusFontesNeon(),
            });
        }

        if (endpoint === 'neon-consulta') {
            const {
                banco = 'SINAPI',
                busca = '',
                codigo = '',
                composicao = '',
                competencia = '',
                regime = '',
                uf = '',
                limit = '30',
            } = query;
            if (!NEON_BANKS[banco]) {
                return sendJsonError(response, 400, 'INVALID_BANK', `Banco inválido: "${banco}".`, { correlationId, fonte: banco });
            }
            try {
                const { pool, config } = getNeonPool(banco);
                if (composicao && codigo) {
                    const sql = `
                        SELECT ci.parent_code, ci.child_code, ci.description, ci.unit,
                               ci.quantity::text AS quantity, ci.price::text AS price, ci.type,
                               c.base_date, c.is_desonerado, c.description AS catalog_description
                        FROM public.${config.tables.compositionItems} ci
                        JOIN public.${config.tables.catalogs} c ON c.id = ci.catalog_id
                        WHERE ci.parent_code = $1 AND c.is_active = true
                        ORDER BY ci.type, ci.child_code
                        LIMIT 200
                    `;
                    const r = await pool.query(sql, [codigo.trim()]);
                    return response.status(200).json({
                        schema_version: SCHEMA_VERSION,
                        banco,
                        label: config.label,
                        parentCode: codigo,
                        itens: r.rows,
                        fontes: listarStatusFontesNeon(),
                    });
                }

                const safeLimit = Math.min(Math.max(Number(limit) || 30, 1), 100);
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
                if (competencia) {
                    const compTrim = String(competencia).trim();
                    params.push(`${compTrim}%`);
                    where.push(`current_base_date::text ILIKE $${params.length}`);
                }
                if (regime === 'desonerado') {
                    where.push(`current_is_desonerado = true`);
                } else if (regime === 'nao_desonerado') {
                    where.push(`current_is_desonerado = false`);
                }

                const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
                params.push(safeLimit);
                const sql = `
                    SELECT id, bank_name, code, type, description, unit,
                           current_price::text AS current_price,
                           current_base_date, current_is_desonerado, status, last_seen_base_date
                    FROM public.${config.tables.master}
                    ${whereSql}
                    ORDER BY code ASC
                    LIMIT $${params.length}
                `;
                const r = await pool.query(sql, params);
                return response.status(200).json({
                    schema_version: SCHEMA_VERSION,
                    banco,
                    label: config.label,
                    filtros_aplicados: { busca, codigo, competencia, regime, uf },
                    itens: r.rows,
                    fontes: listarStatusFontesNeon(),
                });
            } catch (err) {
                if (err.code === 'MISSING_CONFIG' || err.code === 'INVALID_BANK') {
                    return sendJsonError(response, err.status || 503, err.code, err.message, { correlationId, fonte: banco });
                }
                return sendJsonError(
                    response,
                    503,
                    'SOURCE_UNAVAILABLE',
                    `Fonte ${NEON_BANKS[banco]?.label || banco} indisponível no momento.`,
                    { correlationId, fonte: banco, detalhe: err.message }
                );
            }
        }

    const client = getSupabaseForRequest(request);

    try {
        if (endpoint === 'referenciais') {
            let q = client.from('refprecos_referenciais').select('*').order('competencia', { ascending: false });
            if (query.situacao) q = q.eq('situacao', query.situacao);
            if (query.escopo) q = q.eq('escopo', query.escopo);
            const { data, error } = await q;
            if (error) return response.status(400).json({ error: error.message });
            return response.status(200).json({ schema_version: SCHEMA_VERSION, referenciais: data || [] });
        }

        if (endpoint === 'composicoes') {
            if (query.id) {
                const { data, error } = await client.from('refprecos_composicoes').select('*, itens:refprecos_composicao_itens(*)').eq('id', query.id).single();
                if (error) return response.status(404).json({ error: error.message });
                return response.status(200).json({ schema_version: SCHEMA_VERSION, composicao: data });
            }
            let q = client.from('refprecos_composicoes').select('*, itens:refprecos_composicao_itens(*)').order('grupo').order('codigo');
            if (query.grupo) q = q.eq('grupo', query.grupo);
            if (query.escopo) q = q.eq('escopo', query.escopo);
            if (query.situacao) q = q.eq('situacao', query.situacao);
            const { data, error } = await q;
            if (error) return response.status(400).json({ error: error.message });
            return response.status(200).json({ schema_version: SCHEMA_VERSION, composicoes: data || [] });
        }

        if (endpoint === 'parametros') {
            const [emp, bdi, ind, srv] = await Promise.all([
                client.from('refprecos_parametros_empolamento').select('*').order('material'),
                client.from('refprecos_parametros_encargos_bdi').select('*'),
                client.from('refprecos_indices_reajuste').select('*').order('nome'),
                client.from('refprecos_parametros_custo_hora_servidor').select('*'),
            ]);
            return response.status(200).json({
                schema_version: SCHEMA_VERSION,
                empolamento: emp.data || [],
                encargos_bdi: bdi.data || [],
                indices_reajuste: ind.data || [],
                custo_hora_servidor: srv.data || [],
            });
        }

        if (endpoint === 'valoracoes') {
            let q = client.from('refprecos_valoracoes').select('*').order('created_at', { ascending: false });
            if (query.origem_sistema) q = q.eq('origem_sistema', query.origem_sistema);
            if (query.origem_tipo) q = q.eq('origem_tipo', query.origem_tipo);
            if (query.origem_id) q = q.eq('origem_id', query.origem_id);
            if (query.natureza) q = q.eq('natureza', query.natureza);
            if (query.status_ciclo) q = q.eq('status_ciclo', query.status_ciclo);
            const { data, error } = await q;
            if (error) return response.status(400).json({ error: error.message });
            const valoracoes = data || [];
            return response.status(200).json({
                schema_version: SCHEMA_VERSION,
                valoracoes,
                totais_por_natureza: totalizarPorNatureza(valoracoes),
            });
        }

        if (endpoint === 'valoracoes-memoria') {
            if (!query.id) return response.status(400).json({ error: 'Parâmetro "id" obrigatório.' });
            const [valRes, memRes, snapRes] = await Promise.all([
                client.from('refprecos_valoracoes').select('*').eq('id', query.id).single(),
                client.from('refprecos_valoracao_memorias').select('*').eq('valoracao_id', query.id).maybeSingle(),
                client.from('refprecos_valoracao_snapshots').select('*').eq('valoracao_id', query.id).maybeSingle(),
            ]);
            if (valRes.error) return response.status(404).json({ error: valRes.error.message });
            return response.status(200).json({
                schema_version: SCHEMA_VERSION,
                valoracao: valRes.data,
                memoria: memRes.data?.memoria_json || null,
                alertas: memRes.data?.alertas_json || [],
                snapshot: snapRes.data || null,
            });
        }

        if (endpoint === 'promocoes') {
            let q = client.from('refprecos_promocoes_composicao').select('*').order('created_at', { ascending: false });
            if (query.status) q = q.eq('status', query.status);
            const { data, error } = await q;
            if (error) return response.status(400).json({ error: error.message });
            return response.status(200).json({ schema_version: SCHEMA_VERSION, promocoes: data || [] });
        }

        return sendJsonError(response, 404, 'NOT_FOUND', `Endpoint não encontrado: ${endpoint}`, { correlationId });
    } catch (err) {
        return sendJsonError(response, 500, 'INTERNAL_ERROR', 'Erro interno ao processar requisição.', { correlationId, detalhe: err.message });
    }
    } catch (fatalErr) {
        return sendJsonError(response, 500, 'INTERNAL_ERROR', 'Erro interno inesperado no servidor.', { correlationId, detalhe: fatalErr.message });
    }
}
