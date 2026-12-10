# Auditoría de Seguridad C4TALOGO (2026-12) — Registro de Parches y Pendientes

- **Referencia de auditoría**: `C:/Users/teddy/security-audit-skill/catalogo-web-googledrive/run-1/` (`REPORT.md`, `FINDINGS-DETAIL.md`, `NEEDS-VALIDATION.md`, `findings.json`, `coverage-ledger.json`)
- **Commit auditado**: `38fe53fa5067564ad09c928b336798a524ac9cf0`
- **Proyecto Supabase**: `catalogo` (`eqnzuojbpbatwlgwfwmk`, Postgres 17.6, `ca-central-1`)
- **Cobertura**: 16/16 unidades cubiertas (9 hallazgos confirmados: 2 High, 3 Medium, 4 Low + 5 puntos de validación externa en despliegue/dashboards).

---

## ✅ Ola 1 — Parches Aplicados

### Base de datos y RLS (Aplicada en vivo en Supabase)
- **Migración aplicada**: `20261209160232_harden_tenants_photos_albums_rls`
- **Archivo espejo**: `supabase/migrations/20261209160232_harden_tenants_photos_albums_rls.sql`
- **Verificación en vivo**: `supabase:get_issues` (`type: "security"`) = `0` problemas; pruebas de privilegios de solo lectura confirmaron bloqueo de escritura directa en `tenants`/`photos`/`albums` (salvo `cover_photo_r2_key` validado por `CHECK`) y revocación de `anon` en `tenants`, `photos`, `albums`, `configs` y `platform_whitelist`.

| ID | Severidad | Qué se corrigió |
| :--- | :---: | :--- |
| **High #1** | High | Revocado `UPDATE` directo de `authenticated` en `public.tenants` (cierra escalación de plan/cuota/estado/dominio desde el cliente browser). |
| **High #2** | High | Restringidos privilegios en `public.photos` (solo `SELECT` para `authenticated`) y `public.albums` (`UPDATE` limitado únicamente a `cover_photo_r2_key`), más restricciones `CHECK` (`photos_r2_key_tenant_prefix` y `albums_cover_r2_key_tenant_prefix`) exigiendo prefijo `tenants/<tenant_id>/` sin `..`. |
| **Low #7** | Low | Revocado `SELECT` de `anon` en `tenants`, `albums`, `photos`, `configs` y privilegios residuales de `anon` en `platform_whitelist` (el catálogo público lee vía `createAdminClient()` en servidor; `dashboard/page.tsx` conserva `SELECT` de `authenticated` en `configs`). |

### Código de aplicación (Defensa en profundidad + Edge + Media + Sync)

| ID | Severidad | Archivos modificados | Qué se corrigió |
| :--- | :---: | :--- | :--- |
| **High #2** *(defensa en profundidad)* | High | `src/lib/media-manager.ts`, `src/app/api/media/photos/[id]/replace/route.ts`, `src/app/api/media/albums/[id]/route.ts`, `src/lib/multitenant-sync.ts` | Verificación obligatoria de prefijo `tenants/${tenantId}/` (y ausencia de `..`) antes de cualquier `deleteObjectFromR2` / `deleteObjectsFromR2` o actualización de `cover_photo_r2_key`. |
| **Medium #3** | Medium | `src/lib/media-utils.ts`, `src/app/api/media/photos/upload/route.ts`, `src/app/api/media/photos/[id]/replace/route.ts`, `src/lib/multitenant-sync.ts` | Allowlist estricta de tipos raster (`jpeg`, `png`, `webp`, `avif`, `gif`; más `heic`/`heif` en Drive), rechazo de `text/html` e `image/svg+xml` incluso con extensión `.jpg`, y exigencia de firma binaria válida (`extractImageDimensionsFromBuffer`) en subidas/reemplazos web. |
| **Medium #4** | Medium | `src/lib/multitenant-sync.ts` | Límite estricto de 15 MB por archivo (`MAX_DRIVE_FILE_BYTES`) verificado antes de descargar en RAM (`arraybuffer`) y tras descarga si Drive omite `size`; control acumulativo de `maxBytes` del plan (`cumulativeBytes`); y tope de `500` portadas (`MAX_COVER_PHOTOS`) en `_covers`. |
| **Medium #5** | Medium | `src/proxy.ts` | Bloqueo `404` de `/t` y `/t/*` movido al inicio de `proxy()` para todos los hosts; fast-path estático reducido a archivos de raíz (`/^\/[^/]+\.[a-z0-9]+$/i`); `config.matcher` actualizado para que `/t/*` con extensión de imagen nunca omita `proxy`. |
| **Low #6** | Low | `src/lib/safe-redirect.ts`, `src/lib/oauth-state.ts` | Validación post-`new URL()` rechazando `//` inicial o `\` tras normalización de segmentos `..` (bloquea `/..//external.example/...` y `/.//...`). |
| **Tests de regresión** | — | `tests/oauth-security.test.mjs`, `tests/ui/web-media.test.tsx` | Casos de regresión para redirecciones con segmentos `..` y bloqueo de MIME `text/html` / `image/svg+xml` con extensión `.jpg`. |

