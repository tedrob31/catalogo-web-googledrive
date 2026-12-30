# C4TALOGO — Índice de Archivos y Mapa del Proyecto para IA

Este documento es el **mapa maestro** del repositorio para asistentes de IA (Antigravity, Gemini, Claude, Cursor) y desarrolladores. Permite localizar de inmediato la responsabilidad de cada archivo sin escanear todo el código.

> **Regla de mantenimiento:** Cada vez que se cree, renombra, mueva o elimine un archivo, ruta API, librería, componente o script, actualizar este índice en el mismo cambio (ver `GEMINI.md` §12).

---

## 0. Guía Rápida: ¿Qué editar según lo que necesites?

| Si necesitas cambiar... | Empieza aquí |
| :--- | :--- |
| Enrutamiento por subdominio / dominio propio / bloqueos Edge | `src/proxy.ts`, `src/lib/tenant-host.ts` |
| Seguridad, headers CSP, CORS o configuración Next.js | `next.config.ts`, `src/lib/rate-limit.ts`, `src/lib/safe-redirect.ts` |
| Login, Turnstile, recuperación de contraseña o sesiones | `src/app/login/page.tsx`, `src/app/reset-password/page.tsx`, `src/components/auth/TurnstileWidget.tsx`, `src/components/dashboard/AccountSecurityModal.tsx` |
| OAuth de Google Drive, cifrado de tokens o desconexión | `src/app/api/auth/google/*`, `src/lib/google-auth.ts`, `src/lib/oauth-state.ts`, `src/lib/token-crypto.ts`, `src/lib/drive-session.ts` |
| Motor de sincronización Google Drive → R2 → Supabase | `src/lib/multitenant-sync.ts`, `src/app/api/sync/route.ts`, `src/lib/r2.ts` |
| Gestor Web de fotos y carpetas (sin Drive) | `src/components/dashboard/WebMediaTab.tsx`, `src/lib/media-manager.ts`, `src/lib/media-utils.ts`, `src/app/api/media/*` |
| Entrega de imágenes, CDN Cloudflare Resizing o descargas | `src/lib/cloudflare-images.ts`, `src/app/api/download/route.ts` |
| Caché en RAM (`globalThis`), purga Cloudflare o Custom Hostnames | `src/lib/catalog-db.ts`, `src/lib/cloudflare.ts`, `src/lib/system-settings.ts` |
| Catálogo público (grilla, carpetas, Lightbox, efectos) | `src/app/t/[subdomain]/[[...slug]]/page.tsx`, `src/components/CatalogView.tsx`, `src/components/PhotoCard.tsx`, `src/components/AlbumCard.tsx` |
| Storefront Builder (bloques de portada) | `src/components/admin/StorefrontBuilder.tsx`, `src/components/storefront/*`, `src/app/api/storefront/route.ts` |
| Panel del comerciante (`/dashboard`) y marca/subdominio/dominio propio | `src/app/dashboard/page.tsx`, `src/components/dashboard/*`, `src/app/api/config/route.ts` |
| Panel maestro Superadmin (`app.c4talogo.com`) | `src/app/superadmin/page.tsx`, `src/app/api/superadmin/*` |
| Analíticas y métricas de visitas | `src/app/api/analytics/*`, `src/lib/analytics-buffer.ts`, `src/components/AnalyticsDashboard.tsx` |
| SEO dinámico (`robots.txt`, `sitemap.xml`, metadata) | `src/app/robots.ts`, `src/app/sitemap.ts`, `src/lib/seo.ts` |
| Docker, Traefik, CI/CD o Firewall VPS | `Dockerfile`, `docker-compose.yml`, `.github/workflows/deploy.yml`, `scripts/vps-cloudflare-firewall.sh` |
| Esquema SQL, RLS y migraciones Supabase | `supabase/migrations/*`, `supabase/schema.sql`, `src/types/database.types.ts` |

---

## 1. Enrutamiento y Páginas (`src/app` y `src/proxy.ts`)

