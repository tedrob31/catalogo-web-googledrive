import { createAdminClient } from '@/lib/supabase/admin';
import { getDriveClientForTenant } from '@/lib/google-auth';
import { uploadBufferToR2, checkObjectExistsInR2, deleteObjectFromR2 } from '@/lib/r2';
import { slugify } from '@/lib/utils';
import { drive_v3 } from 'googleapis';
import { revalidatePath } from 'next/cache';
import { purgeCloudflareCache } from '@/lib/cloudflare';
import { isDriveAuthOrScopeError, GOOGLE_DRIVE_REQUEST_OPTIONS } from '@/lib/drive-session';
import {
  invalidateTenantCatalogCache,
  fetchAllTenantAlbums,
  fetchAllTenantPhotos,
} from '@/lib/catalog-db';

const ALLOWED_DRIVE_IMAGE_MIMES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/avif',
  'image/gif',
  'image/heic',
  'image/heif',
]);
const MAX_DRIVE_FILE_BYTES = 15 * 1024 * 1024; // 15 MB por imagen (protección de RAM)
const MAX_COVER_PHOTOS = 500;

function isOwnedR2Key(tenantId: string, r2Key: string | null | undefined): r2Key is string {
  return typeof r2Key === 'string' && r2Key.startsWith(`tenants/${tenantId}/`) && !r2Key.includes('..');
}

export interface SyncProgress {
  tenantId: string;
  albumsCount: number;
  photosCount: number;
  newUploaded: number;
  skipped: number;
  bytesUploaded: number;
  modifiedAlbumPaths?: string[];
  error?: string;
}

/**
 * Motor de Sincronización Multi-Tenant Ultra Ligero (Sin Sharp)
 * Flujo: Google Drive -> Memory Buffer -> Cloudflare R2 -> Supabase PostgreSQL
 */
