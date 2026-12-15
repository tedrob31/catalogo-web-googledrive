'use client';

import type { ReactNode } from 'react';
import {
  FaGoogle,
  FaFolderOpen,
  FaPalette,
  FaLayerGroup,
  FaMagic,
  FaChartBar,
  FaHistory,
  FaStore,
  FaKey,
  FaSignOutAlt,
} from 'react-icons/fa';
import { getDriveSessionStatus } from '@/lib/drive-session';

export type DashboardTab =
  | 'drive'
  | 'design'
  | 'effects'
  | 'branding'
  | 'storefront'
  | 'analytics'
  | 'history';

export type MediaSource = 'drive' | 'internal';

interface Props {
  activeTab: DashboardTab;
  onTabChange: (tab: DashboardTab) => void;
  baseDomain?: string;
  mediaSource?: MediaSource;
  onSelectSource?: (target: MediaSource) => void;
  driveConnected: boolean | null;
  driveConnectedAt?: string | null;
  planName?: string;
  albumsCount?: number;
  photosCount?: number;
  photosLimit?: number | null;
  badge?: ReactNode;
  onOpenSecurityModal?: () => void;
  onSignOut?: () => void;
  /** En pantallas chicas el rail es un cajón: abierto o cerrado. */
  open: boolean;
  onClose: () => void;
}

const STORE_ITEMS: { key: DashboardTab; label: string; icon: ReactNode }[] = [
  { key: 'branding', label: 'Marca', icon: <FaStore className="h-3.5 w-3.5 shrink-0" aria-hidden /> },
  { key: 'design', label: 'Diseño', icon: <FaPalette className="h-3.5 w-3.5 shrink-0" aria-hidden /> },
  { key: 'storefront', label: 'Bloques de inicio', icon: <FaLayerGroup className="h-3.5 w-3.5 shrink-0" aria-hidden /> },
  { key: 'effects', label: 'Efectos', icon: <FaMagic className="h-3.5 w-3.5 shrink-0" aria-hidden /> },
];

const ACTIVITY_ITEMS: { key: DashboardTab; label: string; icon: ReactNode }[] = [
  { key: 'analytics', label: 'Analíticas', icon: <FaChartBar className="h-3.5 w-3.5 shrink-0" aria-hidden /> },
  { key: 'history', label: 'Historial', icon: <FaHistory className="h-3.5 w-3.5 shrink-0" aria-hidden /> },
];

/**
 * Navegación fija lateral Obsidian Studio del panel del inquilino.
 * En escritorio permanece siempre visible (252px); en móvil funciona como cajón deslizable.
 */
