/**
 * Modelos Parametrizáveis do Módulo REDAP (SIGERD)
 * Baseado no Manual de Implementação REDAP v1.0 (Seções 5 e 7.2).
 *
 * Princípios:
 * - Um único motor de formulário renderiza qualquer secretaria a partir da configuração ativa.
 * - Modelos-piloto prioritários: Saúde (v1) e Serviços Urbanos (v1).
 * - Diferencia explicitamente: campo não preenchido (null/''), valor zero (0),
 *   "Não houve ocorrência" e "Não se aplica".
 */

export const REDAP_REPORT_STATUS = {
    NAO_INICIADO: {
        key: 'NAO_INICIADO',
        label: 'Não iniciado',
        color: 'bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
        dot: 'bg-slate-400',
        editableBySector: true,
    },
    EM_PREENCHIMENTO: {
        key: 'EM_PREENCHIMENTO',
        label: 'Em preenchimento',
        color: 'bg-sky-100 text-sky-700 border-sky-200 dark:bg-sky-900/30 dark:text-sky-300 dark:border-sky-800',
        dot: 'bg-sky-500',
        editableBySector: true,
    },
    ENVIADO: {
        key: 'ENVIADO',
        label: 'Enviado',
        color: 'bg-indigo-100 text-indigo-700 border-indigo-200 dark:bg-indigo-900/30 dark:text-indigo-300 dark:border-indigo-800',
        dot: 'bg-indigo-500',
        editableBySector: false,
    },
    EM_ANALISE: {
        key: 'EM_ANALISE',
        label: 'Em análise',
        color: 'bg-violet-100 text-violet-700 border-violet-200 dark:bg-violet-900/30 dark:text-violet-300 dark:border-violet-800',
        dot: 'bg-violet-500',
        editableBySector: false,
    },
    DEVOLVIDO: {
        key: 'DEVOLVIDO',
        label: 'Devolvido para correção',
        color: 'bg-amber-100 text-amber-800 border-amber-200 dark:bg-amber-900/30 dark:text-amber-300 dark:border-amber-800',
        dot: 'bg-amber-500',
        editableBySector: true,
    },
    APROVADO: {
        key: 'APROVADO',
        label: 'Aprovado',
        color: 'bg-emerald-100 text-emerald-800 border-emerald-200 dark:bg-emerald-900/30 dark:text-emerald-300 dark:border-emerald-800',
        dot: 'bg-emerald-500',
        editableBySector: false,
    },
    CANCELADO: {
        key: 'CANCELADO',
        label: 'Cancelado',
        color: 'bg-rose-100 text-rose-700 border-rose-200 dark:bg-rose-900/30 dark:text-rose-300 dark:border-rose-800',
        dot: 'bg-rose-500',
        editableBySector: false,
    },
};

export const SITUACAO_INFORMACAO = {
    INFORMADO: 'INFORMADO',
    NAO_HOUVE_OCORRENCIA: 'NAO_HOUVE_OCORRENCIA',
    NAO_SE_APLICA: 'NAO_SE_APLICA',
};

export const PREJUIZOS_PRIVADOS_SUGESTOES = [
    'Agricultura (lavouras, estufas, insumos)',
    'Pecuária (rebanhos, pastagens, instalações)',
    'Indústria (instalações, máquinas, estoque)',
    'Comércio (estabelecimentos, mercadorias)',
    'Serviços Privados (turismo, transporte, oficinas)',
    'Outros Prejuízos Econômicos Privados',
];

