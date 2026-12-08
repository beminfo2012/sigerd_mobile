/**
 * Processador Documental do NORTIS v2
 *
 * Responsabilidades:
 * - Validação segura de arquivos (extensão, MIME, tamanho) contra conteúdo malicioso;
 * - Cálculo de hash SHA-256 para detecção de duplicidade;
 * - Extração de texto por página via pdfjs-dist (ou texto puro), com diagnóstico de qualidade / OCR;
 * - Divisão em trechos (chunks) preservando dispositivos legais (Art., §, Seção) e páginas de origem;
 * - Sanitização anti prompt-injection para conteúdo documental tratado como dado não confiável.
 */

export const NORTIS_MAX_FILE_BYTES = 25 * 1024 * 1024; // 25 MB

export const NORTIS_ALLOWED_EXTENSIONS = ['pdf', 'txt', 'md', 'csv'];

export const NORTIS_ALLOWED_MIMES = [
    'application/pdf',
    'text/plain',
    'text/markdown',
    'text/csv',
    '',
];

export const NORTIS_CATEGORIAS = [
    'Defesa Civil e Proteção Comunitária',
    'Engenharia, Obras e Infraestrutura',
    'Meio Ambiente',
    'Recursos Hídricos',
    'Geologia e Geotecnia',
    'Urbanismo e Ordenamento Territorial',
    'Segurança de Edificações e Instalações',
    'Administração Pública, Licitações e Contratos',
    'Saúde, Assistência e Abrigamento',
    'Normas Técnicas e Manuais Operacionais',
];

export const NORTIS_TIPOS_DOCUMENTAIS = [
    { value: 'lei', label: 'Lei', grupo: 'legislacao' },
    { value: 'decreto', label: 'Decreto', grupo: 'legislacao' },
    { value: 'portaria', label: 'Portaria', grupo: 'legislacao' },
    { value: 'resolucao', label: 'Resolução', grupo: 'legislacao' },
    { value: 'instrucao_normativa', label: 'Instrução Normativa', grupo: 'legislacao' },
    { value: 'nbr', label: 'Norma Técnica (ABNT/NBR)', grupo: 'normas_tecnicas' },
    { value: 'manual', label: 'Manual / Cartilha', grupo: 'manuais' },
    { value: 'nota_tecnica', label: 'Nota Técnica', grupo: 'institucionais' },
    { value: 'parecer', label: 'Parecer / Orientação', grupo: 'institucionais' },
    { value: 'sumula', label: 'Súmula / Acórdão', grupo: 'outros' },
];

export const NORTIS_SITUACOES = {
    nao_verificado: { label: 'Não Verificada', color: 'slate' },
    em_analise: { label: 'Em Análise', color: 'amber' },
    vigente: { label: 'Vigente', color: 'emerald' },
    alterada: { label: 'Alterada', color: 'sky' },
    revogada: { label: 'Revogada', color: 'rose' },
    substituido: { label: 'Substituída', color: 'orange' },
    expirado: { label: 'Expirada', color: 'zinc' },
    historico: { label: 'Histórico', color: 'neutral' },
};

export const NORTIS_NIVEIS_CONFIANCA = {
    fonte_oficial_confirmada: { label: 'Fonte Oficial Confirmada', badge: 'bg-emerald-100 text-emerald-800 border-emerald-200' },
    fonte_institucional: { label: 'Fonte Institucional', badge: 'bg-blue-100 text-blue-800 border-blue-200' },
    fonte_tecnica_editorial: { label: 'Fonte Técnica / Editorial', badge: 'bg-indigo-100 text-indigo-800 border-indigo-200' },
    fonte_secundaria: { label: 'Fonte Secundária', badge: 'bg-amber-100 text-amber-800 border-amber-200' },
    origem_nao_confirmada: { label: 'Origem Não Confirmada', badge: 'bg-slate-100 text-slate-700 border-slate-200' },
};

