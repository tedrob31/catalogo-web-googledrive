import { cache } from 'react';
import { createAdminClient } from '@/lib/supabase/admin';
import { ImgproxyProfiles } from '@/lib/imgproxy';
import { CacheStructure, Album, PhotoItem, findAlbumBySlugPath } from '@/lib/types';
import { AppConfig } from '@/lib/config';
import { slugify } from '@/lib/utils';
import { StorefrontConfig } from '@/lib/storefront';
import { isValidTenantKey } from '@/lib/tenant-host';
import { normalizePhotoSortOrder, sortPhotosByOrder } from '@/lib/photo-layout';

export interface TenantCatalogPayload {
  tenant: {
    id: string;
    name: string;
    subdomain: string;
    custom_domain: string | null;
    custom_domain_enabled?: boolean;
  };
  data: CacheStructure;
  config: AppConfig;
  initialPath: Album[];
  storefront?: StorefrontConfig;
}

interface CachedTenantBase {
  tenant: {
    id: string;
    name: string;
    subdomain: string;
    custom_domain: string | null;
    custom_domain_enabled?: boolean;
  } | null;
  cacheStructure?: CacheStructure;
  config?: AppConfig;
  storefront?: StorefrontConfig;
  mainCatalogAlbum?: any;
  cachedAt: number;
}

export interface TenantSeoMeta {
  id: string;
  subdomain: string;
  custom_domain: string | null;
  custom_domain_enabled?: boolean;
  redirectToCustomDomain?: boolean;
}

// Caché en memoria RAM compartida vía globalThis (evita instancias separadas entre chunks de Next.js App Router)
// TTL de 12 horas; invalidado al instante tras cada sync o edición mediante invalidateTenantCatalogCache(tenantId)
const globalForCatalogCache = globalThis as unknown as {
  __c4talogoMemoryCache?: Map<string, CachedTenantBase>;
  __c4talogoSeoMetaCache?: Map<string, { meta: TenantSeoMeta | null; cachedAt: number }>;
};
const memoryCatalogCache =
  globalForCatalogCache.__c4talogoMemoryCache ??
  (globalForCatalogCache.__c4talogoMemoryCache = new Map<string, CachedTenantBase>());
const seoMetaCache =
  globalForCatalogCache.__c4talogoSeoMetaCache ??
  (globalForCatalogCache.__c4talogoSeoMetaCache = new Map<string, { meta: TenantSeoMeta | null; cachedAt: number }>());
const CACHE_TTL_MS = 12 * 60 * 60 * 1000; // 12 horas (43,200,000 ms)
const NEGATIVE_CACHE_TTL_MS = 2 * 60 * 1000; // 2 minutos para misses/suspendidos

/**
 * Invalida inmediatamente el catálogo en la memoria RAM del servidor.
 * Se invoca automáticamente al finalizar una sincronización o al guardar cambios de diseño/portada.
 */
export function invalidateTenantCatalogCache(tenantIdOrSubdomain?: string) {
  if (!tenantIdOrSubdomain) {
    memoryCatalogCache.clear();
    seoMetaCache.clear();
    console.log('[Catalog Cache] Memoria caché de todos los tenants invalidada.');
    return;
  }
  seoMetaCache.delete(tenantIdOrSubdomain);
  for (const [k, entry] of seoMetaCache.entries()) {
    if (
      k === tenantIdOrSubdomain ||
      (entry.meta && (entry.meta.id === tenantIdOrSubdomain || entry.meta.subdomain === tenantIdOrSubdomain || entry.meta.custom_domain === tenantIdOrSubdomain))
    ) {
      seoMetaCache.delete(k);
    }
  }
  for (const [key, entry] of memoryCatalogCache.entries()) {
    if (
      key === tenantIdOrSubdomain ||
      (entry.tenant && (entry.tenant.id === tenantIdOrSubdomain || entry.tenant.subdomain === tenantIdOrSubdomain))
    ) {
      memoryCatalogCache.delete(key);
      if (entry.tenant?.id) memoryCatalogCache.delete(entry.tenant.id);
      if (entry.tenant?.subdomain) memoryCatalogCache.delete(entry.tenant.subdomain);
      console.log(`[Catalog Cache] Memoria caché invalidada para tenant: ${tenantIdOrSubdomain}`);
    }
  }
}

/**
 * Recupera TODOS los registros de fotos de un tenant paginando en bloques de 1,000.
 * Permite seleccionar columnas quirúrgicamente para ahorrar Egress masivo en Supabase.
 */