export const SECRETARIA_CATALOG = [
    { key: 'Redap_Saude', nome: 'Secretaria de Saúde', sigla: 'SAÚDE', piloto: true },
    { key: 'Redap_ServicosUrbanos', nome: 'Secretaria de Serviços Urbanos', sigla: 'SERV. URBANOS', piloto: true },
    { key: 'Redap_Obras', nome: 'Secretaria de Obras e Infraestrutura', sigla: 'OBRAS', piloto: false },
    { key: 'Redap_Educacao', nome: 'Secretaria de Educação', sigla: 'EDUCAÇÃO', piloto: false },
    { key: 'Redap_Social', nome: 'Secretaria de Assistência Social', sigla: 'SOCIAL', piloto: false },
    { key: 'Redap_Agricultura', nome: 'Secretaria de Agropecuária / Agricultura', sigla: 'AGROPECUÁRIA', piloto: false },
    { key: 'Redap_Interior', nome: 'Secretaria de Interior', sigla: 'INTERIOR', piloto: false },
    { key: 'Redap_MeioAmbiente', nome: 'Secretaria de Meio Ambiente', sigla: 'MEIO AMBIENTE', piloto: false },
    { key: 'Redap_Transportes', nome: 'Secretaria de Transportes', sigla: 'TRANSPORTES', piloto: false },
    { key: 'Redap_Administracao', nome: 'Secretaria de Administração', sigla: 'ADMINISTRAÇÃO', piloto: false },
    { key: 'Redap_DefesaSocial', nome: 'Secretaria de Defesa Social', sigla: 'DEFESA SOCIAL', piloto: false },
    { key: 'Redap_EsporteTurismo', nome: 'Secretaria de Esporte e Turismo', sigla: 'ESPORTE/TUR.', piloto: false },
    { key: 'Redap_Cesan', nome: 'CESAN / Abastecimento de Água', sigla: 'CESAN', piloto: false },
    { key: 'Redap_CDL', nome: 'CDL / Comércio e Serviços', sigla: 'CDL', piloto: false },
];

