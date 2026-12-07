import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

/**
 * Expone en runtime la Site Key pública de Cloudflare Turnstile si está configurada
 * en variables de entorno del contenedor (sin requerir reconstruir la imagen Docker).
 */
export async function GET() {
  const siteKey =
    (process.env.TURNSTILE_SITE_KEY || process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY || '').trim() || null;

  return NextResponse.json(
    { siteKey },
    {
      status: 200,
      headers: { 'Cache-Control': 'no-store' },
    }
  );
}