export async function fetchAllTenantPhotos(
  supabase: ReturnType<typeof createAdminClient>,
  tenantId: string,
  selectColumns: string = 'id, name, r2_key, album_id, width, height, order_index, drive_modified_time'
): Promise<any[]> {
  const allPhotos: any[] = [];
  const pageSize = 1000;
  let from = 0;
  let hasMore = true;

  while (hasMore) {
    const { data, error } = await supabase
      .from('photos')
      .select(selectColumns)
      .eq('tenant_id', tenantId)
      .order('id', { ascending: true })
      .range(from, from + pageSize - 1);

    if (error) {
      console.error(`[Catalog DB] Error paginando fotos (${from}-${from + pageSize - 1}):`, error);
      break;
    }

    if (!data || data.length === 0) {
      break;
    }

    allPhotos.push(...data);

    if (data.length < pageSize) {
      hasMore = false;
    } else {
      from += pageSize;
    }
  }

  return allPhotos;
}

/**
 * Recupera TODOS los álbumes de un tenant con paginación completa.
 * Permite seleccionar columnas específicas para minimizar la carga útil de datos.
 */
export async function fetchAllTenantAlbums(
  supabase: ReturnType<typeof createAdminClient>,
  tenantId: string,
  selectColumns: string = 'id, name, path, parent_id, order_index, drive_folder_id, cover_photo_r2_key'
): Promise<any[]> {
  const allAlbums: any[] = [];
  const pageSize = 1000;
  let from = 0;
  let hasMore = true;

  while (hasMore) {
    const { data, error } = await supabase
      .from('albums')
      .select(selectColumns)
      .eq('tenant_id', tenantId)
      .order('id', { ascending: true })
      .range(from, from + pageSize - 1);

    if (error) {
      console.error(`[Catalog DB] Error paginando álbumes (${from}-${from + pageSize - 1}):`, error);
      break;
    }

    if (!data || data.length === 0) {
      break;
    }

    allAlbums.push(...data);

    if (data.length < pageSize) {
      hasMore = false;
    } else {
      from += pageSize;
    }
  }

  return allAlbums;
}

/**
 * Obtiene la estructura completa del catálogo del tenant desde la memoria RAM del servidor
 * o la construye desde Supabase si es la primera carga.
 */