| Archivo | Tipo | Responsabilidad |
| :--- | :--- | :--- |
| `src/proxy.ts` | Edge Proxy (Next 16) | Enrutador multi-tenant (`app.c4talogo.com` → `/superadmin`, `[sub].c4talogo.com` / dominio propio → `/t/[subdomain]`). Bloquea `/t` y `/t/*` con `404` en todos los hosts. |
| `src/app/layout.tsx` | Root Layout | Layout base, fuentes y estilos globales (`src/app/globals.css`). |
| `src/app/page.tsx` | Server Component | Landing principal de `c4talogo.com` (alterna entre `LandingNeko`, `LandingMinimal` y `LandingClassic` vía `system-settings.ts`). |
| `src/app/login/page.tsx` | Client Component | Login unificado Obsidian Studio / Studio Paper en layout split editorial (heredado por `c4talogo.com/login` y `app.c4talogo.com/login`; Email/Contraseña + Google OAuth + Turnstile + recuperación). |
| `src/app/reset-password/page.tsx` | Client Component | Restablecimiento de contraseña vía PKCE/OTP; invoca `signOut({ scope: 'others' })` al actualizar. |
| `src/app/dashboard/page.tsx` / `loading.tsx` | Client Component | Panel de control del dueño de tienda (Drive, Gestor Web, Marca/SEO, Diseño, Efectos, Storefront, Analíticas, Historial) y loader `StudioLoader`. |
| `src/app/superadmin/page.tsx` / `loading.tsx` | Client Component | Panel maestro (`app.c4talogo.com`) exclusivo para `role = 'superadmin'` (tiendas, planes, whitelist, dominios propios, configuración global) y loader `StudioLoader`. |
| `src/app/t/[subdomain]/[[...slug]]/page.tsx` | Server Component | Renderizador del catálogo público por subdominio o dominio propio con SEO dinámico y `loadTenantCatalog`. |
| `src/app/robots.ts` / `src/app/sitemap.ts` | Dynamic Metadata | `robots.txt` (usa `loadTenantSeoMeta`) y `sitemap.xml` dinámicos por host. |
| `src/app/privacy/page.tsx` / `src/app/terms/page.tsx` | Server Components | Política de Privacidad (cláusula *Limited Use* de Google) y Términos de Servicio. |
| `src/app/maintenance/page.tsx` / `src/app/not-found.tsx` | Server Components | Pantalla de tienda suspendida/mantenimiento y 404 interactivo (`CatalogNotFound`). |
| `src/app/modaadmin/page.tsx` | Server Component | Ruta legacy; redirige a `/dashboard`. |

---

## 2. API Routes (`src/app/api`)

### Autenticación, OAuth y Provisioning
| Endpoint | Archivo | Responsabilidad |
| :--- | :--- | :--- |
| `/api/auth/login` | `src/app/api/auth/login/route.ts` | Endpoint auxiliar de sesión/login. |
| `/api/auth/turnstile-config` | `src/app/api/auth/turnstile-config/route.ts` | Expone `TURNSTILE_SITE_KEY` en runtime al cliente `/login`. |
| `/api/auth/google` | `src/app/api/auth/google/route.ts` | Inicia flujo Google OAuth (`drive.readonly`) con `state` firmado HMAC + cookie HttpOnly nonce. |
| `/api/auth/google/callback` | `src/app/api/auth/google/callback/route.ts` | Valida `state`+nonce, intercambia `code` y guarda tokens cifrados (`encryptToken`) en `google_integrations`. |
| `/api/auth/google/disconnect` | `src/app/api/auth/google/disconnect/route.ts` | Revoca el token ante Google OAuth y limpia `google_integrations`. |
| `/api/tenant/auto-provision` | `src/app/api/tenant/auto-provision/route.ts` | Auto-aprovisiona tienda con rol `owner` para usuarios autorizados (sin correos `superadmin` hardcodeados). |

