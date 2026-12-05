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
  FaExternalLinkAlt,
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
  tenantName: string;
  tenantHost: string;
  storefrontHref?: string;
  mediaSource?: MediaSource;
  onSelectSource?: (target: MediaSource) => void;
  driveConnected: boolean | null;
  driveConnectedAt?: string | null;
  planName?: string;
  albumsCount?: number;
  photosCount?: number;
  photosLimit?: number | null;
  badge?: ReactNode;
  /** En pantallas chicas el rail es un cajón: abierto o cerrado. */
  open: boolean;
  onClose: () => void;
  /** En escritorio se puede plegar a una franja angosta. */
  collapsed: boolean;
  onToggleCollapsed: () => void;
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
 * Navegación fija Neko Cyber Edition del panel del inquilino.
 */
export default function DashboardSidebar({
  activeTab,
  onTabChange,
  tenantName,
  tenantHost,
  storefrontHref,
  mediaSource = 'drive',
  onSelectSource,
  driveConnected,
  driveConnectedAt = null,
  planName,
  albumsCount,
  photosCount,
  photosLimit,
  badge,
  open,
  onClose,
  collapsed,
  onToggleCollapsed,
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

  const width = collapsed ? 'lg:w-[56px]' : 'lg:w-[252px]';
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
        className={`fixed left-0 top-0 z-50 flex h-screen w-[256px] select-none flex-col border-r border-shell-line bg-shell-surface transition-all duration-200 lg:z-30 ${width} ${
          open ? 'translate-x-0' : '-translate-x-full'
        } lg:translate-x-0`}
      >
        {/* Brand Header con emblema SVG Neko C4 */}
        <div className="flex items-center justify-between gap-2 border-b border-shell-line px-3.5 py-3.5">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="grid h-9 w-9 shrink-0 place-items-center rounded-xl border border-shell-accent/60 bg-shell-accent/15">
              <svg viewBox="0 0 40 40" className="h-6 w-6" aria-hidden="true">
                <polygon points="8,15 11,5 17,12" fill="var(--color-shell-accent)" />
                <polygon points="32,15 29,5 23,12" fill="var(--color-shell-accent)" />
                <rect
                  x="7"
                  y="11"
                  width="26"
                  height="22"
                  rx="8"
                  fill="var(--color-shell-surface)"
                  stroke="var(--color-shell-accent)"
                  strokeWidth="2.2"
                />
                <text
                  x="20"
                  y="26"
                  textAnchor="middle"
                  fill="var(--color-shell-accent)"
                  fontFamily="var(--font-mono), monospace"
                  fontWeight="800"
                  fontSize="11"
                >
                  C4
                </text>
              </svg>
            </div>

            <div className={`min-w-0 flex-1 ${collapsed ? 'lg:hidden' : ''}`}>
              <div className="flex items-center gap-1.5">
                <span className="truncate text-[13px] font-extrabold tracking-tight text-shell-ink">
                  {tenantName}
                </span>
                <span className="shrink-0 rounded border border-shell-accent/35 bg-shell-accent/15 px-1.5 py-0.5 font-mono text-[9.5px] font-bold text-shell-accent">
                  NEKO
                </span>
              </div>
              {storefrontHref ? (
                <a
                  href={storefrontHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-0.5 flex items-center gap-1 truncate font-mono text-[11px] text-shell-ink-soft hover:text-shell-accent hover:underline"
                >
                  <span className="truncate">{tenantHost}</span>
                  <FaExternalLinkAlt className="h-2.5 w-2.5 shrink-0" aria-hidden />
                </a>
              ) : (
                <div className="truncate font-mono text-[11px] text-shell-muted">{tenantHost}</div>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={onToggleCollapsed}
            aria-label={collapsed ? 'Desplegar navegación' : 'Plegar navegación'}
            aria-expanded={!collapsed}
            className="hidden shrink-0 cursor-pointer rounded-lg p-1.5 text-shell-muted hover:bg-shell-raised hover:text-shell-ink lg:block"
          >
            <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <path d="M2 4h12M2 8h12M2 12h12" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
            </svg>
          </button>

          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar navegación"
            className="ml-auto shrink-0 cursor-pointer rounded-lg p-1.5 text-shell-muted hover:bg-shell-raised hover:text-shell-ink lg:hidden"
          >
            <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
            </svg>
          </button>
        </div>

        {/* Plan & Albums Status Pill */}
        {!collapsed && (planName || typeof albumsCount === 'number') && (
          <div className="px-3.5 pt-3">
            <div className="flex items-center justify-between rounded-xl border border-shell-line bg-shell-raised px-3 py-2 text-[11.5px]">
              <span className="flex items-center gap-1.5 font-semibold text-shell-ink">
                <span aria-hidden="true">🐾</span>
                <span className="truncate">Plan {planName || 'Base'}</span>
              </span>
              {typeof albumsCount === 'number' && (
                <span className="shrink-0 font-mono text-[11px] font-bold text-shell-accent">
                  {albumsCount} álbumes
                </span>
              )}
            </div>
          </div>
        )}

        {/* Navegación principal */}
        <nav className="flex-1 space-y-4 overflow-y-auto px-3 py-3.5">
          {/* Fuente del Catálogo */}
          <div>
            <div
              className={`px-2.5 pb-1.5 font-mono text-[10px] font-bold uppercase tracking-[0.08em] text-shell-muted ${
                collapsed ? 'lg:sr-only' : ''
              }`}
            >
              Fuente del Catálogo
            </div>
            <div className="space-y-1">
              <button
                type="button"
                onClick={() => handleSourceClick('drive')}
                aria-current={activeTab === 'drive' && isDriveSource ? 'page' : undefined}
                title={collapsed ? 'Google Drive' : undefined}
                className={`flex w-full cursor-pointer items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left text-[12.5px] transition-all ${
                  activeTab === 'drive' && isDriveSource
                    ? 'border border-shell-accent/35 bg-shell-accent/15 font-semibold text-shell-accent'
                    : isDriveSource
                      ? 'bg-shell-raised font-medium text-shell-ink'
                      : 'text-shell-ink-soft hover:bg-shell-raised hover:text-shell-ink'
                }`}
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  <FaGoogle className="h-3.5 w-3.5 shrink-0" aria-hidden />
                  <span className={`truncate ${collapsed ? 'lg:sr-only' : ''}`}>Google Drive</span>
                </span>
                {isDriveSource && driveConnected !== null && (
                  <span
                    className={`flex shrink-0 items-center gap-1 font-mono text-[10px] ${
                      collapsed ? 'lg:sr-only' : ''
                    } ${driveConnected ? 'text-shell-accent' : 'text-shell-warn'}`}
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
                title={collapsed ? 'Gestor Web' : undefined}
                className={`flex w-full cursor-pointer items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left text-[12.5px] transition-all ${
                  activeTab === 'drive' && !isDriveSource
                    ? 'border border-shell-accent/35 bg-shell-accent/15 font-semibold text-shell-accent'
                    : !isDriveSource
                      ? 'bg-shell-raised font-medium text-shell-ink'
                      : 'text-shell-ink-soft hover:bg-shell-raised hover:text-shell-ink'
                }`}
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  <FaFolderOpen className="h-3.5 w-3.5 shrink-0" aria-hidden />
                  <span className={`truncate ${collapsed ? 'lg:sr-only' : ''}`}>Gestor Web</span>
                </span>
                {!isDriveSource ? (
                  <span
                    className={`flex shrink-0 items-center gap-1 font-mono text-[10px] text-shell-accent ${
                      collapsed ? 'lg:sr-only' : ''
                    }`}
                  >
                    <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-shell-accent" />
                    activo
                  </span>
                ) : (
                  <span className={`font-mono text-[10px] text-shell-muted ${collapsed ? 'lg:sr-only' : ''}`}>
                    directo
                  </span>
                )}
              </button>
            </div>
          </div>

          {/* Personalizar Tienda */}
          <div>
            <div
              className={`px-2.5 pb-1.5 font-mono text-[10px] font-bold uppercase tracking-[0.08em] text-shell-muted ${
                collapsed ? 'lg:sr-only' : ''
              }`}
            >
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
                    title={collapsed ? item.label : undefined}
                    className={`flex w-full cursor-pointer items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-[12.5px] transition-colors ${
                      current
                        ? 'border border-shell-accent/35 bg-shell-accent/15 font-semibold text-shell-accent'
                        : 'text-shell-ink-soft hover:bg-shell-raised hover:text-shell-ink'
                    }`}
                  >
                    {item.icon}
                    <span className={`truncate ${collapsed ? 'lg:sr-only' : ''}`}>{item.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Actividad */}
          <div>
            <div
              className={`px-2.5 pb-1.5 font-mono text-[10px] font-bold uppercase tracking-[0.08em] text-shell-muted ${
                collapsed ? 'lg:sr-only' : ''
              }`}
            >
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
                    title={collapsed ? item.label : undefined}
                    className={`flex w-full cursor-pointer items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-[12.5px] transition-colors ${
                      current
                        ? 'border border-shell-accent/35 bg-shell-accent/15 font-semibold text-shell-accent'
                        : 'text-shell-ink-soft hover:bg-shell-raised hover:text-shell-ink'
                    }`}
                  >
                    {item.icon}
                    <span className={`truncate ${collapsed ? 'lg:sr-only' : ''}`}>{item.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </nav>

        {/* Bottom Quota Card */}
        <div
          className={`space-y-2 border-t border-shell-line px-3.5 py-3 ${
            collapsed ? 'lg:sr-only' : ''
          }`}
        >
          {hasQuota ? (
            <>
              <div className="flex items-center justify-between text-[11.5px]">
                <span className="flex items-center gap-1.5 font-medium text-shell-ink-soft">
                  <span aria-hidden="true">🐱</span>
                  <span>Catálogo</span>
                </span>
                <span className="font-mono text-[11px] font-bold tabular-nums text-shell-ink">
                  {photosCount?.toLocaleString('es-ES')} / {photosLimit?.toLocaleString('es-ES')}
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
            </>
          ) : (
            <div className="text-[11px] text-shell-muted">{badge}</div>
          )}
        </div>
      </aside>
    </>
  );
}
