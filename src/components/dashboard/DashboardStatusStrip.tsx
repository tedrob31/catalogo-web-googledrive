'use client';

import { FaExternalLinkAlt } from 'react-icons/fa';
import { getDriveSessionStatus } from '@/lib/drive-session';

interface Props {
  tenantName?: string;
  tenantHost?: string;
  storefrontHref?: string;
  isCustomDomainActive?: boolean;
  mediaSource?: 'drive' | 'internal';
  driveConnected: boolean | null;
  driveConnectedAt?: string | null;
  syncing: boolean;
  onSyncNow: () => void;
  onQuickUpload?: () => void;
  pendingMediaChanges?: number;
  publishingMediaChanges?: boolean;
  onPublishMediaChanges?: () => void;
  onCancelSync?: () => void;
  cancellingSync?: boolean;
  syncProgress?: { processed: number; total: number; albums: number } | null;
  lastSyncAt?: string | null;
  photosCount?: number;
  photosLimit?: number | null;
  albumsCount?: number;
  onOpenNav: () => void;
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
  showCats?: boolean;
  onToggleCats?: () => void;
}

function relativeTime(iso?: string | null): string {
  if (!iso) return 'nunca';
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return 'nunca';
  const minutes = Math.max(0, Math.round((Date.now() - then) / 60000));
  if (minutes < 1) return 'recién';
  if (minutes < 60) return `hace ${minutes} min`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `hace ${hours} h`;
  const days = Math.round(hours / 24);
  return `hace ${days} d`;
}

/**
 * Header único unificado Obsidian Studio:
 * Identidad de la tienda + telemetría (sin espacio MB) + controles y CTA principal.
 */
