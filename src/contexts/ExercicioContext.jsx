import React, { createContext, useContext, useState, useCallback, useMemo } from 'react';
import {
    getActiveExercicioSync,
    setActiveExercicioSync,
    getAvailableExercicios,
    getDefaultExercicio,
    normalizeExercicio,
} from '../utils/exercicioUtils';

export const ExercicioContext = createContext({
    exercicio: getDefaultExercicio(),
    setExercicio: () => {},
    availableExercicios: getAvailableExercicios(),
    registerExercicioYears: () => {},
    isConsolidated: false,
    currentDefaultExercicio: getDefaultExercicio(),
});

export const ExercicioProvider = ({ children }) => {
    const [exercicio, setExercicioState] = useState(() => getActiveExercicioSync());
    const [extraYears, setExtraYears] = useState([]);

    const setExercicio = useCallback((nextValue) => {
        const normalized = normalizeExercicio(nextValue);
        setExercicioState(normalized);
        setActiveExercicioSync(normalized);
        try {
            window.dispatchEvent(new CustomEvent('exercicio-changed', { detail: { exercicio: normalized } }));
        } catch {
            // ignore
        }
    }, []);

    const registerExercicioYears = useCallback((years) => {
        if (!Array.isArray(years) || years.length === 0) return;
        setExtraYears((prev) => {
            const merged = new Set([...prev, ...years.map((y) => parseInt(y, 10)).filter((y) => !isNaN(y) && y >= 2020 && y <= 2100)]);
            if (merged.size === prev.length) return prev;
            return Array.from(merged);
        });
    }, []);

    const availableExercicios = useMemo(() => getAvailableExercicios(extraYears), [extraYears]);

    const value = useMemo(
        () => ({
            exercicio,
            setExercicio,
            availableExercicios,
            registerExercicioYears,
            isConsolidated: exercicio === 'todos',
            currentDefaultExercicio: getDefaultExercicio(),
        }),
        [exercicio, setExercicio, availableExercicios, registerExercicioYears]
    );

    return (
        <ExercicioContext.Provider value={value}>
            {children}
        </ExercicioContext.Provider>
    );
};

export const useExercicio = () => useContext(ExercicioContext);

export default ExercicioContext;
