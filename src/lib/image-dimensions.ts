/**
 * Lectura ligera de dimensiones (ancho x alto) desde cabeceras binarias en RAM.
 * Mantiene la arquitectura Sharp-Free exigida en GEMINI.md sin dependencias nativas.
 */
export interface ImageDimensions {
  width: number;
  height: number;
}

function parsePngDimensions(buf: Buffer): ImageDimensions | null {
  // Firma PNG (8 bytes) + longitud IHDR (4 bytes) + "IHDR" (4 bytes) + width(4 BE) + height(4 BE)
  if (buf.length < 24) return null;
  if (
    buf[0] !== 0x89 ||
    buf[1] !== 0x50 ||
    buf[2] !== 0x4e ||
    buf[3] !== 0x47 ||
    buf[4] !== 0x0d ||
    buf[5] !== 0x0a ||
    buf[6] !== 0x1a ||
    buf[7] !== 0x0a
  ) {
    return null;
  }
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  if (width > 0 && height > 0) return { width, height };
  return null;
}

function parseGifDimensions(buf: Buffer): ImageDimensions | null {
  if (buf.length < 10) return null;
  const sig = buf.toString('ascii', 0, 6);
  if (sig !== 'GIF87a' && sig !== 'GIF89a') return null;
  const width = buf.readUInt16LE(6);
  const height = buf.readUInt16LE(8);
  if (width > 0 && height > 0) return { width, height };
  return null;
}

function parseJpegDimensions(buf: Buffer): ImageDimensions | null {
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) return null;
  let offset = 2;
  while (offset + 3 < buf.length) {
    if (buf[offset] !== 0xff) {
      offset++;
      continue;
    }
    const marker = buf[offset + 1];
    // Relleno 0xFF
    if (marker === 0xff) {
      offset++;
      continue;
    }
    // Marcadores sin longitud (SOI, EOI, RST0-RST7, TEM)
    if (marker === 0xd8 || marker === 0xd9 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      offset += 2;
      continue;
    }
    if (offset + 4 >= buf.length) break;
    const blockLen = buf.readUInt16BE(offset + 2);
    if (blockLen < 2) break;

    // SOF0..SOF3, SOF5..SOF7, SOF9..SOF11, SOF13..SOF15
    const isSof =
      (marker >= 0xc0 && marker <= 0xc3) ||
      (marker >= 0xc5 && marker <= 0xc7) ||
      (marker >= 0xc9 && marker <= 0xcb) ||
      (marker >= 0xcd && marker <= 0xcf);

    if (isSof && offset + 9 <= buf.length) {
      const height = buf.readUInt16BE(offset + 5);
      const width = buf.readUInt16BE(offset + 7);
      if (width > 0 && height > 0) return { width, height };
      return null;
    }

    offset += 2 + blockLen;
  }
  return null;
}

function parseWebpDimensions(buf: Buffer): ImageDimensions | null {
  if (buf.length < 25) return null;
  if (buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WEBP') {
    return null;
  }
  const chunk = buf.toString('ascii', 12, 16);

  if (chunk === 'VP8X' && buf.length >= 30) {
    const width = 1 + buf.readUIntLE(24, 3);
    const height = 1 + buf.readUIntLE(27, 3);
    return width > 0 && height > 0 ? { width, height } : null;
  }

  if (chunk === 'VP8 ' && buf.length >= 30) {
    if (buf[23] === 0x9d && buf[24] === 0x01 && buf[25] === 0x2a) {
      const width = buf.readUInt16LE(26) & 0x3fff;
      const height = buf.readUInt16LE(28) & 0x3fff;
      return width > 0 && height > 0 ? { width, height } : null;
    }
  }

  if (chunk === 'VP8L' && buf.length >= 25) {
    if (buf[20] === 0x2f) {
      const bits = buf.readUInt32LE(21);
      const width = (bits & 0x3fff) + 1;
      const height = ((bits >> 14) & 0x3fff) + 1;
      return width > 0 && height > 0 ? { width, height } : null;
    }
  }

  return null;
}

function parseAvifIspeDimensions(buf: Buffer): ImageDimensions | null {
  // Busca el box 'ispe' dentro de contenedores ISO-BMFF (AVIF / HEIC)
  if (buf.length < 24 || buf.toString('ascii', 4, 8) !== 'ftyp') return null;
  const idx = buf.indexOf('ispe', 0, 'ascii');
  if (idx === -1 || idx + 16 > buf.length) return null;
  // ispe: [4B size]['ispe'][1B version][3B flags][4B width][4B height]
  const width = buf.readUInt32BE(idx + 8);
  const height = buf.readUInt32BE(idx + 12);
  if (width > 0 && width <= 32768 && height > 0 && height <= 32768) {
    return { width, height };
  }
  return null;
}

export function extractImageDimensionsFromBuffer(buf: Buffer): ImageDimensions | null {
  return (
    parseJpegDimensions(buf) ||
    parsePngDimensions(buf) ||
    parseWebpDimensions(buf) ||
    parseGifDimensions(buf) ||
    parseAvifIspeDimensions(buf)
  );
}
