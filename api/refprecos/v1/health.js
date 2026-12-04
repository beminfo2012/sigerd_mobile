export const SCHEMA_VERSION = '1.0.0';

export function setCorsHeaders(response) {
    response.setHeader('Access-Control-Allow-Credentials', true);
    response.setHeader('Access-Control-Allow-Origin', '*');
    response.setHeader('Access-Control-Allow-Methods', 'GET,OPTIONS,POST,PATCH,PUT');
    response.setHeader(
        'Access-Control-Allow-Headers',
        'Authorization, X-CSRF-Token, X-Requested-With, Accept, Content-Type'
    );
}

export default async function handler(request, response) {
    setCorsHeaders(response);
    if (request.method === 'OPTIONS') return response.status(200).end();

    return response.status(200).json({
        status: 'ok',
        module: 'refprecos',
        schema_version: SCHEMA_VERSION,
        timestamp: new Date().toISOString(),
    });
}
