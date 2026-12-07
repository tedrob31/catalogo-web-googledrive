/**
 * Limitador de tasa ligero en memoria RAM por ventana fija.
 * Protege endpoints sensibles (OAuth, Sync, búsqueda Drive, descargas y analíticas públicas)
 * frente a ráfagas abusivas sin depender de Redis externo.
 */
interface Bucket {
  count: number;
  resetAt: number;
}

const buckets = new Map<string, Bucket>();
const MAX_BUCKETS = 2000;

/**
 * Extrae la IP real del cliente detrás de Cloudflare y Traefik evitando headers manipulados o enormes.
 */
export function getClientIp(headers: Pick<Headers, 'get'>): string {
  const candidates = [
    headers.get('cf-connecting-ip'),
    headers.get('x-real-ip'),
    headers.get('x-forwarded-for')?.split(',')[0],
  ];

  for (const raw of candidates) {
    if (!raw) continue;
    const clean = raw.trim();
    if (clean && clean.length <= 64 && /^[a-fA-F0-9:.]+$/.test(clean)) {
      return clean;
    }
  }
  return 'unknown';
}

export function checkRateLimit(
  key: string,
  limit: number,
  windowMs: number,
  now: number = Date.now()
): { allowed: boolean; retryAfterSeconds: number } {
  if (buckets.size >= MAX_BUCKETS) {
    for (const [k, b] of buckets.entries()) {
      if (b.resetAt <= now) {
        buckets.delete(k);
      }
    }
    if (buckets.size >= MAX_BUCKETS) {
      buckets.clear();
    }
  }

  const existing = buckets.get(key);
  if (!existing || existing.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return { allowed: true, retryAfterSeconds: 0 };
  }

  if (existing.count >= limit) {
    const retryAfterSeconds = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
    return { allowed: false, retryAfterSeconds };
  }

  existing.count += 1;
  return { allowed: true, retryAfterSeconds: 0 };
}