export async function runTenantSync(
  tenantId: string,
  existingLogId?: string
): Promise<SyncProgress> {
  const supabase = createAdminClient();

  // 1. Obtener datos del Inquilino y su Plan
  const { data: tenant, error: tenantErr } = await supabase
    .from('tenants')
    .select(`
      id,
      name,
      subdomain,
      custom_domain,
      status,
      current_photos_count,
      current_storage_bytes,
      plan_id,
      subscription_plans (
        max_photos,
        max_storage_mb
      )
    `)
    .eq('id', tenantId)
    .single();

  if (tenantErr || !tenant) {
    throw new Error(`Inquilino ${tenantId} no encontrado.`);
  }

  if (tenant.status === 'suspended') {
    throw new Error(`La tienda ${tenant.name} se encuentra suspendida. Contacta a soporte.`);
  }

  // Cuotas del plan
  const plan = tenant.subscription_plans as { max_photos: number; max_storage_mb: number } | null;
  const maxAllowedPhotos = plan?.max_photos || 500;
  const maxAllowedStorageBytes = (plan?.max_storage_mb || 1024) * 1024 * 1024;

  // 2. Obtener configuración de Drive del Inquilino
  const { data: integration, error: intErr } = await supabase
    .from('google_integrations')
    .select('*')
    .eq('tenant_id', tenantId)
    .single();

  if (intErr || !integration || !integration.catalog_folder_id) {
    throw new Error(`El inquilino no ha configurado la carpeta de catálogo en Google Drive.`);
  }

  // 3. Gestionar o crear el log de sincronización
  let logId = existingLogId;
  if (!logId) {
    const { data: logEntry } = await supabase
      .from('sync_logs')
      .insert({
        tenant_id: tenantId,
        status: 'syncing',
        started_at: new Date().toISOString(),
      })
      .select('id')
      .single();
    logId = logEntry?.id;
  } else {
    await supabase
      .from('sync_logs')
      .update({
        status: 'syncing',
        error_message: null,
      })
      .eq('id', logId);
  }

  try {
    const drive = await getDriveClientForTenant(tenantId);

    const progress: SyncProgress = {
      tenantId,
      albumsCount: 0,
      photosCount: 0,
      newUploaded: 0,
      skipped: 0,
      bytesUploaded: 0,
      modifiedAlbumPaths: [],
    };

    // 3.1 Pre-cargar en memoria (RAM) TODOS los álbumes y fotos del tenant con paginación completa
    // Esto resuelve el límite rígido de 1,000 filas de PostgREST y garantiza que catálogos de 5,000+ fotos
    // se mantengan en RAM para que la sincronización incremental tarde solo ~3-5 segundos sin re-descargas ni duplicados.
    const [initialDbAlbums, initialDbPhotos] = await Promise.all([
      fetchAllTenantAlbums(
        supabase,
        tenantId,
        'id, drive_folder_id, name, slug, parent_id, path, order_index, cover_photo_r2_key'
      ),
      fetchAllTenantPhotos(
        supabase,
        tenantId,
        'id, drive_file_id, name, r2_key, album_id, width, height, md5_checksum, drive_modified_time, size_bytes'
      ),
    ]);

    const existingAlbumsMap = new Map<string, any>();
    (initialDbAlbums || []).forEach((a) => {
      existingAlbumsMap.set(a.drive_folder_id, a);
    });

    const existingPhotosMap = new Map<string, any>();
    (initialDbPhotos || []).forEach((p) => {
      existingPhotosMap.set(p.drive_file_id, p);
    });

    const visitedDriveFileIds = new Set<string>();
    const visitedDriveFolderIds = new Set<string>();

    // 3.2 VALIDACIÓN AUTOMÁTICA DE INTEGRIDAD EN R2:
    // Si existen fotos registradas en Supabase, verificamos si una muestra existe en Cloudflare R2.
    // Si el usuario eliminó manualmente la carpeta del tenant en Cloudflare R2 para hacer limpieza,
    // detectamos que R2 está vacío y activamos forceReupload para descargar y volver a subir todo desde Google Drive.
    let forceReupload = false;
    if (existingPhotosMap.size > 0) {
      const samplePhoto = existingPhotosMap.values().next().value;
      if (samplePhoto?.r2_key) {
        const sampleExists = await checkObjectExistsInR2(samplePhoto.r2_key);
        if (!sampleExists) {
          console.warn(`[Sync Tenant ${tenantId}] La foto de muestra (${samplePhoto.r2_key}) no existe en Cloudflare R2. Se detectó carpeta limpiada en R2 -> Forzando re-subida completa.`);
          forceReupload = true;
        }
      }
    }

    // 4. Recorrer árbol de carpetas a partir de catalog_folder_id
    const tenantSubdomain = tenant.subdomain || tenantId;
    const progressTracker = { lastFlushAt: 0, cumulativeBytes: 0, coverPhotosCount: 0 };

    await syncFolderRecursive({
      drive,
      supabase,
      tenantId,
      tenantSubdomain,
      logId,
      folderId: integration.catalog_folder_id,
      folderName: integration.catalog_folder_name || 'Catálogo Principal',
      parentId: null,
      parentPath: '',
      orderIndex: 0,
      maxPhotos: maxAllowedPhotos,
      maxBytes: maxAllowedStorageBytes,
      progress,
      existingAlbumsMap,
      existingPhotosMap,
      visitedDriveFileIds,
      visitedDriveFolderIds,
      forceReupload,
      progressTracker,
    });

    // 4.1 Sincronizar carpeta de portadas si está configurada
    if (integration.cover_folder_id) {
      await syncFolderRecursive({
        drive,
        supabase,
        tenantId,
        tenantSubdomain,
        logId,
        folderId: integration.cover_folder_id,
        folderName: integration.cover_folder_name || 'Portadas',
        parentId: null,
        parentPath: '_covers',
        orderIndex: 9999,
        maxPhotos: 500,
        maxBytes: maxAllowedStorageBytes,
        progress,
        existingAlbumsMap,
        existingPhotosMap,
        visitedDriveFileIds,
        visitedDriveFolderIds,
        forceReupload,
        progressTracker,
      });
    }

    // Si la sincronización fue abortada o cancelada durante el recorrido, no ejecutar limpieza espejo para evitar borrado accidental
    if (progress.error) {
      console.warn(`[Sync Tenant ${tenantId}] Sincronización finalizada con estado de error/cancelación: ${progress.error}. Omitiendo limpieza espejo.`);
      return progress;
    }

    // 4.2 Sincronización espejo de eliminaciones (Borrar en Supabase y R2 lo que fue eliminado en Google Drive)
    let deletedPhotosCount = 0;
    const deletedPhotoIds: string[] = [];
    const photosToDeleteR2Keys: string[] = [];

    existingPhotosMap.forEach((p, driveFileId) => {
      if (!visitedDriveFileIds.has(driveFileId)) {
        deletedPhotoIds.push(p.id);
        photosToDeleteR2Keys.push(p.r2_key);
      }
    });

    if (deletedPhotoIds.length > 0) {
      console.log(`[Sync Tenant ${tenantId}] Detectadas ${deletedPhotoIds.length} fotos eliminadas en Drive. Limpiando espejo...`);
      for (let i = 0; i < deletedPhotoIds.length; i += 100) {
        const batch = deletedPhotoIds.slice(i, i + 100);
        await supabase.from('photos').delete().in('id', batch);
      }
      for (const r2Key of photosToDeleteR2Keys) {
        if (!isOwnedR2Key(tenantId, r2Key)) {
          console.warn(`[Sync Tenant ${tenantId}] Omitiendo borrado en R2 fuera del prefijo del tenant: ${r2Key}`);
          continue;
        }
        await deleteObjectFromR2(r2Key).catch((e) =>
          console.warn(`Error eliminando de R2 (${r2Key}):`, e)
        );
      }
      deletedPhotosCount = deletedPhotoIds.length;
    }

    // Detectar álbumes eliminados en Drive
    const deletedAlbumIds: string[] = [];
    existingAlbumsMap.forEach((a, driveFolderId) => {
      if (!visitedDriveFolderIds.has(driveFolderId)) {
        deletedAlbumIds.push(a.id);
      }
    });

    if (deletedAlbumIds.length > 0) {
      console.log(`[Sync Tenant ${tenantId}] Detectados ${deletedAlbumIds.length} álbumes eliminados en Drive. Limpiando espejo...`);
      for (const aId of deletedAlbumIds) {
        const alb = Array.from(existingAlbumsMap.values()).find((x: any) => x.id === aId);
        if (alb?.cover_photo_r2_key) {
          if (!isOwnedR2Key(tenantId, alb.cover_photo_r2_key)) {
            console.warn(`[Sync Tenant ${tenantId}] Omitiendo borrado de portada fuera del prefijo del tenant: ${alb.cover_photo_r2_key}`);
            continue;
          }
          await deleteObjectFromR2(alb.cover_photo_r2_key).catch((e) =>
            console.warn(`Error eliminando portada huérfana de R2 (${alb.cover_photo_r2_key}):`, e)
          );
        }
      }
      for (let i = 0; i < deletedAlbumIds.length; i += 50) {
        const batch = deletedAlbumIds.slice(i, i + 50);
        await supabase.from('albums').delete().in('id', batch);
      }
    }

    // Métricas exactas en tiempo real
    progress.photosCount = visitedDriveFileIds.size;
    progress.albumsCount = visitedDriveFolderIds.size;

    // 5. Calcular almacenamiento exacto real de las fotos vigentes del tenant directamente de la memoria RAM
    // Evita consultas truncadas a Supabase y calcula el tamaño exacto de miles de fotos instantáneamente
    let actualStorageBytes = 0;
    existingPhotosMap.forEach((p) => {
      if (visitedDriveFileIds.has(p.drive_file_id)) {
        actualStorageBytes += Number(p.size_bytes || 0);
      }
    });

    // Actualizar métricas del tenant y marcar log como completado
    await supabase
      .from('tenants')
      .update({
        current_photos_count: progress.photosCount,
        current_storage_bytes: actualStorageBytes,
        updated_at: new Date().toISOString(),
      })
      .eq('id', tenantId);

    await supabase
      .from('google_integrations')
      .update({
        last_synced_at: new Date().toISOString(),
      })
      .eq('tenant_id', tenantId);

    // 5.1 Migrar claves de portadas en albums si apuntaban a rutas antiguas con subdominio
    if (tenantSubdomain) {
      const { data: oldCoverAlbums } = await supabase
        .from('albums')
        .select('id, cover_photo_r2_key')
        .eq('tenant_id', tenantId)
        .like('cover_photo_r2_key', `${tenantSubdomain}/%`);

      if (oldCoverAlbums && oldCoverAlbums.length > 0) {
        for (const alb of oldCoverAlbums) {
          if (alb.cover_photo_r2_key) {
            const migratedKey = alb.cover_photo_r2_key.replace(`${tenantSubdomain}/`, `tenants/${tenantId}/`);
            await supabase
              .from('albums')
              .update({ cover_photo_r2_key: migratedKey, updated_at: new Date().toISOString() })
              .eq('id', alb.id);
          }
        }
      }
    }

    // Revalidación en memoria RAM ANTES de marcar completed para evitar race condition con el polling del dashboard
    try {
      invalidateTenantCatalogCache(tenantId);
      if (tenant.subdomain) {
        invalidateTenantCatalogCache(tenant.subdomain);
      }
      if (tenant.custom_domain) {
        invalidateTenantCatalogCache(tenant.custom_domain);
      }
      revalidatePath('/', 'layout');
    } catch {
      // Ignorar si se ejecuta fuera de contexto de request
    }

    // Purga inteligente en Cloudflare para subdominio y dominio propio del tenant
    if (tenant.subdomain || tenant.custom_domain) {
      if (progress.newUploaded === 0 && deletedPhotosCount === 0 && deletedAlbumIds.length === 0) {
        console.log('[Sync] Sin cambios en fotos ni álbumes; espejo idéntico, caché CDN conservado intacto.');
      } else {
        await purgeCloudflareCache({
          subdomain: tenant.subdomain || undefined,
          customDomain: tenant.custom_domain || undefined,
          purgeAll: true,
        });
      }
    }

    if (logId) {
      await supabase
        .from('sync_logs')
        .update({
          status: 'completed',
          total_albums: progress.albumsCount,
          total_photos: progress.photosCount,
          items_processed: progress.newUploaded,
          completed_at: new Date().toISOString(),
        })
        .eq('id', logId);
    }

    return progress;
  } catch (error: any) {
    console.error(`[Sync Tenant ${tenantId}] Error fatal:`, error);
    const isAuthExpired = isDriveAuthOrScopeError(error);

    const userFriendlyMessage = isAuthExpired
      ? 'AUTH_EXPIRED: Tu sesión o permisos de Google Drive expiraron. Por favor reconecta tu cuenta.'
      : (error.message || 'Error desconocido durante sync');

    if (isAuthExpired) {
      try {
        await supabase
          .from('google_integrations')
          .update({
            refresh_token: null,
            access_token: null,
            token_expires_at: null,
            connected_at: null,
            updated_at: new Date().toISOString(),
          })
          .eq('tenant_id', tenantId);
        console.warn(`[Sync Tenant ${tenantId}] Token o permisos de Google Drive inválidos/expirados. Se limpió el token para requerir reconexión.`);
      } catch (e) {
        console.error('[Sync] Error actualizando estado de conexión:', e);
      }
    }

    if (logId) {
      await supabase
        .from('sync_logs')
        .update({
          status: 'failed',
          error_message: userFriendlyMessage,
          completed_at: new Date().toISOString(),
        })
        .eq('id', logId);
    }
    throw error;
  }
}

