-- ============================================================================
-- SIGERD Mobile - Remoção Completa do Sistema de Notificações
-- Remove tabelas, políticas RLS, índices, triggers e assinatura Realtime.
-- ============================================================================

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
        IF EXISTS (
            SELECT 1 FROM pg_publication_tables
            WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'user_notifications'
        ) THEN
            ALTER PUBLICATION supabase_realtime DROP TABLE public.user_notifications;
        END IF;

        IF EXISTS (
            SELECT 1 FROM pg_publication_tables
            WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'notifications'
        ) THEN
            ALTER PUBLICATION supabase_realtime DROP TABLE public.notifications;
        END IF;
    END IF;
EXCEPTION
    WHEN undefined_object THEN NULL;
END $$;

DROP TABLE IF EXISTS public.user_notifications CASCADE;
DROP TABLE IF EXISTS public.notifications CASCADE;

NOTIFY pgrst, 'reload schema';
