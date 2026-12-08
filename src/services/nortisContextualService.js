import { supabase } from './supabase';
import { nortisService } from './nortisService';
import { getActiveTenantSync, DEFAULT_TENANT_ID } from './tenantService';

const MODULE_KEYWORDS = {
    vistoria: 'vistoria risco geologico estrutural interdicao defesa civil',
    ocorrencia: 'ocorrencia emergencia resposta desastre protecao defesa civil',
    placon: 'plano contingencia preparacao resposta recuperacao abrigo',
    abrigo: 'abrigo humanitario desalojados desabrigados assistencia',
    georescue: 'georreferenciamento area risco deslizamento inundacao',
    redap: 'redap danos prejuizos decreto situacao emergencia calamidade',
    obras: 'obras engenharia drenagem infraestrutura contencao',
    meio_ambiente: 'meio ambiente recursos hidricos desassoreamento licenciamento',
};

export const nortisContextualService = {
    /**
     * Solicita referências normativas e técnicas potencialmente pertinentes ao contexto de um módulo do SIGERD.
     */
    async sugerirReferenciasParaContexto({ modulo = 'vistoria', resumoCaso = '', metadados = {} } = {}) {
        const keywords = [
            resumoCaso,
            metadados.categoriaRisco,
            metadados.subtipos?.join(' '),
            metadados.bairro,
            MODULE_KEYWORDS[modulo] || '',
        ]
            .filter(Boolean)
            .join(' ')
            .trim();

        const termoBusca = (resumoCaso || metadados.categoriaRisco || MODULE_KEYWORDS[modulo] || 'defesa civil')
            .split(/\s+/)
            .slice(0, 6)
            .join(' ');

        const res = await nortisService.searchAdvanced({
            termo: termoBusca,
            page: 1,
            pageSize: 15,
        });

        const docMap = new Map((res.items || []).map((d) => [d.id, d]));
        const suggestions = [];

        // Prioriza trechos/chunks encontrados com página e dispositivo
        (res.chunkMatches || []).forEach((chunk) => {
            const doc = docMap.get(chunk.norma_id);
            if (!doc) return;
            suggestions.push({
                norma: doc,
                chunk_id: chunk.chunk_id,
                dispositivo: chunk.dispositivo_ref || 'Trecho identificado',
                pagina: chunk.pagina_inicial || 1,
                trecho: chunk.conteudo,
                motivo: `Trecho potencialmente pertinente ao contexto de ${modulo} (requer avaliação do responsável).`,
                rank: chunk.rank || 0.5,
            });
        });

        // Complementa com normas encontradas diretamente pela ementa/metadados
        (res.items || []).forEach((doc) => {
            if (!suggestions.some((s) => s.norma.id === doc.id)) {
                suggestions.push({
                    norma: doc,
                    chunk_id: null,
                    dispositivo: 'Ementa / Visão Geral',
                    pagina: 1,
                    trecho: doc.ementa || doc.titulo_oficial || '',
                    motivo: `Documento potencialmente pertinente (${keywords ? 'correspondência temática' : 'acervo'}) — requer avaliação do responsável.`,
                    rank: 0.3,
                });
            }
        });

        await nortisService.logSearch(termoBusca, `contextual_${modulo}`);
        return suggestions.slice(0, 15);
    },

    /**
     * Gera o bloco estruturado e imutável de fundamentação para incorporar a relatórios do SIGERD.
     * Preserva a versão, o dispositivo, a página e o trecho exatamente como consultados.
     */
    construirBlocoFundamentacao({
        norma,
        dispositivo = '',
        pagina = 1,
        trecho = '',
        tipoCitacao = 'literal',
        notaContextual = '',
        usuarioNome = '',
    }) {
        const dataConsulta = new Date().toISOString();
        const titulo = norma.titulo_oficial || `${(norma.tipo || 'Documento').toUpperCase()} Nº ${norma.numero || 'S/N'}${norma.ano ? `/${norma.ano}` : ''}`;
        const refBib = `${titulo}${norma.orgao_emissor ? ` — ${norma.orgao_emissor}` : ''}${norma.ano ? ` (${norma.ano})` : ''}. Consultado em ${new Date(dataConsulta).toLocaleDateString('pt-BR')}${pagina ? `, p. ${pagina}` : ''}.`;

        return {
            id: norma.id,
            norma_id: norma.id,
            tipo: norma.tipo,
            numero: norma.numero,
            ano: norma.ano,
            ambito: norma.ambito,
            orgao_emissor: norma.orgao_emissor,
            titulo_oficial: titulo,
            ementa: norma.ementa,
            situacao_no_ato: norma.situacao || 'nao_verificado',
            nivel_confianca: norma.nivel_confianca || 'origem_nao_confirmada',
            versao_citada: norma.versao_atual || 1,
            dispositivo_citado: dispositivo || 'Ementa',
            pagina_citada: pagina || 1,
            tipo_citacao: tipoCitacao, // 'literal' | 'resumida'
            trecho_snapshot: trecho || norma.ementa || '',
            descricao_uso: notaContextual || (tipoCitacao === 'literal' ? `"${trecho || norma.ementa || ''}"` : norma.ementa || ''),
            referencia_bibliografica: refBib,
            url_fonte: norma.url_fonte_oficial || null,
            data_consulta: dataConsulta,
            incorporado_por: usuarioNome || null,
        };
    },

    /**
     * Registra a citação interna no banco para rastreabilidade e backlinks em relatórios.
     */
    async registrarCitacaoNoBanco({ referencia, moduloOrigem, registroOrigemId }) {
        if (!referencia?.id || !registroOrigemId) return;
        const tenantId = getActiveTenantSync()?.id || DEFAULT_TENANT_ID;
        let userId = null;
        try {
            const { data } = await supabase.auth.getUser();
            userId = data?.user?.id || null;
        } catch {
            // ignore
        }

        const fullRow = {
            norma_id: referencia.norma_id || referencia.id,
            tenant_id: tenantId,
            modulo_origem: moduloOrigem,
            registro_origem_id: registroOrigemId,
            versao_citada: referencia.versao_citada || 1,
            dispositivo_citado: referencia.dispositivo_citado || null,
            pagina_citada: referencia.pagina_citada || 1,
            trecho_snapshot: referencia.trecho_snapshot || referencia.descricao_uso || null,
            tipo_citacao: referencia.tipo_citacao || 'literal',
            referencia_bibliografica: referencia.referencia_bibliografica || null,
            url_fonte: referencia.url_fonte || null,
            usuario_id: userId,
            nota_contextual: referencia.descricao_uso || null,
        };

        const { error } = await supabase.from('nortis_citacoes_internas').insert([fullRow]);
        if (error) {
            // Fallback para schema legado de nortis_citacoes_internas
            await supabase.from('nortis_citacoes_internas').insert([{
                norma_id: fullRow.norma_id,
                tenant_id: fullRow.tenant_id,
                modulo_origem: fullRow.modulo_origem,
                registro_origem_id: fullRow.registro_origem_id,
            }]);
        }

        await nortisService.logAudit('citar', 'nortis_citacoes_internas', fullRow.norma_id, {
            modulo_origem: moduloOrigem,
            registro_origem_id: registroOrigemId,
            versao_citada: fullRow.versao_citada,
        });
    },
};