### Configuración, Marca, Storefront y Sincronización Drive
| Endpoint | Archivo | Responsabilidad |
| :--- | :--- | :--- |
| `/api/config` | `src/app/api/config/route.ts` | GET/POST de marca, diseño, subdominio y dominio propio (FQDN estricto, verificación Cloudflare active antes de redirigir, purga `subdomain` + `customDomain`). |
| `/api/config/check-subdomain` | `src/app/api/config/check-subdomain/route.ts` | Verificación en vivo de disponibilidad de subdominio (con rate limit). |
| `/api/storefront` | `src/app/api/storefront/route.ts` | GET/POST de bloques del Storefront Builder; purga `subdomain` + `customDomain`. |
| `/api/sync` | `src/app/api/sync/route.ts` | POST inicia sincronización (`runTenantSync`), GET consulta estado, DELETE cancela sync en curso. |
| `/api/drive/folders` | `src/app/api/drive/folders/route.ts` | Lista carpetas de Google Drive para elegir catálogo y portadas. |
| `/api/covers` | `src/app/api/covers/route.ts` | Lista fotos candidatas para portada de álbumes. |
| `/api/download` | `src/app/api/download/route.ts` | Proxy seguro de descarga de fotos (rate limit IP, solo `cdn.c4talogo.com` / R2 configurado, bloquea SVG, tope 25 MB, `nosniff`). |

### Gestor Web de Medios (`/api/media/*`)
| Endpoint | Archivo | Responsabilidad |
| :--- | :--- | :--- |
| `/api/media/source` | `src/app/api/media/source/route.ts` | Alterna fuente del catálogo entre `drive` e `internal` (Gestor Web). |
| `/api/media/tree` | `src/app/api/media/tree/route.ts` | Devuelve el árbol completo de álbumes y fotos para el Gestor Web. |
| `/api/media/albums` | `src/app/api/media/albums/route.ts` | Crea álbumes/carpetas en modo Gestor Web. |
| `/api/media/albums/[id]` | `src/app/api/media/albums/[id]/route.ts` | Renombra, actualiza `cover_photo_r2_key` (validando prefijo `tenants/<id>/`) o elimina álbum en cascada. |
| `/api/media/albums/reorder` | `src/app/api/media/albums/reorder/route.ts` | Guarda nuevo `order_index` de carpetas hermanas. |
| `/api/media/photos/upload` | `src/app/api/media/photos/upload/route.ts` | Sube fotos a R2 validando firma binaria (magic bytes), MIME raster estricto y cuotas del plan. |
| `/api/media/photos/[id]` | `src/app/api/media/photos/[id]/route.ts` | Edita o elimina una foto individual (BD + R2 con guarda de prefijo). |
| `/api/media/photos/[id]/replace` | `src/app/api/media/photos/[id]/replace/route.ts` | Reemplaza el binario de una foto validando firma binaria/MIME y limpiando versión previa en R2. |
| `/api/media/photos/bulk` | `src/app/api/media/photos/bulk/route.ts` | Acciones masivas (mover, eliminar) sobre múltiples fotos. |
| `/api/media/publish` | `src/app/api/media/publish/route.ts` | Invalida caché RAM y purga Cloudflare tras cambios en Gestor Web. |

### Analíticas, Superadmin y Utilidades
| Endpoint | Archivo | Responsabilidad |
| :--- | :--- | :--- |
| `/api/analytics` | `src/app/api/analytics/route.ts` | GET resumen de visitas/visitantes únicos del tenant autenticado vía RPC `get_tenant_analytics_summary`. |
| `/api/analytics/track` | `src/app/api/analytics/track/route.ts` | POST anónimo de métricas; resuelve `tenant_id` exclusivamente desde el header `Host`. |
| `/api/superadmin/tenants` | `src/app/api/superadmin/tenants/route.ts` | Lista global de tenants y métricas para `/superadmin`. |
| `/api/superadmin/tenants/create` | `src/app/api/superadmin/tenants/create/route.ts` | Alta manual de tienda + usuario por superadmin. |
| `/api/superadmin/tenants/update` | `src/app/api/superadmin/tenants/update/route.ts` | Cambia estado (`active`/`suspended`/`trial`) o plan; invalida RAM y purga Cloudflare (`subdomain` + `customDomain`). |
| `/api/superadmin/tenants/custom-domain` | `src/app/api/superadmin/tenants/custom-domain/route.ts` | Habilita/deshabilita `custom_domain_enabled` y gestiona dominio propio desde superadmin. |
| `/api/superadmin/tenants/delete` | `src/app/api/superadmin/tenants/delete/route.ts` | Baja total: revoca tokens Google OAuth, limpia R2, elimina Custom Hostname en Cloudflare, borra tenant, whitelist y usuario auth. |
| `/api/superadmin/whitelist` | `src/app/api/superadmin/whitelist/route.ts` | GET/POST/DELETE de correos autorizados y PATCH de `closed_beta_enabled` (invalida `system-settings`). |
| `/api/superadmin/settings` | `src/app/api/superadmin/settings/route.ts` | Configuración global de la plataforma (`active_landing`, etc.). |
| `/api/health` | `src/app/api/health/route.ts` | Healthcheck HTTP 200 para Docker Swarm y monitoreo. |
| `/api/image`, `/api/setup` | `src/app/api/image/route.ts`, `src/app/api/setup/route.ts` | Rutas heredadas/auxiliares (legacy). |