interface RecursiveSyncParams {
  drive: drive_v3.Drive;
  supabase: ReturnType<typeof createAdminClient>;
  tenantId: string;
  tenantSubdomain: string;
  logId?: string;
  folderId: string;
  folderName: string;
  parentId: string | null;
  parentPath: string;
  orderIndex: number;
  maxPhotos: number;
  maxBytes: number;
  progress: SyncProgress;
  existingAlbumsMap: Map<string, any>;
  existingPhotosMap: Map<string, any>;
  visitedDriveFileIds: Set<string>;
  visitedDriveFolderIds: Set<string>;
  forceReupload?: boolean;
  progressTracker?: { lastFlushAt: number; cumulativeBytes: number; coverPhotosCount: number };
}

async function flushSyncProgress({
  supabase,
  tenantId,
  logId,
  progress,
  visitedDriveFileIds,
  visitedDriveFolderIds,
  progressTracker,
  force = false,
}: {
  supabase: ReturnType<typeof createAdminClient>;
  tenantId: string;
  logId?: string;
  progress: SyncProgress;
  visitedDriveFileIds: Set<string>;
  visitedDriveFolderIds: Set<string>;
  progressTracker?: { lastFlushAt: number };
  force?: boolean;
}): Promise<boolean> {
  if (!logId) return true;
  const now = Date.now();
  if (!force && progressTracker && now - progressTracker.lastFlushAt < 2000) {
    return true;
  }
  if (progressTracker) {
    progressTracker.lastFlushAt = now;
  }

  const { data: currentLog } = await supabase
    .from('sync_logs')
    .update({
      total_photos: visitedDriveFileIds.size,
      items_processed: progress.newUploaded,
      total_albums: visitedDriveFolderIds.size,
    })
    .eq('id', logId)
    .select('status')
    .single();

  if (currentLog && (currentLog.status === 'failed' || currentLog.status === 'cancelled')) {
    console.warn(`[Sync Tenant ${tenantId}] Sincronización cancelada externamente detectada en sync_logs. Abortando.`);
    progress.error = 'Sincronización cancelada';
    return false;
  }
  return true;
}

