/**
 * Regresiones de seguridad ADA-CASA:
 *   1. Estado firmado HMAC + nonce de cookie HttpOnly para OAuth 2.0 (anti-CSRF / vinculacion cruzada).
 *   2. Resolucion segura de App Origin (anti Host Header Injection / Open Redirect).
 *   3. Sanitizacion de redirecciones internas en /login (anti Open Redirect).
 *   4. Invariante de validacion de clave de tenant en catalog-db.ts (anti inyeccion PostgREST).
 *
 * Ejecutar: npm test
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  createSignedOAuthState,
  verifySignedOAuthState,
  resolveSafeAppOrigin,
} from '../src/lib/oauth-state.ts';
import { sanitizeInternalRedirect, sanitizeSafeHref } from '../src/lib/safe-redirect.ts';
import { isValidTenantKey } from '../src/lib/tenant-host.ts';
import { checkRateLimit, getClientIp } from '../src/lib/rate-limit.ts';
import {
  hasRequiredDriveScope,
  isDriveAuthOrScopeError,
  getDriveSessionStatus,
} from '../src/lib/drive-session.ts';

const SECRET = '0123456789abcdef0123456789abcdef';
const CATALOG_DB = readFileSync(new URL('../src/lib/catalog-db.ts', import.meta.url), 'utf8');

test('createSignedOAuthState y verifySignedOAuthState validan ida y vuelta con cookie nonce', () => {
  const now = 1_700_000_000_000;
  const { state, nonce } = createSignedOAuthState({
    tenantId: 'tenant-uuid-123',
    userId: 'user-uuid-456',
    secret: SECRET,
    now,
  });

  const verified = verifySignedOAuthState({
    state,
    cookieNonce: nonce,
    secret: SECRET,
    now: now + 60_000,
  });

  assert.deepEqual(verified, {
    tenantId: 'tenant-uuid-123',
    userId: 'user-uuid-456',
  });
});

test('verifySignedOAuthState rechaza cookie ausente, nonce distinto, firma alterada o expiracion', () => {
  const now = 1_700_000_000_000;
  const { state, nonce } = createSignedOAuthState({
    tenantId: 'tenant-1',
    userId: 'user-1',
    secret: SECRET,
    now,
  });

  assert.equal(verifySignedOAuthState({ state, cookieNonce: null, secret: SECRET, now }), null);
  assert.equal(verifySignedOAuthState({ state, cookieNonce: 'otro-nonce', secret: SECRET, now }), null);
  assert.equal(verifySignedOAuthState({ state: `${state}x`, cookieNonce: nonce, secret: SECRET, now }), null);
  assert.equal(
    verifySignedOAuthState({ state, cookieNonce: nonce, secret: 'otra-clave-secreta-distinta-1234', now }),
    null
  );
  assert.equal(
    verifySignedOAuthState({ state, cookieNonce: nonce, secret: SECRET, now: now + 11 * 60 * 1000 }),
    null
  );
});

test('resolveSafeAppOrigin ignora hosts atacantes y respeta solo hosts permitidos o env', () => {
  assert.equal(
    resolveSafeAppOrigin({
      forwardedHost: 'evil.com',
      host: 'c4talogo.com',
      forwardedProto: 'https',
      baseDomain: 'c4talogo.com',
    }),
    'https://c4talogo.com'
  );

  assert.equal(
    resolveSafeAppOrigin({
      forwardedHost: 'app.c4talogo.com',
      forwardedProto: 'http',
      baseDomain: 'c4talogo.com',
    }),
    'https://app.c4talogo.com'
  );

  assert.equal(
    resolveSafeAppOrigin({
      appUrlEnv: 'https://c4talogo.com/',
      forwardedHost: 'evil.com',
      baseDomain: 'c4talogo.com',
    }),
    'https://c4talogo.com'
  );

  assert.equal(
    resolveSafeAppOrigin({
      host: 'localhost:3000',
      forwardedProto: 'http',
      baseDomain: 'c4talogo.com',
    }),
    'http://localhost:3000'
  );
});

test('sanitizeInternalRedirect solo permite rutas relativas seguras del mismo origen', () => {
  assert.equal(sanitizeInternalRedirect('/dashboard'), '/dashboard');
  assert.equal(sanitizeInternalRedirect('/dashboard?tab=drive#paso-1'), '/dashboard?tab=drive#paso-1');

  for (const evil of [
    'https://evil.com',
    'http://evil.com/dashboard',
    '//evil.com',
    '/\\evil.com',
    '/..//evil.com/landing',
    '/.//evil.com/landing',
    'javascript:alert(1)',
    '/dashboard\r\nLocation: https://evil.com',
    '',
    null,
  ]) {
    assert.equal(sanitizeInternalRedirect(evil, '/dashboard'), '/dashboard', `input: ${String(evil)}`);
  }
});

test('catalog-db valida isValidTenantKey antes de interpolar en PostgREST .or()', () => {
  assert.match(CATALOG_DB, /if\s*\(\s*!isValidTenantKey\(subdomain\)\s*\)\s*\{\s*return null;\s*\}/);
  assert.equal(isValidTenantKey('juanstore'), true);
  assert.equal(isValidTenantKey('catalogodemoda.pe'), true);
  assert.equal(isValidTenantKey('foo,status.eq.suspended'), false);
  assert.equal(isValidTenantKey('foo)(or(1=1)'), false);
});

test('sanitizeSafeHref bloquea esquemas XSS y acepta rutas relativas o http/https', () => {
  assert.equal(sanitizeSafeHref('/abrigos'), '/abrigos');
  assert.equal(sanitizeSafeHref('#catalogo'), '#catalogo');
  assert.equal(sanitizeSafeHref('https://c4talogo.com/oferta'), 'https://c4talogo.com/oferta');
  assert.equal(sanitizeSafeHref('http://ejemplo.com/x'), 'http://ejemplo.com/x');

  for (const xss of [
    'javascript:alert(1)',
    '  JaVaScRiPt:alert(document.cookie)',
    'data:text/html,<script>alert(1)</script>',
    'vbscript:msgbox(1)',
    '//evil.com/phishing',
    '/\\evil.com',
    'sin-esquema-ni-slash',
    '',
    null,
  ]) {
    assert.equal(sanitizeSafeHref(xss), null, `xss input should be rejected: ${String(xss)}`);
  }
});

test('checkRateLimit permite hasta el limite y bloquea excesos dentro de la ventana', () => {
  const key = 'test_bucket_unit';
  const t0 = 1_700_000_000_000;
  assert.equal(checkRateLimit(key, 2, 60_000, t0).allowed, true);
  assert.equal(checkRateLimit(key, 2, 60_000, t0 + 1000).allowed, true);
  const blocked = checkRateLimit(key, 2, 60_000, t0 + 2000);
  assert.equal(blocked.allowed, false);
  assert.ok(blocked.retryAfterSeconds > 0);
  assert.equal(checkRateLimit(key, 2, 60_000, t0 + 61_000).allowed, true);
});

test('hasRequiredDriveScope verifica permiso real de Google Drive y rechaza login sin scope', () => {
  assert.equal(
    hasRequiredDriveScope('openid https://www.googleapis.com/auth/userinfo.email https://www.googleapis.com/auth/drive.readonly'),
    true
  );
  assert.equal(hasRequiredDriveScope('https://www.googleapis.com/auth/drive'), true);
  assert.equal(
    hasRequiredDriveScope('openid https://www.googleapis.com/auth/userinfo.email https://www.googleapis.com/auth/userinfo.profile'),
    false
  );
  assert.equal(hasRequiredDriveScope(null), false);
  assert.equal(hasRequiredDriveScope(''), false);
});

test('isDriveAuthOrScopeError detecta scopes insuficientes, 403 y tokens expirados', () => {
  assert.equal(isDriveAuthOrScopeError(new Error('Request had insufficient authentication scopes.')), true);
  assert.equal(isDriveAuthOrScopeError({ code: 403, message: 'ACCESS_TOKEN_SCOPE_INSUFFICIENT' }), true);
  assert.equal(isDriveAuthOrScopeError('AUTH_EXPIRED: Tu sesión expiró.'), true);
  assert.equal(isDriveAuthOrScopeError('invalid_grant'), true);
  assert.equal(isDriveAuthOrScopeError({ code: 401, message: 'Unauthorized' }), true);
  assert.equal(isDriveAuthOrScopeError(new Error('Network timeout ECONNRESET')), false);
});

test('getDriveSessionStatus calcula los dias/horas restantes de la ventana de 7 dias', () => {
  const connected = Date.UTC(2026, 11, 1, 12, 0, 0);
  const connectedIso = new Date(connected).toISOString();

  // Recién conectado -> 7d
  const fresh = getDriveSessionStatus(connectedIso, connected);
  assert.ok(fresh);
  assert.equal(fresh.expired, false);
  assert.equal(fresh.warning, false);
  assert.equal(fresh.shortLabel, '7d');

  // Faltan 36h -> warning (<=48h) pero no expiringSoon (<=24h)
  const day5Half = getDriveSessionStatus(connectedIso, connected + (5 * 24 + 12) * 60 * 60 * 1000);
  assert.ok(day5Half);
  assert.equal(day5Half.warning, true);
  assert.equal(day5Half.expiringSoon, false);
  assert.equal(day5Half.shortLabel, '1d 12h');

  // Faltan 6h -> expiringSoon
  const almostExpired = getDriveSessionStatus(connectedIso, connected + (6 * 24 + 18) * 60 * 60 * 1000);
  assert.ok(almostExpired);
  assert.equal(almostExpired.expiringSoon, true);
  assert.equal(almostExpired.shortLabel, '6h 0m');

  // Pasados los 7 días -> expired
  const expired = getDriveSessionStatus(connectedIso, connected + 8 * 24 * 60 * 60 * 1000);
  assert.ok(expired);
  assert.equal(expired.expired, true);
  assert.equal(expired.shortLabel, 'Vencida');
});

test('getClientIp prioriza cf-connecting-ip y descarta valores invalidos o enormes', () => {
  const mk = (map) => ({ get: (k) => map[k.toLowerCase()] ?? null });
  assert.equal(
    getClientIp(mk({ 'cf-connecting-ip': '190.42.10.5', 'x-forwarded-for': '10.0.0.1' })),
    '190.42.10.5'
  );
  assert.equal(getClientIp(mk({ 'x-forwarded-for': '2001:db8::1, 10.0.0.2' })), '2001:db8::1');
  assert.equal(getClientIp(mk({ 'cf-connecting-ip': 'bad value with spaces' })), 'unknown');
  assert.equal(getClientIp(mk({})), 'unknown');
});
