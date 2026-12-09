import { NextRequest, NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { Database } from '@/types/database.types';
import {
  getAuthorizedTenantContext,
  ensureInternalRootAlbum,
  buildUniqueSiblingSlug,
  collectDescendantAlbumIds,
  cleanupAfterMediaDeletion,
  recalculateTenantUsage,
  markMediaPendingChange,
} from '@/lib/media-manager';
import { fetchAllTenantAlbums, fetchAllTenantPhotos } from '@/lib/catalog-db';
import { ImageProfiles } from '@/lib/cloudflare-images';

export const dynamic = 'force-dynamic';

/**
 * Recalcula los `path` de todos los álbumes descendientes cuando cambia el `path` de un ancestro.
 */
async function cascadeDescendantPaths(
  adminClient: ReturnType<typeof createAdminClient>,
  tenantId: string,
  rootId: string,
  rootPath: string
) {
  const allAlbums = await fetchAllTenantAlbums(adminClient, tenantId, 'id, parent_id, slug, path');
  const byParent = new Map<string, Array<{ id: string; slug: string; path: string }>>();
  for (const a of allAlbums) {
    if (!a.parent_id) continue;
    const list = byParent.get(a.parent_id) || [];
    list.push({ id: a.id, slug: a.slug, path: a.path });
    byParent.set(a.parent_id, list);
  }

  const queue: Array<{ id: string; path: string }> = [{ id: rootId, path: rootPath }];
  while (queue.length > 0) {
    const current = queue.shift()!;
    const children = byParent.get(current.id) || [];
    for (const child of children) {
      const nextPath = current.path ? `${current.path}/${child.slug}` : child.slug;
      if (nextPath !== child.path) {
        await adminClient
          .from('albums')
          .update({ path: nextPath, updated_at: new Date().toISOString() })
          .eq('id', child.id)
          .eq('tenant_id', tenantId);
      }
      queue.push({ id: child.id, path: nextPath });
    }
  }
}

/**
 * PATCH /api/media/albums/[id]
 * Renombra, mueve de carpeta contenedora o actualiza la portada (`coverPhotoR2Key`) de una carpeta.
 */
export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await getAuthorizedTenantContext({ requireInternal: true });
    if (!auth.context) {
      return NextResponse.json({ error: auth.error }, { status: auth.status || 401 });
    }

    const { id } = await context.params;
    const { tenant } = auth.context;
    const adminClient = createAdminClient();

    const { data: album } = await adminClient
      .from('albums')
      .select('id, name, slug, path, parent_id, drive_folder_id, cover_photo_r2_key')
      .eq('id', id)
      .eq('tenant_id', tenant.id)
      .maybeSingle();

    if (!album) {
      return NextResponse.json({ error: 'Carpeta no encontrada.' }, { status: 404 });
    }

    const isRootContainer = album.parent_id === null || album.drive_folder_id === 'local_root';
    const body = await request.json();

    const updates: Database['public']['Tables']['albums']['Update'] = {
      updated_at: new Date().toISOString(),
    };
    let pathChanged = false;

    if (body.coverPhotoR2Key !== undefined) {
      if (body.coverPhotoR2Key === null || body.coverPhotoR2Key === '') {
        updates.cover_photo_r2_key = null;
      } else {
        const candidateKey = String(body.coverPhotoR2Key).trim();
        const expectedPrefix = `tenants/${tenant.id}/`;
        if (!candidateKey.startsWith(expectedPrefix) || candidateKey.includes('..')) {
          return NextResponse.json(
            { error: 'La clave de portada no pertenece a esta tienda.' },
            { status: 400 }
          );
        }
        updates.cover_photo_r2_key = candidateKey;
      }
    }

    let nextParentId = album.parent_id;
    let nextParentPath = '';

    if (body.parentId !== undefined) {
      if (isRootContainer) {
        return NextResponse.json(
          { error: 'La carpeta raíz del catálogo no se puede mover.' },
          { status: 400 }
        );
      }

      const targetParentId =
        body.parentId === null || body.parentId === 'root'
          ? (await ensureInternalRootAlbum(adminClient, tenant.id)).id
          : String(body.parentId);

      const descendantIds = await collectDescendantAlbumIds(adminClient, tenant.id, album.id);
      if (descendantIds.includes(targetParentId)) {
        return NextResponse.json(
          { error: 'No puedes mover una carpeta dentro de sí misma o de una subcarpeta suya.' },
          { status: 400 }
        );
      }

      const { data: targetParent } = await adminClient
        .from('albums')
        .select('id, path')
        .eq('id', targetParentId)
        .eq('tenant_id', tenant.id)
        .maybeSingle();

      if (!targetParent) {
        return NextResponse.json({ error: 'Carpeta destino no encontrada.' }, { status: 404 });
      }

      nextParentId = targetParent.id;
      nextParentPath = targetParent.path || '';
      if (nextParentId !== album.parent_id) {
        updates.parent_id = nextParentId;
        pathChanged = true;
      }
    } else if (nextParentId) {
      const { data: currentParent } = await adminClient
        .from('albums')
        .select('path')
        .eq('id', nextParentId)
        .eq('tenant_id', tenant.id)
        .maybeSingle();
      nextParentPath = currentParent?.path || '';
    }

    let nextSlug = album.slug;
    if (body.name !== undefined) {
      const cleanName = String(body.name || '').trim();
      if (!cleanName || cleanName.length > 80) {
        return NextResponse.json(
          { error: 'El nombre debe tener entre 1 y 80 caracteres.' },
          { status: 400 }
        );
      }
      if (cleanName.toLowerCase() === '_covers' || cleanName.toLowerCase() === 'portadas') {
        return NextResponse.json(
          { error: 'Ese nombre está reservado por el sistema.' },
          { status: 400 }
        );
      }

      if (cleanName !== album.name) {
        updates.name = cleanName;
        if (!isRootContainer) {
          let siblingsQuery = adminClient
            .from('albums')
            .select('id, slug')
            .eq('tenant_id', tenant.id)
            .neq('id', album.id);
          siblingsQuery =
            nextParentId === null
              ? siblingsQuery.is('parent_id', null)
              : siblingsQuery.eq('parent_id', nextParentId);
          const { data: siblings } = await siblingsQuery;

          const siblingSlugs = new Set((siblings || []).map((s) => s.slug));
          nextSlug = buildUniqueSiblingSlug(cleanName, siblingSlugs, 'carpeta');
          updates.slug = nextSlug;
          pathChanged = true;
        }
      }
    }

    let finalPath = album.path;
    if (pathChanged && !isRootContainer) {
      finalPath = nextParentPath ? `${nextParentPath}/${nextSlug}` : nextSlug;
      updates.path = finalPath;
    }

    const { data: updated, error } = await adminClient
      .from('albums')
      .update(updates)
      .eq('id', album.id)
      .eq('tenant_id', tenant.id)
      .select('id, name, slug, path, parent_id, order_index, cover_photo_r2_key')
      .single();

    if (error || !updated) {
      return NextResponse.json(
        { error: error?.message || 'Error actualizando carpeta.' },
        { status: 500 }
      );
    }

    if (pathChanged && !isRootContainer) {
      await cascadeDescendantPaths(adminClient, tenant.id, album.id, finalPath);
    }

    const pendingChanges = await markMediaPendingChange(adminClient, tenant.id, 1);

    return NextResponse.json({
      album: {
        ...updated,
        coverUrl: updated.cover_photo_r2_key
          ? ImageProfiles.cover(updated.cover_photo_r2_key)
          : null,
        isRoot: isRootContainer,
      },
      pendingChanges,
    });
  } catch (err: any) {
    console.error('[API Media Albums PATCH] Error:', err);
    return NextResponse.json(
      { error: err?.message || 'Error interno al actualizar carpeta.' },
      { status: 500 }
    );
  }
}