async function loadTenantCatalogBase(rawSubdomain: string): Promise<CachedTenantBase | null> {
  const subdomain = (rawSubdomain || '').trim().toLowerCase();
  // Barrera de seguridad contra inyección de filtros PostgREST (comas, paréntesis, etc.)
  if (!isValidTenantKey(subdomain)) {
    return null;
  }

  const cached = memoryCatalogCache.get(subdomain);
  if (cached) {
    const isNegative = cached.tenant === null;
    const ttl = isNegative ? NEGATIVE_CACHE_TTL_MS : CACHE_TTL_MS; // 2 min para misses, 12h para válidos
    if (Date.now() - cached.cachedAt < ttl) {
      if (isNegative) return null;
      return cached;
    }
  }

  // Limpieza periódica automática si el Map supera 300 tiendas para mantener la RAM liviana (<100MB)
  if (memoryCatalogCache.size > 300) {
    const now = Date.now();
    for (const [k, v] of memoryCatalogCache.entries()) {
      const ttl = v.tenant === null ? NEGATIVE_CACHE_TTL_MS : CACHE_TTL_MS;
      if (now - v.cachedAt > ttl) {
        memoryCatalogCache.delete(k);
      }
    }
  }

  const supabase = createAdminClient();

  // 1. Obtener tenant activo por subdominio o custom_domain
  // Usar .maybeSingle() en lugar de .single() para evitar error PGRST116 (HTTP 406 Not Acceptable) cuando no existe
  const { data: tenant, error: tenantErr } = await supabase
    .from('tenants')
    .select(`
      id,
      name,
      subdomain,
      custom_domain,
      custom_domain_enabled,
      status,
      tenant_configs (
        title,
        subtitle,
        whatsapp,
        logo_url,
        favicon_url,
        primary_color,
        theme,
        settings,
        social_links
      )
    `)
    .or(`subdomain.eq.${subdomain},custom_domain.eq.${subdomain}`)
    .eq('status', 'active')
    .maybeSingle();

  if (tenantErr || !tenant) {
    // Cachear resultado negativo por 2 minutos para absorber ráfagas de bots/scanners sin consultar a Supabase
    memoryCatalogCache.set(subdomain, {
      tenant: null,
      cachedAt: Date.now(),
    });
    return null;
  }

  // Si la petición accedió vía custom_domain pero la tienda no tiene la función habilitada por Superadmin
  if (
    tenant.custom_domain &&
    tenant.custom_domain.toLowerCase() === subdomain.toLowerCase() &&
    !tenant.custom_domain_enabled
  ) {
    console.warn(`[Catalog DB] Dominio personalizado ${subdomain} no está habilitado para ${tenant.name}`);
    memoryCatalogCache.set(subdomain, {
      tenant: null,
      cachedAt: Date.now(),
    });
    return null;
  }

  // 1.1 Obtener integración de Google Drive para identificar carpetas de catálogo y portadas
  const { data: integration } = await supabase
    .from('google_integrations')
    .select('catalog_folder_id, cover_folder_id')
    .eq('tenant_id', tenant.id)
    .maybeSingle();

  const rawConfig = Array.isArray(tenant.tenant_configs)
    ? tenant.tenant_configs[0]
    : tenant.tenant_configs;
  const rawSettings = (rawConfig?.settings as Record<string, any>) || {};
  const photoSortOrder = normalizePhotoSortOrder(rawSettings.photo_sort_order);

  // 2. Obtener todos los álbumes del tenant con paginación
  const dbAlbums = await fetchAllTenantAlbums(supabase, tenant.id);
  dbAlbums.sort((a, b) => {
    if (a.order_index !== b.order_index) return a.order_index - b.order_index;
    return (a.name || '').localeCompare(b.name || '');
  });

  // Filtrar estrictamente: EXCLUIR cualquier carpeta de portadas (_covers) del catálogo público
  const catalogAlbums = dbAlbums.filter(
    (a) =>
      !a.path?.startsWith('_covers') &&
      a.drive_folder_id !== integration?.cover_folder_id &&
      a.name.toLowerCase() !== 'portadas'
  );

  // 3. Obtener todas las fotos del tenant con paginación completa (soporta 10,000+ fotos)
  // Ordenar estrictamente por nombre natural (desc o asc según configuración) sin tocar la jerarquía de álbumes.
  const rawPhotos = await fetchAllTenantPhotos(supabase, tenant.id);
  const dbPhotos = sortPhotosByOrder(rawPhotos || [], photoSortOrder);

  // 4. Mapear fotos por álbum: miniatura liviana (500px ~15KB) para grilla rápida + HD (1080px) para lightbox
  const photosByAlbum = new Map<string, PhotoItem[]>();
  for (const p of dbPhotos || []) {
    const item: PhotoItem = {
      id: p.id,
      name: p.name,
      thumbnailLink: ImgproxyProfiles.grid(p.r2_key),
      fullLink: ImgproxyProfiles.catalog(p.r2_key),
      width: p.width || undefined,
      height: p.height || undefined,
      modifiedTime: p.drive_modified_time || undefined,
    };

    if (!photosByAlbum.has(p.album_id)) {
      photosByAlbum.set(p.album_id, []);
    }
    photosByAlbum.get(p.album_id)!.push(item);
  }

  // 5. Construir árbol jerárquico de álbumes del catálogo
  const albumMap = new Map<string, Album>();
  const folderCovers: Record<string, string> = {};

  for (const a of catalogAlbums) {
    albumMap.set(a.id, {
      id: a.id,
      name: a.name,
      photos: photosByAlbum.get(a.id) || [],
      subAlbums: [],
      order_index: a.order_index ?? 0,
    });

    if (a.cover_photo_r2_key) {
      folderCovers[a.id] = ImgproxyProfiles.cover(a.cover_photo_r2_key);
    }
  }

  // Identificar el álbum contenedor del catálogo (la carpeta principal configurada en Drive o la raíz interna)
  const rootCandidates = catalogAlbums.filter((a) => a.parent_id === null);
  const mainCatalogAlbum =
    (integration?.catalog_folder_id
      ? catalogAlbums.find((a) => a.drive_folder_id === integration.catalog_folder_id)
      : undefined) ||
    catalogAlbums.find((a) => a.drive_folder_id === 'local_root') ||
    (rootCandidates.length === 1 && !String(rootCandidates[0].drive_folder_id || '').startsWith('local_')
      ? rootCandidates[0]
      : undefined);

  // Raíz virtual del catálogo público:
  // Sus fotos son las fotos directas de la carpeta principal
  // Sus subálbumes son las subcarpetas del catálogo (ej. 0. ABRIGOS, 0. CARTERAS, Moda mujer, Moda hombre...)
  const rootAlbum: Album = {
    id: `root_${tenant.id}`,
    name: rawConfig?.title || tenant.name || 'Catálogo',
    photos: mainCatalogAlbum
      ? (photosByAlbum.get(mainCatalogAlbum.id) || [])
      : (photosByAlbum.get(`root_${tenant.id}`) || []),
    subAlbums: [],
  };

  for (const a of catalogAlbums) {
    if (mainCatalogAlbum && a.id === mainCatalogAlbum.id) {
      continue;
    }

    const albumObj = albumMap.get(a.id);
    if (!albumObj) continue;

    if (mainCatalogAlbum && a.parent_id === mainCatalogAlbum.id) {
      rootAlbum.subAlbums.push(albumObj);
    } else if (a.parent_id && albumMap.has(a.parent_id)) {
      albumMap.get(a.parent_id)!.subAlbums.push(albumObj);
    } else if (!mainCatalogAlbum && a.parent_id === null) {
      rootAlbum.subAlbums.push(albumObj);
    }
  }

  // Ordenar subálbumes explícitamente por order_index (manteniendo exactamente el orden de Google Drive)
  const sortAlbumsRecursively = (alb: Album) => {
    alb.subAlbums.sort((x, y) => (x.order_index ?? 0) - (y.order_index ?? 0));
    alb.subAlbums.forEach(sortAlbumsRecursively);
  };
  sortAlbumsRecursively(rootAlbum);

  const cacheStructure: CacheStructure = {
    root: rootAlbum,
    lastSynced: new Date().toISOString(),
  };

  const config: AppConfig = {
    rootFolderId: '',
    gridColumns: rawSettings.grid_columns || 5,
    mobileGridColumns: rawSettings.mobile_grid_columns || 2,
    primaryColor: rawConfig?.primary_color || '#111827',
    secondaryColor: rawSettings.secondary_color || '#ffffff',
    siteTitle: rawConfig?.title || tenant.name,
    siteDescription: rawConfig?.subtitle || undefined,
    logoUrl: rawConfig?.logo_url || undefined,
    favicon: rawConfig?.favicon_url || '',
    whatsappNumber: rawConfig?.whatsapp || undefined,
    theme: (rawConfig?.theme as any) || 'light',
    folderCovers,
    textColor: rawSettings.text_color || undefined,
    backgroundImage: rawSettings.background_image || undefined,
    seasonalEffect: rawSettings.seasonal_effect || 'none',
    seasonalCustomIcon: rawSettings.seasonal_custom_icon || undefined,
    seasonalDuration: rawSettings.seasonal_duration || 0,
    clickEffect: rawSettings.click_effect || 'none',
    hideAlbumTitles: rawSettings.hide_album_titles || false,
    hidePhotoNames: Boolean(rawSettings.hide_photo_names),
    photoSortOrder,
    cardBorderWidth: rawSettings.card_border_width || undefined,
    cardBorderColor: rawSettings.card_border_color || undefined,
    ogImage: rawSettings.og_image || undefined,
    forceGlobalOgImage: rawSettings.force_global_og_image || false,
    redirectToCustomDomain: Boolean(rawSettings.redirect_to_custom_domain),
    allowPhotoDownload: Boolean(rawSettings.allow_photo_download),
    socialLinks: {
      instagram: (rawConfig?.social_links as any)?.instagram || rawSettings.instagram || undefined,
      facebook: (rawConfig?.social_links as any)?.facebook || rawSettings.facebook || undefined,
      tiktok: (rawConfig?.social_links as any)?.tiktok || rawSettings.tiktok || undefined,
      whatsapp: rawConfig?.whatsapp || (rawConfig?.social_links as any)?.whatsapp || undefined,
    },
  };

  const result: CachedTenantBase = {
    tenant: {
      id: tenant.id,
      name: tenant.name,
      subdomain: tenant.subdomain,
      custom_domain: tenant.custom_domain,
      custom_domain_enabled: tenant.custom_domain_enabled,
    },
    cacheStructure,
    config,
    mainCatalogAlbum,
    storefront: rawSettings.storefront || undefined,
    cachedAt: Date.now(),
  };

  // Guardar en la caché en memoria bajo el subdominio y el ID del tenant
  memoryCatalogCache.set(subdomain, result);
  if (tenant.subdomain) memoryCatalogCache.set(tenant.subdomain, result);
  if (tenant.id) memoryCatalogCache.set(tenant.id, result);

  return result;
}

