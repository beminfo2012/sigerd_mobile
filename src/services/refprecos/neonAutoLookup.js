import { normalizarUnidade } from './importacaoValidator.js';

const UNIDADES_HORA = new Set(['h', 'hora', 'horas', 'hora-maquina', 'hora-máquina', 'hora-veiculo', 'hora-veículo', 'chp', 'chi']);

function unidadesCompativeisNeon(uComp, uNeon) {
    if (!uComp || !uNeon) return true;
    const n1 = normalizarUnidade(uComp);
    const n2 = normalizarUnidade(uNeon);
    if (n1 === n2) return true;
    if (UNIDADES_HORA.has(n1) && UNIDADES_HORA.has(n2)) return true;
    if ((n1 === 'un' || n1 === 'und' || n1 === 'unidade') && (n2 === 'un' || n2 === 'und' || n2 === 'unidade')) return true;
    return false;
}

function semAcentos(str) {
    return String(str || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase();
}

/**
 * Gera termos de busca ordenados do mais específico ao mais abrangente para consultar os bancos Neon.
 */
export function gerarTermosBuscaNeon(descricaoItem = '') {
    const norm = semAcentos(descricaoItem);

    const mapaEspecifico = [
        { match: () => norm.includes('concreto') && norm.includes('30'), termos: ['CONCRETO USINADO', 'CONCRETO FCK 30', 'CONCRETO'] },
        { match: () => norm.includes('concreto'), termos: ['CONCRETO', 'ARGAMASSA'] },
        { match: () => norm.includes('aco') && norm.includes('ca-50'), termos: ['ACO CA-50', 'ACO CA 50', 'ARMACAO', 'ACO'] },
        { match: () => norm.includes('aco'), termos: ['ACO', 'ARMACAO'] },
        { match: () => norm.includes('forma') || norm.includes('escoramento'), termos: ['FORMA', 'ESCORAMENTO', 'TABUA'] },
        { match: () => norm.includes('pedreiro') || norm.includes('carpinteiro') || norm.includes('armador') || norm.includes('equipe') || norm.includes('mao de obra') || norm.includes('servente'), termos: ['PEDREIRO', 'CARPINTEIRO', 'SERVENTE', 'AJUDANTE'] },
        { match: () => norm.includes('pranchao') || norm.includes('madeira'), termos: ['PRANCHA', 'MADEIRA', 'TABUA'] },
        { match: () => norm.includes('viga') || norm.includes('longarina'), termos: ['VIGA', 'CAIBRO', 'MADEIRA'] },
        { match: () => norm.includes('fixacoes') || norm.includes('prego') || norm.includes('parafuso'), termos: ['PREGO', 'PARAFUSO', 'CHAPA'] },
        { match: () => norm.includes('escavadeira'), termos: ['ESCAVADEIRA'] },
        { match: () => norm.includes('retroescavadeira'), termos: ['RETROESCAVADEIRA'] },
        { match: () => norm.includes('caminhao'), termos: ['CAMINHAO', 'BASCULANTE'] },
        { match: () => norm.includes('motoniveladora') || norm.includes('patrol'), termos: ['MOTONIVELADORA'] },
        { match: () => norm.includes('pa-carregadeira') || norm.includes('carregadeira'), termos: ['CARREGADEIRA'] },
        { match: () => norm.includes('brita') || norm.includes('cascalho') || norm.includes('granular'), termos: ['BRITA', 'CASCALHO'] },
        { match: () => norm.includes('tubo') || norm.includes('aduela') || norm.includes('bueiro'), termos: ['TUBO DE CONCRETO', 'TUBO', 'BUEIRO'] },
        { match: () => norm.includes('cbuq') || norm.includes('pavimento') || norm.includes('asfalto'), termos: ['CBUQ', 'CONCRETO BETUMINOSO', 'ASFALTO'] },
        { match: () => norm.includes('transporte'), termos: ['TRANSPORTE'] },
        { match: () => norm.includes('destinacao') || norm.includes('aterro') || norm.includes('residuo'), termos: ['BOTA-FORA', 'ENTULHO', 'RESIDUO'] },
    ];

    for (const regra of mapaEspecifico) {
        if (regra.match()) return regra.termos;
    }

    const limpo = semAcentos(descricaoItem)
        .replace(/\(.*?\)/g, ' ')
        .replace(/[^a-z0-9\s]/g, ' ')
        .split(/\s+/)
        .filter((w) => w.length >= 4 && !['para', 'com', 'sem', 'sobre', 'local', 'obra'].includes(w));

    const candidatos = [];
    if (limpo.length >= 2) candidatos.push(`${limpo[0]} ${limpo[1]}`);
    if (limpo.length >= 1) candidatos.push(limpo[0]);
    return candidatos;
}

/**
 * Consulta os bancos Neon em ordem de relevância e retorna o melhor preço compatível com a unidade esperada.
 */
export async function buscarPrecoNeonAutomatico(descricaoItem, unidadeEsperada = null) {
    const termos = gerarTermosBuscaNeon(descricaoItem);
    if (termos.length === 0) return null;

    const bancos = ['SINAPI', 'DER_ES_EDIF', 'DER_ES_ROD', 'SICRO', 'ORSE'];

    for (const termo of termos) {
        for (const banco of bancos) {
            try {
                const params = new URLSearchParams({ banco, busca: termo, limit: '20', uf: 'ES' });
                const resp = await fetch(`/api/refprecos/v1/neon-consulta?${params.toString()}`);
                const raw = await resp.text();
                if (!resp.ok) continue;
                const json = JSON.parse(raw);
                const comPreco = (json.itens || []).filter((x) => Number(x.current_price || 0) > 0);
                if (comPreco.length === 0) continue;

                // Priorizar unidade compatível com a composição
                const compativel = comPreco.find((x) => unidadesCompativeisNeon(unidadeEsperada, x.unit));
                const escolhido = compativel || comPreco[0];

                return {
                    valor: String(escolhido.current_price),
                    fonte: `${banco} (${escolhido.code})`,
                    competencia: escolhido.current_base_date ? String(escolhido.current_base_date).slice(0, 7) : new Date().toISOString().slice(0, 7),
                    regime: escolhido.current_is_desonerado ? 'desonerado' : 'nao_desonerado',
                    unidade: unidadeEsperada || escolhido.unit,
                    unidade_origem: escolhido.unit,
                };
            } catch {
                // tenta próximo banco
            }
        }
    }
    return null;
}