---

## ✅ Ola 2 — Parches Aplicados (Código y Coherencia Operativa)

| ID | Severidad | Archivos modificados | Qué se corrigió |
| :--- | :---: | :--- | :--- |
| **Low #8** | Low | `src/app/api/config/route.ts`, `src/lib/cloudflare.ts` | Validación estricta FQDN (RFC 1123 + `isValidTenantKey` + bloqueo de TLDs reservados y `r4tlabs.com`) para `custom_domain`; verificación obligatoria de estado `active` en Cloudflare for SaaS (`isCustomHostnameActiveInCloudflare`) antes de permitir activar `redirect_to_custom_domain`. |
| **Low #9** | Low | `src/app/api/superadmin/tenants/delete/route.ts` | Revocación automática de tokens OAuth de Google (`refresh_token`/`access_token` descifrados con `decryptToken` vía `oauth2Client.revokeToken`) antes de eliminar el tenant en cascada. |
| **Validación #2** | — | `src/lib/cloudflare.ts` | `removeCustomHostnameFromCloudflare` exige coincidencia exacta `entry.hostname.toLowerCase() === cleanHost` (con `AbortSignal.timeout(8000)`) en lugar de eliminar `result[0]` ciegamente. |
| **Validación #3** | — | `src/app/reset-password/page.tsx`, `src/components/dashboard/AccountSecurityModal.tsx` | Llama `supabase.auth.signOut({ scope: 'others' })` tras cambiar o restablecer contraseña para invalidar otras sesiones activas. |
| **Validación #1** | — | `src/app/api/tenant/auto-provision/route.ts`, migración `20261209162501` | Eliminada la lista de correos `superadmin` hardcodeada tanto en código como en el trigger SQL `tr_auto_superadmin` / `handle_auto_superadmin()`. Los roles `superadmin` existentes en `public.tenant_users` (`hardted31@gmail.com` y `teddy.roble.cc@gmail.com`) permanecen intactos y cualquier nuevo superadmin se asigna explícitamente en Supabase. |
| **Purgas de caché** | — | `src/app/api/config/route.ts`, `src/app/api/storefront/route.ts`, `src/app/api/superadmin/tenants/update/route.ts`, `src/lib/system-settings.ts`, `src/app/api/superadmin/whitelist/route.ts` | Invalida caché RAM y pasa `customDomain` a `purgeCloudflareCache(...)` en cambios de marca, storefront y superadmin; `system-settings.ts` anclado en `globalThis` con `invalidateSystemSettingsCache()` llamado en `PATCH /api/superadmin/whitelist`. |

---

## ✅ Ola 3 — Endurecimiento de Infraestructura, BD y Superficie Pública (Aplicada)

