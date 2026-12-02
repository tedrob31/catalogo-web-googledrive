export const RESERVED_SUBDOMAINS = new Set([
  'app',
  'api',
  'www',
  'admin',
  'dashboard',
  'cdn',
  'static',
  'mail',
  'superadmin',
  'modaadmin',
  'auth',
  'login',
]);

export function normalizeSubdomainInput(raw: string): string {
  return String(raw || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9-]/g, '');
}

export function validateSubdomainFormat(subdomain: string): { valid: boolean; reason?: string } {
  if (subdomain.length < 3) {
    return { valid: false, reason: 'El subdominio debe tener al menos 3 caracteres.' };
  }
  if (subdomain.length > 48) {
    return { valid: false, reason: 'El subdominio no puede superar los 48 caracteres.' };
  }
  if (!/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(subdomain)) {
    return {
      valid: false,
      reason: 'Usa solo letras minúsculas, números y guiones (sin guion al inicio o final).',
    };
  }
  if (RESERVED_SUBDOMAINS.has(subdomain)) {
    return {
      valid: false,
      reason: `El subdominio "${subdomain}" está reservado por el sistema. Elige otro.`,
    };
  }
  return { valid: true };
}