export default function DashboardSidebar({
  activeTab,
  onTabChange,
  baseDomain = 'c4talogo.com',
  mediaSource = 'drive',
  onSelectSource,
  driveConnected,
  driveConnectedAt = null,
  planName,
  albumsCount,
  photosCount,
  photosLimit,
  badge,
  onOpenSecurityModal,
  onSignOut,
  open,
  onClose,
}: Props) {
  const select = (tab: DashboardTab) => {
    onTabChange(tab);
    onClose();
  };

  const handleSourceClick = (target: MediaSource) => {
    if (onSelectSource && mediaSource !== target) {
      onSelectSource(target);
    }
    onTabChange('drive');
    onClose();
  };

  const isDriveSource = mediaSource === 'drive';
  const session = isDriveSource && driveConnected ? getDriveSessionStatus(driveConnectedAt) : null;

  const hasQuota = typeof photosCount === 'number' && typeof photosLimit === 'number' && photosLimit > 0;
  const quotaPct = hasQuota ? Math.min(100, Math.round((photosCount / photosLimit) * 1000) / 10) : 0;

  return (
    <>
      {open && (
        <button
          type="button"
          aria-label="Cerrar navegación"
          onClick={onClose}
          className="fixed inset-0 z-40 cursor-default bg-shell-bg/80 backdrop-blur-xs lg:hidden"
        />
      )}

      <aside
        aria-label="Secciones del panel"
        className={`fixed left-0 top-0 z-50 flex h-[100dvh] w-[252px] select-none flex-col border-r border-shell-line bg-shell-surface transition-transform duration-200 lg:z-30 ${
          open ? 'translate-x-0' : '-translate-x-full'
        } lg:translate-x-0`}
      >
        {/* Brand Header del sistema: c4talogo.com */}
        <div className="flex items-center justify-between gap-2 border-b border-shell-line px-4 py-3.5">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="grid h-9 w-9 shrink-0 place-items-center rounded-xl border border-shell-line-strong bg-shell-raised text-shell-ink">
              <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <path
                  d="M4 4L8.5 9L12 8.2L15.5 9L20 4L21 13.5L17.5 18.5L12 21L6.5 18.5L3 13.5L4 4Z"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinejoin="round"
                />
                <circle cx="9" cy="13" r="1.1" fill="currentColor" />
                <circle cx="15" cy="13" r="1.1" fill="currentColor" />
              </svg>
            </div>

            <div className="min-w-0">
              <div className="truncate font-mono text-[12.5px] font-bold uppercase tracking-[0.14em] text-shell-ink">
                {baseDomain}
              </div>
              <div className="mt-0.5 font-mono text-[10px] uppercase tracking-[0.16em] text-shell-muted">
                Panel Studio
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar navegación"
            className="shrink-0 cursor-pointer rounded-lg p-1.5 text-shell-muted hover:bg-shell-raised hover:text-shell-ink lg:hidden"
          >
            <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
            </svg>
          </button>
        </div>

        {/* Plan & Álbumes */}
        {(planName || typeof albumsCount === 'number') && (
          <div className="px-3.5 pt-3.5">
            <div className="flex items-center justify-between rounded-xl border border-shell-line bg-shell-raised px-3 py-2 text-[11.5px]">
              <span className="flex items-center gap-2 font-mono text-[11px] font-semibold uppercase tracking-[0.06em] text-shell-ink">
                <span className="h-1.5 w-1.5 rounded-full bg-shell-accent" aria-hidden="true" />
                <span className="truncate">Plan {planName || 'Base'}</span>
              </span>
              {typeof albumsCount === 'number' && (
                <span className="shrink-0 font-mono text-[11px] tabular-nums text-shell-ink-soft">
                  {albumsCount} áls.
                </span>
              )}
            </div>
          </div>
        )}

        {/* Navegación principal */}
        <nav className="min-h-0 flex-1 space-y-4 overflow-y-auto px-3 py-3.5 sm:space-y-5 sm:py-4">
          {/* Fuente del Catálogo */}
          <div>
            <div className="px-2.5 pb-1.5 font-mono text-[10px] font-semibold uppercase tracking-[0.16em] text-shell-muted">
              Fuente del Catálogo
            </div>
            <div className="space-y-1">
              <button
                type="button"
                onClick={() => handleSourceClick('drive')}
                aria-current={activeTab === 'drive' && isDriveSource ? 'page' : undefined}
                className={`flex w-full cursor-pointer items-center justify-between gap-2 rounded-xl border px-2.5 py-2 text-left text-[12.5px] transition-all ${
                  activeTab === 'drive' && isDriveSource
                    ? 'border-shell-line-strong bg-shell-raised font-semibold text-shell-ink'
                    : isDriveSource
                      ? 'border-transparent bg-shell-raised/50 font-medium text-shell-ink'
                      : 'border-transparent text-shell-ink-soft hover:bg-shell-raised hover:text-shell-ink'
                }`}
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  <FaGoogle className="h-3.5 w-3.5 shrink-0 opacity-80" aria-hidden />
                  <span className="truncate">Google Drive</span>
                </span>
                {isDriveSource && driveConnected !== null && (
                  <span
                    className={`flex shrink-0 items-center gap-1 font-mono text-[10px] uppercase tracking-[0.06em] ${
                      driveConnected ? 'text-shell-ink' : 'text-shell-warn'
                    }`}
                  >
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        driveConnected ? 'animate-pulse bg-shell-accent' : 'bg-shell-warn'
                      }`}
                    />
                    {driveConnected ? 'activo' : 'falta'}
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={() => handleSourceClick('internal')}
                aria-current={activeTab === 'drive' && !isDriveSource ? 'page' : undefined}
                className={`flex w-full cursor-pointer items-center justify-between gap-2 rounded-xl border px-2.5 py-2 text-left text-[12.5px] transition-all ${
                  activeTab === 'drive' && !isDriveSource
                    ? 'border-shell-line-strong bg-shell-raised font-semibold text-shell-ink'
                    : !isDriveSource
                      ? 'border-transparent bg-shell-raised/50 font-medium text-shell-ink'
                      : 'border-transparent text-shell-ink-soft hover:bg-shell-raised hover:text-shell-ink'
                }`}
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  <FaFolderOpen className="h-3.5 w-3.5 shrink-0 opacity-80" aria-hidden />
                  <span className="truncate">Gestor Web</span>
                </span>
                {!isDriveSource ? (
                  <span className="flex shrink-0 items-center gap-1 font-mono text-[10px] uppercase tracking-[0.06em] text-shell-ink">
                    <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-shell-accent" />
                    activo
                  </span>
                ) : (
                  <span className="font-mono text-[10px] uppercase tracking-[0.06em] text-shell-muted">
                    directo
                  </span>
                )}
              </button>
            </div>
          </div>

          {/* Personalizar Tienda */}
          <div>
            <div className="px-2.5 pb-1.5 font-mono text-[10px] font-semibold uppercase tracking-[0.16em] text-shell-muted">
              Personalizar Tienda
            </div>
            <div className="space-y-1">
              {STORE_ITEMS.map((item) => {
                const current = item.key === activeTab;
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => select(item.key)}
                    aria-current={current ? 'page' : undefined}
                    className={`flex w-full cursor-pointer items-center gap-2.5 rounded-xl border px-2.5 py-2 text-left text-[12.5px] transition-colors ${
                      current
                        ? 'border-shell-line-strong bg-shell-raised font-semibold text-shell-ink'
                        : 'border-transparent text-shell-ink-soft hover:bg-shell-raised hover:text-shell-ink'
                    }`}
                  >
                    <span className={current ? 'text-shell-ink' : 'opacity-75'}>{item.icon}</span>
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Actividad */}
          <div>
            <div className="px-2.5 pb-1.5 font-mono text-[10px] font-semibold uppercase tracking-[0.16em] text-shell-muted">
              Actividad
            </div>
            <div className="space-y-1">
              {ACTIVITY_ITEMS.map((item) => {
                const current = item.key === activeTab;
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => select(item.key)}
                    aria-current={current ? 'page' : undefined}
                    className={`flex w-full cursor-pointer items-center gap-2.5 rounded-xl border px-2.5 py-2 text-left text-[12.5px] transition-colors ${
                      current
                        ? 'border-shell-line-strong bg-shell-raised font-semibold text-shell-ink'
                        : 'border-transparent text-shell-ink-soft hover:bg-shell-raised hover:text-shell-ink'
                    }`}
                  >
                    <span className={current ? 'text-shell-ink' : 'opacity-75'}>{item.icon}</span>
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </nav>

        {/* Pie del Sidebar: Cuota de fotos + Acciones de cuenta (Contraseña / Cerrar Sesión) */}
        <div className="shrink-0 space-y-2.5 border-t border-shell-line bg-shell-bg/40 px-3.5 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          {hasQuota ? (
            <div className="space-y-2">
              <div className="flex items-center justify-between text-[11.5px]">
                <span className="flex items-center gap-1.5 font-mono text-[10.5px] uppercase tracking-[0.1em] text-shell-ink-soft">
                  <svg className="h-3.5 w-3.5 text-shell-ink" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                    <path d="M4 4L8.5 8.5H15.5L20 4L21 14L17.5 19H6.5L3 14L4 4Z" />
                  </svg>
                  <span>Catálogo</span>
                </span>
                <span className="font-mono text-[11px] font-bold tabular-nums text-shell-ink">
                  {photosCount?.toLocaleString('es-ES')} <span className="font-normal text-shell-muted">/ {photosLimit?.toLocaleString('es-ES')}</span>
                </span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-shell-raised">
                <div
                  className={`h-full rounded-full transition-all duration-500 ${
                    quotaPct >= 90 ? 'bg-shell-warn' : 'bg-shell-accent'
                  }`}
                  style={{ width: `${quotaPct}%` }}
                />
              </div>
              <div className="flex items-center justify-between font-mono text-[10px] text-shell-muted">
                <span>{quotaPct}% utilizado</span>
                {session && (
                  <span className={session.expired ? 'text-shell-danger' : session.warning ? 'text-shell-warn' : ''}>
                    {session.expired ? 'Sesión vencida' : `Renueva en ${session.shortLabel}`}
                  </span>
                )}
              </div>
            </div>
          ) : (
            badge && <div className="font-mono text-[11px] text-shell-muted">{badge}</div>
          )}

          {(onOpenSecurityModal || onSignOut) && (
            <div className="grid grid-cols-2 gap-1.5 border-t border-shell-line pt-2.5">
              {onOpenSecurityModal && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenSecurityModal();
                  }}
                  title="Asignar o cambiar contraseña de acceso"
                  className="inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-shell-line bg-shell-raised px-2 py-1.5 font-mono text-[10.5px] font-medium text-shell-ink-soft transition-colors hover:border-shell-line-strong hover:text-shell-ink"
                >
                  <FaKey className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
                  <span className="truncate">Contraseña</span>
                </button>
              )}

              {onSignOut && (
                <button
                  type="button"
                  onClick={onSignOut}
                  title="Cerrar sesión"
                  className="inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-shell-line bg-shell-raised px-2 py-1.5 font-mono text-[10.5px] font-medium text-shell-ink-soft transition-colors hover:border-shell-danger/40 hover:bg-shell-danger/10 hover:text-shell-danger"
                >
                  <FaSignOutAlt className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
                  <span className="truncate">Salir</span>
                </button>
              )}
            </div>
          )}
        </div>
      </aside>
    </>
  );
}
