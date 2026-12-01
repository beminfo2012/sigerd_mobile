/**
 * CEMADEN Data Service — Multi-Tenant (dinâmico por código IBGE do cliente ativo)
 */
import { getActiveTenantSync } from './tenantService';

const API_BASE = 'https://sws.cemaden.gov.br/PED/rest';

// Metadata opcional para estações conhecidas de SMJ (fallback de coordenadas)
export const STATION_METADATA = {
    '320455902A': { name: 'Vila de Jetibá', lat: -19.974, lon: -40.697 },
    '320455901A': { name: 'Alto Rio Possmoser', lat: -19.912, lon: -40.735 },
    '320455903A': { name: 'São Luis', lat: -20.015, lon: -40.758 },
    'SEDE_DEFESA_CIVIL': { name: 'SEDE DEFESA CIVIL', lat: -20.0406, lon: -40.7456 }
};

export const cemadenService = {
    /**
     * Fetches cumulative rainfall for the active tenant's municipality using IBGE code.
     */
    async getRainfallData(ibgeOverride = null) {
        const activeTenant = getActiveTenantSync();
        const targetIbge = String(ibgeOverride || activeTenant?.codigo_ibge || '3204559').trim();

        try {
            const isDev = typeof import.meta !== 'undefined' && import.meta.env && import.meta.env.DEV;
            const baseUrl = isDev ? '/cemaden' : API_BASE;

            const response = await fetch(`${baseUrl}/PED/rest/pcds-acum/acumulados-recentes?codibge=${encodeURIComponent(targetIbge)}`, {
                method: 'GET',
            });

            if (!response.ok) throw new Error('Cemaden rainfall API unreachable');

            const data = await response.json();

            const activeStations = (Array.isArray(data) ? data : []).map(station => {
                const metadata = STATION_METADATA[station.codestacao] || {};
                return {
                    id: station.codestacao,
                    name: metadata.name || station.nomeestacao || 'Estação Cemaden',
                    lat: metadata.lat || (station.latitude ? parseFloat(station.latitude) : null),
                    lon: metadata.lon || (station.longitude ? parseFloat(station.longitude) : null),
                    lng: metadata.lon || (station.longitude ? parseFloat(station.longitude) : null),
                    rain: `${station.acum24h || 0}mm`,
                    rainRaw: station.acum24h || 0,
                    level: this.calculateLevel(station.acum24h || 0),
                    updated: station.datahora || new Date().toISOString()
                };
            }).filter(station => parseFloat(station.rainRaw) > 0);

            return activeStations;

        } catch (error) {
            console.warn('[Cemaden] Error fetching rainfall:', error);
            return [];
        }
    },

    /**
     * Fetches active alerts from Cemaden filtered by the active tenant's IBGE code / city name.
     */
    async getActiveAlerts(ibgeOverride = null, cityOverride = null) {
        const activeTenant = getActiveTenantSync();
        const targetIbge = String(ibgeOverride || activeTenant?.codigo_ibge || '3204559').trim();
        const targetCity = String(cityOverride || activeTenant?.nome_curto || activeTenant?.nome || 'Santa Maria de Jetibá')
            .toLowerCase()
            .normalize("NFD")
            .replace(/[\u0300-\u036f]/g, "");

        try {
            const response = await fetch('https://mapainterativo.cemaden.gov.br/data/alertas.json');
            if (!response.ok) return [];

            const allAlerts = await response.json();

            return (Array.isArray(allAlerts) ? allAlerts : []).filter(alert => {
                const muni = (alert.municipio || '').toLowerCase()
                    .normalize("NFD").replace(/[\u0300-\u036f]/g, "");
                return String(alert.cod_ibge || '') === targetIbge || (targetCity && muni.includes(targetCity));
            });
        } catch (error) {
            console.error('[Cemaden] Error fetching alerts:', error);
            return [];
        }
    },

    /**
     * Simple logic to determine alert level based on 24h rainfall
     */
    calculateLevel(rain) {
        if (rain > 80) return 'Extremo';
        if (rain > 50) return 'Alerta';
        if (rain > 30) return 'Atenção';
        return 'Normal';
    }
};
