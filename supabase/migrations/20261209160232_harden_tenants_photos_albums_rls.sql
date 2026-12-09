-- Registered migration applied via Supabase MCP (version 20261209160232)
-- Fixes High #1 (public.tenants member UPDATE), High #2 (cross-tenant R2 key prefix),
-- Low #7 (anon PostgREST directory/covers read), and residual anon grants on platform_whitelist.

-- 1. Hardening public.tenants: revoke direct client mutations and anonymous reads
revoke insert, update, delete, truncate, references, trigger, maintain
  on table public.tenants from anon, authenticated;
revoke select on table public.tenants from anon;
drop policy if exists "Tenant owners update own tenant" on public.tenants;
drop policy if exists "Public read active tenants" on public.tenants;

-- 2. Hardening public.photos: revoke direct client mutations, anonymous reads, and enforce tenant R2 key prefix
revoke insert, update, delete, truncate, references, trigger, maintain
  on table public.photos from anon, authenticated;
revoke select on table public.photos from anon;
drop policy if exists "Tenant members manage own photos" on public.photos;
drop policy if exists "Public read photos for active tenants" on public.photos;
create policy "Tenant members select own photos"
  on public.photos for select to authenticated
  using (private.has_tenant_access(tenant_id));

alter table public.photos
  add constraint photos_r2_key_tenant_prefix
  check (r2_key like ('tenants/' || tenant_id::text || '/%'));

-- 3. Hardening public.albums: restrict authenticated writes to cover_photo_r2_key/updated_at only,
-- revoke anonymous reads, and enforce tenant R2 key prefix on cover_photo_r2_key
revoke insert, update, delete, truncate, references, trigger, maintain
  on table public.albums from anon, authenticated;
revoke select on table public.albums from anon;
grant update (cover_photo_r2_key, updated_at) on table public.albums to authenticated;
drop policy if exists "Tenant members manage own albums" on public.albums;
drop policy if exists "Public read albums for active tenants" on public.albums;
create policy "Tenant members select own albums"
  on public.albums for select to authenticated
  using (private.has_tenant_access(tenant_id));
create policy "Tenant members update own album covers"
  on public.albums for update to authenticated
  using (private.has_tenant_access(tenant_id))
  with check (private.has_tenant_access(tenant_id));

alter table public.albums
  add constraint albums_cover_r2_key_tenant_prefix
  check (cover_photo_r2_key is null or cover_photo_r2_key like ('tenants/' || tenant_id::text || '/%'));

-- 4. Hardening public.tenant_configs: revoke anonymous reads while preserving authenticated member SELECT
revoke select, insert, update, delete, truncate, references, trigger, maintain
  on table public.tenant_configs from anon;
revoke delete, truncate, references, trigger, maintain
  on table public.tenant_configs from authenticated;
drop policy if exists "Public read active tenant configs" on public.tenant_configs;
create policy "Tenant members select own config"
  on public.tenant_configs for select to authenticated
  using (private.has_tenant_access(tenant_id));

-- 5. Clean up residual anon grants on public.platform_whitelist
revoke all on table public.platform_whitelist from anon;
