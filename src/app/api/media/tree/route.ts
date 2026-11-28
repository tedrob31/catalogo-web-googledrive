import { NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import {
  getAuthorizedTenantContext,
  ensureInternalRootAlbum,
  ensureInternalCoversAlbum,
  getMediaPendingChanges,
} from '@/lib/media-manager';
import { fetchAllTenantAlbums, fetchAllTenantPhotos } from '@/lib/catalog-db';
import { ImageProfiles } from '@/lib/cloudflare-images';

export const dynamic = 'force-dynamic';

/**
 * GET /api/media/tree
 * Retorna la jerarquía completa de carpetas, fotos del catálogo, fotos de la carpeta privada
 * de Portadas (`_covers`), cambios pendientes y cuotas del tenant autenticado.
 */
export async function GET() {
  try {
    const auth = await getAuthorizedTenantContext();
    if (!auth.context) {
      return NextResponse.json({ error: auth.error }, { status: auth.status || 401 });
    }

    const { tenant } = auth.context;
    const adminClient = createAdminClient();

    let rootAlbumId: string | null = null;
    let coversAlbumId: string | null = null;

    if (tenant.media_source === 'internal') {
      const [rootAlbum, coversAlbum] = await Promise.all([
        ensureInternalRootAlbum(adminClient, tenant.id),
        ensureInternalCoversAlbum(adminClient, tenant.id),
      ]);
      rootAlbumId = rootAlbum.id;
      coversAlbumId = coversAlbum.id;
    }

    const [rawAlbums, rawPhotos, pendingChanges] = await Promise.all([
      fetchAllTenantAlbums(
        adminClient,
        tenant.id,
        'id, name, slug, path, parent_id, order_index, drive_folder_id, cover_photo_r2_key'
      ),
      fetchAllTenantPhotos(
        adminClient,
        tenant.id,
        'id, album_id, name, r2_key, mime_type, size_bytes, width, height, order_index, created_at'
      ),
      getMediaPendingChanges(adminClient, tenant.id),
    ]);

    const sortedAlbums = [...rawAlbums].sort((a, b) => {
      if ((a.order_index ?? 0) !== (b.order_index ?? 0)) {
        return (a.order_index ?? 0) - (b.order_index ?? 0);
      }
      return (a.name || '').localeCompare(b.name || '', 'es', {
        numeric: true,
        sensitivity: 'base',
      });
    });

    const sortedPhotos = [...rawPhotos].sort((a, b) =>
      (a.name || '').localeCompare(b.name || '', 'es', {
        numeric: true,
        sensitivity: 'base',
      })
    );

    if (!rootAlbumId) {
      const candidate =
        sortedAlbums.find((a) => a.drive_folder_id === 'local_root') ||
        sortedAlbums.find(
          (a) => a.parent_id === null && !a.path?.startsWith('_covers') && a.name.toLowerCase() !== 'portadas'
        );
      rootAlbumId = candidate?.id || null;
    }

    if (!coversAlbumId) {
      const coverCandidate = sortedAlbums.find(
        (a) => a.path === '_covers' || a.drive_folder_id === 'local_covers'
      );
      coversAlbumId = coverCandidate?.id || null;
    }

    const isCoverAlbumRecord = (a: any) =>
      Boolean(a.path?.startsWith('_covers')) ||
      a.drive_folder_id === 'local_covers' ||
      a.name.toLowerCase() === 'portadas';

    const coverAlbumIdSet = new Set(sortedAlbums.filter(isCoverAlbumRecord).map((a) => a.id));

    const albums = sortedAlbums
      .filter((a) => !isCoverAlbumRecord(a))
      .map((a) => ({
        id: a.id,
        name: a.name,
        slug: a.slug,
        path: a.path,
        parent_id: a.parent_id,
        order_index: a.order_index ?? 0,
        cover_photo_r2_key: a.cover_photo_r2_key || null,
        coverUrl: a.cover_photo_r2_key ? ImageProfiles.cover(a.cover_photo_r2_key) : null,
        isRoot: a.id === rootAlbumId,
      }));

    const validCatalogAlbumIds = new Set(albums.map((a) => a.id));

    const mapPhotoItem = (p: any) => ({
      id: p.id,
      album_id: p.album_id,
      name: p.name,
      r2_key: p.r2_key,
      mime_type: p.mime_type,
      size_bytes: Number(p.size_bytes) || 0,
      width: p.width ?? null,
      height: p.height ?? null,
      order_index: p.order_index ?? 0,
      created_at: p.created_at,
      thumbUrl: ImageProfiles.grid(p.r2_key),
      gridUrl: ImageProfiles.grid(p.r2_key),
      fullUrl: ImageProfiles.catalog(p.r2_key),
    });

    const photos = sortedPhotos
      .filter((p) => validCatalogAlbumIds.has(p.album_id))
      .map(mapPhotoItem);

    const coverPhotos = sortedPhotos
      .filter((p) => coverAlbumIdSet.has(p.album_id))
      .map(mapPhotoItem);

    const totalStorageBytes = photos.reduce((acc, p) => acc + p.size_bytes, 0) +
      coverPhotos.reduce((acc, p) => acc + p.size_bytes, 0);

    return NextResponse.json({
      mediaSource: tenant.media_source,
      rootAlbumId,
      coversAlbumId,
      pendingChanges,
      usage: {
        photosCount: photos.length + coverPhotos.length,
        maxPhotos: tenant.max_photos,
        storageBytes: totalStorageBytes,
        maxStorageBytes: tenant.max_storage_bytes,
      },
      albums,
      photos,
      coverPhotos,
    });
  } catch (err: any) {
    console.error('[API Media Tree] Error:', err);
    return NextResponse.json(
      { error: err?.message || 'Error al cargar carpetas y fotos.' },
      { status: 500 }
    );
  }
}