async function syncFolderRecursive({
  drive,
  supabase,
  tenantId,
  tenantSubdomain,
  logId,
  folderId,
  folderName,
  parentId,
  parentPath,
  orderIndex,
  maxPhotos,
  maxBytes,
  progress,
  existingAlbumsMap,
  existingPhotosMap,
  visitedDriveFileIds,
  visitedDriveFolderIds,
  forceReupload = false,
  progressTracker,
}: RecursiveSyncParams): Promise<void> {
  if (progress.error) return;

  const currentSlug = slugify(folderName);
  const currentPath = parentPath ? `${parentPath}/${currentSlug}` : currentSlug;

  // Registrar carpeta visitada en el rastreador del espejo
  visitedDriveFolderIds.add(folderId);

  // Reportar progreso y verificar cancelación por cada carpeta visitada (amortiguado cada 2s)
  // para que sincronizaciones incrementales sin nuevas subidas no parezcan pegadas en 0/0.
  const shouldContinueFolder = await flushSyncProgress({
    supabase,
    tenantId,
    logId,
    progress,
    visitedDriveFileIds,
    visitedDriveFolderIds,
    progressTracker,
  });
  if (!shouldContinueFolder) return;

  // 1. Guardar / actualizar álbum en Supabase verificando en memoria
  const existingAlbum = existingAlbumsMap.get(folderId);
  let albumId = existingAlbum?.id;

  if (existingAlbum) {
    const hasChanged =
      existingAlbum.name !== folderName ||
      existingAlbum.slug !== currentSlug ||
      existingAlbum.parent_id !== parentId ||
      existingAlbum.path !== currentPath ||
      existingAlbum.order_index !== orderIndex;

    if (hasChanged) {
      await supabase.from('albums').update({
        name: folderName,
        slug: currentSlug,
        parent_id: parentId,
        path: currentPath,
        order_index: orderIndex,
        updated_at: new Date().toISOString(),
      }).eq('id', albumId);

      existingAlbumsMap.set(folderId, {
        ...existingAlbum,
        name: folderName,
        slug: currentSlug,
        parent_id: parentId,
        path: currentPath,
        order_index: orderIndex,
      });
    }
  } else {
    const { data: newAlbum, error: albumError } = await supabase
      .from('albums')
      .insert({
        tenant_id: tenantId,
        drive_folder_id: folderId,
        name: folderName,
        slug: currentSlug,
        parent_id: parentId,
        path: currentPath,
        order_index: orderIndex,
        updated_at: new Date().toISOString(),
      })
      .select('id')
      .single();

    if (albumError || !newAlbum) {
      console.error('Error guardando álbum:', albumError);
      return;
    }
    albumId = newAlbum.id;
    existingAlbumsMap.set(folderId, newAlbum);
  }

  const album = { id: albumId };

  // 2. Listar contenidos de esta carpeta en Google Drive con soporte para paginación completa (>100 archivos)
  let allFiles: drive_v3.Schema$File[] = [];
  let pageToken: string | undefined = undefined;

  do {
    const res: any = await drive.files.list(
      {
        q: `'${folderId}' in parents and trashed = false`,
        fields: 'nextPageToken, files(id, name, mimeType, size, modifiedTime, md5Checksum, version, imageMediaMetadata(width, height))',
        pageSize: 1000,
        pageToken: pageToken,
        supportsAllDrives: true,
        includeItemsFromAllDrives: true,
      },
      GOOGLE_DRIVE_REQUEST_OPTIONS
    );

    if (res.data.files && res.data.files.length > 0) {
      allFiles.push(...res.data.files);
    }
    pageToken = res.data.nextPageToken;
  } while (pageToken);

  const subfolders = allFiles.filter((f) => f.mimeType === 'application/vnd.google-apps.folder');
  const imageFiles = allFiles.filter((f) =>
    ALLOWED_DRIVE_IMAGE_MIMES.has((f.mimeType || '').toLowerCase())
  );

  // Ordenar carpetas de forma natural por nombre (ej. 1 ABRIGOS, 2 CARTERAS, 3 Moda mujer, 4 Moda hombre)
  // para que coincida exactamente con la vista del explorador de Google Drive y no dependa de modifiedTime
  subfolders.sort((a, b) =>
    (a.name || '').localeCompare(b.name || '', 'es', { numeric: true, sensitivity: 'base' })
  );

  // Ordenar fotos de forma natural por nombre (ej. CLQ101, CLQ102, etc.)
  imageFiles.sort((a, b) =>
    (a.name || '').localeCompare(b.name || '', 'es', { numeric: true, sensitivity: 'base' })
  );

  // 3. Procesar imágenes directas a Cloudflare R2 sin Sharp con verificación instantánea en RAM
  let photoIndex = 0;
  for (const img of imageFiles) {
    if (progress.error) break;
    if (!img.id || !img.name) continue;

    const isCover = parentPath === '_covers' || parentPath.startsWith('_covers/');
    const folderType = isCover ? 'portadas' : 'catalogo';

    // Verificar límite de fotos del plan (catálogo y portadas con sus respectivas cuotas)
    if (!isCover && visitedDriveFileIds.size >= maxPhotos) {
      console.warn(`[Sync Tenant ${tenantId}] Límite de fotos del catálogo alcanzado (${maxPhotos}).`);
      break;
    }
    if (isCover && progressTracker && progressTracker.coverPhotosCount >= MAX_COVER_PHOTOS) {
      console.warn(`[Sync Tenant ${tenantId}] Límite de fotos de portada alcanzado (${MAX_COVER_PHOTOS}).`);
      break;
    }

    const existingPhoto = existingPhotosMap.get(img.id);
    const reportedSize = Number(img.size) || 0;
    if (reportedSize > MAX_DRIVE_FILE_BYTES) {
      console.warn(
        `[Sync Tenant ${tenantId}] Imagen omitida por exceder límite de ${MAX_DRIVE_FILE_BYTES} bytes: ${img.name} (${reportedSize} bytes).`
      );
      continue;
    }

    const effectiveSize = reportedSize > 0 ? reportedSize : Number(existingPhoto?.size_bytes) || 0;
    if (maxBytes > 0 && progressTracker && progressTracker.cumulativeBytes + effectiveSize > maxBytes) {
      console.warn(
        `[Sync Tenant ${tenantId}] Límite de almacenamiento del plan alcanzado (${maxBytes} bytes).`
      );
      break;
    }

    visitedDriveFileIds.add(img.id);
    if (isCover && progressTracker) {
      progressTracker.coverPhotosCount++;
    }
    const currentPhotoIndex = photoIndex++;

    if (visitedDriveFileIds.size % 25 === 0) {
      const keepGoing = await flushSyncProgress({
        supabase,
        tenantId,
        logId,
        progress,
        visitedDriveFileIds,
        visitedDriveFolderIds,
        progressTracker,
      });
      if (!keepGoing) break;
    }

    const rawW = img.imageMediaMetadata?.width;
    const rawH = img.imageMediaMetadata?.height;
    const driveWidth =
      typeof rawW === 'number' && Number.isFinite(rawW) && rawW > 0 ? Math.round(rawW) : null;
    const driveHeight =
      typeof rawH === 'number' && Number.isFinite(rawH) && rawH > 0 ? Math.round(rawH) : null;

    const ext = (img.name.split('.').pop() || 'jpg').toLowerCase();
    const rawFileName = img.name.substring(0, img.name.lastIndexOf('.')) || img.name;
    const cleanFileName = slugify(rawFileName);

    // Hash canónico de contenido de Google Drive (md5Checksum):
    // El md5Checksum de Google Drive es el hash criptográfico exacto del binario de la imagen.
    // Si no está disponible por alguna razón, se utiliza el timestamp modificado como fallback.
    const rawHash = (img as any).md5Checksum || (img.modifiedTime ? new Date(img.modifiedTime).getTime().toString() : 'v1');
    const contentHash = (img as any).md5Checksum ? (img as any).md5Checksum.slice(0, 12) : rawHash;

    // Clave inmutable versionada por hash en R2:
    // Si la foto se edita en Drive, el hash cambia -> nueva clave R2 -> nueva URL de Imgproxy -> caché de CDN/navegador actualizado de inmediato!
    const r2Key = `tenants/${tenantId}/${folderType}/${cleanFileName ? cleanFileName + '-' : ''}${img.id}-${contentHash}.${ext}`;

    // Comparar si el contenido binario no ha cambiado:
    // 1. Si existe md5_checksum en Supabase y en Drive, la comparación es exacta.
    // 2. Si no viene MD5, se compara por drive_modified_time (tolerancia de 1s).
    let isContentUnchanged = false;
    if ((img as any).md5Checksum && existingPhoto?.md5_checksum) {
      isContentUnchanged = existingPhoto.md5_checksum === (img as any).md5Checksum;
    } else if (existingPhoto?.drive_modified_time && img.modifiedTime) {
      const existingTime = new Date(existingPhoto.drive_modified_time).getTime();
      const driveTime = new Date(img.modifiedTime).getTime();
      isContentUnchanged = Math.abs(existingTime - driveTime) <= 1000;
    }

    const isUpToDate =
      !forceReupload &&
      existingPhoto &&
      isContentUnchanged &&
      existingPhoto.r2_key === r2Key &&
      existingPhoto.album_id === album.id &&
      existingPhoto.name === img.name;

    if (isUpToDate) {
      if ((!existingPhoto.width || !existingPhoto.height) && driveWidth && driveHeight) {
        await supabase
          .from('photos')
          .update({
            width: driveWidth,
            height: driveHeight,
          })
          .eq('id', existingPhoto.id);
        existingPhotosMap.set(img.id, {
          ...existingPhoto,
          width: driveWidth,
          height: driveHeight,
        });
      }
      if (progressTracker) {
        progressTracker.cumulativeBytes += effectiveSize;
      }
      progress.skipped++;
      continue;
    }

    // Si el contenido binario no cambió pero cambió de nombre o de carpeta (álbum), actualizar solo en BD sin re-subir a R2
    if (!forceReupload && isContentUnchanged && existingPhoto && existingPhoto.r2_key === r2Key) {
      await supabase.from('photos').update({
        album_id: album.id,
        name: img.name,
        order_index: currentPhotoIndex,
        ...(driveWidth && driveHeight ? { width: driveWidth, height: driveHeight } : {}),
      }).eq('id', existingPhoto.id);

      existingPhotosMap.set(img.id, {
        ...existingPhoto,
        album_id: album.id,
        name: img.name,
        ...(driveWidth && driveHeight ? { width: driveWidth, height: driveHeight } : {}),
      });
      if (progressTracker) {
        progressTracker.cumulativeBytes += effectiveSize;
      }
      progress.skipped++;
      continue;
    }

    try {
      // Descargar binario puro desde Google Drive
      const driveRes = await drive.files.get(
        { fileId: img.id, alt: 'media' },
        { responseType: 'arraybuffer', ...GOOGLE_DRIVE_REQUEST_OPTIONS }
      );

      const buffer = Buffer.from(driveRes.data as ArrayBuffer);

      if (buffer.length > MAX_DRIVE_FILE_BYTES) {
        console.warn(
          `[Sync Tenant ${tenantId}] Binario descargado excede límite de ${MAX_DRIVE_FILE_BYTES} bytes: ${img.name} (${buffer.length} bytes).`
        );
        visitedDriveFileIds.delete(img.id);
        continue;
      }
      if (maxBytes > 0 && progressTracker && progressTracker.cumulativeBytes + buffer.length > maxBytes) {
        console.warn(
          `[Sync Tenant ${tenantId}] Límite de almacenamiento del plan alcanzado tras descarga (${maxBytes} bytes).`
        );
        visitedDriveFileIds.delete(img.id);
        break;
      }

      // Subir directo a Cloudflare R2 con la nueva clave versionada
      await uploadBufferToR2(r2Key, buffer, img.mimeType || 'image/jpeg');
      if (progressTracker) {
        progressTracker.cumulativeBytes += buffer.length;
      }

      // Eliminar la versión anterior en R2 si la clave cambió (para no dejar basura huérfana en R2)
      if (existingPhoto?.r2_key && existingPhoto.r2_key !== r2Key) {
        if (isOwnedR2Key(tenantId, existingPhoto.r2_key)) {
          await deleteObjectFromR2(existingPhoto.r2_key).catch((e) =>
            console.warn(`Error eliminando versión previa en R2 (${existingPhoto.r2_key}):`, e)
          );
        } else {
          console.warn(
            `[Sync Tenant ${tenantId}] Omitiendo borrado de versión previa fuera del prefijo del tenant: ${existingPhoto.r2_key}`
          );
        }

        // Si la foto modificada era la portada de algún álbum, actualizar la referencia en albums
        await supabase
          .from('albums')
          .update({ cover_photo_r2_key: r2Key, updated_at: new Date().toISOString() })
          .eq('tenant_id', tenantId)
          .eq('cover_photo_r2_key', existingPhoto.r2_key);
      }

      // Guardar en la tabla photos de Supabase
      if (existingPhoto) {
        await supabase.from('photos').update({
          album_id: album.id,
          name: img.name,
          r2_key: r2Key,
          md5_checksum: rawHash,
          mime_type: img.mimeType || 'image/jpeg',
          size_bytes: buffer.length,
          width: driveWidth ?? existingPhoto.width ?? null,
          height: driveHeight ?? existingPhoto.height ?? null,
          drive_modified_time: img.modifiedTime,
          order_index: currentPhotoIndex,
        }).eq('id', existingPhoto.id);

        existingPhotosMap.set(img.id, {
          ...existingPhoto,
          album_id: album.id,
          name: img.name,
          r2_key: r2Key,
          md5_checksum: rawHash,
          mime_type: img.mimeType || 'image/jpeg',
          size_bytes: buffer.length,
          width: driveWidth ?? existingPhoto.width ?? null,
          height: driveHeight ?? existingPhoto.height ?? null,
          drive_modified_time: img.modifiedTime,
        });
      } else {
        const { data: insertedPhoto, error: insertError } = await supabase.from('photos').upsert({
          tenant_id: tenantId,
          album_id: album.id,
          drive_file_id: img.id,
          name: img.name,
          r2_key: r2Key,
          md5_checksum: rawHash,
          mime_type: img.mimeType || 'image/jpeg',
          size_bytes: buffer.length,
          width: driveWidth,
          height: driveHeight,
          drive_modified_time: img.modifiedTime,
          order_index: currentPhotoIndex,
        }, { onConflict: 'tenant_id,drive_file_id' }).select('*').single();

        if (insertedPhoto) {
          existingPhotosMap.set(img.id, insertedPhoto);
        } else if (insertError) {
          console.warn(`[Sync Tenant ${tenantId}] Advertencia en upsert de foto ${img.name}:`, insertError);
        }
      }

      progress.newUploaded++;
      progress.bytesUploaded += buffer.length;
      // Ruta pública relativa del álbum para purga exacta en Cloudflare (ej: "jeans" o "moda/blusas")
      const publicRelativePath = parentPath === '' ? '' : (parentPath.includes('/') ? `${parentPath.split('/').slice(1).join('/')}/${currentSlug}` : currentSlug);
      if (publicRelativePath && progress.modifiedAlbumPaths && !progress.modifiedAlbumPaths.includes(publicRelativePath)) {
        progress.modifiedAlbumPaths.push(publicRelativePath);
      }

      // Reportar progreso incremental en tiempo real en Supabase para el polling
      if (logId && progress.newUploaded % 5 === 0) {
        const keepGoing = await flushSyncProgress({
          supabase,
          tenantId,
          logId,
          progress,
          visitedDriveFileIds,
          visitedDriveFolderIds,
          progressTracker,
          force: true,
        });
        if (!keepGoing) break;
      }
    } catch (uploadErr: any) {
      console.error(`Error procesando foto ${img.name} (${img.id}):`, uploadErr);
      if (isDriveAuthOrScopeError(uploadErr)) {
        throw uploadErr;
      }
    }
  }

  // 4. Procesar recursivamente subcarpetas
  let folderIndex = 0;
  for (const subfolder of subfolders) {
    if (progress.error) break;
    if (!subfolder.id || !subfolder.name) continue;

    await syncFolderRecursive({
      drive,
      supabase,
      tenantId,
      tenantSubdomain,
      logId,
      folderId: subfolder.id,
      folderName: subfolder.name,
      parentId: album.id,
      parentPath: currentPath,
      orderIndex: folderIndex++,
      maxPhotos,
      maxBytes,
      progress,
      existingAlbumsMap,
      existingPhotosMap,
      visitedDriveFileIds,
      visitedDriveFolderIds,
      forceReupload,
      progressTracker,
    });
  }
}