export const DEFAULT_REDAP_MODELS = {
    Redap_Saude: {
        id: 'modelo-saude-v1',
        secretaria_key: 'Redap_Saude',
        secretaria_nome: 'Secretaria de Saúde',
        nome: 'Formulário Setorial — Saúde (Piloto)',
        versao: 1,
        ativo: true,
        piloto: true,
        configuracao_json: {
            model: 'saude',
            version: 1,
            has_danos_humanos: true,
            aviso_tecnico: 'Atenção (Seção 5.1 do Manual): conferir criteriosamente os conceitos oficiais de mortos, feridos e enfermos antes do envio oficial.',
            danos_humanos_items: [
                { key: 'mortos', label: 'Mortos', help: 'Óbitos diretamente relacionados ao desastre' },
                { key: 'feridos', label: 'Feridos', help: 'Pessoas com lesões físicas em decorrência do evento' },
                { key: 'enfermos', label: 'Enfermos', help: 'Pessoas acometidas por doenças/agravos associados ao desastre' },
            ],
            danos_infraestrutura_categorias: [
                {
                    categoria: 'Instalações Públicas de Saúde',
                    items: [
                        'Hospitais Públicos',
                        'Unidades Básicas de Saúde (UBS)',
                        'Pronto Atendimento (PA)',
                        'Farmácias Públicas',
                        'Laboratórios / Centros de Vacinação',
                        'Equipamentos Médicos / Hospitalares',
                        'Ambulâncias e Veículos de Emergência',
                    ],
                },
            ],
            prejuizos_servicos: [
                'Assistência médica',
                'Saúde pública e vigilância epidemiológica/sanitária',
                'Atendimento de emergências médicas',
                'Distribuição emergencial de medicamentos e insumos',
            ],
            has_atuacao_orgao: true,
            has_ia_textos: true,
        },
    },
    Redap_ServicosUrbanos: {
        id: 'modelo-servicos-urbanos-v1',
        secretaria_key: 'Redap_ServicosUrbanos',
        secretaria_nome: 'Secretaria de Serviços Urbanos',
        nome: 'Formulário Setorial — Serviços Urbanos (Piloto)',
        versao: 1,
        ativo: true,
        piloto: true,
        configuracao_json: {
            model: 'servicos_urbanos',
            version: 1,
            has_danos_humanos: false,
            danos_infraestrutura_categorias: [
                {
                    categoria: 'Instalações Públicas Prestadoras de Serviços',
                    items: [
                        'Garagens, Pátios e Almoxarifados',
                        'Postos de Apoio Operacional',
                        'Cemitérios Municipais',
                    ],
                },
                {
                    categoria: 'Instalações Públicas de Uso Comunitário',
                    items: [
                        'Praças, Parques e Áreas de Lazer',
                        'Mercados e Feiras Públicas',
                        'Abrigos de Lixo e Contentores Comunitários',
                    ],
                },
                {
                    categoria: 'Obras de Infraestrutura Pública Urbana',
                    items: [
                        'Rede de Drenagem e Bocas de Lobo',
                        'Postes e Rede de Iluminação Pública',
                        'Pavimentação, Calçadas e Contenções Urbanas',
                    ],
                },
            ],
            prejuizos_servicos: [
                'Sistema de limpeza urbana e de recolhimento e destinação do lixo',
                'Remoção emergencial de lama, galhos e entulhos',
                'Manutenção emergencial de drenagem e iluminação pública',
            ],
            has_atuacao_orgao: true,
            has_ia_textos: true,
        },
    },
    Redap_Obras: {
        id: 'modelo-obras-v1',
        secretaria_key: 'Redap_Obras',
        secretaria_nome: 'Secretaria de Obras e Infraestrutura',
        nome: 'Formulário Setorial — Obras e Infraestrutura',
        versao: 1,
        ativo: true,
        piloto: false,
        configuracao_json: {
            model: 'obras',
            version: 1,
            has_danos_humanos: false,
            danos_infraestrutura_categorias: [
                {
                    categoria: 'Obras de Infraestrutura Pública',
                    items: [
                        'Pontes de Concreto / Alvenaria',
                        'Pontes de Madeira / Passarelas',
                        'Bueiros e Galerias Pluviais',
                        'Muros de Contenção e Encostas',
                        'Vias Pavimentadas e Calçadas',
                        'Prédios Administrativos Municipais',
                    ],
                },
            ],
            prejuizos_servicos: [
                'Recuperação emergencial de vias e acessos',
                'Desobstrução e escoramento estrutural',
            ],
            has_atuacao_orgao: true,
            has_ia_textos: true,
        },
    },
    Redap_Educacao: {
        id: 'modelo-educacao-v1',
        secretaria_key: 'Redap_Educacao',
        secretaria_nome: 'Secretaria de Educação',
        nome: 'Formulário Setorial — Educação',
        versao: 1,
        ativo: true,
        piloto: false,
        configuracao_json: {
            model: 'educacao',
            version: 1,
            has_danos_humanos: false,
            danos_infraestrutura_categorias: [
                {
                    categoria: 'Instalações Públicas de Ensino',
                    items: [
                        'Escolas Municipais de Ensino Fundamental',
                        'Centros Municipais de Educação Infantil (CMEI)',
                        'Quadras Poliesportivas e Bibliotecas',
                        'Mobiliário, Equipamentos Didáticos e Frota Escolar',
                    ],
                },
            ],
            prejuizos_servicos: [
                'Ensino público e reposição emergencial de aulas',
                'Transporte escolar',
            ],
            has_atuacao_orgao: true,
            has_ia_textos: true,
        },
    },
    Redap_Social: {
        id: 'modelo-social-v1',
        secretaria_key: 'Redap_Social',
        secretaria_nome: 'Secretaria de Assistência Social',
        nome: 'Formulário Setorial — Assistência Social',
        versao: 1,
        ativo: true,
        piloto: false,
        configuracao_json: {
            model: 'social',
            version: 1,
            has_danos_humanos: true,
            danos_humanos_items: [
                { key: 'desabrigados', label: 'Desabrigados', help: 'Pessoas acolhidas em abrigos públicos' },
                { key: 'desalojados', label: 'Desalojados', help: 'Pessoas em casas de parentes, amigos ou aluguel social' },
                { key: 'desaparecidos', label: 'Desaparecidos', help: 'Pessoas ainda não localizadas' },
                { key: 'outros_afetados', label: 'Outros Afetados', help: 'Demais pessoas diretamente impactadas' },
            ],
            danos_infraestrutura_categorias: [
                {
                    categoria: 'Instalações de Assistência Social',
                    items: ['CRAS / CREAS', 'Abrigos Públicos / Casas de Passagem', 'Conselho Tutelar / Banco de Alimentos'],
                },
            ],
            prejuizos_servicos: [
                'Assistência social emergencial e benefícios eventuais',
                'Fornecimento de cestas básicas, kits higiene e colchões',
            ],
            has_atuacao_orgao: true,
            has_ia_textos: true,
        },
    },
};

/**
 * Retorna a configuração do modelo para qualquer secretaria_key,
 * com fallback parametrizável genérico para secretarias ainda sem modelo customizado.
 */
