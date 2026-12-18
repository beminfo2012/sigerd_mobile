import { describe, it, expect, vi } from 'vitest';
import { compareSemver, checkRemoteVersion, forceHardUpdate } from '../versionCheckService.js';

describe('versionCheckService', () => {
    it('compara versões semânticas corretamente', () => {
        expect(compareSemver('3.0.29', '3.0.28')).toBe(1);
        expect(compareSemver('3.1.0', '3.0.99')).toBe(1);
        expect(compareSemver('3.0.28', '3.0.28')).toBe(0);
        expect(compareSemver('3.0.27', '3.0.28')).toBe(-1);
    });

    it('detecta nova versão disponível em /version.json', async () => {
        const mockFetch = vi.fn().mockResolvedValue({
            ok: true,
            headers: { get: () => 'application/json' },
            json: async () => ({ version: '3.0.29', builtAt: '2026-12-18T10:00:00Z' }),
        });

        const res = await checkRemoteVersion({ currentVersion: '3.0.28', fetchFn: mockFetch });
        expect(res.hasUpdate).toBe(true);
        expect(res.remoteVersion).toBe('3.0.29');
        expect(mockFetch).toHaveBeenCalledTimes(1);
    });

    it('não dispara falso positivo quando versão remota é igual ou menor', async () => {
        const mockFetch = vi.fn().mockResolvedValue({
            ok: true,
            headers: { get: () => 'application/json' },
            json: async () => ({ version: '3.0.28' }),
        });

        const res = await checkRemoteVersion({ currentVersion: '3.0.28', fetchFn: mockFetch });
        expect(res.hasUpdate).toBe(false);
    });

    it('falha silenciosamente quando offline ou sem rede', async () => {
        const mockFetch = vi.fn().mockRejectedValue(new Error('Network error'));
        const res = await checkRemoteVersion({ currentVersion: '3.0.28', fetchFn: mockFetch });
        expect(res.hasUpdate).toBe(false);
        expect(res.offline).toBe(true);
    });

    it('forceHardUpdate aciona updateServiceWorker sem travar', async () => {
        const updateSw = vi.fn().mockResolvedValue(undefined);
        await forceHardUpdate(updateSw);
        expect(updateSw).toHaveBeenCalledWith(true);
    });
});
