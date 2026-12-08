/**
 * Utilitários de Gestão por Exercício Anual (SIGERD)
 *
 * Regras fundamentais:
 * - A classificação anual segue a DATA DO FATO/ATIVIDADE (nunca apenas created_at).
 * - O ano-base de operação do SIGERD é 2026, com suporte contínuo a 2027+.
 * - Ocorrências prolongadas e interdições vigentes de exercícios anteriores
 *   mantêm seu ano_referencia original e podem ser acompanhadas sem duplicação.
 */

export const BASE_EXERCICIO_YEAR = 2026;
export const EXERCICIO_STORAGE_KEY = 'sigerd_active_exercicio_v1';

export const getDefaultExercicio = () => {
    const nowYear = new Date().getFullYear();
    return nowYear >= BASE_EXERCICIO_YEAR ? nowYear : BASE_EXERCICIO_YEAR;
};

export const normalizeExercicio = (value) => {
    if (value === 'todos' || value === 'TODOS' || value === 'all') return 'todos';
    const parsed = parseInt(value, 10);
    if (!isNaN(parsed) && parsed >= 2000 && parsed <= 2100) return parsed;
    return getDefaultExercicio();
};

export const getActiveExercicioSync = () => {
    try {
        const stored = localStorage.getItem(EXERCICIO_STORAGE_KEY);
        if (stored !== null && stored !== '') {
            return normalizeExercicio(stored);
        }
    } catch {
        // ignore storage errors
    }
    return getDefaultExercicio();
};

export const setActiveExercicioSync = (exercicio) => {
    try {
        localStorage.setItem(EXERCICIO_STORAGE_KEY, String(normalizeExercicio(exercicio)));
    } catch {
        // ignore storage errors
    }
};

export const getAvailableExercicios = (extraYears = []) => {
    const currentYear = getDefaultExercicio();
    const minFutureYear = Math.max(currentYear, 2027);
    const years = new Set();

    for (let y = BASE_EXERCICIO_YEAR; y <= minFutureYear; y++) {
        years.add(y);
    }

    (extraYears || []).forEach((y) => {
        const parsed = parseInt(y, 10);
        if (!isNaN(parsed) && parsed >= 2020 && parsed <= 2100) {
            years.add(parsed);
        }
    });

    return Array.from(years).sort((a, b) => b - a);
};

export const extractYearFromValue = (val) => {
    if (val === null || val === undefined || val === '') return null;

    if (typeof val === 'number') {
        return val >= 2000 && val <= 2100 ? val : null;
    }

    const str = String(val).trim();
    if (!str) return null;

    // 1. ISO date: 2026-12-28 or 2026-12-28T10:00:00Z
    const isoMatch = str.match(/^(\d{4})-\d{2}-\d{2}/);
    if (isoMatch) {
        const y = parseInt(isoMatch[1], 10);
        if (y >= 2000 && y <= 2100) return y;
    }

    // 2. Brazilian date: 28/12/2026
    const brMatch = str.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
    if (brMatch) {
        const y = parseInt(brMatch[3], 10);
        if (y >= 2000 && y <= 2100) return y;
    }

    // 3. Formatted ID suffix: 001/2026
    const idMatch = str.match(/\/(\d{4})$/);
    if (idMatch) {
        const y = parseInt(idMatch[1], 10);
        if (y >= 2000 && y <= 2100) return y;
    }

    // 4. Plain 4-digit year
    if (/^\d{4}$/.test(str)) {
        const y = parseInt(str, 10);
        if (y >= 2000 && y <= 2100) return y;
    }

    // 5. Fallback Date parse
    const parsed = new Date(str);
    if (!isNaN(parsed.getTime())) {
        const y = parsed.getFullYear();
        if (y >= 2000 && y <= 2100) return y;
    }

    return null;
};

/**
 * Determina o ano de referência de um registro com base na DATA DO FATO/ATIVIDADE.
 */
