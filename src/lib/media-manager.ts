import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import {
  invalidateTenantCatalogCache,
  fetchAllTenantAlbums,
  fetchAllTenantPhotos,
} from '@/lib/catalog-db';
import { purgeCloudflareCache } from '@/lib/cloudflare';
import { deleteObjectsFromR2 } from '@/lib/r2';
export {
  buildUniqueSiblingSlug,
  buildImmutableR2PhotoKey,
  getImageExtensionFromMimeAndName,
  isSupportedImageUpload,
  computeMd5Hex,
} from './media-utils';

export type MediaSource = 'drive' | 'internal';

export interface AuthorizedTenantContext {
  userId: string;
  tenantId: string;
  role: string;
  tenant: {
    id: string;
    name: string;
    subdomain: string;
    custom_domain: string | null;
    custom_domain_enabled: boolean;
    status: string;
    media_source: MediaSource;
    current_photos_count: number;
    current_storage_bytes: number;
    max_photos: number;
    max_storage_bytes: number;
  };
}

export async function getAuthorizedTenantContext(
  options: { requireInternal?: boolean } = {}
): Promise<{ context?: AuthorizedTenantContext; error?: string; status?: number }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { error: 'No autenticado', status: 401 };
  }

  const { data: membership } = await supabase
    .from('tenant_users')
    .select(
      `
      tenant_id,
      role,
      tenants (
        id,
        name,
        subdomain,
        custom_domain,
        custom_domain_enabled,
        status,
        media_source,
        current_photos_count,
        current_storage_bytes,
        subscription_plans (
          max_photos,
          max_storage_mb
        )
      )
    `
    )
    .eq('user_id', user.id)
    .single();

  if (!membership || !['owner', 'admin', 'superadmin'].includes(membership.role)) {
    return { error: 'No tienes permisos para administrar este catálogo', status: 403 };
  }

  const rawTenant = Array.isArray(membership.tenants)
    ? membership.tenants[0]
    : (membership.tenants as any);

  if (!rawTenant) {
    return { error: 'Tienda no encontrada', status: 404 };
  }

  if (rawTenant.status === 'suspended') {
    return { error: 'Tu tienda se encuentra suspendida. Contacta a soporte.', status: 403 };
  }

  const mediaSource: MediaSource = rawTenant.media_source === 'internal' ? 'internal' : 'drive';

  if (options.requireInternal && mediaSource !== 'internal') {
    return {
      error: 'Tu tienda está configurada con Google Drive. Cambia a Gestor Web para editar desde aquí.',
      status: 409,
    };
  }

  const plan = Array.isArray(rawTenant.subscription_plans)
    ? rawTenant.subscription_plans[0]
    : rawTenant.subscription_plans;

  const maxPhotos = Number(plan?.max_photos) || 500;
  const maxStorageBytes = (Number(plan?.max_storage_mb) || 1024) * 1024 * 1024;

  return {
    context: {
      userId: user.id,
      tenantId: membership.tenant_id,
      role: membership.role,
      tenant: {
        id: rawTenant.id,
        name: rawTenant.name,
        subdomain: rawTenant.subdomain,
        custom_domain: rawTenant.custom_domain || null,
        custom_domain_enabled: Boolean(rawTenant.custom_domain_enabled),
        status: rawTenant.status,
        media_source: mediaSource,
        current_photos_count: Number(rawTenant.current_photos_count) || 0,
        current_storage_bytes: Number(rawTenant.current_storage_bytes) || 0,
        max_photos: maxPhotos,
        max_storage_bytes: maxStorageBytes,
      },
    },
  };
}

/**
 * Encuentra el álbum raíz contenedor del catálogo (o crea `local_root` si la tienda empieza vacía en Gestor Web).
 */
export async function ensureInternalRootAlbum(
  adminClient: ReturnType<typeof createAdminClient>,
  tenantId: string
): Promise<{ id: string; name: string; slug: string; path: string; drive_folder_id: string }> {
  const { data: existingAlbums } = await adminClient
    .from('albums')
    .select('id, name, slug, path, parent_id, drive_folder_id')
    .eq('tenant_id', tenantId)
    .is('parent_id', null)
    .not('path', 'like', '_covers%')
    .order('order_index', { ascending: true });

  const candidates = (existingAlbums || []).filter(
    (a) => a.name.toLowerCase() !== 'portadas'
  );

  const explicitRoot = candidates.find((a) => a.drive_folder_id === 'local_root');
  if (explicitRoot) return explicitRoot;

  if (candidates.length === 1 && !String(candidates[0].drive_folder_id || '').startsWith('local_')) {
    return candidates[0];
  }

  // Si hubiese categorías huérfanas con `local_*` sin raíz, o ninguna carpeta aún, creamos `local_root`.
  const { data: created, error } = await adminClient
    .from('albums')
    .insert({
      tenant_id: tenantId,
      drive_folder_id: 'local_root',
      name: 'Catálogo',
      slug: 'catalogo',
      parent_id: null,
      path: 'catalogo',
      order_index: 0,
      updated_at: new Date().toISOString(),
    })
    .select('id, name, slug, path, drive_folder_id')
    .single();

  if (error || !created) {
    throw new Error(error?.message || 'No se pudo inicializar la carpeta raíz del catálogo.');
  }

  return created;
}