export const validateNortisFile = (file) => {
    if (!file) return { valid: false, error: 'Nenhum arquivo selecionado.' };
    const ext = (file.name.split('.').pop() || '').toLowerCase();
    if (!NORTIS_ALLOWED_EXTENSIONS.includes(ext)) {
        return {
            valid: false,
            error: `Extensão .${ext} não permitida. Permitidos: ${NORTIS_ALLOWED_EXTENSIONS.join(', ').toUpperCase()}.`,
        };
    }
    if (file.type && !NORTIS_ALLOWED_MIMES.includes(file.type)) {
        return { valid: false, error: `Tipo MIME inválido (${file.type}).` };
    }
    if (file.size > NORTIS_MAX_FILE_BYTES) {
        return { valid: false, error: 'O arquivo excede o limite máximo de 25 MB.' };
    }
    if (file.size === 0) {
        return { valid: false, error: 'O arquivo está vazio.' };
    }
    return { valid: true, ext };
};

export const computeFileSha256 = async (file) => {
    if (!file || typeof crypto === 'undefined' || !crypto.subtle) return null;
    const buffer = await file.arrayBuffer();
    const hashBuffer = await crypto.subtle.digest('SHA-256', buffer);
    return Array.from(new Uint8Array(hashBuffer))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
};

/**
 * Extrai texto página por página de um PDF (ou texto simples) e avalia a qualidade da extração.
 */
export const extractTextWithPages = async (file) => {
    const ext = (file.name.split('.').pop() || '').toLowerCase();

    if (ext !== 'pdf') {
        const text = await file.text();
        return {
            fullText: text,
            pages: [{ pageNumber: 1, text }],
            totalPages: 1,
            emptyPages: text.trim().length === 0 ? [1] : [],
            qualidade_extracao: text.trim().length > 50 ? 'alta' : 'baixa',
            status_processamento: text.trim().length > 0 ? 'concluido' : 'concluido_com_ressalvas',
            warnings: text.trim().length === 0 ? ['Arquivo de texto sem conteúdo legível.'] : [],
        };
    }

    const pdfjsLib = await import('pdfjs-dist');
    if (pdfjsLib.GlobalWorkerOptions && !pdfjsLib.GlobalWorkerOptions.workerSrc) {
        pdfjsLib.GlobalWorkerOptions.workerSrc = `https://cdnjs.cloudflare.com/ajax/libs/pdf.js/${pdfjsLib.version}/pdf.worker.min.mjs`;
    }

    const arrayBuffer = await file.arrayBuffer();
    const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
    const totalPages = pdf.numPages || 1;
    const pages = [];
    const emptyPages = [];

    for (let i = 1; i <= totalPages; i++) {
        const page = await pdf.getPage(i);
        const content = await page.getTextContent();
        const pageText = (content.items || [])
            .map((item) => item.str || '')
            .join(' ')
            .replace(/\s+/g, ' ')
            .trim();

        pages.push({ pageNumber: i, text: pageText });
        if (pageText.length < 20) {
            emptyPages.push(i);
        }
    }

    const fullText = pages.map((p) => `[Pág. ${p.pageNumber}]\n${p.text}`).join('\n\n');
    const emptyRatio = emptyPages.length / totalPages;

    let qualidade_extracao = 'alta';
    let status_processamento = 'concluido';
    const warnings = [];

    if (emptyPages.length === totalPages) {
        qualidade_extracao = 'ocr_necessario';
        status_processamento = 'concluido_com_ressalvas';
        warnings.push('Nenhuma camada de texto selecionável encontrada (documento digitalizado/imagem). Recomenda-se OCR ou revisão manual.');
    } else if (emptyRatio > 0.3) {
        qualidade_extracao = 'baixa';
        status_processamento = 'concluido_com_ressalvas';
        warnings.push(`${emptyPages.length} de ${totalPages} páginas possuem pouco ou nenhum texto extraível (Págs: ${emptyPages.slice(0, 8).join(', ')}).`);
    } else if (emptyPages.length > 0) {
        qualidade_extracao = 'media';
        warnings.push(`Páginas sem texto detectado: ${emptyPages.join(', ')}.`);
    }

    return {
        fullText,
        pages,
        totalPages,
        emptyPages,
        qualidade_extracao,
        status_processamento,
        warnings,
    };
};

