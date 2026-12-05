'use client';

import { useState, useMemo, useEffect } from 'react';
import Image from 'next/image';
import {
  FaGoogle,
  FaCheckCircle,
  FaSearch,
  FaFolder,
  FaFolderOpen,
  FaImages,
  FaUndo,
  FaEdit,
  FaChevronRight,
  FaChevronDown,
  FaSave,
  FaTimesCircle,
  FaLayerGroup,
  FaExpandArrowsAlt,
  FaCompressArrowsAlt,
  FaUnlink,
  FaSync,
  FaImage,
  FaExclamationCircle,
} from 'react-icons/fa';
import { getDriveSessionStatus } from '@/lib/drive-session';

export interface AlbumItem {
  id: string;
  name: string;
  slug: string;
  path?: string;
  parent_id?: string | null;
  photosCount?: number;
  firstPhotoThumb?: string;
  coverPhotoUrl?: string;
  cover_photo_r2_key?: string | null;
}

interface DriveTabProps {
  integration: any;
  searchQuery: string;
  setSearchQuery: (q: string) => void;
  searchingFolders: boolean;
  folders: Array<{ id: string; name: string }>;
  selectedCatalogFolder: { id: string; name: string } | null;
  setSelectedCatalogFolder: (f: { id: string; name: string }) => void;
  selectedCoverFolder: { id: string; name: string } | null;
  setSelectedCoverFolder: (f: { id: string; name: string } | null) => void;
  savingFolders: boolean;
  onSearchFolders: () => void;
  onSaveFolders: () => void;
  albums: AlbumItem[];
  folderCovers: Record<string, string>;
  savedFolderCovers: Record<string, string>;
  hasPendingChanges: boolean;
  pendingCount: number;
  onSaveCoverChanges: () => Promise<void>;
  onDiscardCoverChanges: () => void;
  onResetCover: (albumId: string) => void;
  savingCovers: boolean;
  onOpenCoverSelector: (albumId: string) => void;
  onDisconnectDrive?: () => void;
  disconnectingDrive?: boolean;
  syncing?: boolean;
  cancellingSync?: boolean;
  syncProgress?: { processed: number; total: number; albums: number } | null;
  onSyncNow?: () => void;
  onCancelSync?: () => void;
  photosCount?: number;
}

interface TreeNode extends AlbumItem {
  children: TreeNode[];
  level: number;
  totalPhotosRecursive: number;
}

const btn =
  'inline-flex shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-shell-line-strong bg-shell-raised px-3 py-2 text-[12px] font-semibold text-shell-ink transition hover:opacity-85 disabled:cursor-not-allowed disabled:opacity-50';

const btnPrimary =
  'neko-btn-lime inline-flex shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-shell-accent px-4 py-2 text-[12px] disabled:cursor-not-allowed disabled:opacity-50';

const btnQuiet =
  'inline-flex shrink-0 cursor-pointer items-center justify-center gap-1 rounded-xl px-2.5 py-2 text-[12px] font-medium text-shell-danger transition hover:bg-shell-danger/10 disabled:cursor-not-allowed disabled:opacity-50';

const tagBase =
  'inline-flex shrink-0 items-center gap-1 rounded-lg border px-2 py-0.5 font-mono text-[10.5px] font-bold leading-tight';
const tagOk = `${tagBase} border-shell-accent/35 bg-shell-accent/15 text-shell-accent`;
const tagWarn = `${tagBase} border-shell-warn/35 bg-shell-warn/10 text-shell-warn`;
const tagDanger = `${tagBase} border-shell-danger/35 bg-shell-danger/10 text-shell-danger`;
const tagOff = `${tagBase} border-shell-line-strong bg-shell-raised text-shell-muted`;

