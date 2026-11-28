import { NextRequest, NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import {
  getAuthorizedTenantContext,
  ensureInternalRootAlbum,
  ensureInternalCoversAlbum,
  recalculateTenantUsage,
  invalidateAndPurgeTenantCatalog,
  cleanupAfterMediaDeletion,
  clearMediaPendingChanges,
} from '@/lib/media-manager';
import { fetchAllTenantAlbums, fetchAllTenantPhotos } from '@/lib/catalog-db';

export const dynamic = 'force-dynamic';

/**
 * POST /api/media/source
 * Cambia la fuente de catálogo de la tienda ('drive' <-> 'internal'):
 * - drive -> internal: 100% no destructivo, conserva álbumes y fotos ya en Supabase + R2.
 * - internal -> drive: bloqueado con 409 si existen fotos o carpetas en el Gestor Web,
 *   salvo que el usuario confirme `clearCatalogFirst: true` para vaciarlo antes.
 */
export async function POST(request: NextRequest) {
  try {
    const auth = await getAuthorizedTenantContext();
    if (!auth.context) {
      return NextResponse.json({ error: auth.error }, { status: auth.status || 401 });
    }

    const body = await request.json();
    const targetSource = body?.targetSource;
    const clearCatalogFirst = Boolean(body?.clearCatalogFirst);

    if (targetSource !== 'drive' && targetSource !== 'internal') {
      return NextResponse.json({ error: 'Fuente solicitada inválida.' }, { status: 400 });
    }

    const { tenant } = auth.context;
    const adminClient = createAdminClient();

    if (tenant.media_source === targetSource) {
      if (targetSource === 'internal') {
        await Promise.all([
          ensureInternalRootAlbum(adminClient, tenant.id),
          ensureInternalCoversAlbum(adminClient, tenant.id),
        ]);
      }
      return NextResponse.json({ success: true, mediaSource: targetSource });
    }

    if (targetSource === 'internal') {
      await Promise.all([
        ensureInternalRootAlbum(adminClient, tenant.id),
        ensureInternalCoversAlbum(adminClient, tenant.id),
      ]);

      const { error: updErr } = await adminClient
        .from('tenants')
        .update({
          media_source: 'internal',
          updated_at: new Date().toISOString(),
        })
        .eq('id', tenant.id);

      if (updErr) {
        return NextResponse.json({ error: updErr.message }, { status: 500 });
      }

      await invalidateAndPurgeTenantCatalog(tenant);
      return NextResponse.json({
        success: true,
        mediaSource: 'internal',
        message: 'Gestor Web activado. Tu catálogo actual se conservó intacto.',
      });
    }

    // Caso: internal -> drive
    const allAlbums = await fetchAllTenantAlbums(adminClient, tenant.id, 'id, parent_id, drive_folder_id');
    const allPhotos = await fetchAllTenantPhotos(adminClient, tenant.id, 'id, r2_key');

    const nonRootAlbums = allAlbums.filter((a) => a.parent_id !== null);
    const hasContent = allPhotos.length > 0 || nonRootAlbums.length > 0;

    if (hasContent && !clearCatalogFirst) {
      return NextResponse.json(
        {
          error: `Tu Gestor Web tiene ${allPhotos.length} foto(s) y ${nonRootAlbums.length} carpeta(s). Vacía tu catálogo web antes de cambiar a Google Drive.`,
          code: 'INTERNAL_MEDIA_NOT_EMPTY',
          photosCount: allPhotos.length,
          albumsCount: nonRootAlbums.length,
        },
        { status: 409 }
      );
    }

    if (hasContent && clearCatalogFirst) {
      const r2Keys = allPhotos.map((p) => p.r2_key).filter(Boolean);
      const albumIds = allAlbums.map((a) => a.id);

      await adminClient.from('photos').delete().eq('tenant_id', tenant.id);
      await adminClient.from('albums').delete().eq('tenant_id', tenant.id);
      await cleanupAfterMediaDeletion({
        adminClient,
        tenantId: tenant.id,
        r2KeysToDelete: r2Keys,
        deletedAlbumIds: albumIds,
      });
      await recalculateTenantUsage(adminClient, tenant.id);
      await clearMediaPendingChanges(adminClient, tenant.id);
    } else if (allAlbums.length > 0) {
      // Si solo existía la carpeta raíz o _covers vacíos, limpiarlos
      await adminClient
        .from('albums')
        .delete()
        .eq('tenant_id', tenant.id)
        .in('drive_folder_id', ['local_root', 'local_covers']);
      await clearMediaPendingChanges(adminClient, tenant.id);
    }

    const { error: switchErr } = await adminClient
      .from('tenants')
      .update({
        media_source: 'drive',
        updated_at: new Date().toISOString(),
      })
      .eq('id', tenant.id);

    if (switchErr) {
      return NextResponse.json({ error: switchErr.message }, { status: 500 });
    }

    await invalidateAndPurgeTenantCatalog(tenant);
    return NextResponse.json({
      success: true,
      mediaSource: 'drive',
      message: 'Fuente cambiada a Google Drive.',
    });
  } catch (err: any) {
    console.error('[API Media Source] Error:', err);
    return NextResponse.json(
      { error: err?.message || 'Error interno al cambiar la fuente.' },
      { status: 500 }
    );
  }
}