/**
 * DELETE /api/media/albums/[id]
 * Elimina la carpeta completa, sus subcarpetas, todas sus fotos en DB y sus objetos en R2.
 */
export async function DELETE(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await getAuthorizedTenantContext({ requireInternal: true });
    if (!auth.context) {
      return NextResponse.json({ error: auth.error }, { status: auth.status || 401 });
    }

    const { id } = await context.params;
    const { tenant } = auth.context;
    const adminClient = createAdminClient();

    const { data: album } = await adminClient
      .from('albums')
      .select('id, parent_id, drive_folder_id')
      .eq('id', id)
      .eq('tenant_id', tenant.id)
      .maybeSingle();

    if (!album) {
      return NextResponse.json({ error: 'Carpeta no encontrada.' }, { status: 404 });
    }

    if (album.parent_id === null || album.drive_folder_id === 'local_root') {
      return NextResponse.json(
        { error: 'La carpeta raíz del catálogo no se puede eliminar.' },
        { status: 400 }
      );
    }

    const albumIds = await collectDescendantAlbumIds(adminClient, tenant.id, album.id);
    const allPhotos = await fetchAllTenantPhotos(adminClient, tenant.id, 'id, album_id, r2_key');
    const albumIdSet = new Set(albumIds);
    const r2KeysToDelete = allPhotos
      .filter((p) => albumIdSet.has(p.album_id))
      .map((p) => p.r2_key)
      .filter(Boolean);

    const { error: delErr } = await adminClient
      .from('albums')
      .delete()
      .eq('id', album.id)
      .eq('tenant_id', tenant.id);

    if (delErr) {
      return NextResponse.json({ error: delErr.message }, { status: 500 });
    }

    await cleanupAfterMediaDeletion({
      adminClient,
      tenantId: tenant.id,
      r2KeysToDelete,
      deletedAlbumIds: albumIds,
    });

    const usage = await recalculateTenantUsage(adminClient, tenant.id);
    const pendingChanges = await markMediaPendingChange(adminClient, tenant.id, 1);

    return NextResponse.json({
      success: true,
      deletedAlbumsCount: albumIds.length,
      deletedPhotosCount: r2KeysToDelete.length,
      usage,
      pendingChanges,
    });
  } catch (err: any) {
    console.error('[API Media Albums DELETE] Error:', err);
    return NextResponse.json(
      { error: err?.message || 'Error interno al eliminar carpeta.' },
      { status: 500 }
    );
  }
}
