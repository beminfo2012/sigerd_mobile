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
        const { grupo, escopo, situacao = 'ativa', id } = request.query || {};

        if (id) {
            const { data, error } = await client
                .from('refprecos_composicoes')
                .select('*, itens:refprecos_composicao_itens(*)')
                .eq('id', id)
                .single();
            if (error) return response.status(404).json({ error: error.message });
            return response.status(200).json({ schema_version: SCHEMA_VERSION, composicao: data });
        }

        let query = client
            .from('refprecos_composicoes')
            .select('*, itens:refprecos_composicao_itens(*)')
            .order('grupo')
            .order('codigo');

        if (grupo) query = query.eq('grupo', grupo);
        if (escopo) query = query.eq('escopo', escopo);
        if (situacao) query = query.eq('situacao', situacao);

        const { data, error } = await query;
        if (error) return response.status(400).json({ error: error.message });
        return response.status(200).json({ schema_version: SCHEMA_VERSION, composicoes: data || [] });
    } catch (err) {
        return response.status(500).json({ error: err.message });
    }
}
