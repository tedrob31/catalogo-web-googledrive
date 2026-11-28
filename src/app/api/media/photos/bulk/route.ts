import { NextRequest, NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import {
  getAuthorizedTenantContext,
  cleanupAfterMediaDeletion,
  recalculateTenantUsage,
  markMediaPendingChange,
} from '@/lib/media-manager';

export const dynamic = 'force-dynamic';

/**
 * POST /api/media/photos/bulk
 * Ejecuta acciones en lote sobre múltiples fotos (`delete` o `move`).
 */
export async function POST(request: NextRequest) {
  try {
    const auth = await getAuthorizedTenantContext({ requireInternal: true });
    if (!auth.context) {
      return NextResponse.json({ error: auth.error }, { status: auth.status || 401 });
    }

    const body = await request.json();
    const action = body?.action;
    const rawIds: unknown[] = Array.isArray(body?.photoIds) ? body.photoIds : [];
    const stringIds = rawIds.filter(
      (v): v is string => typeof v === 'string' && v.length > 0
    );
    const photoIds = Array.from(new Set(stringIds)).slice(0, 500);

    if (photoIds.length === 0) {
      return NextResponse.json({ error: 'Selecciona al menos una foto.' }, { status: 400 });
    }

    const { tenant } = auth.context;
    const adminClient = createAdminClient();

    const { data: photos } = await adminClient
      .from('photos')
      .select('id, r2_key')
      .eq('tenant_id', tenant.id)
      .in('id', photoIds);

    if (!photos || photos.length === 0) {
      return NextResponse.json({ error: 'No se encontraron fotos válidas.' }, { status: 404 });
    }

    const matchedIds = photos.map((p) => p.id);

    if (action === 'delete') {
      const r2Keys = photos.map((p) => p.r2_key).filter(Boolean);

      const { error: delErr } = await adminClient
        .from('photos')
        .delete()
        .eq('tenant_id', tenant.id)
        .in('id', matchedIds);

      if (delErr) {
        return NextResponse.json({ error: delErr.message }, { status: 500 });
      }

      if (r2Keys.length > 0) {
        await adminClient
          .from('albums')
          .update({ cover_photo_r2_key: null, updated_at: new Date().toISOString() })
          .eq('tenant_id', tenant.id)
          .in('cover_photo_r2_key', r2Keys);
      }

      await cleanupAfterMediaDeletion({
        adminClient,
        tenantId: tenant.id,
        r2KeysToDelete: r2Keys,
      });

      const usage = await recalculateTenantUsage(adminClient, tenant.id);
      const pendingChanges = await markMediaPendingChange(adminClient, tenant.id, 1);

      return NextResponse.json({
        success: true,
        affected: matchedIds.length,
        usage,
        pendingChanges,
      });
    }

    if (action === 'move') {
      const targetAlbumId = String(body?.targetAlbumId || '').trim();
      if (!targetAlbumId) {
        return NextResponse.json({ error: 'Selecciona una carpeta destino.' }, { status: 400 });
      }

      const { data: targetAlbum } = await adminClient
        .from('albums')
        .select('id')
        .eq('id', targetAlbumId)
        .eq('tenant_id', tenant.id)
        .maybeSingle();

      if (!targetAlbum) {
        return NextResponse.json({ error: 'Carpeta destino no encontrada.' }, { status: 404 });
      }

      const { error: updErr } = await adminClient
        .from('photos')
        .update({ album_id: targetAlbum.id })
        .eq('tenant_id', tenant.id)
        .in('id', matchedIds);

      if (updErr) {
        return NextResponse.json({ error: updErr.message }, { status: 500 });
      }

      const pendingChanges = await markMediaPendingChange(adminClient, tenant.id, 1);
      return NextResponse.json({
        success: true,
        affected: matchedIds.length,
        pendingChanges,
      });
    }

    return NextResponse.json({ error: 'Acción masiva no soportada.' }, { status: 400 });
  } catch (err: any) {
    console.error('[API Media Photos Bulk] Error:', err);
    return NextResponse.json(
      { error: err?.message || 'Error interno en acción masiva.' },
      { status: 500 }
    );
  }
}