---

## 3. Bibliotecas de Lógica de Negocio (`src/lib`)

| Archivo | Responsabilidad |
| :--- | :--- |
| `src/lib/multitenant-sync.ts` | Motor espejo Google Drive → RAM → R2 → Supabase (self-healing, `md5Checksum`, orden natural, allowlist MIME raster, tope 15 MB/archivo, cuotas `maxPhotos`/`maxBytes`, guarda de prefijo R2). |
| `src/lib/catalog-db.ts` | Carga árbol público (`loadTenantCatalog`) y metadatos SEO (`loadTenantSeoMeta`) con caché RAM 12h anclada en `globalThis`. |
| `src/lib/cloudflare-images.ts` | Constructor de URLs de Cloudflare Image Resizing (`cdn.c4talogo.com/cdn-cgi/image/...`, perfiles `grid`, `cover`, `catalog`/`lightbox`). |
| `src/lib/cloudflare.ts` | Cola de purga por batching (debounce 1500ms, retry 429) y gestión de Custom Hostnames (`registerCustomHostnameInCloudflare`, `isCustomHostnameActiveInCloudflare`, `removeCustomHostnameFromCloudflare` con coincidencia exacta). |
| `src/lib/r2.ts` | Cliente S3 para Cloudflare R2 (`uploadBufferToR2`, `deleteObjectFromR2`, `deleteObjectsFromR2`, `deleteTenantPrefixFromR2`, `checkObjectExistsInR2`). |
| `src/lib/media-manager.ts` | Lógica compartida del Gestor Web (auth de tenant, recálculo de cuotas, limpieza en R2 con filtro estricto de prefijo `tenants/<id>/`). |
| `src/lib/media-utils.ts` | Utilidades puras de medios (`resolveSafeRasterMimeType`, `isSupportedImageUpload`, `buildImmutableR2PhotoKey`, `buildUniqueSiblingSlug`). |
| `src/lib/image-dimensions.ts` | Lectura de cabeceras binarias en RAM (PNG, JPEG, WebP, GIF, AVIF) sin Sharp; usado también como validación magic-bytes. |
| `src/lib/google-auth.ts` / `src/lib/drive-session.ts` | Cliente OAuth2 de Google Drive, refresh automático, validación de scope `drive.readonly` y vigencia de sesión. |
| `src/lib/oauth-state.ts` | Firma HMAC-SHA256 + nonce de `state` OAuth (`OAUTH_STATE_SECRET`) y `resolveSafeAppOrigin`. |
| `src/lib/token-crypto.ts` | Cifrado autenticado AES-256-GCM en reposo para tokens OAuth (`TOKEN_ENCRYPTION_KEY`). |
| `src/lib/safe-redirect.ts` | Sanitización de redirecciones internas (`sanitizeInternalRedirect`) y enlaces (`sanitizeSafeHref`). |
| `src/lib/rate-limit.ts` | Rate limiting en memoria por IP/usuario y `getClientIp` (prioriza `cf-connecting-ip`). |
| `src/lib/tenant-host.ts` / `src/lib/tenant-resolver.ts` | Extracción y validación estricta (`isValidTenantKey`) del host + resolución cacheada a `tenant_id`. |
| `src/lib/subdomain-validation.ts` | Normalización y validación de formato/palabras reservadas para subdominios. |
| `src/lib/analytics-buffer.ts` | Acumulador en RAM y flush por lotes de visitas/visitantes únicos hacia Supabase. |
| `src/lib/system-settings.ts` | Lectura/escritura de `public.system_settings` con caché 30s en `globalThis` e `invalidateSystemSettingsCache`. |
| `src/lib/seo.ts` / `src/lib/storefront.ts` / `src/lib/photo-layout.ts` / `src/lib/theme-presets.ts` | Helpers de SEO, tipos/defaults de Storefront, layout adaptativo de fotos y presets visuales. |
| `src/lib/supabase/client.ts`, `server.ts`, `admin.ts` | Clientes Supabase para browser (`anon`/`authenticated`), SSR (cookies) y servidor (`service_role`). |
| `src/lib/types.ts` / `src/lib/utils.ts` / `src/types/database.types.ts` | Tipos del dominio, utilidades (`slugify`) y tipos generados de Supabase. |
| `src/lib/imgproxy.ts`, `cache.ts`, `config.ts`, `drive.ts`, `status.ts`, `sync-engine.ts` | *[LEGACY / DEPRECADO]* Restos de la versión mono-usuario o Imgproxy anterior; no usar en módulos nuevos. |

