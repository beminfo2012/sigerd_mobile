/**
 * Serviço de sugestão de legenda técnica assistida por IA (CA-10).
 * - Especialista em Defesa Civil: descreve elementos visualmente observáveis (taludes, trincas, drenagem, edificações, vias, vegetação).
 * - Não diagnostica estabilidade, segurança estrutural, causas ou nível de risco.
 * - Não infere endereço, autoria, identidade, coordenadas ou horário.
 * - Suporta análise unitária e em lote (várias fotos selecionadas).
 * - Retorna rascunho editável que exige aprovação expressa do agente.
 */

export const AI_CAPTION_MODEL_VERSION = 'gemini-vision-sigerd-v1';

const SYSTEM_PROMPT = `Você é um especialista em Proteção e Defesa Civil redigindo legendas técnicas para relatórios fotográficos de vistoria.
REGRAS ESTRITAS:
1. Analise a imagem e descreva SOMENTE elementos visualmente observáveis (ex.: vista geral da fachada, talude de corte/aterro, trinca visível em alvenaria, sistema de drenagem, muro de contenção, árvore/vegetação, via pública, área alagada/erosão).
2. PROIBIDO diagnosticar estabilidade, segurança estrutural, causas geológicas/estruturais ou classificar nível de risco.
3. PROIBIDO inferir ou mencionar endereço, nomes de pessoas, autoria, coordenadas geográficas, data ou horário.
4. Quando houver limitação visual (sombra, distância, baixa iluminação, obstrução), informe brevemente a incerteza de observação.
5. Responda em português do Brasil, em 1 a 2 frases técnicas, objetivas e impessoais (máximo 220 caracteres).`;

async function ensureImagePayload(imageSrc) {
    if (!imageSrc) return null;
    if (String(imageSrc).startsWith('data:')) return imageSrc;
    if (typeof fetch !== 'undefined' && typeof FileReader !== 'undefined') {
        try {
            const res = await fetch(imageSrc);
            if (!res.ok) return imageSrc;
            const blob = await res.blob();
            return await new Promise((resolve) => {
                const reader = new FileReader();
                reader.onloadend = () => resolve(reader.result || imageSrc);
                reader.onerror = () => resolve(imageSrc);
                reader.readAsDataURL(blob);
            });
        } catch {
            return imageSrc;
        }
    }
    return imageSrc;
}

export async function suggestTechnicalCaption({
    imageBase64,
    module = 'vistoria',
    context = '',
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
        const preparedImage = await ensureImagePayload(imageBase64);
        const res = await fetchFn('/api/ai', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                action: 'suggest_evidence_caption',
                module,
                context,
                systemPrompt: SYSTEM_PROMPT,
                image: preparedImage,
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

/**
 * Analisa múltiplas fotografias selecionadas e gera legendas individuais
 * em rascunho para revisão e aprovação do agente.
 */
export async function suggestBatchTechnicalCaptions({
    items = [],
    module = 'vistoria',
    context = '',
    aiEnabled = true,
    fetchFn = typeof fetch !== 'undefined' ? fetch : null,
    onProgress = null,
}) {
    const results = [];
    for (let i = 0; i < items.length; i++) {
        const item = items[i];
        if (onProgress) onProgress(i + 1, items.length, item);
        const res = await suggestTechnicalCaption({
            imageBase64: item.imageBase64 || item.data || item.url,
            module,
            context,
            aiEnabled,
            fetchFn,
        });
        results.push({ id: item.id, ...res });
    }
    return results;
}
