import { describe, it, expect, beforeEach } from 'vitest';
import { OPENAPI_SPEC } from '../../../../api/refprecos/v1/contrato.js';
import { buscarValoracoesParaRedap } from '../../redap/integracoes/refprecos/refprecosAdapter.js';
import {
    gerarChaveIdempotencia,
    salvarRascunhoOffline,
    listarRascunhosOffline,
    removerRascunhoOffline,
} from '../offlineSync.js';

describe('Fase 5 — Contrato e Degradação Graciosa do Adaptador REDAP', () => {
    it('expõe contrato OpenAPI v1 com paths obrigatórios', () => {
        expect(OPENAPI_SPEC.openapi).toBe('3.0.3');
        expect(OPENAPI_SPEC.paths).toHaveProperty('/health');
        expect(OPENAPI_SPEC.paths).toHaveProperty('/referenciais');
        expect(OPENAPI_SPEC.paths).toHaveProperty('/neon-consulta');
    });

    it('degrada graciosamente quando feature flag do tenant está desligada', async () => {
        const res = await buscarValoracoesParaRedap({
            tenantId: '00000000-0000-0000-0000-000000000000',
            eventoId: 'ev-1',
            moduloHabilitado: false,
        });
        expect(res.disponivel).toBe(false);
        expect(res.motivo).toMatch(/desabilitado/i);
        expect(res.totais.RESP.validado).toBe('0.00');
    });
});

describe('Fase 6 — Fila Offline e Idempotência', () => {
    beforeEach(() => {
        const store = new Map();
        globalThis.localStorage = {
            getItem: (k) => store.get(k) ?? null,
            setItem: (k, v) => store.set(k, String(v)),
            removeItem: (k) => store.delete(k),
        };
    });

    it('salva e lista rascunho offline com chave de idempotência sem duplicar', () => {
        const chave = gerarChaveIdempotencia();
        salvarRascunhoOffline({ chaveIdempotencia: chave, natureza: 'RESP', valor: '100.00' });
        salvarRascunhoOffline({ chaveIdempotencia: chave, natureza: 'RESP', valor: '200.00' });

        const lista = listarRascunhosOffline();
        expect(lista).toHaveLength(1);
        expect(lista[0].valor).toBe('200.00');

        removerRascunhoOffline(chave);
        expect(listarRascunhosOffline()).toHaveLength(0);
    });
});