export const getModelForSecretaria = (secretariaKey, customModels = []) => {
    const fromDb = (customModels || []).find(
        m => m.secretaria_key === secretariaKey && m.ativo !== false
    );
    if (fromDb) return fromDb;

    if (DEFAULT_REDAP_MODELS[secretariaKey]) {
        return DEFAULT_REDAP_MODELS[secretariaKey];
    }

    const cat = SECRETARIA_CATALOG.find(s => s.key === secretariaKey);
    const nome = cat?.nome || secretariaKey.replace(/^Redap_/, 'Secretaria de ');

    return {
        id: `modelo-${secretariaKey.toLowerCase()}-v1`,
        secretaria_key: secretariaKey,
        secretaria_nome: nome,
        nome: `Formulário Setorial — ${nome}`,
        versao: 1,
        ativo: true,
        piloto: false,
        configuracao_json: {
            model: secretariaKey.toLowerCase(),
            version: 1,
            has_danos_humanos: false,
            danos_infraestrutura_categorias: [
                {
                    categoria: 'Infraestrutura e Instalações do Setor',
                    items: [
                        'Instalações Públicas do Setor',
                        'Equipamentos e Veículos',
                        'Obras e Estruturas Vinculadas',
                    ],
                },
            ],
            prejuizos_servicos: [
                'Serviços Públicos Essenciais do Setor',
                'Custos Operacionais Emergenciais',
            ],
            has_atuacao_orgao: true,
            has_ia_textos: true,
        },
    };
};

export const MIN_PHOTO_CAPTION_VALID_CHARS = 20;

export const DEFAULT_DANOS_AMBIENTAIS_ITEMS = [
    {
        key: 'poluicao_agua',
        label: 'Poluição / Contaminação da Água',
        tipo_medicao: 'percentual',
        unidade: '%',
        obrigatorio: true,
        help: 'Em caso positivo, informar o percentual estimado da população atingida.',
    },
    {
        key: 'poluicao_ar',
        label: 'Poluição / Contaminação do Ar',
        tipo_medicao: 'percentual',
        unidade: '%',
        obrigatorio: false,
        help: 'Em caso positivo, informar o percentual estimado da população atingida.',
    },
    {
        key: 'poluicao_solo',
        label: 'Poluição / Contaminação do Solo',
        tipo_medicao: 'percentual',
        unidade: '%',
        obrigatorio: true,
        help: 'Em caso positivo, informar o percentual estimado da população atingida.',
    },
    {
        key: 'exaurimento_hidrico',
        label: 'Diminuição ou Exaurimento Hídrico',
        tipo_medicao: 'percentual',
        unidade: '%',
        obrigatorio: false,
        help: 'Em caso positivo, informar o percentual estimado da população atingida.',
    },
    {
        key: 'incendio_app_apa',
        label: 'Incêndio em Parques, APAs ou APPs',
        tipo_medicao: 'area',
        unidade: 'ha',
        obrigatorio: true,
        help: 'Em caso positivo, informar a área aproximada atingida (hectares / km²).',
    },
];

/**
 * Normaliza um item de prejuízo econômico configurado no modelo (compatível com strings legadas).
 */
export const normalizePrejuizoConfigItem = (item) => {
    if (typeof item === 'string') {
        return {
            nome: item.trim(),
            obrigatorio: false,
            pre_lancado: false,
            campos_obrigatorios: {
                valor: true,
                descricao: false,
                localidade: false,
            },
        };
    }
    if (!item || typeof item !== 'object') return null;
    const nome = String(item.nome || item.servico || '').trim();
    if (!nome) return null;
    return {
        nome,
        obrigatorio: Boolean(item.obrigatorio),
        pre_lancado: item.pre_lancado !== false,
        campos_obrigatorios: {
            valor: item.campos_obrigatorios?.valor !== false,
            descricao: Boolean(item.campos_obrigatorios?.descricao),
            localidade: Boolean(item.campos_obrigatorios?.localidade),
        },
    };
};

export const normalizePrejuizoConfigList = (list = []) => {
    if (!Array.isArray(list)) return [];
    return list.map(normalizePrejuizoConfigItem).filter(Boolean);
};

export const getPrejuizoPrevistoKey = (tipo, nome) => {
    const clean = String(nome || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_|_$/g, '');
    return `${String(tipo || 'PUBLICO').toUpperCase()}__${clean}`;
};

/**
 * Conta apenas letras (incluindo acentuadas) e números na legenda da foto,
 * desconsiderando espaços, pontos, vírgulas, traços e quaisquer caracteres especiais.
 */
export const countValidCaptionChars = (text = '') => {
    return String(text || '').replace(/[^\p{L}\p{N}]/gu, '').length;
};

/**
 * Verifica se o relatório possui registros efetivos de Danos ou Prejuízos.
 * Quando verdadeiro, a inserção de ao menos uma fotografia passa a ser obrigatória.
 */
