-- ==============================================================================
-- Security Audit 2026-12 (Wave 3)
-- 1. Drop legacy auto-superadmin email trigger & function (roles are managed
--    explicitly in public.tenant_users, never auto-promoted by hardcoded emails).
-- 2. Revoke residual anon/DDL/write privileges on remaining public tables.
-- ==============================================================================

DROP TRIGGER IF EXISTS tr_auto_superadmin ON auth.users;
DROP FUNCTION IF EXISTS public.handle_auto_superadmin();

-- platform_whitelist: solo backend (service_role)
REVOKE ALL ON TABLE public.platform_whitelist FROM anon, authenticated;

-- system_settings: solo backend (service_role)
REVOKE ALL ON TABLE public.system_settings FROM anon, authenticated;

-- tenant_page_metrics: solo backend (service_role)
REVOKE ALL ON TABLE public.tenant_page_metrics FROM anon, authenticated;

-- sync_logs: cliente solo lectura (escritura únicamente via /api/sync con service_role)
REVOKE ALL ON TABLE public.sync_logs FROM anon, authenticated;
GRANT SELECT ON TABLE public.sync_logs TO authenticated;

-- tenant_users: cliente solo lectura (roles administrados por backend/superadmin)
REVOKE ALL ON TABLE public.tenant_users FROM anon, authenticated;
GRANT SELECT ON TABLE public.tenant_users TO authenticated;

-- subscription_plans: anon revocado; authenticated solo SELECT + UPDATE (RLS restringe UPDATE a superadmin)
REVOKE ALL ON TABLE public.subscription_plans FROM anon, authenticated;
GRANT SELECT, UPDATE ON TABLE public.subscription_plans TO authenticated;
