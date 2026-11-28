import { NextRequest, NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { Database } from '@/types/database.types';
import {
  getAuthorizedTenantContext,
  cleanupAfterMediaDeletion,
  recalculateTenantUsage,
  markMediaPendingChange,
} from '@/lib/media-manager';
import { ImageProfiles } from '@/lib/cloudflare-images';

export const dynamic = 'force-dynamic';

/**
 * PATCH /api/media/photos/[id]
 * Renombra una foto, la mueve a otro álbum o la asigna como portada de su carpeta.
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

    const { data: photo } = await adminClient
      .from('photos')
      .select('id, album_id, name, r2_key, mime_type, size_bytes, width, height, order_index, created_at')
      .eq('id', id)
      .eq('tenant_id', tenant.id)
      .maybeSingle();

    if (!photo) {
      return NextResponse.json({ error: 'Foto no encontrada.' }, { status: 404 });
    }

    const body = await request.json();
    const updates: Database['public']['Tables']['photos']['Update'] = {};

    if (body.name !== undefined) {
      const cleanName = String(body.name || '').trim();
      if (!cleanName || cleanName.length > 160) {
        return NextResponse.json(
          { error: 'El nombre de la foto debe tener entre 1 y 160 caracteres.' },
          { status: 400 }
        );
      }
      updates.name = cleanName;
    }

    let targetAlbumId = photo.album_id;
    if (body.albumId !== undefined && body.albumId !== photo.album_id) {
      const nextAlbumId = String(body.albumId || '').trim();
      const { data: targetAlbum } = await adminClient
        .from('albums')
        .select('id')
        .eq('id', nextAlbumId)
        .eq('tenant_id', tenant.id)
        .maybeSingle();

      if (!targetAlbum) {
        return NextResponse.json({ error: 'Carpeta destino no encontrada.' }, { status: 404 });
      }
      updates.album_id = targetAlbum.id;
      targetAlbumId = targetAlbum.id;
    }

    let updatedPhoto = photo;
    if (Object.keys(updates).length > 0) {
      const { data: saved, error: updErr } = await adminClient
        .from('photos')
        .update(updates)
        .eq('id', photo.id)
        .eq('tenant_id', tenant.id)
        .select('id, album_id, name, r2_key, mime_type, size_bytes, width, height, order_index, created_at')
        .single();

      if (updErr || !saved) {
        return NextResponse.json(
          { error: updErr?.message || 'Error actualizando foto.' },
          { status: 500 }
        );
      }
      updatedPhoto = saved;
    }

    if (body.setAsAlbumCover === true) {
      await adminClient
        .from('albums')
        .update({
          cover_photo_r2_key: updatedPhoto.r2_key,
          updated_at: new Date().toISOString(),
        })
        .eq('id', targetAlbumId)
        .eq('tenant_id', tenant.id);
    }

    const pendingChanges = await markMediaPendingChange(adminClient, tenant.id, 1);

    return NextResponse.json({
      photo: {
        ...updatedPhoto,
        size_bytes: Number(updatedPhoto.size_bytes) || 0,
        thumbUrl: ImageProfiles.grid(updatedPhoto.r2_key),
        gridUrl: ImageProfiles.grid(updatedPhoto.r2_key),
        fullUrl: ImageProfiles.catalog(updatedPhoto.r2_key),
      },
      pendingChanges,
    });
  } catch (err: any) {
    console.error('[API Media Photos PATCH] Error:', err);
    return NextResponse.json(
      { error: err?.message || 'Error interno al actualizar foto.' },
      { status: 500 }
    );
  }
}

/**
 * DELETE /api/media/photos/[id]
 * Elimina una foto individual de DB y Cloudflare R2, limpia portadas si aplica y recalcula cuota.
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

    const { data: photo } = await adminClient
      .from('photos')
      .select('id, r2_key')
      .eq('id', id)
      .eq('tenant_id', tenant.id)
      .maybeSingle();

    if (!photo) {
      return NextResponse.json({ error: 'Foto no encontrada.' }, { status: 404 });
    }

    const { error: delErr } = await adminClient
      .from('photos')
      .delete()
      .eq('id', photo.id)
      .eq('tenant_id', tenant.id);

    if (delErr) {
      return NextResponse.json({ error: delErr.message }, { status: 500 });
    }

    // Si algún álbum la usaba como portada, limpiarlo
    await adminClient
      .from('albums')
      .update({ cover_photo_r2_key: null, updated_at: new Date().toISOString() })
      .eq('tenant_id', tenant.id)
      .eq('cover_photo_r2_key', photo.r2_key);

    await cleanupAfterMediaDeletion({
      adminClient,
      tenantId: tenant.id,
      r2KeysToDelete: [photo.r2_key],
    });

    const usage = await recalculateTenantUsage(adminClient, tenant.id);
    const pendingChanges = await markMediaPendingChange(adminClient, tenant.id, 1);

    return NextResponse.json({ success: true, usage, pendingChanges });
  } catch (err: any) {
    console.error('[API Media Photos DELETE] Error:', err);
    return NextResponse.json(
      { error: err?.message || 'Error interno al eliminar foto.' },
      { status: 500 }
    );
  }
}