### Base de datos (Aplicada en vivo en Supabase)
- **Migración aplicada**: `20261209162501_harden_remaining_table_grants_and_drop_auto_superadmin`
- **Archivo espejo**: `supabase/migrations/20261209162501_harden_remaining_table_grants_and_drop_auto_superadmin.sql`
- **Cambios**:
  - Eliminado `tr_auto_superadmin` en `auth.users` y `public.handle_auto_superadmin()`.
  - Revocados todos los privilegios de `anon` y `authenticated` en `platform_whitelist`, `system_settings` y `tenant_page_metrics`.
  - `sync_logs` y `tenant_users`: solo `SELECT` para `authenticated` (escrituras únicamente vía backend `service_role`).
  - `subscription_plans`: `anon` revocado; `authenticated` limitado a `SELECT, UPDATE` (con RLS restringiendo `UPDATE` a `superadmin`).
  - Advisor de seguridad de Supabase (`get_issues`): **0 problemas**.

### Código, Docker y CI/CD
- **`src/app/api/download/route.ts`**: Eliminado el comodín `*.c4talogo.com` y `c4talogo.com` raíz (solo hosts CDN/Imgproxy autorizados), bloqueado `image/svg+xml` mediante allowlist estricta de MIME raster, agregado tope máximo de `25 MB` (`413`) y cabecera `X-Content-Type-Options: nosniff`.
- **`src/lib/oauth-state.ts`**: Prioriza `OAUTH_STATE_SECRET` dedicado y emite advertencia única en producción si se usa respaldo.
- **`Dockerfile`, `docker-compose.yml`, `.github/workflows/deploy.yml`**: Producción (`:main`, `:latest`, `:sha`) ahora construye y despliega el stage `runner` (usuario no-root `USER nextjs`, standalone sin código fuente ni `devDependencies`), agregando `ENV IS_DOCKER="true"` y eliminando el build duplicado del stage `manager`.
- **`.dockerignore`**: Corregido `.key` -> `*.key`.

---

## ⏳ Pendientes Menores / Verificaciones Externas (Post-Deploy)

- [ ] **Regenerar `supabase/schema.sql`** desde la base viva (`pg_dump` / CLI de Supabase según `supabase/README.md`) una vez que despliegues y confirmes todo estable.
- [ ] **Portainer**: Definir variable dedicada `OAUTH_STATE_SECRET` (>= 32 chars aleatorios) en el stack de producción.
- [ ] **CI/CD (opcional)**: Fijar las GitHub Actions (`checkout`, `setup-buildx`, `login`, `metadata`, `build-push`) por SHA de commit verificado.
- [ ] **CSRF extra (opcional)**: Agregar validación explícita de `Origin`/`Sec-Fetch-Site` en rutas POST autenticadas por cookie como defensa adicional a `SameSite=Lax`.

---

## 🔍 Verificaciones Externas del Dueño (Dashboards / VPS — `NEEDS-VALIDATION.md`)

1. **Supabase Auth (Dashboard > Authentication)**: ✅ **Verificado (2026-12-09)** — `Confirm email` ON, `Secure email change` ON, `Allow manual linking` OFF, `Allow anonymous sign-ins` OFF, `Prevent use of leaked passwords` ON.
2. **Supabase Attack Protection + Portainer**: ✅ **Verificado (2026-12-09)** — Turnstile activado en Supabase Auth con su captcha secret y `OAUTH_STATE_SECRET` + `TURNSTILE_SITE_KEY` desplegados en Portainer.
3. **VPS Contabo (UFW + Docker Swarm `DOCKER-USER`)**: ✅ **Verificado y persistente (2026-12-09)** — UFW actualizado con rangos oficiales de Cloudflare (IPv4 + IPv6) en `80,443/tcp` (`22/tcp` intacto), `/usr/local/sbin/cf-firewall.sh` activo en `DOCKER-USER` (15 rangos IPv4 + 7 IPv6 + `DROP` directo) y programado en `@reboot` vía `crontab` (espejo en `scripts/vps-cloudflare-firewall.sh`).
4. **Limpieza adicional post-deploy (lista para el próximo push)**:
   - Eliminados los dominios heredados `img.c4talogo.com` y `imgproxy.r4tlabs.com` de la CSP (`next.config.ts`) y del allowlist de `/api/download` (`src/app/api/download/route.ts`), dejando únicamente `cdn.c4talogo.com`.
