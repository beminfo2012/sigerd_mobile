/**
 * Serviço opcional de sugestão de legenda técnica assistida por IA (CA-10).
 * - Descreve somente elementos visualmente observáveis.
 * - Não diagnostica estabilidade, segurança estrutural, causas ou nível de risco.
 * - Não infere endereço, autoria, identidade, coordenadas ou horário.
 * - Retorna rascunho editável que exige aprovação expressa do agente.
 * - Falha nunca bloqueia a operação manual.
 */

export const AI_CAPTION_MODEL_VERSION = 'gemini-vision-sigerd-v1';

const SYSTEM_PROMPT = `Você é um assistente técnico de Defesa Civil para descrição objetiva de fotografias de campo.
REGRAS ESTRITAS:
1. Descreva SOMENTE elementos visualmente observáveis na imagem (ex.: talude, muro, trinca visível na superfície, vegetação, acúmulo de água, via pública, edificação).
2. PROIBIDO diagnosticar estabilidade, segurança estrutural, causas geológicas/estruturais ou classificar nível de risco.
3. PROIBIDO inferir ou mencionar endereço, nome de pessoas, autoria, coordenadas geográficas, data ou horário.
4. Quando houver limitação visual (ex.: sombra, baixa iluminação, distância, obstrução), informe a incerteza de observação de forma breve.
5. Responda em português do Brasil, em 1 a 2 frases objetivas e impessoais (máximo 220 caracteres).`;

export async function suggestTechnicalCaption({
    imageBase64,
    module = 'vistoria',
    aiEnabled = true,
    fetchFn = typeof fetch !== 'undefined' ? fetch : null,
}) {
    if (!aiEnabled) {
        return {
            ok: false,
            disabled: true,
            error: 'Sugestão por IA desabilitada para este município.',
        };
    }

    if (!imageBase64 || !fetchFn) {
        return {
            ok: false,
            error: 'Imagem ou serviço de rede indisponível para sugestão.',
        };
    }

    try {
        const res = await fetchFn('/api/ai', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                action: 'suggest_evidence_caption',
                module,
                systemPrompt: SYSTEM_PROMPT,
                image: imageBase64,
            }),
        });

        if (!res.ok) {
            return {
                ok: false,
                error: `Serviço de IA indisponível (HTTP ${res.status}). Prossiga com edição manual.`,
            };
        }

        const data = await res.json();
        const suggestion = String(data?.caption || data?.text || data?.result || '').trim();

        if (!suggestion) {
            return {
                ok: false,
                error: 'A IA não retornou sugestão válida. Prossiga com edição manual.',
            };
        }

        return {
            ok: true,
            suggestion,
            modelVersion: data?.modelVersion || AI_CAPTION_MODEL_VERSION,
            requiresApproval: true,
        };
    } catch (err) {
        return {
            ok: false,
            error: err?.message || 'Falha ao consultar IA. Edição manual preservada.',
        };
    }
}
