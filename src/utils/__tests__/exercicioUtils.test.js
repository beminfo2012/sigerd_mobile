import { describe, it, expect } from 'vitest';
import {
    extractYearFromValue,
    getRecordExercicio,
    isActiveCrossYearRecord,
    filterRecordsByExercicio,
    getAvailableExercicios,
} from '../exercicioUtils';

describe('exercicioUtils - Gestão por Exercício Anual', () => {
    it('classifica vistoria de 28/12/2026 cadastrada em 03/01/2027 no exercício de 2026 (data do fato)', () => {
        const vistoriaTardia = {
            vistoria_id: '412/2026',
            data_hora: '2026-12-28T14:30:00.000Z',
            created_at: '2027-01-03T09:15:00.000Z',
        };
        expect(getRecordExercicio(vistoriaTardia, 'vistorias')).toBe(2026);
    });

    it('classifica novos registros de 2027 corretamente', () => {
        const ocorrencia2027 = {
            ocorrencia_id_format: '001/2027',
            data_ocorrencia: '2027-01-05',
            created_at: '2027-01-05T10:00:00.000Z',
        };
        expect(getRecordExercicio(ocorrencia2027, 'ocorrencias')).toBe(2027);
    });

    it('extrai ano de formatos ISO, BR e sufixo /YYYY', () => {
        expect(extractYearFromValue('2026-12-31')).toBe(2026);
        expect(extractYearFromValue('28/12/2026')).toBe(2026);
        expect(extractYearFromValue('005/2027')).toBe(2027);
        expect(extractYearFromValue(2028)).toBe(2028);
        expect(extractYearFromValue('')).toBeNull();
    });

    it('permite consulta consolidada quando exercicio = "todos"', () => {
        const records = [
            { id: 1, data_hora: '2026-05-10T10:00:00Z' },
            { id: 2, data_hora: '2027-02-15T10:00:00Z' },
        ];
        expect(filterRecordsByExercicio(records, 'todos', 'vistorias')).toHaveLength(2);
        expect(filterRecordsByExercicio(records, 2026, 'vistorias')).toHaveLength(1);
        expect(filterRecordsByExercicio(records, 2027, 'vistorias')).toHaveLength(1);
    });

    it('acompanha interdições vigentes de 2026 em 2027 sem duplicar e oculta desinterditadas', () => {
        const interdicaoAtiva2026 = {
            interdicao_id: '010/2026',
            data_hora: '2026-11-20T12:00:00Z',
            status: 'Interditada',
        };
        const interdicaoLiberada2026 = {
            interdicao_id: '011/2026',
            data_hora: '2026-10-15T12:00:00Z',
            status: 'Desinterditada',
        };

        expect(isActiveCrossYearRecord(interdicaoAtiva2026, 2027, 'interdicoes')).toBe(true);
        expect(isActiveCrossYearRecord(interdicaoLiberada2026, 2027, 'interdicoes')).toBe(false);

        const list2027 = filterRecordsByExercicio(
            [interdicaoAtiva2026, interdicaoLiberada2026],
            2027,
            'interdicoes',
            { includeCrossYearActive: true }
        );
        expect(list2027.map((i) => i.interdicao_id)).toEqual(['010/2026']);
    });

    it('acompanha ocorrências prolongadas entre 2026 e 2027', () => {
        const ocorrenciaProlongada = {
            ocorrencia_id_format: '099/2026',
            data_ocorrencia: '2026-12-29',
            data_fim_ocorrencia: '2027-01-08',
            status: 'Em Atendimento',
        };
        const ocorrenciaEncerrada2026 = {
            ocorrencia_id_format: '098/2026',
            data_ocorrencia: '2026-12-10',
            data_fim_ocorrencia: '2026-12-12',
            status: 'Finalizada',
        };

        expect(isActiveCrossYearRecord(ocorrenciaProlongada, 2027, 'ocorrencias')).toBe(true);
        expect(isActiveCrossYearRecord(ocorrenciaEncerrada2026, 2027, 'ocorrencias')).toBe(false);
    });

    it('lista exercícios disponíveis a partir de 2026 incluindo 2027+', () => {
        const years = getAvailableExercicios([2028]);
        expect(years).toContain(2026);
        expect(years).toContain(2027);
        expect(years).toContain(2028);
    });
});