export const hasReportDanosOrPrejuizos = ({ report, danos = [], prejuizos = [] }) => {
    const comp = report?.dados_complementares || {};
    const isAbsent = (v) =>
        v === SITUACAO_INFORMACAO.NAO_HOUVE_OCORRENCIA ||
        v === SITUACAO_INFORMACAO.NAO_SE_APLICA;

    const hasDanosHumanos =
        !isAbsent(comp.situacao_danos_humanos) &&
        danos.some(d => d.secao === 'DANOS_HUMANOS' && Number(d.quantidade) > 0);

    const ambRegistros = comp.danos_ambientais_registros || {};
    const hasDanosAmbientais =
        !isAbsent(comp.situacao_danos_ambientais) &&
        Object.values(ambRegistros).some(r => r && r.ocorreu === 'SIM');

    const hasDanosInfra =
        !isAbsent(comp.situacao_danos_infraestrutura) &&
        danos.some(d => d.secao !== 'DANOS_HUMANOS');

    const hasPrejPub =
        !isAbsent(comp.situacao_prejuizos) &&
        prejuizos.some(p => (p.tipo_prejuizo || 'PUBLICO') === 'PUBLICO');

    const hasPrejPriv =
        !isAbsent(comp.situacao_prejuizos_privados) &&
        prejuizos.some(p => p.tipo_prejuizo === 'PRIVADO');

    return hasDanosHumanos || hasDanosAmbientais || hasDanosInfra || hasPrejPub || hasPrejPriv;
};

/**
 * Calcula o percentual de completude (0-100%) de forma independente do status (Seção 4.1).
 */
