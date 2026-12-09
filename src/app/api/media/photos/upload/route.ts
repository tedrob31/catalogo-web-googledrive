import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import {
  getAuthorizedTenantContext,
  ensureInternalRootAlbum,
  buildImmutableR2PhotoKey,
  getImageExtensionFromMimeAndName,
  isSupportedImageUpload,
  computeMd5Hex,
  recalculateTenantUsage,
  markMediaPendingChange,
} from '@/lib/media-manager';
import { extractImageDimensionsFromBuffer } from '@/lib/image-dimensions';
import { resolveSafeRasterMimeType } from '@/lib/media-utils';
import { uploadBufferToR2 } from '@/lib/r2';
import { ImageProfiles } from '@/lib/cloudflare-images';

export const dynamic = 'force-dynamic';

const MAX_FILE_BYTES = 10 * 1024 * 1024; // 10 MB por imagen

/**
 * POST /api/media/photos/upload
 * Recibe 1 o más archivos de imagen, valida cupo del plan, extrae dimensiones en RAM (sin Sharp),
 * sube a Cloudflare R2 con clave inmutable por hash MD5 y registra en `photos`.
 */
export async function POST(request: NextRequest) {
  try {
    const auth = await getAuthorizedTenantContext({ requireInternal: true });
    if (!auth.context) {
      return NextResponse.json({ error: auth.error }, { status: auth.status || 401 });
    }

    const { tenant } = auth.context;
    const adminClient = createAdminClient();
    const formData = await request.formData();

    const requestedAlbumId = String(formData.get('albumId') || '').trim();
    const rawFiles = formData.getAll('files').filter((item): item is File => item instanceof File);
    const fallbackWidths = formData.getAll('widths').map((v) => Number(v) || 0);
    const fallbackHeights = formData.getAll('heights').map((v) => Number(v) || 0);

    if (rawFiles.length === 0) {
      return NextResponse.json({ error: 'No se recibieron imágenes para subir.' }, { status: 400 });
    }

    if (rawFiles.length > 20) {
      return NextResponse.json(
        { error: 'Máximo 20 imágenes por lote. El explorador dividirá automáticamente tus archivos.' },
        { status: 400 }
      );
    }

    // Validar archivos y tamaños
    let batchBytes = 0;
    for (const file of rawFiles) {
      if (!isSupportedImageUpload(file.type, file.name)) {
        return NextResponse.json(
          { error: `Formato no compatible en "${file.name}". Usa JPG, PNG, WebP, AVIF o GIF.` },
          { status: 400 }
        );
      }
      if (file.size <= 0 || file.size > MAX_FILE_BYTES) {
        return NextResponse.json(
          { error: `La imagen "${file.name}" supera el límite de 10 MB por archivo.` },
          { status: 400 }
        );
      }
      batchBytes += file.size;
    }

    // Verificar cuotas de plan antes de subir a R2
    if (tenant.current_photos_count + rawFiles.length > tenant.max_photos) {
      return NextResponse.json(
        {
          error: `Cupo de fotos alcanzado (${tenant.current_photos_count}/${tenant.max_photos}). No caben ${rawFiles.length} foto(s) más.`,
        },
        { status: 403 }
      );
    }

    if (tenant.current_storage_bytes + batchBytes > tenant.max_storage_bytes) {
      return NextResponse.json(
        {
          error: 'Has alcanzado el límite de almacenamiento (MB) de tu plan.',
        },
        { status: 403 }
      );
    }

    // Resolver álbum destino
    let targetAlbum: { id: string; slug: string; path?: string | null } | null = null;
    if (requestedAlbumId) {
      const { data: foundAlbum } = await adminClient
        .from('albums')
        .select('id, slug, path')
        .eq('id', requestedAlbumId)
        .eq('tenant_id', tenant.id)
        .maybeSingle();

      if (!foundAlbum) {
        return NextResponse.json({ error: 'Carpeta destino no encontrada.' }, { status: 404 });
      }
      targetAlbum = foundAlbum;
    } else {
      const rootAlbum = await ensureInternalRootAlbum(adminClient, tenant.id);
      targetAlbum = { id: rootAlbum.id, slug: rootAlbum.slug, path: rootAlbum.path };
    }

    const isCoverUpload = Boolean(targetAlbum.path?.startsWith('_covers'));

    const { data: lastPhoto } = await adminClient
      .from('photos')
      .select('order_index')
      .eq('tenant_id', tenant.id)
      .eq('album_id', targetAlbum.id)
      .order('order_index', { ascending: false })
      .limit(1)
      .maybeSingle();

    let nextOrder = (lastPhoto?.order_index ?? -1) + 1;
    const uploadedPhotos: any[] = [];

    for (let i = 0; i < rawFiles.length; i++) {
      const file = rawFiles[i];
      const buffer = Buffer.from(await file.arrayBuffer());
      const md5 = computeMd5Hex(buffer);
      const dims = extractImageDimensionsFromBuffer(buffer);
      if (!dims) {
        return NextResponse.json(
          { error: `El archivo "${file.name}" no tiene una firma binaria de imagen válida (JPG, PNG, WebP, AVIF o GIF).` },
          { status: 400 }
        );
      }
      const width = dims.width || (fallbackWidths[i] > 0 ? fallbackWidths[i] : null);
      const height = dims.height || (fallbackHeights[i] > 0 ? fallbackHeights[i] : null);

      const driveFileId = `local_${crypto.randomUUID()}`;
      const mimeType = resolveSafeRasterMimeType(file.type, file.name) || 'image/jpeg';
      const ext = getImageExtensionFromMimeAndName(mimeType, file.name);
      const cleanName = file.name.trim() || `foto.${ext}`;

      const r2Key = buildImmutableR2PhotoKey({
        tenantId: tenant.id,
        albumSlug: targetAlbum.slug,
        photoName: cleanName,
        fileId: driveFileId,
        contentHash: md5,
        extension: ext,
        isCover: isCoverUpload,
      });

      await uploadBufferToR2(r2Key, buffer, mimeType);

      const { data: inserted, error: insErr } = await adminClient
        .from('photos')
        .insert({
          tenant_id: tenant.id,
          album_id: targetAlbum.id,
          drive_file_id: driveFileId,
          name: cleanName,
          r2_key: r2Key,
          mime_type: mimeType,
          size_bytes: buffer.length,
          width,
          height,
          order_index: nextOrder++,
          md5_checksum: md5,
          drive_modified_time: new Date().toISOString(),
        })
        .select('id, album_id, name, r2_key, mime_type, size_bytes, width, height, order_index, created_at')
        .single();

      if (insErr || !inserted) {
        throw new Error(insErr?.message || `Error guardando "${cleanName}" en la base de datos.`);
      }

      uploadedPhotos.push({
        ...inserted,
        size_bytes: Number(inserted.size_bytes) || 0,
        thumbUrl: ImageProfiles.grid(inserted.r2_key),
        gridUrl: ImageProfiles.grid(inserted.r2_key),
        fullUrl: ImageProfiles.catalog(inserted.r2_key),
      });
    }

    const usage = await recalculateTenantUsage(adminClient, tenant.id);
    const pendingChanges = await markMediaPendingChange(adminClient, tenant.id, 1);

    return NextResponse.json(
      {
        photos: uploadedPhotos,
        usage,
        pendingChanges,
      },
      { status: 201 }
    );
  } catch (err: any) {
    console.error('[API Media Photos Upload] Error:', err);
    return NextResponse.json(
      { error: err?.message || 'Error interno subiendo imágenes.' },
      { status: 500 }
    );
  }
}