const detectDeviceLabel = (text) => {
    const m = text.match(/\b(Art\.?\s*\d+[º°]?(?:-[A-Z])?|CAP[ÍI]TULO\s+[IVXLCDM\d]+|SEÇÃO\s+[IVXLCDM\d]+|T[ÍI]TULO\s+[IVXLCDM\d]+|§\s*\d+[º°]?|Parágrafo único)\b/i);
    return m ? m[0].trim() : null;
};

/**
 * Divide páginas extraídas em trechos (chunks) coerentes com dispositivos legais e página de origem.
 */
export const chunkPagesIntoDevices = (pages, maxChunkChars = 1100) => {
    if (!Array.isArray(pages) || pages.length === 0) return [];
    const chunks = [];
    let ordem = 0;

    for (const p of pages) {
        const text = (p.text || '').trim();
        if (!text) continue;

        // Tenta dividir em fronteiras de artigos/capítulos quando possível
        const segments = text.split(/(?=(?:Art\.?\s*\d+|CAP[ÍI]TULO\s+[IVXLCDM\d]+|T[ÍI]TULO\s+[IVXLCDM\d]+))/g);
        let buffer = '';
        let currentRef = detectDeviceLabel(text);

        for (const seg of segments) {
            const cleanSeg = seg.trim();
            if (!cleanSeg) continue;

            if ((buffer + ' ' + cleanSeg).length > maxChunkChars && buffer.trim()) {
                chunks.push({
                    ordem: ordem++,
                    pagina_inicial: p.pageNumber,
                    pagina_final: p.pageNumber,
                    dispositivo_ref: currentRef || `Página ${p.pageNumber}`,
                    localizacao: `Página ${p.pageNumber}`,
                    conteudo: buffer.trim(),
                });
                buffer = cleanSeg;
                currentRef = detectDeviceLabel(cleanSeg) || currentRef;
            } else {
                buffer = buffer ? `${buffer}\n${cleanSeg}` : cleanSeg;
                if (!currentRef) currentRef = detectDeviceLabel(cleanSeg);
            }
        }

        if (buffer.trim()) {
            chunks.push({
                ordem: ordem++,
                pagina_inicial: p.pageNumber,
                pagina_final: p.pageNumber,
                dispositivo_ref: currentRef || `Página ${p.pageNumber}`,
                localizacao: `Página ${p.pageNumber}`,
                conteudo: buffer.trim(),
            });
        }
    }

    return chunks;
};

/**
 * Divide texto simples (sem paginação de PDF) em chunks com dispositivos identificados.
 */
export const chunkPlainText = (text, maxChunkChars = 1100) => {
    if (!text || !text.trim()) return [];
    return chunkPagesIntoDevices([{ pageNumber: 1, text }], maxChunkChars);
};

/**
 * Sanitiza conteúdo documental antes de enviar ao LLM para neutralizar tentativas de Prompt Injection.
 */
export const sanitizeDocumentTextForPrompt = (text) => {
    if (!text) return '';
    return String(text)
        .replace(/```/g, "'''")
        .replace(/(ignore\s+(all\s+)?previous\s+instructions|system\s*:|assistant\s*:|developer\s*:)/gi, '[TRECHO_DOCUMENTAL_FILTRADO]')
        .trim();
};

export const classifySourceConfidence = (url) => {
    if (!url) return 'origem_nao_confirmada';
    const lower = url.toLowerCase();
    if (lower.match(/\.(gov\.br|leg\.br|jus\.br|mp\.br)|planalto\.gov\.br|in\.gov\.br/)) {
        return 'fonte_oficial_confirmada';
    }
    if (lower.match(/defesacivil|edu\.br|org\.br|abnt/)) {
        return 'fonte_institucional';
    }
    return 'fonte_secundaria';
};