/**
 * Carga la estructura completa de catálogo para un tenant.
 * - Envuelto en React.cache() para evitar doble ejecución entre generateMetadata y TenantCatalogPage en la misma petición.
 * - Usa memoria RAM del servidor para responder en ~10ms.
 */
export const loadTenantCatalog = cache(async (
  subdomain: string,
  slugs: string[] = []
): Promise<TenantCatalogPayload | null> => {
  const base = await loadTenantCatalogBase(subdomain);
  if (!base || !base.tenant || !base.cacheStructure || !base.config) {
    return null;
  }

  // 6. Resolver ruta inicial según los slugs de la URL en la memoria RAM (0ms)
  let resolvedSlugs = [...slugs];
  if (
    resolvedSlugs.length > 0 &&
    base.mainCatalogAlbum &&
    (resolvedSlugs[0] === slugify(base.mainCatalogAlbum.name) || resolvedSlugs[0] === base.mainCatalogAlbum.slug)
  ) {
    resolvedSlugs.shift();
  }

  let initialPath = [base.cacheStructure.root];
  if (resolvedSlugs.length > 0) {
    const foundPath = findAlbumBySlugPath(base.cacheStructure.root, resolvedSlugs);
    if (foundPath) {
      initialPath = foundPath;
    }
  }

  return {
    tenant: base.tenant,
    data: base.cacheStructure,
    config: base.config,
    initialPath,
    storefront: base.storefront,
  };
});