/**
 * Encuentra o crea la carpeta privada de Portadas (`_covers`), excluida del catálogo público
 * pero vinculada a `CoverSelectorModal` y `/api/covers`.
 */
export async function ensureInternalCoversAlbum(
  adminClient: ReturnType<typeof createAdminClient>,
  tenantId: string
): Promise<{ id: string; name: string; slug: string; path: string; drive_folder_id: string }> {
  const { data: existingCovers } = await adminClient
    .from('albums')
    .select('id, name, slug, path, drive_folder_id')
    .eq('tenant_id', tenantId)
    .or('path.eq._covers,drive_folder_id.eq.local_covers')
    .order('order_index', { ascending: true })
    .limit(1);

  if (existingCovers && existingCovers.length > 0) {
    return existingCovers[0];
  }

  const { data: created, error } = await adminClient
    .from('albums')
    .insert({
      tenant_id: tenantId,
      drive_folder_id: 'local_covers',
      name: 'Portadas',
      slug: '_covers',
      parent_id: null,
      path: '_covers',
      order_index: 9999,
      updated_at: new Date().toISOString(),
    })
    .select('id, name, slug, path, drive_folder_id')
    .single();

  if (error || !created) {
    throw new Error(error?.message || 'No se pudo inicializar la carpeta de Portadas.');
  }

  return created;
}

/**
 * Lee el contador persistente de cambios en borrador del Gestor Web aún no publicados.
 */
export async function getMediaPendingChanges(
  adminClient: ReturnType<typeof createAdminClient>,
  tenantId: string
): Promise<number> {
  const { data: cfg } = await adminClient
    .from('tenant_configs')
    .select('settings')
    .eq('tenant_id', tenantId)
    .maybeSingle();

  const settings = (cfg?.settings as Record<string, any>) || {};
  return Math.max(0, Number(settings.media_pending_changes) || 0);
}

/**
 * Registra un cambio en borrador del Gestor Web sin purgar Cloudflare todavía.
 */
export async function markMediaPendingChange(
  adminClient: ReturnType<typeof createAdminClient>,
  tenantId: string,
  delta = 1
): Promise<number> {
  const { data: cfg } = await adminClient
    .from('tenant_configs')
    .select('settings')
    .eq('tenant_id', tenantId)
    .maybeSingle();

  const settings = (cfg?.settings as Record<string, any>) || {};
  const nextCount = Math.max(0, Number(settings.media_pending_changes) || 0) + Math.max(1, delta);

  await adminClient
    .from('tenant_configs')
    .update({
      settings: {
        ...settings,
        media_pending_changes: nextCount,
        media_draft_updated_at: new Date().toISOString(),
      },
      updated_at: new Date().toISOString(),
    })
    .eq('tenant_id', tenantId);

  return nextCount;
}

/**
 * Limpia el marcador de cambios pendientes una vez publicados al catálogo público.
 */
export async function clearMediaPendingChanges(
  adminClient: ReturnType<typeof createAdminClient>,
  tenantId: string
): Promise<void> {
  const { data: cfg } = await adminClient
    .from('tenant_configs')
    .select('settings')
    .eq('tenant_id', tenantId)
    .maybeSingle();

  const settings = (cfg?.settings as Record<string, any>) || {};
  await adminClient
    .from('tenant_configs')
    .update({
      settings: {
        ...settings,
        media_pending_changes: 0,
        media_published_at: new Date().toISOString(),
      },
      updated_at: new Date().toISOString(),
    })
    .eq('tenant_id', tenantId);
}

/**
 * Recalcula exactamente los contadores reales del tenant desde Supabase `photos`
 * para mantener `current_photos_count` y `current_storage_bytes` siempre sincronizados.
 */
