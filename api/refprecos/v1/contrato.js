import { setCorsHeaders, SCHEMA_VERSION } from './health.js';

export const OPENAPI_SPEC = {
    openapi: '3.0.3',
    info: {
        title: 'SIGERD — API do Módulo de Referenciais de Preços e Composições',
        version: SCHEMA_VERSION,
        description: 'Contrato versionado (/api/refprecos/v1) desacoplado do REDAP.',
    },
    servers: [{ url: '/api/refprecos/v1' }],
    paths: {
        '/health': {
            get: { summary: 'Status e versão do schema do módulo' },
        },
        '/contrato': {
            get: { summary: 'Especificação OpenAPI do contrato vigente' },
        },
        '/referenciais': {
            get: { summary: 'Listar referenciais ativos e históricos (com RLS por tenant)' },
        },
        '/neon-consulta': {
            get: {
                summary: 'Consultar insumos/composições sob demanda nos bancos Neon (SINAPI, DER-ES, SICRO, ORSE)',
                parameters: [
                    { name: 'banco', in: 'query', required: true, schema: { type: 'string', enum: ['SINAPI', 'DER_ES_ROD', 'DER_ES_EDIF', 'SICRO', 'ORSE'] } },
                    { name: 'busca', in: 'query', schema: { type: 'string' } },
                    { name: 'codigo', in: 'query', schema: { type: 'string' } },
                    { name: 'composicao', in: 'query', schema: { type: 'string' } },
                    { name: 'limit', in: 'query', schema: { type: 'integer', default: 30 } },
                ],
            },
        },
    },
};

export default async function handler(request, response) {
    setCorsHeaders(response);
    if (request.method === 'OPTIONS') return response.status(200).end();
    return response.status(200).json(OPENAPI_SPEC);
}