export default function DashboardStatusStrip({
  tenantName,
  tenantHost,
  storefrontHref,
  isCustomDomainActive = false,
  mediaSource = 'drive',
  driveConnected,
  driveConnectedAt = null,
  syncing,
  onSyncNow,
  onQuickUpload,
  pendingMediaChanges = 0,
  publishingMediaChanges = false,
  onPublishMediaChanges,
  onCancelSync,
  cancellingSync = false,
  syncProgress,
  lastSyncAt,
  photosCount,
  photosLimit,
  albumsCount,
  onOpenNav,
  theme,
  onToggleTheme,
  showCats = true,
  onToggleCats,
}: Props) {
  const isInternal = mediaSource === 'internal';
  const connected = driveConnected === true;
  const driveSession = !isInternal && connected ? getDriveSessionStatus(driveConnectedAt) : null;
  const photosPercent =
    typeof photosCount === 'number' && typeof photosLimit === 'number' && photosLimit > 0
      ? Math.round((photosCount / photosLimit) * 100)
      : 0;

  return (
    <header className="neko-glass-header sticky top-0 z-20 border-b border-shell-line px-3.5 py-2.5 sm:px-6">
      <div className="mx-auto flex max-w-[1140px] flex-wrap items-center justify-between gap-2.5">
        {/* Izquierda: Menú solo móvil + Tienda + Estado + Telemetría (fotos & álbumes) */}
        <div className="flex min-w-0 flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={onOpenNav}
            aria-label="Abrir navegación"
            className="shrink-0 cursor-pointer rounded-xl border border-shell-line bg-shell-raised p-2 text-shell-ink-soft hover:border-shell-line-strong hover:text-shell-ink lg:hidden"
          >
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <path d="M2 4h12M2 8h12M2 12h12" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
            </svg>
          </button>

          {/* Identidad de la tienda (antes duplicada en 2 headers) */}
          {tenantName && (
            <div className="flex min-w-0 items-center gap-2 border-r border-shell-line pr-3">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="truncate font-mono text-[12.5px] font-bold tracking-tight text-shell-ink">
                    {tenantName}
                  </span>
                  {isCustomDomainActive && (
                    <span className="hidden rounded border border-shell-line-strong bg-shell-raised px-1.5 py-0.5 font-mono text-[9px] font-semibold uppercase tracking-[0.08em] text-shell-ink-soft sm:inline-block">
                      Dominio
                    </span>
                  )}
                </div>
                {tenantHost && (
                  storefrontHref ? (
                    <a
                      href={storefrontHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="group mt-0.5 flex items-center gap-1 truncate font-mono text-[10.5px] text-shell-muted transition-colors hover:text-shell-ink"
                    >
                      <span className="truncate">{tenantHost}</span>
                      <FaExternalLinkAlt className="h-2.5 w-2.5 shrink-0 opacity-70 group-hover:opacity-100" aria-hidden="true" />
                    </a>
                  ) : (
                    <div className="mt-0.5 truncate font-mono text-[10.5px] text-shell-muted">
                      {tenantHost}
                    </div>
                  )
                )}
              </div>
            </div>
          )}

          {/* Píldora de estado */}
          <div className="flex items-center gap-2 rounded-full border border-shell-line bg-shell-raised px-3 py-1.5 text-[11.5px]">
            <span
              className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                isInternal || connected ? 'animate-pulse bg-shell-accent' : 'bg-shell-warn'
              }`}
              aria-hidden="true"
            />
            <span className="hidden font-mono text-[10px] font-semibold uppercase tracking-[0.1em] text-shell-muted sm:inline">
              {isInternal ? 'Gestor Web' : 'Drive'}
            </span>
            <b
              className="font-mono text-[11px] font-semibold"
              style={{
                color: isInternal || connected ? 'var(--color-shell-ink)' : 'var(--color-shell-warn)',
              }}
            >
              {isInternal
                ? 'Activo'
                : driveConnected === null
                  ? 'verificando'
                  : connected
                    ? 'Conectado'
                    : 'Sin conectar'}
            </b>

            {!isInternal && driveConnected === false && (
              <a
                href="/api/auth/google"
                className="ml-1 hidden items-center rounded-full border border-shell-warn/40 bg-shell-warn/10 px-2 py-0.5 font-mono text-[10px] font-semibold text-shell-warn hover:opacity-90 sm:inline-flex"
              >
                Reconectar
              </a>
            )}

            {(isInternal || connected) && (
              <>
                {isInternal ? (
                  <span className="hidden items-baseline gap-1 font-mono text-[10.5px] text-shell-muted xl:inline-flex">
                    <span>·</span>
                    <b className="font-medium text-shell-ink-soft">instantánea</b>
                  </span>
                ) : (
                  <span className="hidden items-baseline gap-1 font-mono text-[10.5px] text-shell-muted xl:inline-flex">
                    <span>· sync</span>
                    <b className="font-medium text-shell-ink-soft">{relativeTime(lastSyncAt)}</b>
                  </span>
                )}
              </>
            )}
          </div>

          {/* Telemetría: solo fotos (con cuota) y álbumes — sin contador de espacio MB */}
          {(isInternal || connected) && (
            <div className="hidden items-center gap-3 text-[12px] md:flex">
              {typeof photosCount === 'number' && (
                <span className="flex items-center gap-1.5">
                  <span className="font-mono text-[10.5px] uppercase tracking-[0.06em] text-shell-muted">fotos</span>
                  <b className="font-mono text-[11.5px] font-semibold tabular-nums text-shell-ink">{photosCount}</b>
                  {typeof photosLimit === 'number' && photosLimit > 0 && (
                    <>
                      <span className="font-mono text-[11.5px] tabular-nums text-shell-muted">/ {photosLimit}</span>
                      <span
                        className="h-1.5 w-11 shrink-0 overflow-hidden rounded-full bg-shell-raised"
                        title={`${photosPercent}% del cupo del plan`}
                      >
                        <span
                          className={`block h-full ${photosPercent >= 90 ? 'bg-shell-warn' : 'bg-shell-accent'}`}
                          style={{ width: `${Math.min(100, photosPercent)}%` }}
                        />
                      </span>
                    </>
                  )}
                </span>
              )}

              {typeof albumsCount === 'number' && (
                <span className="hidden items-baseline gap-1 xl:flex">
                  <span className="font-mono text-[10.5px] uppercase tracking-[0.06em] text-shell-muted">álbumes</span>
                  <b className="font-mono text-[11.5px] font-semibold tabular-nums text-shell-ink">{albumsCount}</b>
                </span>
              )}

              {driveSession && (
                driveSession.expired ? (
                  <a
                    href="/api/auth/google"
                    title="Tu autorización de 7 días expiró; reconecta para sincronizar."
                    className="hidden items-center gap-1 rounded-full border border-shell-danger/40 bg-shell-danger/10 px-2 py-0.5 font-mono text-[10.5px] font-semibold text-shell-danger hover:opacity-90 lg:inline-flex"
                  >
                    Sesión vencida · Renovar
                  </a>
                ) : (
                  <span
                    title={`En fase Beta Google caduca el acceso cada 7 días (vence ${new Date(
                      driveSession.expiresAtIso
                    ).toLocaleDateString('es-ES', {
                      day: 'numeric',
                      month: 'short',
                      hour: '2-digit',
                      minute: '2-digit',
                    })})`}
                    className="hidden items-baseline gap-1 text-[11.5px] lg:flex"
                  >
                    <span className="font-mono text-[10.5px] text-shell-muted">renovar en</span>
                    <b
                      className={`font-mono font-semibold tabular-nums ${
                        driveSession.expiringSoon
                          ? 'text-shell-danger'
                          : driveSession.warning
                            ? 'text-shell-warn'
                            : 'text-shell-ink'
                      }`}
                    >
                      {driveSession.shortLabel}
                    </b>
                  </span>
                )
              )}
            </div>
          )}
        </div>

        {/* Derecha: Gatitos + Tema + Cancelar + CTA */}
        <div className="ml-auto flex shrink-0 items-center gap-2">
          {onToggleCats && (
            <button
              type="button"
              onClick={onToggleCats}
              title={showCats ? 'Ocultar gatitos caminando abajo' : 'Mostrar gatitos caminando abajo'}
              className="flex cursor-pointer items-center gap-1.5 rounded-xl border border-shell-line bg-shell-raised px-2.5 py-1.5 font-mono text-[11px] font-medium text-shell-ink-soft transition hover:border-shell-line-strong hover:text-shell-ink"
            >
              <svg className="h-3.5 w-3.5 shrink-0" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <path d="M4 4L8.5 8.5H15.5L20 4L21 14L17.5 19H6.5L3 14L4 4Z" />
              </svg>
              <span className="hidden xl:inline">{showCats ? 'Gatitos' : 'Pausados'}</span>
            </button>
          )}

          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={theme === 'dark' ? 'Cambiar a tema claro' : 'Cambiar a tema oscuro'}
            title={theme === 'dark' ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'}
            className="flex cursor-pointer items-center gap-1.5 rounded-xl border border-shell-line bg-shell-raised px-2.5 py-1.5 font-mono text-[11px] font-medium text-shell-ink-soft transition hover:border-shell-line-strong hover:text-shell-ink"
          >
            {theme === 'dark' ? (
              <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                <circle cx="8" cy="8" r="3.2" stroke="currentColor" strokeWidth="1.5" />
                <path
                  d="M8 1v1.6M8 13.4V15M1 8h1.6M13.4 8H15M3.1 3.1l1.1 1.1M11.8 11.8l1.1 1.1M12.9 3.1l-1.1 1.1M4.2 11.8l-1.1 1.1"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                />
              </svg>
            ) : (
              <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                <path
                  d="M13.5 9.6A5.8 5.8 0 0 1 6.4 2.5a5.8 5.8 0 1 0 7.1 7.1Z"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinejoin="round"
                />
              </svg>
            )}
            <span className="hidden sm:inline">{theme === 'dark' ? 'Claro' : 'Oscuro'}</span>
          </button>

          {!isInternal && syncing && onCancelSync && (
            <button
              type="button"
              onClick={onCancelSync}
              disabled={cancellingSync}
              className="cursor-pointer rounded-xl border border-shell-line-strong bg-shell-raised px-3 py-1.5 font-mono text-[11px] font-medium text-shell-ink-soft transition hover:border-shell-danger/50 hover:text-shell-danger disabled:cursor-not-allowed disabled:opacity-50"
            >
              {cancellingSync ? 'Cancelando…' : 'Cancelar'}
            </button>
          )}

          {isInternal ? (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onQuickUpload}
                className={`flex cursor-pointer items-center gap-1.5 rounded-xl border px-3 py-1.5 text-[12px] font-semibold transition ${
                  pendingMediaChanges > 0
                    ? 'border-shell-line-strong bg-shell-raised text-shell-ink hover:border-shell-muted'
                    : 'neko-btn-lime border-shell-accent'
                }`}
              >
                + Subir fotos
              </button>
              {onPublishMediaChanges && (
                <button
                  type="button"
                  onClick={onPublishMediaChanges}
                  disabled={publishingMediaChanges || pendingMediaChanges === 0}
                  title={
                    pendingMediaChanges > 0
                      ? 'Publica tus cambios acumulados y actualiza tu catálogo público'
                      : 'Todos los cambios ya están publicados'
                  }
                  className={`flex cursor-pointer items-center gap-1.5 rounded-xl border px-3 py-1.5 text-[12px] font-semibold transition disabled:cursor-default ${
                    pendingMediaChanges > 0
                      ? 'neko-btn-lime border-shell-accent disabled:opacity-60'
                      : 'border-shell-line bg-shell-raised text-shell-muted opacity-70'
                  }`}
                >
                  {publishingMediaChanges
                    ? 'Publicando…'
                    : pendingMediaChanges > 0
                      ? `Publicar (${pendingMediaChanges})`
                      : 'Publicado'}
                </button>
              )}
            </div>
          ) : (
            <button
              type="button"
              onClick={onSyncNow}
              disabled={syncing || !connected}
              title={connected ? undefined : 'Conectá Google Drive para sincronizar'}
              className="neko-btn-lime flex cursor-pointer items-center gap-1.5 rounded-xl border border-shell-accent px-3.5 py-1.5 text-[12px] disabled:cursor-not-allowed disabled:opacity-50"
            >
              {syncing
                ? syncProgress && syncProgress.processed > 0
                  ? `Sincronizando (${syncProgress.processed})…`
                  : syncProgress && (syncProgress.total > 0 || syncProgress.albums > 0)
                    ? `Verificando (${syncProgress.total} / ${syncProgress.albums} áls.)…`
                    : 'Sincronizando…'
                : 'Sincronizar'}
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