export async function recalculateTenantUsage(
  adminClient: ReturnType<typeof createAdminClient>,
  tenantId: string
): Promise<{ photosCount: number; storageBytes: number }> {
  const photos = await fetchAllTenantPhotos(adminClient, tenantId, 'id, size_bytes');
  const photosCount = photos.length;
  const storageBytes = photos.reduce((acc, p) => acc + (Number(p.size_bytes) || 0), 0);

  await adminClient
    .from('tenants')
    .update({
      current_photos_count: photosCount,
      current_storage_bytes: storageBytes,
      updated_at: new Date().toISOString(),
    })
    .eq('id', tenantId);

  return { photosCount, storageBytes };
}

/**
 * Limpia la caché RAM compartida (globalThis), la ruta SSR de Next y el edge de Cloudflare.
 */
export async function invalidateAndPurgeTenantCatalog(tenant: {
  id: string;
  subdomain: string;
  custom_domain?: string | null;
}) {
  invalidateTenantCatalogCache(tenant.id);
  if (tenant.subdomain) invalidateTenantCatalogCache(tenant.subdomain);
  if (tenant.custom_domain) invalidateTenantCatalogCache(tenant.custom_domain);
  revalidatePath(`/t/${tenant.subdomain}`, 'layout');
  try {
    await purgeCloudflareCache({
      subdomain: tenant.subdomain,
      customDomain: tenant.custom_domain || undefined,
      purgeAll: true,
    });
  } catch (err) {
    console.warn('[Media Manager] Error purgando caché Cloudflare (no bloqueante):', err);
  }
}

/**
 * Obtiene todos los IDs descendientes de un álbum (incluyéndolo) y elimina sus objetos R2 si se borra.
 */
export async function collectDescendantAlbumIds(
  adminClient: ReturnType<typeof createAdminClient>,
  tenantId: string,
  rootAlbumId: string
): Promise<string[]> {
  const allAlbums = await fetchAllTenantAlbums(adminClient, tenantId, 'id, parent_id');
  const childrenByParent = new Map<string, string[]>();

  for (const a of allAlbums) {
    if (!a.parent_id) continue;
    const list = childrenByParent.get(a.parent_id) || [];
    list.push(a.id);
    childrenByParent.set(a.parent_id, list);
  }

  const visited = new Set<string>();
  const queue: string[] = [rootAlbumId];
  while (queue.length > 0) {
    const current = queue.shift()!;
    if (visited.has(current)) continue;
    visited.add(current);
    const children = childrenByParent.get(current) || [];
    queue.push(...children);
  }

  return Array.from(visited);
}

/**
 * Elimina de R2 todas las claves correspondientes a un conjunto de fotos y limpia referencias en `folder_covers`
 * cuando se eliminan álbumes o fotos usadas como portada.
 */
export async function cleanupAfterMediaDeletion(params: {
  adminClient: ReturnType<typeof createAdminClient>;
  tenantId: string;
  r2KeysToDelete: string[];
  deletedAlbumIds?: string[];
}) {
  const { adminClient, tenantId, r2KeysToDelete, deletedAlbumIds = [] } = params;

  const expectedPrefix = `tenants/${tenantId}/`;
  const scopedR2Keys = r2KeysToDelete.filter(
    (key) => typeof key === 'string' && key.startsWith(expectedPrefix)
  );
  if (scopedR2Keys.length > 0) {
    await deleteObjectsFromR2(scopedR2Keys);
  }

  if (deletedAlbumIds.length > 0) {
    const { data: cfg } = await adminClient
      .from('tenant_configs')
      .select('settings')
      .eq('tenant_id', tenantId)
      .maybeSingle();

    const settings = ((cfg?.settings as Record<string, any>) || {});
    const folderCovers = (settings.folder_covers as Record<string, string>) || {};
    let changed = false;
    const nextCovers = { ...folderCovers };

    for (const albumId of deletedAlbumIds) {
      if (albumId in nextCovers) {
        delete nextCovers[albumId];
        changed = true;
      }
    }

    if (changed) {
      await adminClient
        .from('tenant_configs')
        .update({
          settings: { ...settings, folder_covers: nextCovers },
          updated_at: new Date().toISOString(),
        })
        .eq('tenant_id', tenantId);
    }
  }
}

export async function replaceR2KeyReferencesInCovers(params: {
  adminClient: ReturnType<typeof createAdminClient>;
  tenantId: string;
  oldR2Key: string;
  newR2Key: string;
}) {
  const { adminClient, tenantId, oldR2Key, newR2Key } = params;
  if (!oldR2Key || oldR2Key === newR2Key) return;

  await adminClient
    .from('albums')
    .update({
      cover_photo_r2_key: newR2Key,
      updated_at: new Date().toISOString(),
    })
    .eq('tenant_id', tenantId)
    .eq('cover_photo_r2_key', oldR2Key);
}
