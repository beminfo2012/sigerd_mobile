import { useState, useEffect, useMemo, useCallback } from 'react';
import {
    listBairros,
    listLogradouros,
    getCachedBairrosSync,
    getCachedLogradourosSync,
} from '../services/localidadesService';

/**
 * Hook centralizado para consumir Bairros e Logradouros (Ruas) diretamente do banco de dados,
 * com cache local instantâneo para modo offline e atualização automática ao editar em Configurações.
 */
export function useLocalidades() {
    const [bairrosRows, setBairrosRows] = useState(() => getCachedBairrosSync());
    const [logradouros, setLogradouros] = useState(() => getCachedLogradourosSync());
    const [loading, setLoading] = useState(false);

    const load = useCallback(async (forceRefresh = false) => {
        setLoading(true);
        try {
            const [bRes, rRes] = await Promise.all([
                listBairros({ forceRefresh }),
                listLogradouros({ forceRefresh }),
            ]);
            if (bRes?.data && bRes.data.length > 0) {
                setBairrosRows(bRes.data);
            }
            if (rRes?.data && rRes.data.length > 0) {
                setLogradouros(rRes.data);
            }
        } catch (err) {
            console.warn('[useLocalidades] Falha ao atualizar localidades:', err);
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        load(false);
        const handleUpdate = () => load(true);
        window.addEventListener('localidades-updated', handleUpdate);
        return () => window.removeEventListener('localidades-updated', handleUpdate);
    }, [load]);

    const bairros = useMemo(() => {
        const set = new Set();
        (bairrosRows || []).forEach((b) => {
            if (b?.nome) set.add(b.nome.trim());
        });
        return Array.from(set).sort((a, b) => a.localeCompare(b, 'pt-BR'));
    }, [bairrosRows]);

    return {
        bairros,
        bairrosRows,
        logradouros,
        loading,
        refresh: () => load(true),
    };
}

export default useLocalidades;
