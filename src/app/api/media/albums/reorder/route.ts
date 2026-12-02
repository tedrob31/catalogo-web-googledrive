import { NextRequest, NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import {
  getAuthorizedTenantContext,
  ensureInternalRootAlbum,
  markMediaPendingChange,
} from '@/lib/media-manager';

export const dynamic = 'force-dynamic';

/**
 * POST /api/media/albums/reorder
 * Actualiza el orden (`order_index`) de las carpetas o subcarpetas hermanas bajo un mismo `parentId`.
 */
export async function POST(request: NextRequest) {
  try {
    const auth = await getAuthorizedTenantContext({ requireInternal: true });
    if (!auth.context) {
      return NextResponse.json({ error: auth.error }, { status: auth.status || 401 });
    }

    const body = await request.json();
    const rawParentId = typeof body?.parentId === 'string' ? body.parentId.trim() : null;
    const rawOrderedIds: unknown[] = Array.isArray(body?.orderedIds) ? body.orderedIds : [];
    const orderedIds = Array.from(
      new Set(rawOrderedIds.filter((v): v is string => typeof v === 'string' && v.length > 0))
    );

    if (orderedIds.length === 0) {
      return NextResponse.json({ error: 'Debes indicar al menos una carpeta.' }, { status: 400 });
    }

    const { tenant } = auth.context;
    const adminClient = createAdminClient();

    const targetParentId = rawParentId
      ? rawParentId
      : (await ensureInternalRootAlbum(adminClient, tenant.id)).id;

    const { data: siblings, error: sibErr } = await adminClient
      .from('albums')
      .select('id, order_index')
      .eq('tenant_id', tenant.id)
      .eq('parent_id', targetParentId)
      .order('order_index', { ascending: true });

    if (sibErr) {
      return NextResponse.json({ error: sibErr.message }, { status: 500 });
    }

    const validSiblingIds = new Set((siblings || []).map((s) => s.id));
    const filteredOrder = orderedIds.filter((id) => validSiblingIds.has(id));

    // Preservar cualquier hermano concurrente al final si no vino en la lista
    for (const sib of siblings || []) {
      if (!filteredOrder.includes(sib.id)) {
        filteredOrder.push(sib.id);
      }
    }

    if (filteredOrder.length === 0) {
      return NextResponse.json(
        { error: 'No se encontraron carpetas válidas en ese nivel.' },
        { status: 404 }
      );
    }

    const nowIso = new Date().toISOString();
    const results = await Promise.all(
      filteredOrder.map((albumId, idx) =>
        adminClient
          .from('albums')
          .update({ order_index: idx, updated_at: nowIso })
          .eq('id', albumId)
          .eq('tenant_id', tenant.id)
      )
    );

    const failed = results.find((r) => r.error);
    if (failed?.error) {
      return NextResponse.json({ error: failed.error.message }, { status: 500 });
    }

    const pendingChanges = await markMediaPendingChange(adminClient, tenant.id, 1);

    return NextResponse.json({
      success: true,
      orderedIds: filteredOrder,
      pendingChanges,
    });
  } catch (err: any) {
    console.error('[API Media Albums Reorder] Error:', err);
    return NextResponse.json(
      { error: err?.message || 'Error interno al reordenar carpetas.' },
      { status: 500 }
    );
  }
}
