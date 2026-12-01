/**
 * LimiteSMJLayer - Componente reutilizável para exibir o limite municipal
 * do cliente (município) logado em qualquer mapa Leaflet do SIGERD.
 *
 * Prioridade de carregamento:
 *  1. `tenant.limite_municipal_geojson` salvo no banco (tabela `public.tenants`)
 *  2. `/limite_smj.json` caso seja Santa Maria de Jetibá (matriz)
 *  3. API oficial de Malhas do IBGE pelo `tenant.codigo_ibge`
 */
import { useEffect, useState } from 'react'
import { GeoJSON } from 'react-leaflet'
import { useTenant } from '../contexts/TenantContext'
import { DEFAULT_TENANT_ID, fetchIbgeMunicipioGeojson } from '../services/tenantService'

const LIMITE_STYLE = {
    color: '#f59e0b', // Amber 500
    fillColor: 'transparent',
    fillOpacity: 0,
    weight: 3,
    dashArray: '8, 6',
    opacity: 1,
    lineCap: 'round',
    lineJoin: 'round'
}

// Cache em memória indexado por tenantId
const _cacheByTenant = new Map()
const _promisesByTenant = new Map()

const fetchBoundaryForTenant = (tenant) => {
    const tenantId = tenant?.id || DEFAULT_TENANT_ID

    // 1. Limite salvo diretamente no banco (public.tenants.limite_municipal_geojson)
    if (tenant?.limite_municipal_geojson) {
        const parsed = typeof tenant.limite_municipal_geojson === 'string'
            ? JSON.parse(tenant.limite_municipal_geojson)
            : tenant.limite_municipal_geojson
        _cacheByTenant.set(tenantId, parsed)
        return Promise.resolve(parsed)
    }

    if (_cacheByTenant.has(tenantId)) {
        return Promise.resolve(_cacheByTenant.get(tenantId))
    }
    if (_promisesByTenant.has(tenantId)) {
        return _promisesByTenant.get(tenantId)
    }

    // 2. Santa Maria de Jetibá -> arquivo local padrão
    let promise
    if (tenantId === DEFAULT_TENANT_ID) {
        promise = fetch('/limite_smj.json')
            .then(res => (res.ok ? res.json() : null))
            .catch(() => null)
    } else if (tenant?.codigo_ibge) {
        // 3. Outro município sem GeoJSON customizado -> busca malha oficial do IBGE pelo código IBGE
        promise = fetchIbgeMunicipioGeojson(tenant.codigo_ibge).catch(() => null)
    } else {
        return Promise.resolve(null)
    }

    const wrapped = promise.then(data => {
        if (data) _cacheByTenant.set(tenantId, data)
        _promisesByTenant.delete(tenantId)
        return data
    })

    _promisesByTenant.set(tenantId, wrapped)
    return wrapped
}

const LimiteSMJLayer = ({ style, keyId }) => {
    const { tenant } = useTenant()
    const tenantId = tenant?.id || DEFAULT_TENANT_ID
    const municipioNome = tenant?.nome_curto || tenant?.nome || 'Santa Maria de Jetibá'
    const [data, setData] = useState(() => _cacheByTenant.get(tenantId) || null)

    useEffect(() => {
        let active = true
        setData(null)
        fetchBoundaryForTenant(tenant).then(d => {
            if (active && d) setData(d)
        })
        return () => { active = false }
    }, [tenantId, tenant?.codigo_ibge, tenant?.limite_municipal_geojson])

    if (!data) return null

    return (
        <GeoJSON
            key={`${keyId || 'limite-municipal'}-${tenantId}`}
            data={data}
            style={() => ({ ...LIMITE_STYLE, ...style })}
            onEachFeature={(feature, layer) => {
                layer.bindPopup(
                    `<div style="font-family:sans-serif;font-size:11px;font-weight:700;color:#334155;padding:2px 4px;">
                        🗺️ Limite Municipal — ${municipioNome}
                    </div>`
                )
            }}
        />
    )
}

export default LimiteSMJLayer
