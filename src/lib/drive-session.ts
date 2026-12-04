export const DRIVE_OAUTH_MAX_DAYS = 7;
export const DRIVE_OAUTH_MAX_MS = DRIVE_OAUTH_MAX_DAYS * 24 * 60 * 60 * 1000;
const DRIVE_TIMEOUT_MS = 30_000;

export const GOOGLE_DRIVE_REQUEST_OPTIONS = {
  timeout: DRIVE_TIMEOUT_MS,
} as const;

export interface DriveSessionStatus {
  connectedAtIso: string;
  expiresAtIso: string;
  remainingMs: number;
  remainingDays: number;
  remainingHours: number;
  remainingMinutes: number;
  expired: boolean;
  /** Últimas 24 horas antes del vencimiento de 7 días en Beta. */
  expiringSoon: boolean;
  /** Últimas 48 horas antes del vencimiento. */
  warning: boolean;
  shortLabel: string;
  detailLabel: string;
  progressPercent: number;
}

/**
 * Verifica que el `scope` otorgado en OAuth incluya permisos reales de lectura de Google Drive.
 * En la pantalla granular de Google, el usuario puede desmarcar la casilla de Drive y aun así completar el login.
 */
export function hasRequiredDriveScope(scopeString?: string | null): boolean {
  if (!scopeString || typeof scopeString !== 'string') return false;
  const granted = scopeString.trim().split(/\s+/);
  return (
    granted.includes('https://www.googleapis.com/auth/drive.readonly') ||
    granted.includes('https://www.googleapis.com/auth/drive')
  );
}

/**
 * Detecta si un error de Google Drive / OAuth (o mensaje guardado en sync_logs) indica que la sesión
 * expiró, fue revocada o perdió scopes (`Request had insufficient authentication scopes.`, 401/403).
 */
export function isDriveAuthOrScopeError(error: unknown): boolean {
  if (!error) return false;

  const obj = typeof error === 'object' ? (error as Record<string, any>) : null;
  const code = Number(obj?.code ?? obj?.status ?? obj?.response?.status ?? 0);

  const parts: string[] = [];
  if (typeof error === 'string') {
    parts.push(error);
  } else if (obj) {
    if (obj.message) parts.push(String(obj.message));
    if (obj.response?.data?.error_description) parts.push(String(obj.response.data.error_description));
    if (obj.response?.data?.error?.message) parts.push(String(obj.response.data.error.message));
    if (typeof obj.response?.data?.error === 'string') parts.push(obj.response.data.error);
    if (Array.isArray(obj.errors)) {
      for (const item of obj.errors) {
        if (item?.reason) parts.push(String(item.reason));
        if (item?.message) parts.push(String(item.message));
      }
    }
    if (parts.length === 0) {
      parts.push(String(error));
    }
  } else {
    parts.push(String(error));
  }

  const lower = parts.join(' | ').toLowerCase();

  if (
    lower.includes('auth_expired') ||
    lower.includes('invalid_grant') ||
    lower.includes('invalid_token') ||
    lower.includes('token has been expired') ||
    lower.includes('expired') ||
    lower.includes('revoked') ||
    lower.includes('falta el refresh_token') ||
    lower.includes('insufficient authentication scopes') ||
    lower.includes('insufficient_scope') ||
    lower.includes('access_token_scope_insufficient') ||
    lower.includes('insufficientpermissions') ||
    lower.includes('insufficient permissions')
  ) {
    return true;
  }

  if (code === 401) return true;
  if (code === 400 && lower.includes('token')) return true;
  if (code === 403 && (lower.includes('scope') || lower.includes('permission') || lower.includes('auth'))) {
    return true;
  }

  return false;
}

/**
 * Calcula cuánto tiempo queda dentro de la ventana de 7 días de autorización en modo Testing/Beta de Google OAuth.
 */
export function getDriveSessionStatus(
  connectedAt?: string | null,
  nowMs: number = Date.now()
): DriveSessionStatus | null {
  if (!connectedAt) return null;
  const connectedMs = new Date(connectedAt).getTime();
  if (!Number.isFinite(connectedMs)) return null;

  const expiresAtMs = connectedMs + DRIVE_OAUTH_MAX_MS;
  const remainingMs = Math.max(0, expiresAtMs - nowMs);
  const expired = remainingMs <= 0;
  const expiringSoon = !expired && remainingMs <= 24 * 60 * 60 * 1000;
  const warning = !expired && remainingMs <= 48 * 60 * 60 * 1000;

  const remainingDays = Math.floor(remainingMs / (24 * 60 * 60 * 1000));
  const remainingHours = Math.floor((remainingMs % (24 * 60 * 60 * 1000)) / (60 * 60 * 1000));
  const remainingMinutes = Math.floor((remainingMs % (60 * 60 * 1000)) / (60 * 1000));

  let shortLabel: string;
  let detailLabel: string;

  if (expired) {
    shortLabel = 'Vencida';
    detailLabel = 'Ventana de 7 días vencida (reconectar)';
  } else if (remainingDays >= 1) {
    shortLabel = remainingHours > 0 ? `${remainingDays}d ${remainingHours}h` : `${remainingDays}d`;
    detailLabel = `Quedan ${remainingDays}d ${remainingHours}h de 7 días`;
  } else if (remainingHours >= 1) {
    shortLabel = `${remainingHours}h ${remainingMinutes}m`;
    detailLabel = `Quedan ${remainingHours}h ${remainingMinutes}m (vence hoy)`;
  } else {
    const mins = Math.max(1, remainingMinutes);
    shortLabel = `${mins}m`;
    detailLabel = `Quedan ${mins} min (vence hoy)`;
  }

  const progressPercent = Math.max(
    0,
    Math.min(100, Math.round((remainingMs / DRIVE_OAUTH_MAX_MS) * 100))
  );

  return {
    connectedAtIso: new Date(connectedMs).toISOString(),
    expiresAtIso: new Date(expiresAtMs).toISOString(),
    remainingMs,
    remainingDays,
    remainingHours,
    remainingMinutes,
    expired,
    expiringSoon,
    warning,
    shortLabel,
    detailLabel,
    progressPercent,
  };
}