---

## 4. Componentes UI (`src/components`)

- **Catálogo público y sistema**: `CatalogView.tsx`, `CatalogNotFound.tsx`, `StudioLoader.tsx`, `PhotoCard.tsx`, `AlbumCard.tsx`, `SeasonalEffects.tsx`, `ClickEffects.tsx`, `ClientGatekeeper.tsx`, `AnalyticsDashboard.tsx`.
- **Auth**: `auth/TurnstileWidget.tsx`.
- **Landing**: `landing/LandingNeko.tsx`, `landing/LandingMinimal.tsx`, `landing/LandingClassic.tsx`.
- **Dashboard (`dashboard/`)**: `DashboardHeader.tsx`, `DashboardSidebar.tsx`, `DashboardStatusStrip.tsx`, `MediaSourceSwitcher.tsx`, `DriveTab.tsx`, `WebMediaTab.tsx`, `BrandingTab.tsx`, `DesignTab.tsx`, `EffectsTab.tsx`, `HistoryTab.tsx`, `CoverSelectorModal.tsx`, `AccountSecurityModal.tsx`, `ShellConfirmModal.tsx`, `ShellToast.tsx`, `NekoParadeStage.tsx`.
- **Storefront (`admin/` y `storefront/`)**: `admin/StorefrontBuilder.tsx`, `storefront/StorefrontView.tsx`, `HeroBanner.tsx`, `HeroSplit.tsx`, `RetailMosaic.tsx`, `CategoryPills.tsx`, `CategoryCarousel.tsx`, `PromoGrid.tsx`, `ClassicGrid.tsx`, `RichTextBlock.tsx`.

---

## 5. Infraestructura, Seguridad, Scripts y Tests

| Archivo | Rol |
| :--- | :--- |
| `Dockerfile` / `.dockerignore` | Multi-stage Alpine; producción construye y ejecuta `target: runner` (`USER nextjs`, standalone sin código fuente ni `devDependencies`). |
| `docker-compose.yml` | Stack Docker Swarm (`c4talogo_platform`), red `r4tlabsnet`, routers Traefik v3 (`priority=100` para `*.c4talogo.com`, `priority=1` fallback dominios propios). |
| `.github/workflows/deploy.yml` | CI/CD en push a `main`: `npm audit` + `npm test` + `npm run test:ui` + build/push de `target: runner` a `ghcr.io`. |
| `scripts/vps-cloudflare-firewall.sh` | Firewall `DOCKER-USER` (IPv4 + IPv6) solo Cloudflare en puertos `80`/`443` con validación previa y modo `rollback`. |
| `scripts/setup-swap.sh` | Utilidad de swap para el VPS. |
| `supabase/migrations/*.sql` | Historial versionado de migraciones aplicadas en Supabase (incl. `20261209160232` y `20261209162501` de la auditoría 2026-12). |
| `odd/tasks/security-audit-2026-12-remediation.md` | Registro completo de remediación y verificaciones de la auditoría de seguridad 2026-12. |
| `tests/*.test.mjs` | Suite offline Node (`npm test`): `design-invariants`, `media-manager`, `oauth-security`, `seo`, `tenant-host`, `token-crypto`. |
| `tests/ui/*.test.tsx` | Suite Vitest + Testing Library (`npm run test:ui`): `analytics`, `panel`, `password-recovery`, `photo-layout`, `seo-helpers`, `shell-feedback`, `web-media`. |
