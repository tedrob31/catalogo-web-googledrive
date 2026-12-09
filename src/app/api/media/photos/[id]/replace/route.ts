import { NextRequest, NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import {
  getAuthorizedTenantContext,
  buildImmutableR2PhotoKey,
  getImageExtensionFromMimeAndName,
  isSupportedImageUpload,
  computeMd5Hex,
  recalculateTenantUsage,
  markMediaPendingChange,
  replaceR2KeyReferencesInCovers,
} from '@/lib/media-manager';
import { extractImageDimensionsFromBuffer } from '@/lib/image-dimensions';
import { resolveSafeRasterMimeType } from '@/lib/media-utils';
import { uploadBufferToR2, deleteObjectFromR2 } from '@/lib/r2';
import { ImageProfiles } from '@/lib/cloudflare-images';

export const dynamic = 'force-dynamic';

const MAX_FILE_BYTES = 10 * 1024 * 1024;

/**
 * POST /api/media/photos/[id]/replace
 * Reemplaza el archivo de imagen de una foto existente manteniendo su `id`, carpeta y orden.
 */
export async function POST(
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
      .select('id, album_id, drive_file_id, name, r2_key, size_bytes, albums ( slug, path )')
      .eq('id', id)
      .eq('tenant_id', tenant.id)
      .maybeSingle();

    if (!photo) {
      return NextResponse.json({ error: 'Foto no encontrada.' }, { status: 404 });
    }

    const formData = await request.formData();
    const file = formData.get('file');
    const keepName = String(formData.get('keepName') ?? 'true') !== 'false';
    const fallbackWidth = Number(formData.get('width')) || 0;
    const fallbackHeight = Number(formData.get('height')) || 0;

    if (!(file instanceof File)) {
      return NextResponse.json({ error: 'Debes seleccionar una nueva imagen.' }, { status: 400 });
    }

    if (!isSupportedImageUpload(file.type, file.name)) {
      return NextResponse.json(
        { error: 'Formato no compatible. Usa JPG, PNG, WebP, AVIF o GIF.' },
        { status: 400 }
      );
    }

    if (file.size <= 0 || file.size > MAX_FILE_BYTES) {
      return NextResponse.json(
        { error: 'La imagen supera el límite de 10 MB.' },
        { status: 400 }
      );
    }

    const oldSize = Number(photo.size_bytes) || 0;
    if (tenant.current_storage_bytes - oldSize + file.size > tenant.max_storage_bytes) {
      return NextResponse.json(
        { error: 'La nueva imagen excede el espacio disponible de tu plan.' },
        { status: 403 }
      );
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const md5 = computeMd5Hex(buffer);
    const dims = extractImageDimensionsFromBuffer(buffer);
    if (!dims) {
      return NextResponse.json(
        { error: 'El archivo no tiene una firma binaria de imagen válida (JPG, PNG, WebP, AVIF o GIF).' },
        { status: 400 }
      );
    }
    const width = dims.width || (fallbackWidth > 0 ? fallbackWidth : null);
    const height = dims.height || (fallbackHeight > 0 ? fallbackHeight : null);

    const mimeType = resolveSafeRasterMimeType(file.type, file.name) || 'image/jpeg';
    const ext = getImageExtensionFromMimeAndName(mimeType, file.name);
    const nextName = keepName ? photo.name : file.name.trim() || photo.name;
    const albumSlug = (photo.albums as any)?.slug || 'general';
    const isCover = Boolean((photo.albums as any)?.path?.startsWith('_covers'));

    const newR2Key = buildImmutableR2PhotoKey({
      tenantId: tenant.id,
      albumSlug,
      photoName: nextName,
      fileId: photo.drive_file_id || photo.id,
      contentHash: md5,
      extension: ext,
      isCover,
    });

    await uploadBufferToR2(newR2Key, buffer, mimeType);

    const { data: updated, error: updErr } = await adminClient
      .from('photos')
      .update({
        name: nextName,
        r2_key: newR2Key,
        mime_type: mimeType,
        size_bytes: buffer.length,
        width,
        height,
        md5_checksum: md5,
        drive_modified_time: new Date().toISOString(),
      })
      .eq('id', photo.id)
      .eq('tenant_id', tenant.id)
      .select('id, album_id, name, r2_key, mime_type, size_bytes, width, height, order_index, created_at')
      .single();

    if (updErr || !updated) {
      if (newR2Key !== photo.r2_key) {
        await deleteObjectFromR2(newR2Key);
      }
      return NextResponse.json(
        { error: updErr?.message || 'Error actualizando registro de foto.' },
        { status: 500 }
      );
    }

    await replaceR2KeyReferencesInCovers({
      adminClient,
      tenantId: tenant.id,
      oldR2Key: photo.r2_key,
      newR2Key,
    });

    const expectedPrefix = `tenants/${tenant.id}/`;
    if (photo.r2_key && photo.r2_key !== newR2Key && photo.r2_key.startsWith(expectedPrefix)) {
      await deleteObjectFromR2(photo.r2_key);
    }

    const usage = await recalculateTenantUsage(adminClient, tenant.id);
    const pendingChanges = await markMediaPendingChange(adminClient, tenant.id, 1);

    return NextResponse.json({
      photo: {
        ...updated,
        size_bytes: Number(updated.size_bytes) || 0,
        thumbUrl: ImageProfiles.grid(updated.r2_key),
        gridUrl: ImageProfiles.grid(updated.r2_key),
        fullUrl: ImageProfiles.catalog(updated.r2_key),
      },
      usage,
      pendingChanges,
    });
  } catch (err: any) {
    console.error('[API Media Photo Replace] Error:', err);
    return NextResponse.json(
      { error: err?.message || 'Error interno al reemplazar imagen.' },
      { status: 500 }
    );
  }
}
