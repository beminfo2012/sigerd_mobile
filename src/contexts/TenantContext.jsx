import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import {
    DEFAULT_TENANT_ID,
    DEFAULT_TENANT_FALLBACK,
    isStrictSuperAdmin,
    isTenantModuleEnabled,
    getTenantById,
    listTenants,
} from '../services/tenantService';

const TENANT_CACHE_KEY = 'sigerd_active_tenant_v1';

export const TenantContext = createContext({
    tenant: DEFAULT_TENANT_FALLBACK,
    tenants: [DEFAULT_TENANT_FALLBACK],
    activeTenantId: DEFAULT_TENANT_ID,
    isSuperAdmin: false,
    loading: false,
    tableMissing: false,
    isModuleEnabled: () => true,
    refreshTenant: async () => {},
    switchTenant: async () => {},
});

export const TenantProvider = ({ userProfile, children }) => {
    const [tenant, setTenant] = useState(() => {
        try {
            const cached = localStorage.getItem(TENANT_CACHE_KEY);
            return cached ? JSON.parse(cached) : DEFAULT_TENANT_FALLBACK;
        } catch {
            return DEFAULT_TENANT_FALLBACK;
        }
    });
    const [tenants, setTenants] = useState([DEFAULT_TENANT_FALLBACK]);
    const [tableMissing, setTableMissing] = useState(false);
    const [loading, setLoading] = useState(false);

    const isSuperAdmin = isStrictSuperAdmin(userProfile);

    const activeTenantId = tenant?.id || userProfile?.tenant_id || DEFAULT_TENANT_ID;

    const refreshTenant = useCallback(async () => {
        if (!userProfile) return;
        setLoading(true);
        try {
            const targetId = userProfile.tenant_id || DEFAULT_TENANT_ID;
            const current = await getTenantById(targetId);
            setTenant(current);
            try {
                localStorage.setItem(TENANT_CACHE_KEY, JSON.stringify(current));
            } catch { /* ignore */ }

            if (isSuperAdmin) {
                const res = await listTenants();
                setTenants(res.data || [current]);
                setTableMissing(Boolean(res.tableMissing));
            } else {
                setTenants([current]);
            }
        } finally {
            setLoading(false);
        }
    }, [userProfile, isSuperAdmin]);

    useEffect(() => {
        if (userProfile) {
            refreshTenant();
        }
    }, [userProfile?.id, userProfile?.tenant_id, refreshTenant]);

    const switchTenant = useCallback(async (tenantId) => {
        if (!isSuperAdmin || !tenantId) return;
        const found = tenants.find((t) => t.id === tenantId) || (await getTenantById(tenantId));
        if (found) {
            setTenant(found);
            try {
                localStorage.setItem(TENANT_CACHE_KEY, JSON.stringify(found));
            } catch { /* ignore */ }
        }
    }, [isSuperAdmin, tenants]);

    const isModuleEnabled = useCallback(
        (moduleKey) => isTenantModuleEnabled(tenant, moduleKey),
        [tenant]
    );

    return (
        <TenantContext.Provider
            value={{
                tenant,
                tenants,
                activeTenantId,
                isSuperAdmin,
                loading,
                tableMissing,
                isModuleEnabled,
                refreshTenant,
                switchTenant,
            }}
        >
            {children}
        </TenantContext.Provider>
    );
};

export const useTenant = () => useContext(TenantContext);

export default TenantContext;