export const calculateReportProgress = ({
    report,
    danos = [],
    prejuizos = [],
    equipes = [],
    recursos = [],
    despesas = [],
    anexos = [],
    modelConfig = {},
}) => {
    const comp = report?.dados_complementares || {};
    const checks = [];

    // 1. Identificação
    checks.push(Boolean(report?.responsavel_nome && report.responsavel_nome.trim().length > 1));

    // 2. Danos Humanos (se o modelo possuir)
    if (modelConfig.has_danos_humanos) {
        const sitHum = comp.situacao_danos_humanos;
        const hasHum =
            sitHum === SITUACAO_INFORMACAO.NAO_HOUVE_OCORRENCIA ||
            sitHum === SITUACAO_INFORMACAO.NAO_SE_APLICA ||
            danos.some(d => d.secao === 'DANOS_HUMANOS' && (d.quantidade !== null && d.quantidade !== undefined && d.quantidade !== ''));
        checks.push(hasHum);
    }

    // 2b. Danos Ambientais (se o modelo possuir)
    if (modelConfig.has_danos_ambientais) {
        const sitAmb = comp.situacao_danos_ambientais;
        const ambItems = modelConfig.danos_ambientais_items?.length > 0
            ? modelConfig.danos_ambientais_items
            : DEFAULT_DANOS_AMBIENTAIS_ITEMS;
        const ambRegs = comp.danos_ambientais_registros || {};
        const reqAmb = ambItems.filter(i => i.obrigatorio);
        const hasAmb =
            sitAmb === SITUACAO_INFORMACAO.NAO_HOUVE_OCORRENCIA ||
            sitAmb === SITUACAO_INFORMACAO.NAO_SE_APLICA ||
            (reqAmb.length > 0
                ? reqAmb.every(i => ambRegs[i.key]?.ocorreu === 'SIM' || ambRegs[i.key]?.ocorreu === 'NAO')
                : Object.values(ambRegs).some(r => r?.ocorreu === 'SIM' || r?.ocorreu === 'NAO'));
        checks.push(hasAmb);
    }

    // 3. Danos à Infraestrutura
    const sitInfra = comp.situacao_danos_infraestrutura;
    const hasInfra =
        sitInfra === SITUACAO_INFORMACAO.NAO_HOUVE_OCORRENCIA ||
        sitInfra === SITUACAO_INFORMACAO.NAO_SE_APLICA ||
        danos.some(d => d.secao !== 'DANOS_HUMANOS');
    checks.push(hasInfra);

    // 4. Prejuízos Econômicos (Públicos e Privados)
    const prejPublicos = prejuizos.filter(p => (p.tipo_prejuizo || 'PUBLICO') === 'PUBLICO');
    const prejPrivados = prejuizos.filter(p => p.tipo_prejuizo === 'PRIVADO');
    const prevStatus = comp.prejuizos_previstos_status || {};
    const cfgPubPrevistos = normalizePrejuizoConfigList(modelConfig.prejuizos_servicos).filter(i => i.pre_lancado || i.obrigatorio);
    const cfgPrivPrevistos = normalizePrejuizoConfigList(modelConfig.prejuizos_privados_servicos).filter(i => i.pre_lancado || i.obrigatorio);

    const checkPrevistosComplete = (cfgList, tipo, activeList) => {
        const obrigatorios = cfgList.filter(i => i.obrigatorio);
        if (obrigatorios.length > 0) {
            return obrigatorios.every(item => {
                const k = getPrejuizoPrevistoKey(tipo, item.nome);
                const st = prevStatus[k];
                const rec = activeList.find(p => (p.servico || '').trim().toLowerCase() === item.nome.toLowerCase());
                return st === 'NAO_HOUVE' || Boolean(rec);
            });
        }
        const anyNaoHouve = cfgList.some(item => prevStatus[getPrejuizoPrevistoKey(tipo, item.nome)] === 'NAO_HOUVE');
        return activeList.length > 0 || anyNaoHouve;
    };

    const sitPrej = comp.situacao_prejuizos;
    const hasPrejPub =
        sitPrej === SITUACAO_INFORMACAO.NAO_HOUVE_OCORRENCIA ||
        sitPrej === SITUACAO_INFORMACAO.NAO_SE_APLICA ||
        (cfgPubPrevistos.length > 0
            ? checkPrevistosComplete(cfgPubPrevistos, 'PUBLICO', prejPublicos)
            : prejPublicos.length > 0);
    const sitPrejPriv = comp.situacao_prejuizos_privados;
    const hasPrejPriv =
        sitPrejPriv === SITUACAO_INFORMACAO.NAO_HOUVE_OCORRENCIA ||
        sitPrejPriv === SITUACAO_INFORMACAO.NAO_SE_APLICA ||
        (cfgPrivPrevistos.length > 0
            ? checkPrevistosComplete(cfgPrivPrevistos, 'PRIVADO', prejPrivados)
            : prejPrivados.length > 0);
    checks.push(hasPrejPub);
    checks.push(hasPrejPriv);

    // 5. Atuação do Órgão
    const sitAtu = comp.situacao_atuacao;
    const acoesAtu = comp.acoes_atuacao || [];
    const hasAtu =
        sitAtu === SITUACAO_INFORMACAO.NAO_HOUVE_OCORRENCIA ||
        sitAtu === SITUACAO_INFORMACAO.NAO_SE_APLICA ||
        acoesAtu.length > 0 ||
        equipes.length > 0 ||
        recursos.length > 0 ||
        despesas.length > 0;
    checks.push(hasAtu);

    // 6. Textos (Introdução e Considerações Finais)
    checks.push(Boolean(report?.introducao_texto?.trim()) && Boolean(report?.consideracoes_texto?.trim()));

    // 7. Relatório Fotográfico (obrigatório quando há Danos ou Prejuízos; opcional caso contrário)
    // Qualquer foto anexada exige legenda válida (>= 20 caracteres alfanuméricos).
    const fotosObrigatorias = hasReportDanosOrPrejuizos({ report, danos, prejuizos });
    const todasLegendasValidas = anexos.every(
        (a) => countValidCaptionChars(a.descricao) >= MIN_PHOTO_CAPTION_VALID_CHARS
    );
    const hasFotos = fotosObrigatorias
        ? (anexos.length > 0 && todasLegendasValidas)
        : (anexos.length === 0 || todasLegendasValidas);
    checks.push(hasFotos);

    const done = checks.filter(Boolean).length;
    return Math.round((done / checks.length) * 100);
};

/**
 * Valida regras obrigatórias antes do envio (RF05 / RF10).
 */
