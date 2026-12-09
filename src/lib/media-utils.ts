import crypto from 'node:crypto';
import { slugify } from './utils';

/**
 * Construye un slug único entre álbumes hermanos para evitar colisiones de URL.
 */
export function buildUniqueSiblingSlug(
  baseName: string,
  siblingSlugs: Set<string>,
  fallbackPrefix = 'carpeta'
): string {
  const base = slugify(baseName) || fallbackPrefix;
  if (!siblingSlugs.has(base)) return base;

  let counter = 2;
  while (siblingSlugs.has(`${base}-${counter}`)) {
    counter++;
  }
  return `${base}-${counter}`;
}

/**
 * Genera la clave canónica inmutable en Cloudflare R2 versionada por hash MD5.
 */
export function buildImmutableR2PhotoKey(params: {
  tenantId: string;
  albumSlug: string;
  photoName: string;
  fileId: string;
  contentHash: string;
  extension: string;
  isCover?: boolean;
}): string {
  const folderType = params.isCover ? 'covers' : 'albums';
  const safeAlbum = slugify(params.albumSlug || 'general') || 'general';
  const nameWithoutExt = params.photoName.replace(/\.[^.]+$/, '');
  const safeName = slugify(nameWithoutExt) || 'foto';
  const cleanExt = params.extension.toLowerCase().replace(/[^a-z0-9]/g, '') || 'jpg';
  const shortId = params.fileId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 12);
  const hashSegment = params.contentHash.slice(0, 12);

  return `tenants/${params.tenantId}/${folderType}/${safeAlbum}/${safeName}-${shortId}-${hashSegment}.${cleanExt}`;
}

export function getImageExtensionFromMimeAndName(mimeType: string, fileName: string): string {
  const mime = mimeType.toLowerCase();
  if (mime === 'image/webp') return 'webp';
  if (mime === 'image/png') return 'png';
  if (mime === 'image/avif') return 'avif';
  if (mime === 'image/gif') return 'gif';
  if (mime === 'image/jpeg' || mime === 'image/jpg') return 'jpg';

  const extMatch = fileName.toLowerCase().match(/\.([a-z0-9]+)$/);
  if (extMatch && ['jpg', 'jpeg', 'png', 'webp', 'avif', 'gif'].includes(extMatch[1])) {
    return extMatch[1] === 'jpeg' ? 'jpg' : extMatch[1];
  }
  return 'jpg';
}

const ALLOWED_RASTER_MIME_BY_EXT: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  avif: 'image/avif',
  gif: 'image/gif',
};

const ALLOWED_RASTER_MIMES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/avif',
  'image/gif',
]);

export function resolveSafeRasterMimeType(mimeType: string, fileName: string): string | null {
  const mime = (mimeType || '').trim().toLowerCase();
  if (mime) {
    if (!ALLOWED_RASTER_MIMES.has(mime)) {
      return null;
    }
    return mime === 'image/jpg' ? 'image/jpeg' : mime;
  }
  const extMatch = (fileName || '').toLowerCase().match(/\.([a-z0-9]+)$/);
  if (extMatch && ALLOWED_RASTER_MIME_BY_EXT[extMatch[1]]) {
    return ALLOWED_RASTER_MIME_BY_EXT[extMatch[1]];
  }
  return null;
}

export function isSupportedImageUpload(mimeType: string, fileName: string): boolean {
  return resolveSafeRasterMimeType(mimeType, fileName) !== null;
}

export function computeMd5Hex(buffer: Buffer): string {
  return crypto.createHash('md5').update(buffer).digest('hex');
}