export default function DriveTab({
  integration,
  searchQuery,
  setSearchQuery,
  searchingFolders,
  folders,
  selectedCatalogFolder,
  setSelectedCatalogFolder,
  selectedCoverFolder,
  setSelectedCoverFolder,
  savingFolders,
  onSearchFolders,
  onSaveFolders,
  albums = [],
  folderCovers = {},
  savedFolderCovers = {},
  hasPendingChanges = false,
  pendingCount = 0,
  onSaveCoverChanges,
  onDiscardCoverChanges,
  onResetCover,
  savingCovers,
  onOpenCoverSelector,
  onDisconnectDrive,
  disconnectingDrive = false,
  syncing = false,
  cancellingSync = false,
  syncProgress = null,
  onSyncNow,
  onCancelSync,
  photosCount,
}: DriveTabProps) {
  const [albumFilter, setAlbumFilter] = useState('');
  const [expandedFolderIds, setExpandedFolderIds] = useState<Set<string>>(new Set());

  const driveSession = integration?.is_connected
    ? getDriveSessionStatus(integration?.connected_at)
    : null;

  const { rootNodes, allNodeIds } = useMemo(() => {
    const nodeMap = new Map<string, TreeNode>();
    const allIds = new Set<string>();

    albums.forEach((a) => {
      nodeMap.set(a.id, {
        ...a,
        children: [],
        level: 0,
        totalPhotosRecursive: a.photosCount || 0,
      });
      allIds.add(a.id);
    });

    const roots: TreeNode[] = [];
    nodeMap.forEach((node) => {
      if (node.parent_id && nodeMap.has(node.parent_id)) {
        nodeMap.get(node.parent_id)!.children.push(node);
      } else {
        roots.push(node);
      }
    });

    const calcTotals = (node: TreeNode, level: number): number => {
      node.level = level;
      let sum = node.photosCount || 0;
      node.children.forEach((child) => {
        sum += calcTotals(child, level + 1);
      });
      node.totalPhotosRecursive = sum;
      return sum;
    };

    roots.forEach((r) => calcTotals(r, 0));
    return { rootNodes: roots, allNodeIds: allIds };
  }, [albums]);

  useEffect(() => {
    if (rootNodes.length > 0 && expandedFolderIds.size === 0) {
      setExpandedFolderIds(new Set(rootNodes.map((r) => r.id)));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rootNodes]);

  const toggleExpand = (id: string) => {
    setExpandedFolderIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const expandAll = () => setExpandedFolderIds(new Set(allNodeIds));
  const collapseAll = () => setExpandedFolderIds(new Set());

  const searchResults = useMemo(() => {
    if (!albumFilter.trim()) return null;
    const q = albumFilter.toLowerCase();
    return albums.filter(
      (a) =>
        a.name.toLowerCase().includes(q) ||
        (a.path || '').toLowerCase().includes(q) ||
        a.slug.toLowerCase().includes(q)
    );
  }, [albums, albumFilter]);

  const totalCatalogPhotos =
    typeof photosCount === 'number'
      ? photosCount
      : albums.reduce((sum, a) => sum + (a.photosCount || 0), 0);

  function renderTreeNode(node: TreeNode) {
    const customCover = folderCovers[node.id];
    const isChanged = folderCovers[node.id] !== savedFolderCovers[node.id];
    const displayCover = customCover || node.coverPhotoUrl || node.firstPhotoThumb;
    const hasChildren = node.children.length > 0;
    const isExpanded = expandedFolderIds.has(node.id);

    return (
      <div key={node.id}>
        <div
          className={`flex flex-col gap-2.5 border-b border-shell-line px-4 py-3 transition-colors sm:flex-row sm:items-center sm:justify-between ${
            isChanged ? 'bg-shell-raised' : 'hover:bg-shell-raised/45'
          }`}
        >
          <div className="flex min-w-0 flex-1 items-center gap-3">
            {hasChildren ? (
              <button
                type="button"
                onClick={() => toggleExpand(node.id)}
                className="flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-shell-line bg-shell-raised text-shell-ink-soft transition hover:border-shell-line-strong hover:text-shell-ink"
                aria-label={isExpanded ? 'Colapsar carpeta' : 'Expandir carpeta'}
                aria-expanded={isExpanded}
              >
                {isExpanded ? <FaChevronDown className="text-[10px]" /> : <FaChevronRight className="text-[10px]" />}
              </button>
            ) : (
              <span className="h-7 w-7 shrink-0 rounded-lg border border-shell-line bg-shell-raised/40 opacity-40" />
            )}

            <button
              type="button"
              onClick={() => onOpenCoverSelector(node.id)}
              title="Clic para cambiar portada"
              className="relative flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center overflow-hidden rounded-xl border border-shell-line-strong bg-shell-bg transition-transform hover:scale-105"
            >
              {displayCover ? (
                <Image
                  src={displayCover}
                  alt={node.name}
                  fill
                  unoptimized
                  className="object-cover"
                />
              ) : (
                <FaImages className="text-[13px] text-shell-muted" aria-hidden />
              )}
            </button>

            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                {hasChildren ? (
                  isExpanded ? (
                    <FaFolderOpen className="shrink-0 text-[11px] text-shell-accent" aria-hidden />
                  ) : (
                    <FaFolder className="shrink-0 text-[11px] text-shell-accent" aria-hidden />
                  )
                ) : (
                  <FaFolder className="shrink-0 text-[11px] text-shell-muted" aria-hidden />
                )}
                <span className="truncate font-mono text-[12.5px] font-bold text-shell-ink">
                  {node.name}
                </span>

                {customCover ? (
                  <span className={tagWarn}>Personalizada</span>
                ) : node.photosCount && node.photosCount > 0 ? (
                  <span className={tagOff}>1ra Foto</span>
                ) : null}

                {isChanged && <span className={tagDanger}>Sin guardar</span>}
              </div>

              <div className="mt-0.5 flex flex-wrap items-center gap-2 font-mono text-[11px] text-shell-muted">
                <span className="max-w-xs truncate">{node.path || node.slug}</span>
                <span aria-hidden>·</span>
                <span className="tabular-nums text-shell-ink-soft">{node.photosCount || 0} fotos directas</span>
                {hasChildren && (
                  <>
                    <span aria-hidden>·</span>
                    <span className="tabular-nums text-shell-accent">
                      {node.children.length} subcarpetas ({node.totalPhotosRecursive} total)
                    </span>
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2 self-end pl-10 sm:self-auto sm:pl-0">
            <button
              type="button"
              onClick={() => onOpenCoverSelector(node.id)}
              className={btn}
            >
              <FaEdit className="text-[10px] text-shell-accent" aria-hidden />
              <span>{customCover ? 'Cambiar portada' : 'Elegir portada'}</span>
            </button>

            {customCover && (
              <button
                type="button"
                onClick={() => onResetCover(node.id)}
                title="Restablecer a la primera foto del álbum"
                className={btnQuiet}
              >
                <FaUndo className="text-[9px]" aria-hidden />
                <span>Por defecto</span>
              </button>
            )}
          </div>
        </div>

        {hasChildren && isExpanded && (
          <div className="ml-4 border-l border-shell-line pl-1 sm:ml-6">
            {node.children.map((child) => renderTreeNode(child))}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Hero Title & Workflow Intro */}
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <div className="mb-2 inline-flex items-center gap-2 rounded-full border border-shell-accent/35 bg-shell-accent/15 px-3 py-1 font-mono text-[11px] font-bold text-shell-accent">
            <span aria-hidden="true">🐱</span>
            <span>FLUJO AUTOMÁTICO DRIVE → CATÁLOGO WEB</span>
          </div>
          <h1 className="text-[22px] font-extrabold tracking-tight text-shell-ink sm:text-[26px]">
            Sincronización con Google Drive
          </h1>
          <p className="mt-1 max-w-2xl text-[13px] leading-relaxed text-shell-ink-soft">
            Vincula tu cuenta, elige la carpeta del catálogo y tus portadas. Tu tienda web replica la estructura automáticamente en solo lectura.
          </p>
        </div>

        <div className="neko-card flex shrink-0 items-center gap-2 rounded-xl px-3.5 py-2 font-mono text-[11px] text-shell-ink-soft">
          <span className="text-shell-accent" aria-hidden="true">●</span>
          <span>Solo lectura · 0 riesgo en tu Drive</span>
        </div>
      </div>

      {/* ---------- Guided 3-Step Pipeline Cards ---------- */}
      <section aria-label="Configuración de Google Drive en 3 pasos">
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
          {/* PASO 01 · CUENTA GOOGLE */}
          <div
            className={`neko-card flex flex-col justify-between rounded-2xl p-5 ${
              driveSession?.expired ? 'border-shell-warn/60' : ''
            }`}
          >
            <div>
              <div className="mb-4 flex items-center justify-between gap-2">
                <span className={tagOk}>PASO 01 · CUENTA</span>
                {integration?.is_connected ? (
                  <span
                    className={`inline-flex items-center gap-1 text-[11.5px] font-semibold ${
                      driveSession?.expired ? 'text-shell-warn' : 'text-shell-accent'
                    }`}
                  >
                    {driveSession?.expired ? (
                      <>
                        <FaExclamationCircle className="text-[12px]" aria-hidden />
                        <span>Sesión vencida</span>
                      </>
                    ) : (
                      <>
                        <FaCheckCircle className="text-[12px]" aria-hidden />
                        <span>Vinculada</span>
                      </>
                    )}
                  </span>
                ) : (
                  <span className={tagDanger}>Desconectada</span>
                )}
              </div>

              <h2 className="text-[15px] font-bold text-shell-ink">Conectar Google Drive</h2>
              <p className="mt-1 mb-4 text-[12px] leading-relaxed text-shell-ink-soft">
                Acceso seguro de solo lectura: c4talogo nunca edita ni borra tus archivos.
              </p>

              {integration?.is_connected ? (
                <div className="space-y-3 rounded-xl border border-shell-line bg-shell-raised p-3.5">
                  <div className="flex items-center gap-3">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-shell-accent/40 bg-shell-accent/15 text-sm font-bold text-shell-accent">
                      🐱
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-mono text-[12px] font-bold text-shell-ink">
                        {integration.google_email}
                      </p>
                      <p className="text-[11px] text-shell-muted">Permiso: drive.readonly</p>
                    </div>
                  </div>

                  {driveSession && (
                    <div className="border-t border-shell-line pt-2.5">
                      <div className="mb-1.5 flex items-center justify-between text-[11px]">
                        <span className="text-shell-ink-soft">Vigencia de sesión (7 días)</span>
                        <span
                          className={`font-mono font-bold ${
                            driveSession.expired
                              ? 'text-shell-danger'
                              : driveSession.warning
                                ? 'text-shell-warn'
                                : 'text-shell-accent'
                          }`}
                        >
                          {driveSession.expired
                            ? 'Expirada'
                            : `${driveSession.shortLabel} restantes`}
                        </span>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-shell-bg">
                        <div
                          className={`h-full rounded-full transition-all ${
                            driveSession.expired
                              ? 'bg-shell-danger'
                              : driveSession.warning
                                ? 'bg-shell-warn'
                                : 'bg-shell-accent'
                          }`}
                          style={{ width: `${driveSession.progressPercent}%` }}
                        />
                      </div>
                      <p className="mt-1.5 font-mono text-[10px] text-shell-muted">
                        Vence:{' '}
                        {new Date(driveSession.expiresAtIso).toLocaleDateString('es-ES', {
                          day: 'numeric',
                          month: 'short',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </p>
                    </div>
                  )}
                </div>
              ) : (
                <div className="space-y-3 rounded-xl border border-shell-line bg-shell-raised p-4 text-center">
                  <span className="block text-2xl" aria-hidden="true">😿</span>
                  <p className="text-[12.5px] font-semibold text-shell-ink">Cuenta sin vincular</p>
                  <p className="text-[11.5px] text-shell-ink-soft">
                    {integration?.catalog_folder_id
                      ? `Tu carpeta "${integration.catalog_folder_name || 'Catálogo'}" sigue guardada. Reconecta para continuar.`
                      : 'Conecta tu cuenta Google para leer las carpetas de tu catálogo.'}
                  </p>
                  <a href="/api/auth/google" className={`${btnPrimary} w-full`}>
                    <FaGoogle className="text-[11px]" aria-hidden />
                    <span>Conectar con Google Drive</span>
                  </a>
                </div>
              )}
            </div>

            {integration?.is_connected && (
              <div className="mt-4 flex flex-wrap items-center gap-1.5 border-t border-shell-line pt-3.5">
                <a
                  href="/api/auth/google"
                  title="Renueva los 7 días con tu cuenta actual conservando tus carpetas elegidas"
                  className="inline-flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-shell-accent/40 bg-shell-accent/15 px-3 py-2 text-[11.5px] font-bold text-shell-accent transition hover:opacity-90"
                >
                  <FaSync className="text-[10px]" aria-hidden />
                  <span>Reconectar</span>
                </a>
                <a href="/api/auth/google" className={btn}>
                  Cambiar cuenta
                </a>
                {onDisconnectDrive && (
                  <button
                    type="button"
                    onClick={onDisconnectDrive}
                    disabled={disconnectingDrive}
                    className={btnQuiet}
                    title="Revocar acceso en Google y desvincular cuenta"
                  >
                    <FaUnlink className="text-[10px]" aria-hidden />
                    <span>{disconnectingDrive ? '...' : 'Desvincular'}</span>
                  </button>
                )}
              </div>
            )}
          </div>

          {/* PASO 02 · CARPETA DEL CATÁLOGO */}
          <div className="neko-card flex flex-col justify-between rounded-2xl p-5">
            <div>
              <div className="mb-4 flex items-center justify-between gap-2">
                <span className={tagOk}>PASO 02 · CATÁLOGO</span>
                {selectedCatalogFolder ? (
                  <span className="inline-flex items-center gap-1 text-[11.5px] font-semibold text-shell-accent">
                    <FaFolderOpen className="text-[12px]" aria-hidden />
                    <span>Listo</span>
                  </span>
                ) : (
                  <span className={tagWarn}>Pendiente</span>
                )}
              </div>

              <h2 className="text-[15px] font-bold text-shell-ink">Carpeta del Catálogo</h2>
              <p className="mt-1 mb-3 text-[12px] leading-relaxed text-shell-ink-soft">
                Cada subcarpeta dentro de esta ruta se convierte en un álbum visible en tu tienda.
              </p>

              {/* Buscador en Google Drive */}
              <div className="mb-3 flex gap-2">
                <div className="relative flex-1">
                  <FaSearch
                    className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[11px] text-shell-muted"
                    aria-hidden
                  />
                  <input
                    type="text"
                    aria-label="Buscar carpeta en Google Drive"
                    placeholder="Nombre de tu carpeta en Drive..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && onSearchFolders()}
                    className="w-full rounded-xl border border-shell-line-strong bg-shell-raised py-2 pl-8 pr-3 text-[12px] text-shell-ink placeholder:text-shell-muted focus:outline-none focus:ring-2 focus:ring-shell-accent/60"
                  />
                </div>
                <button
                  type="button"
                  onClick={onSearchFolders}
                  disabled={searchingFolders}
                  className={btn}
                >
                  {searchingFolders ? 'Buscando...' : 'Buscar'}
                </button>
              </div>

              {/* Resultados de Drive (permite marcar Catálogo y Portadas) */}
              {folders.length > 0 ? (
                <div className="max-h-40 space-y-1.5 overflow-y-auto pr-1">
                  {folders.map((f) => {
                    const isCatalog = selectedCatalogFolder?.id === f.id;
                    const isCover = selectedCoverFolder?.id === f.id;
                    return (
                      <div
                        key={f.id}
                        className={`flex flex-wrap items-center justify-between gap-1.5 rounded-xl border px-2.5 py-2 text-[11.5px] transition ${
                          isCatalog
                            ? 'border-shell-accent/40 bg-shell-accent/15'
                            : 'border-shell-line bg-shell-raised'
                        }`}
                      >
                        <div className="flex min-w-0 flex-1 items-center gap-1.5">
                          <FaFolder
                            className={`shrink-0 text-[11px] ${
                              isCatalog || isCover ? 'text-shell-accent' : 'text-shell-muted'
                            }`}
                            aria-hidden
                          />
                          <span className="truncate font-mono font-semibold text-shell-ink">
                            {f.name}
                          </span>
                        </div>
                        <div className="flex shrink-0 items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setSelectedCatalogFolder(f)}
                            aria-pressed={isCatalog}
                            className={`cursor-pointer rounded-lg border px-2 py-1 text-[10.5px] font-bold transition ${
                              isCatalog
                                ? 'border-shell-accent bg-shell-accent text-shell-accent-ink'
                                : 'border-shell-line-strong bg-shell-surface text-shell-ink hover:border-shell-accent/50'
                            }`}
                          >
                            {isCatalog ? 'Catálogo ✓' : 'Catálogo'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setSelectedCoverFolder(f)}
                            aria-pressed={isCover}
                            className={`cursor-pointer rounded-lg border px-2 py-1 text-[10.5px] font-bold transition ${
                              isCover
                                ? 'border-shell-warn bg-shell-warn text-shell-accent-ink'
                                : 'border-shell-line-strong bg-shell-surface text-shell-ink-soft hover:border-shell-warn/50'
                            }`}
                          >
                            {isCover ? 'Portadas ✓' : 'Portadas'}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="rounded-xl border border-dashed border-shell-line bg-shell-raised/40 px-3 py-4 text-center text-[11.5px] text-shell-muted">
                  Presiona <strong className="text-shell-ink-soft">Buscar</strong> para listar tus carpetas de Drive y elegir Catálogo / Portadas.
                </div>
              )}
            </div>

            <div className="mt-4 flex items-center justify-between gap-2 border-t border-shell-line pt-3 text-[11.5px]">
              <span className="text-shell-ink-soft">Seleccionada:</span>
              {selectedCatalogFolder ? (
                <span className="truncate font-mono font-bold text-shell-accent">
                  {selectedCatalogFolder.name}
                </span>
              ) : (
                <span className="text-shell-muted">Ninguna todavía</span>
              )}
            </div>
          </div>

          {/* PASO 03 · CARPETA DE PORTADAS */}
          <div className="neko-card flex flex-col justify-between rounded-2xl p-5">
            <div>
              <div className="mb-4 flex items-center justify-between gap-2">
                <span className={tagWarn}>PASO 03 · PORTADAS</span>
                <span className="inline-flex items-center gap-1 text-[11.5px] font-semibold text-shell-warn">
                  <FaImage className="text-[12px]" aria-hidden />
                  <span>Opcional</span>
                </span>
              </div>

              <h2 className="text-[15px] font-bold text-shell-ink">Carpeta de Portadas</h2>
              <p className="mt-1 mb-4 text-[12px] leading-relaxed text-shell-ink-soft">
                Asigna carátulas personalizadas por nombre de álbum, o usa la primera foto automáticamente.
              </p>

              {selectedCoverFolder ? (
                <div className="space-y-2.5 rounded-xl border border-shell-line bg-shell-raised p-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-shell-warn/40 bg-shell-warn/10 text-shell-warn">
                        <FaImages className="text-[13px]" aria-hidden />
                      </div>
                      <div className="min-w-0">
                        <p className="truncate font-mono text-[12px] font-bold text-shell-ink">
                          {selectedCoverFolder.name}
                        </p>
                        <p className="font-mono text-[10px] text-shell-muted">
                          ID: {selectedCoverFolder.id.slice(0, 10)}...
                        </p>
                      </div>
                    </div>
                    <span className={tagWarn}>Activa</span>
                  </div>
                  <p className="text-[11px] text-shell-ink-soft">
                    🐾 Emparejamiento automático activo con tus álbumes.
                  </p>
                </div>
              ) : (
                <div className="space-y-2 rounded-xl border border-shell-line bg-shell-raised p-4 text-center">
                  <p className="text-[12.5px] font-semibold text-shell-ink">Modo portada automática</p>
                  <p className="text-[11.5px] text-shell-ink-soft">
                    Cada álbum mostrará su primera foto interna. Para elegir una carpeta dedicada, búscala en el Paso 02 y pulsa <strong className="text-shell-ink">Portadas</strong>.
                  </p>
                </div>
              )}
            </div>

            <div className="mt-4 flex items-center justify-between gap-2 border-t border-shell-line pt-3.5 text-[11.5px]">
              {selectedCoverFolder ? (
                <>
                  <span className="text-shell-muted">Marcada desde Paso 02</span>
                  <button
                    type="button"
                    onClick={() => setSelectedCoverFolder(null)}
                    className={btnQuiet}
                    aria-label="Quitar la carpeta de portadas"
                  >
                    Quitar
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={onSearchFolders}
                  disabled={searchingFolders || !integration?.is_connected}
                  className={`${btn} w-full`}
                >
                  <FaSearch className="text-[10px]" aria-hidden />
                  <span>{searchingFolders ? 'Buscando...' : 'Buscar carpeta en Drive'}</span>
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Barra de Comando Unificada: Guardar Carpetas + Sincronizar */}
        <div className="neko-card mt-5 flex flex-col justify-between gap-4 rounded-2xl p-4 sm:flex-row sm:items-center sm:px-6">
          <div className="flex min-w-0 items-center gap-3.5">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-shell-accent/35 bg-shell-accent/15 text-lg">
              🐾
            </div>
            <div className="min-w-0">
              <h3 className="text-[13.5px] font-bold text-shell-ink">
                Guardar selección y sincronizar estructura
              </h3>
              <p className="truncate text-[12px] text-shell-ink-soft">
                Catálogo:{' '}
                <span className="font-mono font-semibold text-shell-ink">
                  {selectedCatalogFolder?.name || 'Sin elegir'}
                </span>{' '}
                · Portadas:{' '}
                <span className="font-mono font-semibold text-shell-ink">
                  {selectedCoverFolder?.name || 'Automática (1ra foto)'}
                </span>
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onSaveFolders}
              disabled={savingFolders || !selectedCatalogFolder}
              className={btn}
            >
              <FaSave className="text-[11px] text-shell-accent" aria-hidden />
              <span>{savingFolders ? 'Guardando...' : 'Guardar carpetas'}</span>
            </button>

            {onSyncNow && (
              <button
                type="button"
                onClick={onSyncNow}
                disabled={syncing || !integration?.is_connected || !integration?.catalog_folder_id}
                className={btnPrimary}
              >
                <FaSync className={`text-[11px] ${syncing ? 'animate-spin' : ''}`} aria-hidden />
                <span>
                  {syncing
                    ? syncProgress && syncProgress.processed > 0
                      ? `Sincronizando (${syncProgress.processed})…`
                      : syncProgress && (syncProgress.total > 0 || syncProgress.albums > 0)
                        ? `Verificando (${syncProgress.total} / ${syncProgress.albums} áls.)…`
                        : 'Sincronizando…'
                    : 'Sincronizar catálogo'}
                </span>
              </button>
            )}
          </div>
        </div>

        {/* Consola de Progreso en Vivo */}
        {syncing && (
          <div className="neko-card mt-4 space-y-2.5 rounded-2xl border border-shell-accent/60 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[12px]">
              <span className="flex items-center gap-2 font-bold text-shell-accent">
                <span aria-hidden="true">🐈</span>
                <span>
                  {syncProgress && syncProgress.processed > 0
                    ? `Subiendo fotos nuevas a Cloudflare R2 (${syncProgress.processed} procesadas)...`
                    : syncProgress && (syncProgress.total > 0 || syncProgress.albums > 0)
                      ? `Verificando árbol en Google Drive: ${syncProgress.total} fotos en ${syncProgress.albums} álbumes...`
                      : 'Conectando con Google Drive (solo lectura)...'}
                </span>
              </span>
              {onCancelSync && (
                <button
                  type="button"
                  onClick={onCancelSync}
                  disabled={cancellingSync}
                  className={btnQuiet}
                >
                  {cancellingSync ? 'Cancelando…' : 'Cancelar'}
                </button>
              )}
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-shell-raised">
              <div
                className="h-full animate-pulse rounded-full bg-shell-accent transition-all duration-300"
                style={{
                  width:
                    syncProgress && syncProgress.total > 0
                      ? '75%'
                      : '28%',
                }}
              />
            </div>
          </div>
        )}
      </section>

      {/* ---------- 4. Explorador de Estructura Sincronizada ---------- */}
      <section
        aria-label="Estructura sincronizada de carpetas y portadas"
        className="neko-card overflow-hidden rounded-2xl"
      >
        <div className="flex flex-col justify-between gap-4 border-b border-shell-line p-5 md:flex-row md:items-center">
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h2 className="text-[16px] font-bold text-shell-ink">
                Estructura Sincronizada de Drive
              </h2>
              <span className={tagOk}>✓ {albums.length} álbumes</span>
              {hasPendingChanges ? (
                <button
                  type="button"
                  onClick={onSaveCoverChanges}
                  disabled={savingCovers}
                  className={btnPrimary}
                >
                  <FaSave className="text-[10px]" aria-hidden />
                  <span>{savingCovers ? 'Guardando...' : `Guardar portadas (${pendingCount})`}</span>
                </button>
              ) : (
                <span className={tagOff}>Portadas al día</span>
              )}
            </div>
            <p className="mt-1 text-[12px] text-shell-ink-soft">
              Generado desde tu Google Drive. Haz clic en <strong className="text-shell-ink">Cambiar portada</strong> para personalizar cualquier álbum.
            </p>
          </div>

          {albums.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative flex-1 sm:w-64">
                <FaSearch
                  className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[11px] text-shell-muted"
                  aria-hidden
                />
                <input
                  type="text"
                  aria-label="Filtrar álbum por nombre o subcarpeta"
                  placeholder="Filtrar álbum o subcarpeta..."
                  value={albumFilter}
                  onChange={(e) => setAlbumFilter(e.target.value)}
                  className="w-full rounded-xl border border-shell-line-strong bg-shell-raised py-2 pl-8 pr-8 text-[12px] text-shell-ink placeholder:text-shell-muted focus:outline-none focus:ring-2 focus:ring-shell-accent/60"
                />
                {albumFilter && (
                  <button
                    type="button"
                    onClick={() => setAlbumFilter('')}
                    aria-label="Limpiar filtro de álbumes"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 cursor-pointer text-[11px] text-shell-muted hover:text-shell-ink"
                  >
                    <FaTimesCircle aria-hidden />
                  </button>
                )}
              </div>

              {!albumFilter && (
                <>
                  <button type="button" onClick={expandAll} className={btn}>
                    <FaExpandArrowsAlt className="text-[10px]" aria-hidden />
                    <span>Expandir todo</span>
                  </button>
                  <button type="button" onClick={collapseAll} className={btn}>
                    <FaCompressArrowsAlt className="text-[10px]" aria-hidden />
                    <span>Colapsar todo</span>
                  </button>
                </>
              )}
            </div>
          )}
        </div>

        {/* Banner Sticky de Cambios Pendientes */}
        {hasPendingChanges && (
          <div className="sticky top-14 z-10 flex flex-col gap-2 border-b border-shell-warn/40 bg-shell-raised px-5 py-2.5 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex min-w-0 items-center gap-2">
              <FaLayerGroup className="shrink-0 text-[11px] text-shell-warn" aria-hidden />
              <span className="text-[12.5px] font-semibold text-shell-ink">
                {pendingCount} cambio(s) de portada sin guardar
              </span>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                onClick={onDiscardCoverChanges}
                disabled={savingCovers}
                className={btn}
              >
                Descartar
              </button>
              <button
                type="button"
                onClick={onSaveCoverChanges}
                disabled={savingCovers}
                className={btnPrimary}
              >
                <FaSave className="text-[10px]" aria-hidden />
                <span>{savingCovers ? 'Guardando...' : 'Guardar cambios'}</span>
              </button>
            </div>
          </div>
        )}

        {/* Root Folder Summary Banner */}
        {albums.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-shell-line bg-shell-raised px-5 py-2.5 text-[12px]">
            <div className="flex flex-wrap items-center gap-2">
              <FaFolderOpen className="text-shell-accent" aria-hidden />
              <span className="font-mono font-bold text-shell-ink">
                {integration?.catalog_folder_name || 'Catálogo Principal'}
              </span>
              <span className="font-mono text-[11px] text-shell-muted">
                · {albums.length} carpetas · {totalCatalogPhotos.toLocaleString('es-ES')} fotos total
              </span>
            </div>
            <span className="font-mono text-[11px] text-shell-ink-soft">Auto-sync activo 🐾</span>
          </div>
        )}

        {/* Tree or Search Results */}
        {albums.length === 0 ? (
          <div className="px-4 py-12 text-center">
            <FaFolderOpen className="mx-auto mb-2 text-2xl text-shell-muted" aria-hidden />
            <p className="text-[13px] font-semibold text-shell-ink">
              Aún no se han cargado álbumes
            </p>
            <p className="mx-auto mt-1 max-w-[54ch] text-[12px] text-shell-muted">
              Elegí tu carpeta principal en el Paso 02 y presioná{' '}
              <strong className="text-shell-ink-soft">&quot;Sincronizar catálogo&quot;</strong> para importar carpetas y fotos.
            </p>
          </div>
        ) : searchResults ? (
          searchResults.length === 0 ? (
            <div className="px-4 py-10 text-center text-[12.5px] text-shell-muted">
              No hay álbumes que coincidan con &quot;{albumFilter}&quot;.
            </div>
          ) : (
            <div className="md:max-h-[550px] md:overflow-y-auto">
              {searchResults.map((album) => {
                const customCover = folderCovers[album.id];
                const isChanged = folderCovers[album.id] !== savedFolderCovers[album.id];
                const displayCover = customCover || album.coverPhotoUrl || album.firstPhotoThumb;
                return (
                  <div
                    key={album.id}
                    className={`flex flex-col gap-2.5 border-b border-shell-line px-4 py-3 transition-colors last:border-b-0 sm:flex-row sm:items-center sm:justify-between ${
                      isChanged ? 'bg-shell-raised' : 'hover:bg-shell-raised/45'
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <button
                        type="button"
                        onClick={() => onOpenCoverSelector(album.id)}
                        className="relative flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center overflow-hidden rounded-xl border border-shell-line-strong bg-shell-bg"
                      >
                        {displayCover ? (
                          <Image src={displayCover} alt={album.name} fill unoptimized className="object-cover" />
                        ) : (
                          <FaImages className="text-[13px] text-shell-muted" aria-hidden />
                        )}
                      </button>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="truncate font-mono text-[12.5px] font-bold text-shell-ink">
                            {album.name}
                          </span>
                          {customCover ? <span className={tagWarn}>Personalizada</span> : null}
                          {isChanged ? <span className={tagDanger}>Sin guardar</span> : null}
                        </div>
                        <p className="mt-0.5 truncate font-mono text-[11px] text-shell-muted">
                          {album.path || album.slug} · {album.photosCount || 0} fotos
                        </p>
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-2 self-end sm:self-auto">
                      <button type="button" onClick={() => onOpenCoverSelector(album.id)} className={btn}>
                        <FaEdit className="text-[10px] text-shell-accent" aria-hidden />
                        <span>{customCover ? 'Cambiar portada' : 'Elegir portada'}</span>
                      </button>
                      {customCover && (
                        <button type="button" onClick={() => onResetCover(album.id)} className={btnQuiet}>
                          <FaUndo className="text-[9px]" aria-hidden />
                          <span>Por defecto</span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )
        ) : (
          <div className="md:max-h-[600px] md:overflow-y-auto">
            {rootNodes.map((root) => renderTreeNode(root))}
          </div>
        )}
      </section>
    </div>
  );
}
