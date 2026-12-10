-- ============================================================================
-- SIGERD Mobile - Bucket Específico para Logos de Clientes (Multi-Tenant)
-- ============================================================================
--   1. Garante que `public.tenants` possua as colunas `logo_defesa_civil_url`
--      e `logo_prefeitura_url`.
--   2. Cria o bucket público `tenant_logos` no Supabase Storage com limite de
--      5 MB e MIME types de imagem (PNG, JPEG, WebP, SVG).
--   3. Configura políticas RLS de leitura pública e escrita restrita a
--      usuários autenticados (SuperAdmin / Admin).
-- ============================================================================

ALTER TABLE public.tenants
    ADD COLUMN IF NOT EXISTS logo_defesa_civil_url text,
    ADD COLUMN IF NOT EXISTS logo_prefeitura_url text;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
    'tenant_logos',
    'tenant_logos',
    true,
    5242880,
    ARRAY['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml']
)
ON CONFLICT (id) DO UPDATE SET
    public = true,
    file_size_limit = 5242880,
    allowed_mime_types = ARRAY['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml'];

DROP POLICY IF EXISTS "tenant_logos_public_read" ON storage.objects;
CREATE POLICY "tenant_logos_public_read"
    ON storage.objects FOR SELECT
    USING (bucket_id = 'tenant_logos');

DROP POLICY IF EXISTS "tenant_logos_authenticated_insert" ON storage.objects;
CREATE POLICY "tenant_logos_authenticated_insert"
    ON storage.objects FOR INSERT
    TO authenticated
    WITH CHECK (bucket_id = 'tenant_logos');

DROP POLICY IF EXISTS "tenant_logos_authenticated_update" ON storage.objects;
CREATE POLICY "tenant_logos_authenticated_update"
    ON storage.objects FOR UPDATE
    TO authenticated
    USING (bucket_id = 'tenant_logos')
    WITH CHECK (bucket_id = 'tenant_logos');

DROP POLICY IF EXISTS "tenant_logos_authenticated_delete" ON storage.objects;
CREATE POLICY "tenant_logos_authenticated_delete"
    ON storage.objects FOR DELETE
    TO authenticated
    USING (bucket_id = 'tenant_logos');