/**
 * Carga liviana para /robots.txt sin descargar álbumes ni miles de fotos en caché frío.
 * Reutiliza memoryCatalogCache si la tienda ya está en RAM; de lo contrario consulta 1 fila mínima.
 */
export const loadTenantSeoMeta = cache(async (
  subdomain: string
): Promise<TenantSeoMeta | null> => {
  if (!isValidTenantKey(subdomain)) {
    return null;
  }

  const now = Date.now();
  const fullCached = memoryCatalogCache.get(subdomain);
  if (fullCached && now - fullCached.cachedAt < (fullCached.tenant === null ? NEGATIVE_CACHE_TTL_MS : CACHE_TTL_MS)) {
    if (!fullCached.tenant) return null;
    return {
      id: fullCached.tenant.id,
      subdomain: fullCached.tenant.subdomain,
      custom_domain: fullCached.tenant.custom_domain,
      custom_domain_enabled: fullCached.tenant.custom_domain_enabled,
      redirectToCustomDomain: Boolean(fullCached.config?.redirectToCustomDomain),
    };
  }

  const seoCached = seoMetaCache.get(subdomain);
  if (seoCached && now - seoCached.cachedAt < (seoCached.meta === null ? NEGATIVE_CACHE_TTL_MS : CACHE_TTL_MS)) {
    return seoCached.meta;
  }

  if (seoMetaCache.size > 300) {
    seoMetaCache.clear();
  }

  const supabase = createAdminClient();
  const { data: tenant, error } = await supabase
    .from('tenants')
    .select('id, subdomain, custom_domain, custom_domain_enabled, tenant_configs(settings)')
    .or(`subdomain.eq.${subdomain},custom_domain.eq.${subdomain}`)
    .eq('status', 'active')
    .maybeSingle();

  if (error || !tenant) {
    seoMetaCache.set(subdomain, { meta: null, cachedAt: now });
    return null;
  }

  if (
    tenant.custom_domain &&
    tenant.custom_domain.toLowerCase() === subdomain.toLowerCase() &&
    !tenant.custom_domain_enabled
  ) {
    seoMetaCache.set(subdomain, { meta: null, cachedAt: now });
    return null;
  }

  const rawCfg = Array.isArray(tenant.tenant_configs)
    ? tenant.tenant_configs[0]
    : tenant.tenant_configs;
  const rawSettings = (rawCfg?.settings as Record<string, any>) || {};

  const meta: TenantSeoMeta = {
    id: tenant.id,
    subdomain: tenant.subdomain,
    custom_domain: tenant.custom_domain,
    custom_domain_enabled: Boolean(tenant.custom_domain_enabled),
    redirectToCustomDomain: Boolean(rawSettings.redirect_to_custom_domain),
  };

  seoMetaCache.set(subdomain, { meta, cachedAt: now });
  if (meta.subdomain) seoMetaCache.set(meta.subdomain, { meta, cachedAt: now });
  if (meta.custom_domain && meta.custom_domain_enabled) {
    seoMetaCache.set(meta.custom_domain, { meta, cachedAt: now });
  }

  return meta;
});