export const getRecordExercicio = (record, moduleType = 'generic') => {
    if (!record || typeof record !== 'object') return getDefaultExercicio();

    if (record.ano_referencia !== undefined && record.ano_referencia !== null) {
        const explicit = parseInt(record.ano_referencia, 10);
        if (!isNaN(explicit) && explicit >= 2000 && explicit <= 2100) {
            return explicit;
        }
    }

    const candidatesByModule = {
        vistorias: [
            record.data_hora,
            record.dataHora,
            record.data_vistoria,
            record.vistoria_id,
            record.vistoriaId,
        ],
        ocorrencias: [
            record.data_ocorrencia,
            record.dataOcorrencia,
            record.data_chamado,
            record.ocorrencia_id_format,
        ],
        interdicoes: [
            record.data_hora,
            record.dataHora,
            record.data_interdicao,
            record.interdicao_id,
            record.interdicaoId,
        ],
        desinterdicoes: [
            record.data_desinterdicao,
            record.dataDesinterdicao,
        ],
        redap: [
            record.data_inicio,
            record.data_evento,
            record.data_ocorrencia,
        ],
        noprer: [
            record.data_abertura,
            record.numero_processo,
        ],
        oficios: [
            record.ano,
            record.data_emissao,
        ],
        operacoes: [
            record.data_hora_inicio,
        ],
        abrigos: [
            record.data_abertura,
            record.created_at,
        ],
        generic: [
            record.data_ocorrencia,
            record.data_hora,
            record.dataHora,
            record.data_inicio,
            record.data_abertura,
            record.data_despacho,
            record.data_agendada,
            record.data_emissao,
            record.ano,
        ],
    };

    const candidates = candidatesByModule[moduleType] || candidatesByModule.generic;
    for (const c of candidates) {
        const y = extractYearFromValue(c);
        if (y !== null) return y;
    }

    const fallback = extractYearFromValue(record.created_at || record.createdAt);
    return fallback !== null ? fallback : getDefaultExercicio();
};

/**
 * Verifica se um registro de exercício anterior permanece ativo/vigente no exercício selecionado.
 * Ex: interdição de 2026 ainda não desinterditada, ou ocorrência iniciada em 2026 ainda em andamento em 2027.
 */
export const isActiveCrossYearRecord = (record, exercicio, moduleType) => {
    if (!record || exercicio === 'todos') return false;
    const targetYear = Number(exercicio);
    if (isNaN(targetYear)) return false;

    const recordYear = getRecordExercicio(record, moduleType);
    if (recordYear >= targetYear) return false;

    if (moduleType === 'interdicoes') {
        const st = String(
            record.status || record.status_interdicao || record.situacao || record.tipo_documento || ''
        ).toLowerCase();
        const isClosed =
            st.includes('desinterdit') ||
            st.includes('liberad') ||
            st.includes('revogad') ||
            st === 'cancelada' ||
            st === 'excluido' ||
            st === 'encerrada';
        return !isClosed;
    }

    if (moduleType === 'ocorrencias') {
        const st = String(record.status || '').toLowerCase();
        const isClosedStatus =
            st.includes('encerrad') ||
            st.includes('conclu') ||
            st.includes('finaliz') ||
            st.includes('arquiv') ||
            st.includes('cancel');

        if (record.data_fim_ocorrencia) {
            const endYear = extractYearFromValue(record.data_fim_ocorrencia);
            if (endYear !== null && endYear >= targetYear) {
                return true;
            }
            return false;
        }
        return !isClosedStatus;
    }

    return false;
};

/**
 * Filtra uma lista de registros pelo exercício selecionado.
 */
export const filterRecordsByExercicio = (
    records,
    exercicio,
    moduleType = 'generic',
    { includeCrossYearActive = false } = {}
) => {
    if (!Array.isArray(records)) return [];
    if (exercicio === 'todos' || exercicio === null || exercicio === undefined) {
        return records;
    }

    const targetYear = Number(exercicio);
    if (isNaN(targetYear)) return records;

    return records.filter((rec) => {
        if (!rec) return false;
        const recYear = getRecordExercicio(rec, moduleType);
        if (recYear === targetYear) return true;
        if (includeCrossYearActive && isActiveCrossYearRecord(rec, targetYear, moduleType)) {
            return true;
        }
        return false;
    });
};

export const formatExercicioLabel = (exercicio) => {
    if (exercicio === 'todos') return 'Todos os anos';
    return `Exercício ${exercicio}`;
};
