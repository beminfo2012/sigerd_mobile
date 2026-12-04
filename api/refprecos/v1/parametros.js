import { createClient } from '@supabase/supabase-js';
import { setCorsHeaders, SCHEMA_VERSION } from './health.js';

function getSupabaseForRequest(request) {
    const url = process.env.VITE_SUPABASE_URL || 'https://flsppiyjmcrjqulosrqs.supabase.co';
    const key = process.env.VITE_SUPABASE_ANON_KEY || '';
    const authHeader = request.headers?.authorization || '';
    return createClient(url, key, {
        global: {
            headers: authHeader ? { Authorization: authHeader } : {},
        },
    });
}

export default async function handler(request, response) {
    setCorsHeaders(response);
    if (request.method === 'OPTIONS') return response.status(200).end();
    if (request.method !== 'GET') {
        return response.status(405).json({ error: 'Método não permitido. Use GET.' });
    }

    try {
        const client = getSupabaseForRequest(request);
        const [empolamento, encargosBdi, indicesReajuste, custoHoraServidor] = await Promise.all([
            client.from('refprecos_parametros_empolamento').select('*').order('material'),
            client.from('refprecos_parametros_encargos_bdi').select('*'),
            client.from('refprecos_indices_reajuste').select('*').order('nome'),
            client.from('refprecos_parametros_custo_hora_servidor').select('*'),
        ]);

        return response.status(200).json({
            schema_version: SCHEMA_VERSION,
            empolamento: empolamento.data || [],
            encargos_bdi: encargosBdi.data || [],
            indices_reajuste: indicesReajuste.data || [],
            custo_hora_servidor: custoHoraServidor.data || [],
        });
    } catch (err) {
        return response.status(500).json({ error: err.message });
    }
}
