'use client';

import { FaCrown, FaExternalLinkAlt, FaSignOutAlt, FaKey } from 'react-icons/fa';

interface DashboardHeaderProps {
  tenant: any;
  plan: any;
  baseDomain: string;
  onSignOut: () => void;
  onOpenSecurityModal: () => void;
}

const actionCls =
  'inline-flex cursor-pointer items-center gap-1.5 rounded-xl border px-3 py-1.5 text-[12px] font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-shell-accent/60';

export default function DashboardHeader({
  tenant,
  plan,
  baseDomain,
  onSignOut,
  onOpenSecurityModal,
}: DashboardHeaderProps) {
  const isCustomDomainActive = Boolean(tenant?.custom_domain && tenant?.custom_domain_enabled);
  const storefrontUrl = isCustomDomainActive
    ? `https://${tenant.custom_domain}`
    : tenant
      ? `https://${tenant.subdomain}.${baseDomain}`
      : '#';
  const displayUrl = isCustomDomainActive
    ? tenant.custom_domain
    : tenant
      ? `${tenant.subdomain}.${baseDomain}`
      : '';

  return (
    <header className="border-b border-shell-line bg-shell-surface">
      <div className="mx-auto flex h-14 w-full max-w-[1140px] items-center justify-between gap-3 px-4 sm:px-6">
        <div className="flex min-w-0 items-center gap-3">
          <div className="grid h-8 w-8 shrink-0 place-items-center rounded-xl border border-shell-accent/40 bg-shell-accent/15 font-mono text-[11px] font-extrabold tracking-wider text-shell-accent">
            C4
          </div>

          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="truncate text-[13px] font-bold tracking-tight text-shell-ink">
                {tenant?.name || 'Mi Tienda'}
              </span>
              <span className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-shell-line bg-shell-raised px-2 py-0.5 font-mono text-[10px] font-semibold text-shell-accent">
                <FaCrown className="text-[9px]" aria-hidden="true" />
                <span>{plan?.name || 'Gratuito'}</span>
              </span>
            </div>

            <div className="mt-0.5 flex items-center gap-2">
              <a
                href={storefrontUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="group inline-flex items-center gap-1.5 truncate font-mono text-[11px] text-shell-ink-soft transition-colors hover:text-shell-accent"
                title={
                  isCustomDomainActive
                    ? `Dominio Personalizado: ${tenant.custom_domain}`
                    : `Subdominio: ${tenant?.subdomain}.${baseDomain}`
                }
              >
                <span className="truncate">{displayUrl}</span>
                <FaExternalLinkAlt
                  className="text-[9px] text-shell-muted transition-colors group-hover:text-shell-accent"
                  aria-hidden="true"
                />
              </a>
              {isCustomDomainActive && (
                <span className="hidden rounded border border-shell-accent/35 bg-shell-accent/10 px-1.5 py-0.5 font-mono text-[9px] font-bold tracking-[0.08em] text-shell-accent sm:inline-block">
                  DOMINIO PROPIO
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={onOpenSecurityModal}
            className={`${actionCls} border-shell-line bg-shell-raised text-shell-ink-soft hover:border-shell-line-strong hover:text-shell-ink`}
            title="Asignar o cambiar contraseña de acceso"
          >
            <FaKey className="text-[10px] text-shell-accent" aria-hidden="true" />
            <span className="hidden sm:inline">Contraseña</span>
          </button>

          <button
            type="button"
            onClick={onSignOut}
            className={`${actionCls} border-transparent text-shell-ink-soft hover:border-shell-danger/40 hover:bg-shell-danger/10 hover:text-shell-danger`}
          >
            <FaSignOutAlt className="text-xs" aria-hidden="true" />
            <span className="hidden sm:inline">Cerrar Sesión</span>
          </button>
        </div>
      </div>
    </header>
  );
}