export const validateReportForSubmission = ({
    report,
    danos = [],
    prejuizos = [],
    equipes = [],
    recursos = [],
    despesas = [],
    anexos = [],
    pendencias = [],
    modelConfig = {},
}) => {
    const errors = [];
    const comp = report?.dados_complementares || {};

    if (!report?.responsavel_nome?.trim()) {
        errors.push('Informe o nome do responsável pelo relatório na etapa de Identificação.');
    }

    if (modelConfig.has_danos_humanos) {
        const sitHum = comp.situacao_danos_humanos;
        const hasHum =
            sitHum === SITUACAO_INFORMACAO.NAO_HOUVE_OCORRENCIA ||
            sitHum === SITUACAO_INFORMACAO.NAO_SE_APLICA ||
            danos.some(d => d.secao === 'DANOS_HUMANOS' && d.quantidade !== null && d.quantidade !== undefined && d.quantidade !== '');
        if (!hasHum) {
            errors.push('Preencha os Danos Humanos ou marque explicitamente "Não houve ocorrência" / "Não se aplica".');
        }
    }

    // Validação de Danos Ambientais (se habilitado no modelo)
    if (modelConfig.has_danos_ambientais) {
        const sitAmb = comp.situacao_danos_ambientais;
        if (
            sitAmb !== SITUACAO_INFORMACAO.NAO_HOUVE_OCORRENCIA &&
            sitAmb !== SITUACAO_INFORMACAO.NAO_SE_APLICA
        ) {
            const ambItems = modelConfig.danos_ambientais_items?.length > 0
                ? modelConfig.danos_ambientais_items
                : DEFAULT_DANOS_AMBIENTAIS_ITEMS;
            const ambRegs = comp.danos_ambientais_registros || {};
            const anyAnswered = ambItems.some(i => ambRegs[i.key]?.ocorreu === 'SIM' || ambRegs[i.key]?.ocorreu === 'NAO');

            if (!anyAnswered) {
                errors.push('Preencha os Danos Ambientais ou marque explicitamente "Não houve ocorrência" / "Não se aplica".');
            } else {
                ambItems.forEach(item => {
                    const reg = ambRegs[item.key];
                    if (item.obrigatorio && reg?.ocorreu !== 'SIM' && reg?.ocorreu !== 'NAO') {
                        errors.push(`Danos Ambientais: responda Sim ou Não para "${item.label}".`);
                    }
                    if (reg?.ocorreu === 'SIM') {
                        if (item.tipo_medicao === 'percentual') {
                            const pct = reg.percentual_populacao;
                            if (pct === '' || pct === null || pct === undefined || isNaN(Number(pct)) || Number(pct) <= 0 || Number(pct) > 100) {
                                errors.push(`Danos Ambientais ("${item.label}"): informe o percentual da população atingida (entre 1% e 100%).`);
                            }
                        } else if (item.tipo_medicao === 'area') {
                            const area = reg.area_atingida;
                            if (area === '' || area === null || area === undefined || isNaN(Number(area)) || Number(area) <= 0) {
                                errors.push(`Danos Ambientais ("${item.label}"): informe a área atingida.`);
                            }
                        }
                    }
                });
            }
        }
    }

    const sitInfra = comp.situacao_danos_infraestrutura;
    if (
        sitInfra !== SITUACAO_INFORMACAO.NAO_HOUVE_OCORRENCIA &&
        sitInfra !== SITUACAO_INFORMACAO.NAO_SE_APLICA &&
        !danos.some(d => d.secao !== 'DANOS_HUMANOS')
    ) {
        errors.push('Registre ao menos um Dano à Infraestrutura ou marque "Não houve ocorrência" / "Não se aplica".');
    }

    const prejPublicos = prejuizos.filter(p => (p.tipo_prejuizo || 'PUBLICO') === 'PUBLICO');
    const prejPrivados = prejuizos.filter(p => p.tipo_prejuizo === 'PRIVADO');
    const prevStatus = comp.prejuizos_previstos_status || {};

    const validatePrejuizoGroup = ({ tipo, labelGrupo, situacao, activeList, configList }) => {
        if (
            situacao === SITUACAO_INFORMACAO.NAO_HOUVE_OCORRENCIA ||
            situacao === SITUACAO_INFORMACAO.NAO_SE_APLICA
        ) {
            return;
        }
        const previstos = normalizePrejuizoConfigList(configList).filter(i => i.pre_lancado || i.obrigatorio);
        let anyPrevistoResponded = false;

        previstos.forEach(item => {
            const k = getPrejuizoPrevistoKey(tipo, item.nome);
            const st = prevStatus[k];
            const rec = activeList.find(p => (p.servico || '').trim().toLowerCase() === item.nome.toLowerCase());
            if (st === 'NAO_HOUVE') {
                anyPrevistoResponded = true;
                return;
            }
            if (rec || st === 'HOUVE') {
                anyPrevistoResponded = true;
                const reqFields = item.campos_obrigatorios || {};
                if (reqFields.valor && (!rec || rec.valor_estimado === '' || rec.valor_estimado === null || rec.valor_estimado === undefined || Number(rec.valor_estimado) <= 0)) {
                    errors.push(`${labelGrupo} ("${item.nome}"): informe o Valor Estimado (R$).`);
                }
                if (reqFields.descricao && (!rec || !String(rec.descricao || '').trim())) {
                    errors.push(`${labelGrupo} ("${item.nome}"): informe a Descrição / Impacto.`);
                }
                if (reqFields.localidade && (!rec || !String(rec.localidade || '').trim())) {
                    errors.push(`${labelGrupo} ("${item.nome}"): informe a Localidade afetada.`);
                }
            } else if (item.obrigatorio) {
                errors.push(`${labelGrupo} obrigatório pendente: "${item.nome}" — marque "Não houve prejuízo" ou "Houve prejuízo" e preencha os campos.`);
            }
        });

        if (activeList.length === 0 && !anyPrevistoResponded) {
            errors.push(`Registre ao menos um ${labelGrupo} ou marque "Não houve ocorrência" / "Não se aplica".`);
        }
    };

    validatePrejuizoGroup({
        tipo: 'PUBLICO',
        labelGrupo: 'Prejuízo Econômico Público',
        situacao: comp.situacao_prejuizos,
        activeList: prejPublicos,
        configList: modelConfig.prejuizos_servicos,
    });

    validatePrejuizoGroup({
        tipo: 'PRIVADO',
        labelGrupo: 'Prejuízo Econômico Privado',
        situacao: comp.situacao_prejuizos_privados,
        activeList: prejPrivados,
        configList: modelConfig.prejuizos_privados_servicos,
    });

    const sitAtu = comp.situacao_atuacao;
    const acoesAtu = comp.acoes_atuacao || [];
    if (
        sitAtu !== SITUACAO_INFORMACAO.NAO_HOUVE_OCORRENCIA &&
        sitAtu !== SITUACAO_INFORMACAO.NAO_SE_APLICA &&
        acoesAtu.length === 0 &&
        equipes.length === 0 &&
        recursos.length === 0 &&
        despesas.length === 0
    ) {
        errors.push('Registre ao menos uma Ação na Atuação do Órgão ou marque "Não houve atuação" / "Não se aplica".');
    }

    // Valida valores negativos
    const hasNegDano = danos.some(
        d =>
            (d.quantidade !== null && d.quantidade !== undefined && Number(d.quantidade) < 0) ||
            (d.quantidade_danificada !== null && d.quantidade_danificada !== undefined && Number(d.quantidade_danificada) < 0) ||
            (d.quantidade_destruida !== null && d.quantidade_destruida !== undefined && Number(d.quantidade_destruida) < 0) ||
            (d.valor_estimado !== null && d.valor_estimado !== undefined && Number(d.valor_estimado) < 0)
    );
    if (hasNegDano) {
        errors.push('Existem quantidades ou valores negativos na seção de Danos.');
    }

    const hasNegPrej = prejuizos.some(p => p.valor_estimado !== null && p.valor_estimado !== undefined && Number(p.valor_estimado) < 0);
    if (hasNegPrej) {
        errors.push('Existem valores negativos na seção de Prejuízos Econômicos.');
    }

    // Validação do Relatório Fotográfico e Legendas
    const fotosObrigatorias = hasReportDanosOrPrejuizos({ report, danos, prejuizos });
    if (fotosObrigatorias && anexos.length === 0) {
        errors.push('É obrigatório anexar ao menos uma fotografia na etapa de Fotos quando houver registro de Danos ou Prejuízos.');
    }

    anexos.forEach((foto, idx) => {
        const validCount = countValidCaptionChars(foto.descricao);
        if (validCount < MIN_PHOTO_CAPTION_VALID_CHARS) {
            errors.push(
                `Foto #${idx + 1}: a legenda é obrigatória e deve ter no mínimo ${MIN_PHOTO_CAPTION_VALID_CHARS} caracteres válidos (apenas letras e números, sem espaços ou caracteres especiais — atual: ${validCount}/${MIN_PHOTO_CAPTION_VALID_CHARS}).`
            );
        }
    });

    const openPendencias = pendencias.filter(p => p.situacao === 'ABERTA');
    if (report?.status === 'DEVOLVIDO' && openPendencias.length > 0) {
        errors.push(`Existem ${openPendencias.length} pendência(s) aberta(s) da Defesa Civil. Marque-as como resolvidas após corrigir.`);
    }

    if (!report?.declaracao_responsabilidade) {
        errors.push('É obrigatório confirmar a declaração de veracidade e responsabilidade antes de enviar.');
    }

    return errors;
};

export const formatBRL = (value) => {
    if (value === null || value === undefined || value === '') return '—';
    const num = Number(value);
    if (isNaN(num)) return '—';
    return num.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
};
