-- ============================================================================
-- SIGERD Mobile - Limite Municipal (GeoJSON) e Estações ANA por Cliente
-- ============================================================================

ALTER TABLE public.tenants
    ADD COLUMN IF NOT EXISTS limite_municipal_geojson jsonb NULL,
    ADD COLUMN IF NOT EXISTS estacoes_ana jsonb NOT NULL DEFAULT '[]'::jsonb;

NOTIFY pgrst, 'reload schema';
