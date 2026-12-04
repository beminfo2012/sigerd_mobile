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

    const { id } = request.query || {};
    if (!id) {
        return response.status(400).json({ error: 'Parâmetro "id" da valoração é obrigatório.' });
    }

    try {
        const client = getSupabaseForRequest(request);
        const [valRes, memRes, snapRes] = await Promise.all([
            client.from('refprecos_valoracoes').select('*').eq('id', id).single(),
            client.from('refprecos_valoracao_memorias').select('*').eq('valoracao_id', id).maybeSingle(),
            client.from('refprecos_valoracao_snapshots').select('*').eq('valoracao_id', id).maybeSingle(),
        ]);

        if (valRes.error) return response.status(404).json({ error: valRes.error.message });

        return response.status(200).json({
            schema_version: SCHEMA_VERSION,
            valoracao: valRes.data,
            memoria: memRes.data?.memoria_json || null,
            alertas: memRes.data?.alertas_json || [],
            snapshot: snapRes.data || null,
        });
    } catch (err) {
        return response.status(500).json({ error: err.message });
    }
}
