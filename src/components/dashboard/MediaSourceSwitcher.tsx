'use client';

import { FaGoogle, FaFolderOpen, FaLock, FaExchangeAlt } from 'react-icons/fa';

interface MediaSourceSwitcherProps {
  currentSource: 'drive' | 'internal';
  switching: boolean;
  hasInternalContent: boolean;
  onSelectSource: (target: 'drive' | 'internal') => void;
}

/**
 * Selector de fuente de catálogo en la pestaña Fuente (Google Drive vs Gestor Web).
 * Cumple estrictamente con los tokens de diseño `--color-shell-*`.
 */
export default function MediaSourceSwitcher({
  currentSource,
  switching,
  hasInternalContent,
  onSelectSource,
}: MediaSourceSwitcherProps) {
  const isDrive = currentSource === 'drive';
  const isInternal = currentSource === 'internal';
  const driveBlocked = isInternal && hasInternalContent;

  return (
    <section
      aria-labelledby="media-source-heading"
      className="mb-7 rounded-lg border border-shell-line bg-shell-surface p-4"
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2
            id="media-source-heading"
            className="flex items-center gap-2 text-[12px] font-bold uppercase tracking-[0.08em] text-shell-muted"
          >
            <FaExchangeAlt className="text-shell-accent" aria-hidden="true" />
            <span>Fuente del catálogo</span>
          </h2>
          <p className="mt-1 text-[12.5px] text-shell-ink-soft">
            Elige cómo administras tus carpetas y fotos: sincronizando desde tu Google Drive o directamente desde este panel web.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {/* Opción 1: Google Drive */}
        <button
          type="button"
          disabled={switching || isDrive}
          onClick={() => onSelectSource('drive')}
          className={`flex flex-col items-start gap-2 rounded-lg border p-3.5 text-left transition cursor-pointer disabled:cursor-default ${
            isDrive
              ? 'border-shell-accent bg-shell-raised'
              : driveBlocked
                ? 'border-shell-line bg-shell-bg/60 opacity-80 hover:border-shell-warn/60 cursor-pointer'
                : 'border-shell-line bg-shell-bg hover:border-shell-line-strong hover:bg-shell-raised/60'
          }`}
        >
          <div className="flex w-full items-center justify-between gap-2">
            <span className="flex items-center gap-2 text-[13.5px] font-semibold text-shell-ink">
              <FaGoogle className={isDrive ? 'text-shell-accent' : 'text-shell-muted'} aria-hidden="true" />
              <span>Google Drive</span>
            </span>
            {isDrive ? (
              <span className="rounded border border-shell-accent/40 bg-shell-accent/15 px-2 py-0.5 text-[10.5px] font-semibold text-shell-accent">
                Activa
              </span>
            ) : driveBlocked ? (
              <span className="flex items-center gap-1 rounded border border-shell-warn/40 bg-shell-warn/10 px-2 py-0.5 text-[10.5px] font-semibold text-shell-warn">
                <FaLock className="text-[9px]" aria-hidden="true" />
                <span>Bloqueado</span>
              </span>
            ) : (
              <span className="text-[11px] font-medium text-shell-accent">Usar Drive →</span>
            )}
          </div>
          <p className="text-[12px] leading-relaxed text-shell-ink-soft">
            {driveBlocked
              ? 'Vacía tus carpetas o fotos del Gestor Web antes de cambiar a Google Drive (Drive no permite migrar archivos desde la web).'
              : 'Conecta tu cuenta en modo lectura y organiza tus carpetas desde Google Drive.'}
          </p>
        </button>

        {/* Opción 2: Gestor Web Interno */}
        <button
          type="button"
          disabled={switching || isInternal}
          onClick={() => onSelectSource('internal')}
          className={`flex flex-col items-start gap-2 rounded-lg border p-3.5 text-left transition cursor-pointer disabled:cursor-default ${
            isInternal
              ? 'border-shell-accent bg-shell-raised'
              : 'border-shell-line bg-shell-bg hover:border-shell-line-strong hover:bg-shell-raised/60'
          }`}
        >
          <div className="flex w-full items-center justify-between gap-2">
            <span className="flex items-center gap-2 text-[13.5px] font-semibold text-shell-ink">
              <FaFolderOpen className={isInternal ? 'text-shell-accent' : 'text-shell-muted'} aria-hidden="true" />
              <span>Gestor Web</span>
            </span>
            {isInternal ? (
              <span className="rounded border border-shell-accent/40 bg-shell-accent/15 px-2 py-0.5 text-[10.5px] font-semibold text-shell-accent">
                Activa
              </span>
            ) : (
              <span className="text-[11px] font-medium text-shell-accent">Cambiar a Web →</span>
            )}
          </div>
          <p className="text-[12px] leading-relaxed text-shell-ink-soft">
            Crea carpetas, arrastra o sube fotos desde tu PC o celular y reemplaza imágenes sin usar Google Drive.
          </p>
        </button>
      </div>
    </section>
  );
}
