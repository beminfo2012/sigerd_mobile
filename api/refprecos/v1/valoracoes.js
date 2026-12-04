import { createClient } from '@supabase/supabase-js';
import { setCorsHeaders, SCHEMA_VERSION } from './health.js';
import { totalizarPorNatureza } from '../../../src/services/refprecos/valoracoesService.js';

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
        const { origem_sistema, origem_tipo, origem_id, natureza, status_ciclo } = request.query || {};

        let query = client
            .from('refprecos_valoracoes')
            .select('*')
            .order('created_at', { ascending: false });

        if (origem_sistema) query = query.eq('origem_sistema', origem_sistema);
        if (origem_tipo) query = query.eq('origem_tipo', origem_tipo);
        if (origem_id) query = query.eq('origem_id', origem_id);
        if (natureza) query = query.eq('natureza', natureza);
        if (status_ciclo) query = query.eq('status_ciclo', status_ciclo);

        const { data, error } = await query;
        if (error) return response.status(400).json({ error: error.message });

        const valoracoes = data || [];
        const totais_por_natureza = totalizarPorNatureza(valoracoes);

        return response.status(200).json({
            schema_version: SCHEMA_VERSION,
            valoracoes,
            totais_por_natureza,
        });
    } catch (err) {
        return response.status(500).json({ error: err.message });
    }
}
