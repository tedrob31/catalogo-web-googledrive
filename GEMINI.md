# C4TALOGO — Reglas y Contexto del Proyecto para Asistentes de IA (AGY / Gemini / Cursor)

Este archivo define las reglas obligatorias, patrones arquitectónicos y contexto de dominio para cualquier agente de IA que trabaje en este repositorio.

---

## 📚 Documentación de Referencia Obligatoria
Antes de modificar cualquier funcionalidad o proponer cambios, consulta los documentos maestros del proyecto:
1. [ARCHITECTURE.md](file:///c:/Users/teddy/Documents/PROYECTO%20GOOGLE%20ANTIGRAVITY/ARCHITECTURE.md): Diagrama global C4, flujo de datos, sincronización espejo y entrega de imágenes.
2. [PROJECT_INDEX.md](file:///c:/Users/teddy/Documents/PROYECTO%20GOOGLE%20ANTIGRAVITY/PROJECT_INDEX.md): Catálogo exhaustivo de archivos, responsabilidades y guía "qué editar según el requerimiento".
3. [supabase/schema.sql](file:///c:/Users/teddy/Documents/PROYECTO%20GOOGLE%20ANTIGRAVITY/supabase/schema.sql): esquema consolidado de Supabase (tablas, RLS, triggers y funciones de seguridad), **generado desde la base viva**, no escrito a mano. Ver `supabase/README.md`.

---

## 🏛️ Reglas Arquitectónicas Innegociables

### 1. Cero Sharp en el Servidor (Sharp-Free Architecture)
* **PROHIBIDO** importar o instalar `sharp` para procesar imágenes dentro de Next.js.
* El pipeline es estrictamente:
  `Google Drive -> Buffer de Memoria en RAM -> Cloudflare R2 -> Cloudflare Image Resizing (On-Demand at Edge)`.
* Cero consumo de CPU en el VPS para compresión de imágenes; Cloudflare procesa y sirve AVIF/WebP al vuelo.

### 2. Claves de R2 Relativas y Versionadas por Hash
* Las claves en Cloudflare R2 siguen el patrón inmutable canónico:
  `tenants/${tenantId}/${folderType}/${slug}-${fileId}-${contentHash}.${ext}`
* Donde `contentHash` es el `md5Checksum` de Google Drive.
* Si una foto se edita en Drive, el hash cambia, se sube la nueva versión y se elimina la anterior de R2 (`deleteObjectFromR2`).
* En Supabase solo se almacenan **claves relativas**, nunca URLs absolutas.

### 3. Entrega de Imágenes con Cloudflare Image Resizing
* Las imágenes se sirven directamente a través de Cloudflare Image Resizing sobre el dominio del bucket R2 (`https://cdn.c4talogo.com/cdn-cgi/image/...`) mediante [src/lib/cloudflare-images.ts](file:///c:/Users/teddy/Documents/PROYECTO%20GOOGLE%20ANTIGRAVITY/src/lib/cloudflare-images.ts).
* Perfiles estandarizados:
  * `grid`: 800px ancho, WebP/AVIF auto, calidad 85 (~15–30 kB).
  * `cover`: 600x600px cuadrado con smart-crop (`gravity=auto`, `fit=cover`).
  * `catalog` / `lightbox`: 1600px ancho HD.
* Para lograr apertura instantánea en el Lightbox (0ms sin spinner), se utiliza carga progresiva vía `srcSet` y precarga al interactuar (`onMouseEnter`/`onTouchStart`).

### 4. Sincronización Incremental Espejo & Self-Healing
* En [src/lib/multitenant-sync.ts](file:///c:/Users/teddy/Documents/PROYECTO%20GOOGLE%20ANTIGRAVITY/src/lib/multitenant-sync.ts):
  * **Pre-carga en RAM**: Siempre cargar álbumes y fotos del tenant en 2 únicas consultas al inicio (`Map`).
  * **Self-Healing**: Verificar una foto de muestra en R2 (`checkObjectExistsInR2`). Si la carpeta fue borrada manualmente en R2, activar `forceReupload = true` automáticamente.
  * **Orden Natural**: Ordenar carpetas y fotos alfanuméricamente por nombre (`localeCompare(..., { numeric: true })`) antes de indexar, para que coincida exactamente con la vista de Google Drive.
  * **Limpieza de Bajas**: Las fotos y álbumes eliminados en Drive deben borrarse en cascada de Supabase y R2.

### 5. Multi-Tenancy y Supabase Auth / RLS
* **Identidad**: Nunca insertar usuarios manualmente en `tenant_users`. Dejar que Supabase Auth maneje `auth.users` y el trigger `handle_new_user()` cree el tenant con rol `owner`.
* **Roles**:
  * `superadmin`: Acceso global a la plataforma (`app.c4talogo.com`).
  * `owner`: Dueño de su propio catálogo / tienda (`c4talogo.com/dashboard`).
* Todas las tablas de `public` deben tener RLS habilitado y usar las funciones de seguridad del esquema `private` (`private.has_tenant_access`, `private.is_superadmin`).

### 6. Enrutamiento y Dominios
* Toda la lógica de dominios reside en [src/proxy.ts](file:///c:/Users/teddy/Documents/PROYECTO%20GOOGLE%20ANTIGRAVITY/src/proxy.ts) (convención `proxy` de Next 16, antes `middleware`):
  * `app.c4talogo.com` -> `/superadmin`
  * `[subdominio].c4talogo.com` -> `/t/[subdomain]`
  * `c4talogo.com` -> `/`, `/login`, `/dashboard`, `/privacy`, `/terms`

### 7. Estrategia de Purga en Cloudflare (Cola en Memoria, Batching y Planes Free)
* Cloudflare habilitó oficialmente la **purga por Hostname** (`hosts: [tenantHost]`), por **URL** (`files: [...]`) y por **Prefix** para **todos los planes (incluyendo Free)**.
* **Cola con Batching Automático ([src/lib/cloudflare.ts](file:///c:/Users/teddy/Documents/PROYECTO%20GOOGLE%20ANTIGRAVITY/src/lib/cloudflare.ts))**:
  * Unifica llamadas concurrentes mediante una ventana de debounce de 1500ms. Si múltiples usuarios sincronizan a la vez, se agrupan hasta 100 subdominios en **una sola petición** a Cloudflare, reduciendo drásticamente el consumo de cuota API.
  * Si Cloudflare responde `429 Too Many Requests`, la cola lee la cabecera `Retry-After`, pausa y reintenta de forma automática con retroceso exponencial.
  * Dispone de un `safetyTimeout` (8s) para nunca colgar la sincronización del usuario en el dashboard.
* Rate limit de la API en plan Free: 5 solicitudes de purga por minuto (bucket de 25).
* Las páginas HTML de catálogos dinámicos nunca deben enviar `s-maxage` alto en Edge; se sirven con `max-age=0, must-revalidate` desde la memoria RAM de Next.js (~10ms) para garantizar actualizaciones instantáneas al sincronizar.

### 8. Navegación en Cliente (0ms) y Revalidación Asíncrona (RSC + In-Memory Amortizer)
* **Navegación Instantánea en Cliente**: En [src/components/CatalogView.tsx](file:///c:/Users/teddy/Documents/PROYECTO%20GOOGLE%20ANTIGRAVITY/src/components/CatalogView.tsx), el estado de navegación (`activePath`) y el árbol visual se resuelven en memoria local con `useMemo` y `findPathToAlbum`, logrando cambios de carpeta y botones atrás/adelante en 0ms sin pantallas de carga ni bloqueos de red.
* **Revalidación Asíncrona de Fondo (`router.refresh()`)**: Al navegar o al re-enfocar la pestaña del catálogo, se dispara un `router.refresh()` en background. Transfiere micro-cargas útiles de React Server Components (~4.7-5.3 KB de texto), permitiendo que si una foto fue editada o eliminada en Drive/R2, React concilie el Virtual DOM quirúrgicamente sin recargar la página completa ni provocar parpadeo visual.
* **Throttle de Eventos del Navegador**: El listener de `visibilitychange` y `focus` implementa un limitador estricto de **3 segundos** para prevenir ráfagas de consultas duplicadas al alternar pestañas o hacer Alt+Tab.
* **Caché en RAM de Alta Velocidad Compartida por `globalThis` ([src/lib/catalog-db.ts](file:///c:/Users/teddy/Documents/PROYECTO%20GOOGLE%20ANTIGRAVITY/src/lib/catalog-db.ts))**:
  * **OBLIGATORIO (`globalThis`)**: `memoryCatalogCache` y `seoMetaCache` deben permanecer anclados en `globalThis` (`__c4talogoMemoryCache`, `__c4talogoSeoMetaCache`), NUNCA como `new Map()` sueltos de módulo. En builds de Next.js App Router / Turbopack, los chunks de Route Handlers (`/api/sync`, `/api/config`) y los Server Components (`/t/[subdomain]`) pueden aislar variables locales del módulo, impidiendo que la invalidación llegue a la vista pública.
  * `CACHE_TTL_MS = 12 * 60 * 60 * 1000` (12 horas) para catálogos activos (`NEGATIVE_CACHE_TTL_MS = 2 minutos` para inexistentes/suspendidos), minimizando el Egress de Supabase bajo el esquema de réplica única (`replicas: 1`).
  * Cada catálogo de 1,000 fotos consume únicamente ~300-400 KB de RAM (solo metadatos JSON; las fotos binarias residen en R2/Cloudflare CDN).
  * **Orden crítico al finalizar Sync ([src/lib/multitenant-sync.ts](file:///c:/Users/teddy/Documents/PROYECTO%20GOOGLE%20ANTIGRAVITY/src/lib/multitenant-sync.ts))**: `invalidateTenantCatalogCache(...)` y `purgeCloudflareCache(...)` (incluyendo `subdomain` y `customDomain`) **deben ejecutarse ANTES** de actualizar `sync_logs` a `status: 'completed'`, evitando que el polling del dashboard anuncie finalización y una recarga inmediata lea datos antiguos.
  * `/robots.txt` ([src/app/robots.ts](file:///c:/Users/teddy/Documents/PROYECTO%20GOOGLE%20ANTIGRAVITY/src/app/robots.ts)) debe usar `loadTenantSeoMeta` en lugar de `loadTenantCatalog` para no descargar filas de `photos` ante bots en caché frío.
  * Cuenta con auto-eviction si el Map supera 300 tiendas activas, manteniendo la RAM permanentemente ligera (<100 MB).
### 9. Aislamiento Estricto de Traefik v3 en Docker Swarm (Prohibido Catch-All Genérico y Prioridades)
* **PROHIBIDO** usar `PathPrefix('/')` o comodines genéricos sin restricción de host ni asignar `priority=100` a la regla de dominios externos (`!HostRegexp(...)`).
* El VPS comparte la red `r4tlabsnet` con infraestructura (`ratportainer.r4tlabs.com`, `imgproxy.r4tlabs.com`) y **otros proyectos con dominios propios** (ej. `modalica.pe`). En Traefik, una regla explícita `Host('otro.com')` sin prioridad manual recibe prioridad automática por longitud de cadena (~19): si el fallback de `c4talogo` tuviera `priority=100`, le robaría el tráfico a los demás proyectos del VPS.
* **Regla de Enrutamiento Válida en Traefik ([docker-compose.yml](file:///c:/Users/teddy/Documents/PROYECTO%20GOOGLE%20ANTIGRAVITY/docker-compose.yml#L80-L98))**:
  * **Routers principales (`priority=100`)**: atienden exclusivamente `Host('c4talogo.com') || HostRegexp('.*\\.c4talogo\\.com')`.
  * **Routers fallback de dominios propios (`priority=1`)**: atienden `!HostRegexp('.*\\.r4tlabs\\.com')` con prioridad mínima `1`, de modo que cualquier otro proyecto activo en el VPS con su `Host(...)` gane automáticamente sin editar nunca el `docker-compose.yml` de `c4talogo`.
  * Si un stack entra en conflicto de enrutamiento o bloquea Portainer en Docker Swarm, la recuperación inmediata por terminal SSH es:
    `docker stack rm c4talogo_platform`
    *(Es 100% seguro y no causa pérdida de datos: la base de datos reside en Supabase Cloud y las fotos en Cloudflare R2)*.

### 10. Seguridad en Producción (Cloudflare Edge, UFW, Turnstile y Rate Limiting)
* **Borde en Cloudflare (`c4talogo.com`, plan Free):** Proxy naranja activo, **Bot Fight Mode** habilitado y **Rate Limiting Rule** (`60 req / 10s` por IP -> Block/Challenge) cubriendo exclusivamente `/api/*`, `/login`, `/reset-password` y `/modaadmin` (nunca `/` ni estáticos).
* **Firewall del VPS (UFW en Contabo):** Puertos `80`/`443` restringidos en el VPS para aceptar tráfico únicamente desde las IPs de Cloudflare, bloqueando acceso directo a la IP del servidor.
* **Cloudflare Turnstile en `/login`:** [src/app/api/auth/turnstile-config/route.ts](file:///c:/Users/teddy/Documents/PROYECTO%20GOOGLE%20ANTIGRAVITY/src/app/api/auth/turnstile-config/route.ts) expone `TURNSTILE_SITE_KEY` en runtime (pasado por [docker-compose.yml](file:///c:/Users/teddy/Documents/PROYECTO%20GOOGLE%20ANTIGRAVITY/docker-compose.yml)) hacia [src/components/auth/TurnstileWidget.tsx](file:///c:/Users/teddy/Documents/PROYECTO%20GOOGLE%20ANTIGRAVITY/src/components/auth/TurnstileWidget.tsx) y [src/app/login/page.tsx](file:///c:/Users/teddy/Documents/PROYECTO%20GOOGLE%20ANTIGRAVITY/src/app/login/page.tsx), enviando `captchaToken` a Supabase Auth (**Attack Protection** activado en Supabase). **PROHIBIDO** eliminar `https://challenges.cloudflare.com` de la CSP en [next.config.ts](file:///c:/Users/teddy/Documents/PROYECTO%20GOOGLE%20ANTIGRAVITY/next.config.ts).
* **Rate Limiting por IP / Usuario en Backend ([src/lib/rate-limit.ts](file:///c:/Users/teddy/Documents/PROYECTO%20GOOGLE%20ANTIGRAVITY/src/lib/rate-limit.ts)):**
  * `getClientIp()` prioriza `cf-connecting-ip`, luego `x-real-ip` y `x-forwarded-for`.
  * Públicos por IP: `/api/download/` (`30/min` + `AbortSignal.timeout(15s)` + allowlist anti-SSRF) y `/api/analytics/track/` (`90/min` + tope de longitud en `path`/`title`).
  * Privados por usuario: `/api/auth/google`, `/api/sync`, `/api/drive/folders`, `/api/config/check-subdomain`.
* **RLS y Privilegios por Columna en Supabase:** Todas las tablas `public` tienen RLS habilitado; `google_integrations` mantiene `refresh_token`, `access_token` y `token_expires_at` revocados para `authenticated`/`anon` mediante `GRANT SELECT` explícito por columna.

### 11. Checklist de Seguridad Obligatorio para Nuevos Módulos (Post-Auditoría 2026-12)
Al crear o modificar cualquier tabla, endpoint API o flujo nuevo, **siempre** cumplir estas invariantes:
* **Supabase, RLS y Privilegios Mínimos:**
  * Toda tabla nueva en `public` debe habilitar RLS (`ALTER TABLE ... ENABLE ROW LEVEL SECURITY`), ejecutar `REVOKE ALL ON TABLE ... FROM anon, authenticated;` y otorgar únicamente el `GRANT SELECT` mínimo que realmente necesite el browser.
  * **PROHIBIDO** permitir `INSERT`/`UPDATE`/`DELETE` directo desde el cliente sobre `tenants`, `photos`, `sync_logs`, `tenant_users`, `platform_whitelist`, `system_settings` o `tenant_page_metrics`. Toda mutación sensible va por Route Handler autenticado con `createAdminClient()`, derivando siempre `tenant_id` desde `tenant_users` (nunca desde el `body` o query params).
  * **Cero correos `superadmin` hardcodeados** en código ni en triggers SQL; los roles `superadmin` se administran explícitamente en `public.tenant_users`.
* **Cloudflare R2, Uploads y Descargas:**
  * Toda clave en R2 debe comenzar por `tenants/${tenantId}/` sin `..`, validada tanto en backend antes de borrar/guardar como mediante restricciones `CHECK` en Postgres (`photos_r2_key_tenant_prefix`, `albums_cover_r2_key_tenant_prefix`).
  * Todo upload/reemplazo web debe exigir firma binaria válida (`extractImageDimensionsFromBuffer`) y MIME raster estricto (`resolveSafeRasterMimeType`), rechazando siempre `image/svg+xml` y `text/html` incluso con extensión `.jpg`.
  * Todo proceso que descargue archivos externos (Drive, `/api/download`) debe imponer allowlist de host/MIME, timeout (`AbortSignal.timeout`) y tope de tamaño en bytes antes de cargar en RAM.
* **Auth, Tokens OAuth, Dominios y Redirecciones:**
  * Tokens de terceros cifrados en reposo con `encryptToken`/`decryptToken` (`TOKEN_ENCRYPTION_KEY`) y revocados al desconectar o dar de baja un tenant; firmar `state` OAuth con `OAUTH_STATE_SECRET` dedicado.
  * Al cambiar o restablecer contraseña, invalidar otras sesiones con `supabase.auth.signOut({ scope: 'others' })`.
  * Toda redirección interna pasa por `sanitizeInternalRedirect` (validando post-`new URL()` contra `/..//...`).
  * Dominios propios (`custom_domain`): validación estricta FQDN + `isValidTenantKey()`, coincidencia exacta de hostname antes de eliminar en Cloudflare (`removeCustomHostnameFromCloudflare`), y verificación de estado `active` en Cloudflare antes de activar `redirect_to_custom_domain`.
  * Toda mutación de configuración/storefront/tenant debe invalidar caché RAM (`globalThis`) y purgar Cloudflare pasando `subdomain` **y** `customDomain`.
* **Contenedor, CSP y Red:**
  * Producción construye y ejecuta siempre el stage `runner` no-root (`USER nextjs`) en [Dockerfile](file:///c:/Users/teddy/Documents/PROYECTO%20GOOGLE%20ANTIGRAVITY/Dockerfile) y [deploy.yml](file:///c:/Users/teddy/Documents/PROYECTO%20GOOGLE%20ANTIGRAVITY/.github/workflows/deploy.yml).
  * No exponer dominios internos/heredados (`r4tlabs.com`, `img.c4talogo.com`) en CSP ([next.config.ts](file:///c:/Users/teddy/Documents/PROYECTO%20GOOGLE%20ANTIGRAVITY/next.config.ts)) ni en allowlists públicos; solo `cdn.c4talogo.com`.
  * En el VPS, puertos `80`/`443` permanecen cerrados a acceso directo vía UFW + `DOCKER-USER` ([vps-cloudflare-firewall.sh](file:///c:/Users/teddy/Documents/PROYECTO%20GOOGLE%20ANTIGRAVITY/scripts/vps-cloudflare-firewall.sh)).

### 12. Mantenimiento Vivo del Mapa de Archivos (`PROJECT_INDEX.md`)
* [PROJECT_INDEX.md](file:///c:/Users/teddy/Documents/PROYECTO%20GOOGLE%20ANTIGRAVITY/PROJECT_INDEX.md) es el índice maestro de ubicación de archivos del repositorio.
* **Regla obligatoria:** Siempre que crees, renombres, muevas o elimines un archivo relevante (página, ruta `/api/*`, librería en `src/lib/`, componente, script en `scripts/`, migración en `supabase/migrations/` o archivo de test), **actualiza `PROJECT_INDEX.md` en el mismo cambio** para mantener el mapa sincronizado con el código real y evitar que futuros agentes tengan que escanear todo el proyecto.

### 13. Convenciones Visuales y UX (Obsidian Studio / Studio Paper — 2026-12)
* **Sistema de tema del panel y login ([src/app/globals.css](file:///c:/Users/teddy/Documents/PROYECTO%20GOOGLE%20ANTIGRAVITY/src/app/globals.css)):** Modo oscuro **Obsidian Studio** (`#050507`/`#0b0b0e`/`#121216`, acento `#f4f4f5`) y modo claro **Studio Paper** (`#fafafa`/`#ffffff`, acento `#09090b`), siempre mediante tokens `--color-shell-*` (validados por `tests/design-invariants.test.mjs`).
* **Loaders acotados:** **PROHIBIDO** crear un `src/app/loading.tsx` en la raíz, porque Next.js App Router envolvería los catálogos públicos (`/t/[subdomain]`) al usar el botón Atrás. `StudioLoader` se mantiene acotado únicamente a [src/app/dashboard/loading.tsx](file:///c:/Users/teddy/Documents/PROYECTO%20GOOGLE%20ANTIGRAVITY/src/app/dashboard/loading.tsx) y [src/app/superadmin/loading.tsx](file:///c:/Users/teddy/Documents/PROYECTO%20GOOGLE%20ANTIGRAVITY/src/app/superadmin/loading.tsx).
* **Copy sin tecnicismos en UI de inquilinos:** Evitar términos de infraestructura (`R2`, `Cloudflare`, `CDN`, `OAuth`, `tokens`, `Supabase`) en textos visibles para dueños de tienda (salvo el bloque técnico de **Registro DNS** para dominio propio y los logs internos del servidor/contenedor).
* **Sidebar móvil y gatitos:** Usar `h-[100dvh]` en el cajón móvil (`DashboardSidebar.tsx`) para que **Contraseña** y **Salir** no queden ocultos tras la barra del navegador; los colores de **Copito** (blanco), **Oro** (naranja) y **Negra** (negro) en `NekoParadeStage.tsx` son constantes en ambos temas.
* **Confirmaciones de alta seguridad y Lightbox:** Cambios críticos de fuente (Drive ↔ Gestor Web) o carpeta sincronizada exigen `ShellConfirmModal` con cuenta regresiva (`5s`) y frase escrita; en `CatalogView.tsx`, el Lightbox registra entrada en `history` para que el botón Atrás cierre primero la foto y nunca quede un modal negro pegado.



