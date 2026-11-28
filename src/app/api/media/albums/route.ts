import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import {
  getAuthorizedTenantContext,
  ensureInternalRootAlbum,
  buildUniqueSiblingSlug,
  markMediaPendingChange,
} from '@/lib/media-manager';

export const dynamic = 'force-dynamic';

/**
 * POST /api/media/albums
 * Crea una carpeta nueva (en la raíz del catálogo o como subcarpeta de `parentId`).
 */
export async function POST(request: NextRequest) {
  try {
    const auth = await getAuthorizedTenantContext({ requireInternal: true });
    if (!auth.context) {
      return NextResponse.json({ error: auth.error }, { status: auth.status || 401 });
    }

    const body = await request.json();
    const rawName = String(body?.name || '').trim();
    const requestedParentId = typeof body?.parentId === 'string' ? body.parentId.trim() : null;

    if (!rawName || rawName.length > 80) {
      return NextResponse.json(
        { error: 'El nombre de la carpeta debe tener entre 1 y 80 caracteres.' },
        { status: 400 }
      );
    }

    const lower = rawName.toLowerCase();
    if (lower === '_covers' || lower === 'portadas') {
      return NextResponse.json(
        { error: 'Ese nombre está reservado por el sistema. Usa otro nombre para la carpeta.' },
        { status: 400 }
      );
    }

    const { tenant } = auth.context;
    const adminClient = createAdminClient();

    let parentAlbum: { id: string; path: string | null } | null = null;

    if (requestedParentId) {
      const { data: foundParent } = await adminClient
        .from('albums')
        .select('id, path')
        .eq('id', requestedParentId)
        .eq('tenant_id', tenant.id)
        .maybeSingle();

      if (!foundParent) {
        return NextResponse.json({ error: 'La carpeta contenedora no existe.' }, { status: 404 });
      }
      parentAlbum = foundParent;
    } else {
      const rootAlbum = await ensureInternalRootAlbum(adminClient, tenant.id);
      parentAlbum = { id: rootAlbum.id, path: rootAlbum.path };
    }

    const { data: siblings } = await adminClient
      .from('albums')
      .select('slug, order_index')
      .eq('tenant_id', tenant.id)
      .eq('parent_id', parentAlbum.id);

    const siblingSlugs = new Set((siblings || []).map((s) => s.slug));
    const maxOrder = (siblings || []).reduce((max, s) => Math.max(max, s.order_index || 0), -1);
    const slug = buildUniqueSiblingSlug(rawName, siblingSlugs, 'carpeta');
    const path = parentAlbum.path ? `${parentAlbum.path}/${slug}` : slug;

    const { data: created, error } = await adminClient
      .from('albums')
      .insert({
        tenant_id: tenant.id,
        drive_folder_id: `local_${crypto.randomUUID()}`,
        name: rawName,
        slug,
        parent_id: parentAlbum.id,
        path,
        order_index: maxOrder + 1,
        updated_at: new Date().toISOString(),
      })
      .select('id, name, slug, path, parent_id, order_index, cover_photo_r2_key')
      .single();

    if (error || !created) {
      return NextResponse.json(
        { error: error?.message || 'Error creando la carpeta.' },
        { status: 500 }
      );
    }

    const pendingChanges = await markMediaPendingChange(adminClient, tenant.id, 1);

    return NextResponse.json(
      {
        album: {
          ...created,
          coverUrl: null,
          isRoot: false,
        },
        pendingChanges,
      },
      { status: 201 }
    );
  } catch (err: any) {
    console.error('[API Media Albums POST] Error:', err);
    return NextResponse.json(
      { error: err?.message || 'Error interno al crear la carpeta.' },
      { status: 500 }
    );
  }
}
