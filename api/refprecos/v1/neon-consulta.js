import { consultarItensNeon, consultarComposicaoNeon, NEON_BANKS } from './_neonClient.js';
import { setCorsHeaders, SCHEMA_VERSION } from './health.js';

export default async function handler(request, response) {
    setCorsHeaders(response);
    if (request.method === 'OPTIONS') return response.status(200).end();
    if (request.method !== 'GET') {
        return response.status(405).json({ error: 'Método não permitido. Use GET.' });
    }

    const { banco = 'SINAPI', busca = '', codigo = '', composicao = '', limit = '30' } = request.query || {};

    if (!NEON_BANKS[banco]) {
        return response.status(400).json({
            error: `Banco inválido: "${banco}". Opções: ${Object.keys(NEON_BANKS).join(', ')}.`,
        });
    }

    try {
        if (composicao && codigo) {
            const data = await consultarComposicaoNeon({ banco, parentCode: codigo });
            return response.status(200).json({ schema_version: SCHEMA_VERSION, ...data });
        }

        const data = await consultarItensNeon({ banco, busca, codigo, limit });
        return response.status(200).json({ schema_version: SCHEMA_VERSION, ...data });
    } catch (err) {
        console.error('[refprecos/neon-consulta]', err.message);
        return response.status(503).json({
            error: 'Não foi possível consultar o banco referencial externo no momento.',
            detalhe: err.message,
        });
    }
}
