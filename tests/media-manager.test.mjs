import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { extractImageDimensionsFromBuffer } from '../src/lib/image-dimensions.ts';
import { normalizeSubdomainInput, validateSubdomainFormat } from '../src/lib/subdomain-validation.ts';

test('extractImageDimensionsFromBuffer lee cabeceras PNG y GIF en RAM', () => {
  const png = Buffer.alloc(24);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(png, 0);
  png.write('IHDR', 12, 'ascii');
  png.writeUInt32BE(640, 16);
  png.writeUInt32BE(480, 20);
  assert.deepEqual(extractImageDimensionsFromBuffer(png), { width: 640, height: 480 });

  const gif = Buffer.alloc(10);
  gif.write('GIF89a', 0, 'ascii');
  gif.writeUInt16LE(320, 6);
  gif.writeUInt16LE(240, 8);
  assert.deepEqual(extractImageDimensionsFromBuffer(gif), { width: 320, height: 240 });
});

test('extractImageDimensionsFromBuffer lee cabeceras JPEG SOF0 y WebP VP8L', () => {
  const jpeg = Buffer.from([
    0xff, 0xd8,
    0xff, 0xe0, 0x00, 0x04, 0x00, 0x00,
    0xff, 0xc0, 0x00, 0x0b, 0x08,
    0x05, 0x46,
    0x04, 0x38,
    0x03, 0x01, 0x11, 0x00,
  ]);
  assert.deepEqual(extractImageDimensionsFromBuffer(jpeg), { width: 1080, height: 1350 });

  const webp = Buffer.alloc(25);
  webp.write('RIFF', 0, 'ascii');
  webp.write('WEBP', 8, 'ascii');
  webp.write('VP8L', 12, 'ascii');
  webp[20] = 0x2f;
  const packed = ((600 - 1) << 14) | (800 - 1);
  webp.writeUInt32LE(packed >>> 0, 21);
  assert.deepEqual(extractImageDimensionsFromBuffer(webp), { width: 800, height: 600 });
});

test('todas las llamadas fetch a /api/media/ usan barra final para evitar redirects 308', () => {
  const files = [
    'src/components/dashboard/WebMediaTab.tsx',
    'src/app/dashboard/page.tsx',
  ];
  for (const file of files) {
    const content = readFileSync(file, 'utf8');
    const matches = content.match(/fetch\((['"`])\/api\/media\/[^'"`]+\1/g) || [];
    assert.ok(matches.length > 0, `esperaba llamadas /api/media/ en ${file}`);
    for (const call of matches) {
      assert.ok(
        call.endsWith('/`') || call.endsWith("/'") || call.endsWith('/"'),
        `Falta barra final en ${file}: ${call}`
      );
    }
  }
});

test('validateSubdomainFormat valida longitud, guiones y palabras reservadas', () => {
  assert.equal(normalizeSubdomainInput('  Mi_Tienda-01! '), 'mitienda-01');
  assert.equal(validateSubdomainFormat('ab').valid, false);
  assert.equal(validateSubdomainFormat('-tienda').valid, false);
  assert.equal(validateSubdomainFormat('tienda-').valid, false);
  assert.equal(validateSubdomainFormat('admin').valid, false);
  assert.equal(validateSubdomainFormat('mi-tienda-2026').valid, true);
});
