import { NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { getAuthorizedTenantContext, ensureInternalRootAlbum } from '@/lib/media-manager';
import { fetchAllTenantAlbums, fetchAllTenantPhotos } from '@/lib/catalog-db';
import { ImageProfiles } from '@/lib/cloudflare-images';

export const dynamic = 'force-dynamic';

/**
 * GET /api/media/tree
 * Retorna la jerarquía completa de carpetas, fotos y cuotas del tenant autenticado
 * para el explorador del Gestor Web.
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
    if (tenant.media_source === 'internal') {
      const rootAlbum = await ensureInternalRootAlbum(adminClient, tenant.id);
      rootAlbumId = rootAlbum.id;
    }

    const [rawAlbums, rawPhotos] = await Promise.all([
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
        sortedAlbums.find((a) => a.parent_id === null && !a.path?.startsWith('_covers'));
      rootAlbumId = candidate?.id || null;
    }

    const albums = sortedAlbums
      .filter((a) => !a.path?.startsWith('_covers') && a.name.toLowerCase() !== 'portadas')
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

    const validAlbumIds = new Set(albums.map((a) => a.id));

    const photos = sortedPhotos
      .filter((p) => validAlbumIds.has(p.album_id))
      .map((p) => ({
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
        thumbUrl: ImageProfiles.thumbnail(p.r2_key),
        gridUrl: ImageProfiles.grid(p.r2_key),
        fullUrl: ImageProfiles.catalog(p.r2_key),
      }));

    const totalStorageBytes = photos.reduce((acc, p) => acc + p.size_bytes, 0);

    return NextResponse.json({
      mediaSource: tenant.media_source,
      rootAlbumId,
      usage: {
        photosCount: photos.length,
        maxPhotos: tenant.max_photos,
        storageBytes: totalStorageBytes,
        maxStorageBytes: tenant.max_storage_bytes,
      },
      albums,
      photos,
    });
  } catch (err: any) {
    console.error('[API Media Tree] Error:', err);
    return NextResponse.json(
      { error: err?.message || 'Error al cargar carpetas y fotos.' },
      { status: 500 }
    );
  }
}
