'use client';

import { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { useDropzone } from 'react-dropzone';
import {
  FaFolder,
  FaFolderPlus,
  FaCloudUploadAlt,
  FaSearch,
  FaTrash,
  FaEdit,
  FaExchangeAlt,
  FaImages,
  FaStar,
  FaCheckSquare,
  FaRegSquare,
  FaArrowLeft,
  FaChevronRight,
  FaTimes,
  FaSync,
  FaEllipsisV,
  FaEye,
  FaFolderOpen,
  FaImage,
  FaUndo,
  FaCheckCircle,
  FaSort,
  FaArrowUp,
  FaArrowDown,
  FaGripVertical,
} from 'react-icons/fa';
import ShellConfirmModal from './ShellConfirmModal';

export interface WebMediaAlbum {
  id: string;
  name: string;
  slug: string;
  path: string;
  parent_id: string | null;
  order_index: number;
  cover_photo_r2_key: string | null;
  coverUrl: string | null;
  isRoot?: boolean;
}

export interface WebMediaPhoto {
  id: string;
  album_id: string;
  name: string;
  r2_key: string;
  mime_type: string;
  size_bytes: number;
  width: number | null;
  height: number | null;
  order_index: number;
  created_at: string;
  thumbUrl: string;
  gridUrl: string;
  fullUrl: string;
}

export interface WebMediaUsage {
  photosCount: number;
  maxPhotos: number;
  storageBytes: number;
  maxStorageBytes: number;
}

interface WebMediaTabProps {
  onNotify: (kind: 'ok' | 'warn' | 'error', text: string) => void;
  onCatalogChanged: () => void | Promise<void>;
  onUsageUpdate?: (usage: WebMediaUsage) => void;
  quickUploadSignal?: number;
  pendingChanges?: number;
  publishingChanges?: boolean;
  onPublishChanges?: () => void | Promise<void>;
  onPendingChangesUpdate?: (count: number) => void;
  onOpenCoverSelector?: (albumId: string) => void;
  sectionSwitchSignal?: { mode: 'catalog' | 'covers'; nonce: number } | null;
  treeRefreshSignal?: number;
}

const MAX_UPLOAD_BYTES = 8 * 1024 * 1024; // Comprimir si supera 8 MB para respetar límite de petición y ahorrar espacio
const MAX_DIMENSION_PX = 2048;

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 KB';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Detecta dimensiones de una imagen en navegador y, si supera 8 MB, la optimiza en Canvas
 * antes de subirla al servidor (mantiene calidad HD sin Sharp en el VPS).
 */
async function prepareImageForUpload(
  file: File
): Promise<{ file: File; width: number; height: number }> {
  try {
    const bitmap = await createImageBitmap(file);
    const origW = bitmap.width;
    const origH = bitmap.height;

    const isAnimatedOrGif = file.type === 'image/gif';
    if (file.size <= MAX_UPLOAD_BYTES || isAnimatedOrGif) {
      bitmap.close();
      return { file, width: origW, height: origH };
    }

    const scale = Math.min(1, MAX_DIMENSION_PX / Math.max(origW, origH));
    const targetW = Math.max(1, Math.round(origW * scale));
    const targetH = Math.max(1, Math.round(origH * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      bitmap.close();
      return { file, width: origW, height: origH };
    }

    ctx.drawImage(bitmap, 0, 0, targetW, targetH);
    bitmap.close();

    const targetMime = file.type === 'image/png' ? 'image/webp' : 'image/jpeg';
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, targetMime, 0.88)
    );

    if (!blob || blob.size >= file.size) {
      return { file, width: origW, height: origH };
    }

    const ext = targetMime === 'image/webp' ? 'webp' : 'jpg';
    const baseName = file.name.replace(/\.[^.]+$/, '');
    const optimized = new File([blob], `${baseName}.${ext}`, { type: targetMime });
    return { file: optimized, width: targetW, height: targetH };
  } catch {
    return { file, width: 0, height: 0 };
  }
}

export default function WebMediaTab({
  onNotify,
  onCatalogChanged,
  onUsageUpdate,
  quickUploadSignal = 0,
  pendingChanges = 0,
  publishingChanges = false,
  onPublishChanges,
  onPendingChangesUpdate,
  onOpenCoverSelector,
  sectionSwitchSignal = null,
  treeRefreshSignal = 0,
}: WebMediaTabProps) {
  const [loading, setLoading] = useState(true);
  const [sectionMode, setSectionMode] = useState<'catalog' | 'covers'>('catalog');
  const [albums, setAlbums] = useState<WebMediaAlbum[]>([]);
  const [photos, setPhotos] = useState<WebMediaPhoto[]>([]);
  const [coverPhotos, setCoverPhotos] = useState<WebMediaPhoto[]>([]);
  const [rootAlbumId, setRootAlbumId] = useState<string | null>(null);
  const [coversAlbumId, setCoversAlbumId] = useState<string | null>(null);
  const [currentFolderId, setCurrentFolderId] = useState<string | null>(null);
  const [usage, setUsage] = useState<WebMediaUsage | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [selectMode, setSelectMode] = useState(false);
  const [selectedPhotoIds, setSelectedPhotoIds] = useState<Set<string>>(new Set());

  // Cola de subida
  const [uploadingState, setUploadingState] = useState<{
    active: boolean;
    done: number;
    total: number;
    currentName: string;
  } | null>(null);

  // Menú abierto por ID de tarjeta (para touch móvil limpio)
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);

  // Modal de texto (Nueva carpeta / Renombrar carpeta o foto)
  const [nameModal, setNameModal] = useState<{
    open: boolean;
    mode: 'create_album' | 'rename_album' | 'rename_photo';
    targetId?: string;
    title: string;
    value: string;
    submitting: boolean;
  }>({
    open: false,
    mode: 'create_album',
    title: '',
    value: '',
    submitting: false,
  });

  // Modal de Mover (carpeta o fotos)
  const [moveModal, setMoveModal] = useState<{
    open: boolean;
    type: 'album' | 'photos';
    albumId?: string;
    photoIds: string[];
    targetAlbumId: string;
    submitting: boolean;
  }>({
    open: false,
    type: 'photos',
    photoIds: [],
    targetAlbumId: '',
    submitting: false,
  });
  const [moveSearchQuery, setMoveSearchQuery] = useState('');

  useEffect(() => {
    if (moveModal.open) {
      setMoveSearchQuery('');
    }
  }, [moveModal.open]);

  // Modal de vista previa de foto
  const [previewPhoto, setPreviewPhoto] = useState<WebMediaPhoto | null>(null);

  // Modal de confirmación destructiva
  const [confirmState, setConfirmState] = useState<{
    isOpen: boolean;
    title: string;
    message: string;
    confirmLabel: string;
    onConfirm: () => Promise<void>;
  }>({
    isOpen: false,
    title: '',
    message: '',
    confirmLabel: 'Eliminar',
    onConfirm: async () => {},
  });

  // Input oculto para "Reemplazar imagen"
  const replaceInputRef = useRef<HTMLInputElement | null>(null);
  const replaceTargetIdRef = useRef<string | null>(null);
  const [replacingPhotoId, setReplacingPhotoId] = useState<string | null>(null);

  // Estado de reordenamiento de carpetas/subcarpetas
  const [reorderMode, setReorderMode] = useState(false);
  const [reorderedFolders, setReorderedFolders] = useState<WebMediaAlbum[]>([]);
  const [savingReorder, setSavingReorder] = useState(false);
  const [draggedFolderId, setDraggedFolderId] = useState<string | null>(null);

  const loadTree = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const res = await fetch('/api/media/tree/');
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Error cargando archivos.');

      const loadedAlbums: WebMediaAlbum[] = data.albums || [];
      const loadedPhotos: WebMediaPhoto[] = data.photos || [];
      const loadedCoverPhotos: WebMediaPhoto[] = data.coverPhotos || [];
      const loadedRootId: string | null = data.rootAlbumId || null;
      const loadedCoversId: string | null = data.coversAlbumId || null;

      setAlbums(loadedAlbums);
      setPhotos(loadedPhotos);
      setCoverPhotos(loadedCoverPhotos);
      setRootAlbumId(loadedRootId);
      setCoversAlbumId(loadedCoversId);
      setUsage(data.usage || null);
      if (data.usage && onUsageUpdate) onUsageUpdate(data.usage);
      if (typeof data.pendingChanges === 'number' && onPendingChangesUpdate) {
        onPendingChangesUpdate(data.pendingChanges);
      }

      setCurrentFolderId((prev) => {
        if (prev && loadedAlbums.some((a) => a.id === prev)) return prev;
        return loadedRootId;
      });
    } catch (err: any) {
      onNotify('error', err?.message || 'Error al cargar el Gestor Web.');
    } finally {
      setLoading(false);
    }
  }, [onNotify, onUsageUpdate, onPendingChangesUpdate]);

  useEffect(() => {
    loadTree();
  }, [loadTree]);

  useEffect(() => {
    if (treeRefreshSignal > 0) {
      loadTree(true);
    }
  }, [treeRefreshSignal, loadTree]);

  useEffect(() => {
    if (sectionSwitchSignal) {
      setSectionMode(sectionSwitchSignal.mode);
      setSelectedPhotoIds(new Set());
      setSelectMode(false);
      setReorderMode(false);
      setSearchQuery('');
    }
  }, [sectionSwitchSignal]);

  // Mapas memorizados para navegación O(1)
  const albumMap = useMemo(() => {
    const map = new Map<string, WebMediaAlbum>();
    albums.forEach((a) => map.set(a.id, a));
    return map;
  }, [albums]);

  const photosByAlbum = useMemo(() => {
    const map = new Map<string, WebMediaPhoto[]>();
    photos.forEach((p) => {
      const list = map.get(p.album_id) || [];
      list.push(p);
      map.set(p.album_id, list);
    });
    return map;
  }, [photos]);

  const subAlbumsByParent = useMemo(() => {
    const map = new Map<string, WebMediaAlbum[]>();
    albums.forEach((a) => {
      if (a.isRoot || !a.parent_id) return;
      const list = map.get(a.parent_id) || [];
      list.push(a);
      map.set(a.parent_id, list);
    });
    return map;
  }, [albums]);

  // Ruta de breadcrumbs desde la raíz hasta la carpeta actual
  const breadcrumbs = useMemo(() => {
    const trail: WebMediaAlbum[] = [];
    let cursorId = currentFolderId;
    const seen = new Set<string>();
    while (cursorId && !seen.has(cursorId)) {
      seen.add(cursorId);
      const album = albumMap.get(cursorId);
      if (!album) break;
      trail.unshift(album);
      if (album.isRoot || !album.parent_id) break;
      cursorId = album.parent_id;
    }
    return trail;
  }, [currentFolderId, albumMap]);

  const currentAlbum = currentFolderId ? albumMap.get(currentFolderId) || null : null;

  // Destinos disponibles para el modal "Mover carpeta o fotos" con ruta legible y búsqueda en vivo
  const moveDestinationOptions = useMemo(() => {
    if (!moveModal.open) return [];

    // Al mover una carpeta, excluir la propia carpeta y todos sus descendientes
    const excludedIds = new Set<string>();
    if (moveModal.type === 'album' && moveModal.albumId) {
      const stack = [moveModal.albumId];
      while (stack.length > 0) {
        const id = stack.pop()!;
        if (excludedIds.has(id)) continue;
        excludedIds.add(id);
        const children = subAlbumsByParent.get(id) || [];
        children.forEach((child) => stack.push(child.id));
      }
    }

    const buildBreadcrumb = (album: WebMediaAlbum): string => {
      if (album.isRoot) return 'Raíz del catálogo';
      const names: string[] = [];
      let cursor = album.parent_id;
      const seen = new Set<string>([album.id]);
      while (cursor && !seen.has(cursor)) {
        seen.add(cursor);
        const parent = albumMap.get(cursor);
        if (!parent) break;
        names.unshift(parent.isRoot ? 'Inicio' : parent.name);
        if (parent.isRoot || !parent.parent_id) break;
        cursor = parent.parent_id;
      }
      return names.length > 0 ? names.join(' / ') : 'Inicio';
    };

    const q = moveSearchQuery.trim().toLowerCase();

    return albums
      .filter((a) => !excludedIds.has(a.id))
      .map((a) => ({
        album: a,
        label: a.isRoot ? 'Inicio (Raíz del catálogo)' : a.name,
        parentTrail: buildBreadcrumb(a),
      }))
      .filter((item) => {
        if (!q) return true;
        return (
          item.label.toLowerCase().includes(q) ||
          item.parentTrail.toLowerCase().includes(q) ||
          (item.album.path || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        if (a.album.isRoot && !b.album.isRoot) return -1;
        if (!a.album.isRoot && b.album.isRoot) return 1;
        return a.label.localeCompare(b.label, 'es', { numeric: true, sensitivity: 'base' });
      });
  }, [moveModal.open, moveModal.type, moveModal.albumId, albums, albumMap, subAlbumsByParent, moveSearchQuery]);

  // Subcarpetas y fotos visibles (normal o por búsqueda global)
  const trimmedSearch = searchQuery.trim().toLowerCase();

  const visibleFolders = useMemo(() => {
    if (sectionMode === 'covers') return [];
    if (trimmedSearch) {
      return albums.filter(
        (a) => !a.isRoot && a.name.toLowerCase().includes(trimmedSearch)
      );
    }
    if (!currentFolderId) return [];
    return subAlbumsByParent.get(currentFolderId) || [];
  }, [sectionMode, trimmedSearch, albums, currentFolderId, subAlbumsByParent]);

  const visiblePhotos = useMemo(() => {
    if (sectionMode === 'covers') {
      if (trimmedSearch) {
        return coverPhotos.filter((p) => p.name.toLowerCase().includes(trimmedSearch));
      }
      return coverPhotos;
    }
    if (trimmedSearch) {
      return photos.filter((p) => p.name.toLowerCase().includes(trimmedSearch));
    }
    if (!currentFolderId) return [];
    return photosByAlbum.get(currentFolderId) || [];
  }, [sectionMode, trimmedSearch, coverPhotos, photos, currentFolderId, photosByAlbum]);

  // Subida individual por archivo con concurrencia controlada (2 en paralelo),
  // barra de progreso foto por foto y barra final obligatoria (`trailingSlash: true`).
  const handleUploadFiles = useCallback(
    async (acceptedFiles: File[]) => {
      if (!acceptedFiles || acceptedFiles.length === 0) return;
      const targetAlbumId =
        sectionMode === 'covers' ? coversAlbumId : currentFolderId || rootAlbumId;
      if (!targetAlbumId) {
        onNotify('warn', 'Espera a que cargue la carpeta destino.');
        return;
      }

      if (usage && usage.photosCount + acceptedFiles.length > usage.maxPhotos) {
        onNotify(
          'error',
          `Solo te quedan ${Math.max(0, usage.maxPhotos - usage.photosCount)} foto(s) disponibles en tu plan.`
        );
        return;
      }

      setUploadingState({
        active: true,
        done: 0,
        total: acceptedFiles.length,
        currentName: acceptedFiles[0].name,
      });

      let uploadedCount = 0;
      let nextIndex = 0;
      let latestPendingChanges: number | null = null;
      const failedFiles: Array<{ name: string; reason: string }> = [];
      const CONCURRENCY = 2;

      const uploadSingleFile = async (rawFile: File) => {
        const prepared = await prepareImageForUpload(rawFile);
        const formData = new FormData();
        formData.append('albumId', targetAlbumId);
        formData.append('files', prepared.file);
        formData.append('widths', String(prepared.width));
        formData.append('heights', String(prepared.height));

        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 45000);

        try {
          const res = await fetch('/api/media/photos/upload/', {
            method: 'POST',
            body: formData,
            signal: controller.signal,
          });
          const rawText = await res.text();
          let data: any = {};
          try {
            data = rawText ? JSON.parse(rawText) : {};
          } catch {
            data = { error: `Error del servidor (HTTP ${res.status})` };
          }
          if (!res.ok) {
            throw new Error(data.error || `Error subiendo "${rawFile.name}" (HTTP ${res.status}).`);
          }
          if (typeof data.pendingChanges === 'number') {
            latestPendingChanges = data.pendingChanges;
          }
          uploadedCount += 1;
        } catch (err: any) {
          const reason =
            err?.name === 'AbortError'
              ? 'Tiempo de espera agotado (45s)'
              : err?.message || 'Error de conexión';
          failedFiles.push({ name: rawFile.name, reason });
        } finally {
          clearTimeout(timeoutId);
          setUploadingState({
            active: true,
            done: uploadedCount + failedFiles.length,
            total: acceptedFiles.length,
            currentName: rawFile.name,
          });
        }
      };

      const worker = async () => {
        while (nextIndex < acceptedFiles.length) {
          const idx = nextIndex++;
          const file = acceptedFiles[idx];
          setUploadingState((prev) =>
            prev
              ? { ...prev, currentName: file.name }
              : {
                  active: true,
                  done: uploadedCount + failedFiles.length,
                  total: acceptedFiles.length,
                  currentName: file.name,
                }
          );
          await uploadSingleFile(file);
        }
      };

      try {
        const workerCount = Math.min(CONCURRENCY, acceptedFiles.length);
        await Promise.all(Array.from({ length: workerCount }, () => worker()));

        if (latestPendingChanges !== null && onPendingChangesUpdate) {
          onPendingChangesUpdate(latestPendingChanges);
        }

        if (failedFiles.length === 0) {
          onNotify(
            'ok',
            uploadedCount === 1
              ? 'Imagen subida al borrador. Pulsa «Publicar cambios» para reflejarla al público.'
              : `${uploadedCount} imágenes subidas al borrador. Pulsa «Publicar cambios» al finalizar.`
          );
        } else if (uploadedCount > 0) {
          onNotify(
            'warn',
            `Se subieron ${uploadedCount} de ${acceptedFiles.length} imágenes. Falló "${failedFiles[0].name}": ${failedFiles[0].reason}`
          );
        } else {
          onNotify(
            'error',
            `No se pudieron subir las imágenes (${failedFiles[0]?.reason || 'error de red'}).`
          );
        }

        if (uploadedCount > 0) {
          await loadTree(true);
          await onCatalogChanged();
        }
      } finally {
        setUploadingState(null);
      }
    },
    [
      sectionMode,
      coversAlbumId,
      currentFolderId,
      rootAlbumId,
      usage,
      onNotify,
      onPendingChangesUpdate,
      loadTree,
      onCatalogChanged,
    ]
  );

  const { getRootProps, getInputProps, isDragActive, open: openDropzonePicker } = useDropzone({
    accept: {
      'image/jpeg': ['.jpg', '.jpeg'],
      'image/png': ['.png'],
      'image/webp': ['.webp'],
      'image/avif': ['.avif'],
      'image/gif': ['.gif'],
    },
    noClick: true,
    onDrop: handleUploadFiles,
    onDropRejected: () => {
      onNotify('warn', 'Algunos archivos no son imágenes compatibles (JPG, PNG, WebP, AVIF, GIF).');
    },
  });

  // Trigger rápido desde la franja superior (+ Subir fotos)
  const lastSignalRef = useRef(quickUploadSignal);
  useEffect(() => {
    if (quickUploadSignal > lastSignalRef.current) {
      lastSignalRef.current = quickUploadSignal;
      if (!loading) openDropzonePicker();
    }
  }, [quickUploadSignal, loading, openDropzonePicker]);

  // Guardar nombre (Crear carpeta, Renombrar carpeta o Renombrar foto)
  async function handleSubmitNameModal(e: React.FormEvent) {
    e.preventDefault();
    const clean = nameModal.value.trim();
    if (!clean) return;

    setNameModal((prev) => ({ ...prev, submitting: true }));
    try {
      if (nameModal.mode === 'create_album') {
        const res = await fetch('/api/media/albums/', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: clean,
            parentId: currentFolderId || rootAlbumId,
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Error creando carpeta.');
        onNotify('ok', `Carpeta "${clean}" creada.`);
      } else if (nameModal.mode === 'rename_album' && nameModal.targetId) {
        const res = await fetch(`/api/media/albums/${nameModal.targetId}/`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: clean }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Error renombrando carpeta.');
        onNotify('ok', 'Carpeta renombrada.');
      } else if (nameModal.mode === 'rename_photo' && nameModal.targetId) {
        const res = await fetch(`/api/media/photos/${nameModal.targetId}/`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: clean }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Error renombrando foto.');
        onNotify('ok', 'Foto renombrada.');
      }

      setNameModal((prev) => ({ ...prev, open: false, submitting: false }));
      await loadTree(true);
      await onCatalogChanged();
    } catch (err: any) {
      onNotify('error', err?.message || 'No se pudo guardar el cambio.');
      setNameModal((prev) => ({ ...prev, submitting: false }));
    }
  }

  // Eliminar carpeta completa
  function requestDeleteAlbum(album: WebMediaAlbum) {
    setOpenMenuId(null);
    const subCount = (subAlbumsByParent.get(album.id) || []).length;
    const directPhotos = (photosByAlbum.get(album.id) || []).length;
    setConfirmState({
      isOpen: true,
      title: `Eliminar carpeta "${album.name}"`,
      message: `Se eliminará la carpeta completa junto con ${
        subCount > 0 ? 'todas sus subcarpetas y ' : ''
      }sus fotos (${directPhotos} directas) de tu catálogo de forma permanente.`,
      confirmLabel: 'Eliminar carpeta',
      onConfirm: async () => {
        setConfirmState((p) => ({ ...p, isOpen: false }));
        const res = await fetch(`/api/media/albums/${album.id}/`, { method: 'DELETE' });
        const data = await res.json();
        if (!res.ok) {
          onNotify('error', data.error || 'Error eliminando carpeta.');
          return;
        }
        onNotify('ok', `Carpeta "${album.name}" eliminada.`);
        if (currentFolderId === album.id) {
          setCurrentFolderId(album.parent_id || rootAlbumId);
        }
        await loadTree(true);
        await onCatalogChanged();
      },
    });
  }

  // Eliminar 1 foto
  function requestDeleteSinglePhoto(photo: WebMediaPhoto) {
    setOpenMenuId(null);
    setConfirmState({
      isOpen: true,
      title: 'Eliminar imagen',
      message: `¿Seguro que deseas eliminar "${photo.name}" de forma permanente?`,
      confirmLabel: 'Eliminar foto',
      onConfirm: async () => {
        setConfirmState((p) => ({ ...p, isOpen: false }));
        const res = await fetch(`/api/media/photos/${photo.id}/`, { method: 'DELETE' });
        const data = await res.json();
        if (!res.ok) {
          onNotify('error', data.error || 'Error eliminando foto.');
          return;
        }
        if (previewPhoto?.id === photo.id) setPreviewPhoto(null);
        onNotify('ok', 'Imagen eliminada.');
        await loadTree(true);
        await onCatalogChanged();
      },
    });
  }

  // Eliminar lote de fotos seleccionadas
  function requestBulkDelete() {
    const ids = Array.from(selectedPhotoIds);
    if (ids.length === 0) return;

    setConfirmState({
      isOpen: true,
      title: `Eliminar ${ids.length} imagen(es)`,
      message: `Se eliminarán ${ids.length} fotos seleccionadas de tu catálogo. Esta acción no se puede deshacer.`,
      confirmLabel: `Eliminar (${ids.length})`,
      onConfirm: async () => {
        setConfirmState((p) => ({ ...p, isOpen: false }));
        const res = await fetch('/api/media/photos/bulk/', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'delete', photoIds: ids }),
        });
        const data = await res.json();
        if (!res.ok) {
          onNotify('error', data.error || 'Error eliminando selección.');
          return;
        }
        setSelectedPhotoIds(new Set());
        setSelectMode(false);
        onNotify('ok', `${ids.length} foto(s) eliminadas.`);
        await loadTree(true);
        await onCatalogChanged();
      },
    });
  }

  // Marcar foto como portada de su carpeta
  async function handleSetAsAlbumCover(photo: WebMediaPhoto) {
    setOpenMenuId(null);
    try {
      const res = await fetch(`/api/media/photos/${photo.id}/`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ setAsAlbumCover: true }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Error asignando portada.');
      onNotify('ok', `"${photo.name}" asignada como portada en borrador.`);
      await loadTree(true);
      await onCatalogChanged();
    } catch (err: any) {
      onNotify('error', err?.message || 'No se pudo asignar la portada.');
    }
  }

  // Quitar portada personalizada de una carpeta
  async function handleResetAlbumCover(album: WebMediaAlbum) {
    setOpenMenuId(null);
    try {
      const res = await fetch(`/api/media/albums/${album.id}/`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ coverPhotoR2Key: null }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Error quitando portada.');
      onNotify('ok', `Portada de "${album.name}" restablecida en borrador.`);
      await loadTree(true);
      await onCatalogChanged();
    } catch (err: any) {
      onNotify('error', err?.message || 'No se pudo quitar la portada.');
    }
  }

  // Reemplazar archivo de imagen de una foto
  function triggerReplacePhoto(photoId: string) {
    setOpenMenuId(null);
    replaceTargetIdRef.current = photoId;
    replaceInputRef.current?.click();
  }

  async function handleReplaceInputChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    const targetId = replaceTargetIdRef.current;
    e.target.value = '';
    if (!file || !targetId) return;

    setReplacingPhotoId(targetId);
    try {
      const prepared = await prepareImageForUpload(file);
      const formData = new FormData();
      formData.append('file', prepared.file);
      formData.append('keepName', 'true');
      formData.append('width', String(prepared.width));
      formData.append('height', String(prepared.height));

      const res = await fetch(`/api/media/photos/${targetId}/replace/`, {
        method: 'POST',
        body: formData,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Error reemplazando imagen.');

      onNotify('ok', 'Imagen reemplazada y actualizada al instante.');
      if (previewPhoto?.id === targetId && data.photo) {
        setPreviewPhoto(data.photo);
      }
      await loadTree(true);
      await onCatalogChanged();
    } catch (err: any) {
      onNotify('error', err?.message || 'No se pudo reemplazar la imagen.');
    } finally {
      setReplacingPhotoId(null);
      replaceTargetIdRef.current = null;
    }
  }

  // Mover carpeta o fotos
  async function handleSubmitMoveModal(e: React.FormEvent) {
    e.preventDefault();
    if (!moveModal.targetAlbumId) return;
    setMoveModal((prev) => ({ ...prev, submitting: true }));

    try {
      if (moveModal.type === 'album' && moveModal.albumId) {
        const res = await fetch(`/api/media/albums/${moveModal.albumId}/`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ parentId: moveModal.targetAlbumId }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Error moviendo carpeta.');
        onNotify('ok', 'Carpeta movida.');
      } else if (moveModal.type === 'photos' && moveModal.photoIds.length > 0) {
        const res = await fetch('/api/media/photos/bulk/', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'move',
            photoIds: moveModal.photoIds,
            targetAlbumId: moveModal.targetAlbumId,
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Error moviendo fotos.');
        setSelectedPhotoIds(new Set());
        setSelectMode(false);
        onNotify('ok', `${moveModal.photoIds.length} foto(s) movidas.`);
      }

      setMoveModal((prev) => ({ ...prev, open: false, submitting: false }));
      await loadTree(true);
      await onCatalogChanged();
    } catch (err: any) {
      onNotify('error', err?.message || 'No se pudo mover la selección.');
      setMoveModal((prev) => ({ ...prev, submitting: false }));
    }
  }

  function startFolderReorder() {
    setOpenMenuId(null);
    setReorderedFolders([...visibleFolders]);
    setReorderMode(true);
  }

  function moveReorderedFolder(fromIdx: number, toIdx: number) {
    if (toIdx < 0 || toIdx >= reorderedFolders.length || fromIdx === toIdx) return;
    setReorderedFolders((prev) => {
      const next = [...prev];
      const [item] = next.splice(fromIdx, 1);
      next.splice(toIdx, 0, item);
      return next;
    });
  }

  async function handleSaveFolderOrder() {
    if (reorderedFolders.length === 0) {
      setReorderMode(false);
      return;
    }
    setSavingReorder(true);
    try {
      const res = await fetch('/api/media/albums/reorder/', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          parentId: currentFolderId || rootAlbumId,
          orderedIds: reorderedFolders.map((f) => f.id),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Error guardando el orden.');

      setReorderMode(false);
      setReorderedFolders([]);
      if (typeof data.pendingChanges === 'number' && onPendingChangesUpdate) {
        onPendingChangesUpdate(data.pendingChanges);
      }
      onNotify('ok', 'Orden de carpetas guardado en borrador. Pulsa «Publicar cambios» al finalizar.');
      await loadTree(true);
      await onCatalogChanged();
    } catch (err: any) {
      onNotify('error', err?.message || 'No se pudo guardar el orden de carpetas.');
    } finally {
      setSavingReorder(false);
    }
  }

  const togglePhotoSelection = (id: string) => {
    setSelectedPhotoIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center rounded-lg border border-shell-line bg-shell-surface py-16 text-shell-muted">
        <FaSync className="mb-3 animate-spin text-xl text-shell-accent" aria-hidden="true" />
        <p className="text-[13px]">Cargando carpetas e imágenes…</p>
      </div>
    );
  }

  return (
    <div {...getRootProps()} className="relative space-y-5 pb-20">
      <input {...getInputProps()} />
      <input
        ref={replaceInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/avif,image/gif"
        className="hidden"
        onChange={handleReplaceInputChange}
      />

      {/* Overlay cuando arrastran imágenes sobre el área */}
      {isDragActive && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-shell-bg/85 p-6">
          <div className="flex max-w-md flex-col items-center rounded-xl border-2 border-dashed border-shell-accent bg-shell-surface p-8 text-center">
            <FaCloudUploadAlt className="mb-3 text-4xl text-shell-accent" aria-hidden="true" />
            <p className="text-[15px] font-semibold text-shell-ink">
              Suelta tus fotos para subirlas a «
              {sectionMode === 'covers'
                ? 'Portadas'
                : currentAlbum?.isRoot
                  ? 'Inicio'
                  : currentAlbum?.name || 'Inicio'}
              »
            </p>
            <p className="mt-1 text-[12.5px] text-shell-muted">
              Se guardarán en tu borrador hasta que pulses «Publicar cambios».
            </p>
          </div>
        </div>
      )}

      {/* Selector de sección (Catálogo vs Carpeta de Portadas) + Control de cambios */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-shell-line bg-shell-surface px-4 py-3">
        <div className="inline-flex rounded-lg border border-shell-line bg-shell-bg p-1">
          <button
            type="button"
            onClick={() => {
              setSectionMode('catalog');
              setSelectedPhotoIds(new Set());
              setSelectMode(false);
              setSearchQuery('');
            }}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-[12.5px] font-semibold transition cursor-pointer ${
              sectionMode === 'catalog'
                ? 'bg-shell-raised text-shell-ink shadow-sm'
                : 'text-shell-muted hover:text-shell-ink'
            }`}
          >
            <FaFolderOpen className={sectionMode === 'catalog' ? 'text-shell-accent' : ''} aria-hidden="true" />
            <span>Catálogo</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setSectionMode('covers');
              setSelectedPhotoIds(new Set());
              setSelectMode(false);
              setSearchQuery('');
            }}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-[12.5px] font-semibold transition cursor-pointer ${
              sectionMode === 'covers'
                ? 'bg-shell-raised text-shell-ink shadow-sm'
                : 'text-shell-muted hover:text-shell-ink'
            }`}
          >
            <FaImage className={sectionMode === 'covers' ? 'text-shell-accent' : ''} aria-hidden="true" />
            <span>Portadas ({coverPhotos.length})</span>
          </button>
        </div>

        {/* Control de estado de publicación */}
        <div className="flex flex-wrap items-center gap-2.5">
          {pendingChanges > 0 ? (
            <>
              <span className="inline-flex items-center gap-1.5 rounded-md border border-shell-warn/40 bg-shell-warn/10 px-2.5 py-1 text-[12px] font-medium text-shell-warn">
                <span>
                  {pendingChanges} cambio{pendingChanges === 1 ? '' : 's'} sin publicar
                </span>
              </span>
              {onPublishChanges && (
                <button
                  type="button"
                  onClick={() => onPublishChanges()}
                  disabled={publishingChanges}
                  className="inline-flex min-h-[34px] items-center gap-1.5 rounded-md border border-shell-accent bg-shell-accent px-3.5 text-[12.5px] font-semibold text-shell-accent-ink transition hover:opacity-90 disabled:opacity-60 cursor-pointer"
                >
                  <FaSync className={publishingChanges ? 'animate-spin text-[11px]' : 'text-[11px]'} aria-hidden="true" />
                  <span>{publishingChanges ? 'Publicando…' : 'Publicar cambios'}</span>
                </button>
              )}
            </>
          ) : (
            <span className="inline-flex items-center gap-1.5 text-[12px] text-shell-muted">
              <FaCheckCircle className="text-[11px] text-shell-accent" aria-hidden="true" />
              <span>Todo publicado en tu catálogo</span>
            </span>
          )}
        </div>
      </div>

      {/* Encabezado + Barra de Herramientas Responsive */}
      <div className="flex flex-col gap-3 rounded-lg border border-shell-line bg-shell-surface p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {sectionMode === 'covers' ? (
            <div className="min-w-0 flex-1">
              <h3 className="text-[13.5px] font-semibold text-shell-ink">
                Carpeta de Portadas (privada)
              </h3>
              <p className="text-[11.5px] text-shell-muted">
                No aparece como categoría en tu tienda. Úsala para elegir portadas de tus carpetas, logotipo o fondo.
              </p>
            </div>
          ) : (
            /* Breadcrumbs táctiles */
            <nav aria-label="Ruta de carpetas" className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto py-0.5 text-[13px]">
              {breadcrumbs.map((crumb, idx) => {
                const isLast = idx === breadcrumbs.length - 1;
                const label = crumb.isRoot ? 'Inicio' : crumb.name;
                return (
                  <div key={crumb.id} className="flex shrink-0 items-center gap-1">
                    {idx > 0 && <FaChevronRight className="text-[10px] text-shell-muted" aria-hidden="true" />}
                    <button
                      type="button"
                      disabled={isLast && !trimmedSearch}
                      onClick={() => {
                        setSearchQuery('');
                        setCurrentFolderId(crumb.id);
                      }}
                      className={`rounded px-2 py-1 transition cursor-pointer ${
                        isLast && !trimmedSearch
                          ? 'bg-shell-raised font-semibold text-shell-ink'
                          : 'text-shell-ink-soft hover:bg-shell-raised hover:text-shell-ink'
                      }`}
                    >
                      {label}
                    </button>
                  </div>
                );
              })}
            </nav>
          )}

          {/* Botones de acción (móvil y escritorio) */}
          <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
            {sectionMode === 'catalog' &&
              currentAlbum &&
              !currentAlbum.isRoot &&
              currentAlbum.parent_id &&
              !trimmedSearch && (
                <button
                  type="button"
                  onClick={() => setCurrentFolderId(currentAlbum.parent_id)}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-shell-line-strong bg-shell-raised px-2.5 text-[12px] font-medium text-shell-ink transition hover:border-shell-muted cursor-pointer"
                >
                  <FaArrowLeft className="text-[10px]" aria-hidden="true" />
                  <span>Atrás</span>
                </button>
              )}

            {sectionMode === 'catalog' && (
              <button
                type="button"
                onClick={() =>
                  setNameModal({
                    open: true,
                    mode: 'create_album',
                    title: `Nueva carpeta en "${currentAlbum?.isRoot ? 'Inicio' : currentAlbum?.name || 'Inicio'}"`,
                    value: '',
                    submitting: false,
                  })
                }
                className="inline-flex min-h-[36px] flex-1 items-center justify-center gap-1.5 rounded-md border border-shell-line-strong bg-shell-raised px-3 text-[12.5px] font-medium text-shell-ink transition hover:border-shell-muted sm:flex-initial cursor-pointer"
              >
                <FaFolderPlus className="text-shell-accent" aria-hidden="true" />
                <span>Nueva carpeta</span>
              </button>
            )}

            <button
              type="button"
              onClick={openDropzonePicker}
              disabled={Boolean(uploadingState?.active)}
              className="inline-flex min-h-[36px] flex-1 items-center justify-center gap-1.5 rounded-md border border-shell-accent bg-shell-accent px-3.5 text-[12.5px] font-semibold text-shell-accent-ink transition hover:opacity-90 disabled:opacity-50 sm:flex-initial cursor-pointer"
            >
              <FaCloudUploadAlt aria-hidden="true" />
              <span>{sectionMode === 'covers' ? 'Subir portadas' : 'Subir fotos'}</span>
            </button>
          </div>
        </div>

        {/* Fila 2: Buscador + Toggle de selección múltiple */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[200px] flex-1">
            <FaSearch
              className="absolute left-3 top-1/2 -translate-y-1/2 text-[11px] text-shell-muted"
              aria-hidden="true"
            />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={
                sectionMode === 'covers'
                  ? 'Buscar en tus portadas...'
                  : 'Buscar carpetas o fotos en todo tu catálogo...'
              }
              className="h-[36px] w-full rounded-md border border-shell-line bg-shell-bg pl-8 pr-8 text-[12.5px] text-shell-ink placeholder:text-shell-muted focus:border-shell-accent focus:outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                aria-label="Limpiar búsqueda"
                onClick={() => setSearchQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-shell-muted hover:text-shell-ink cursor-pointer"
              >
                <FaTimes className="text-[11px]" />
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={() => {
              setSelectMode((prev) => {
                if (prev) setSelectedPhotoIds(new Set());
                return !prev;
              });
            }}
            className={`inline-flex h-[36px] items-center gap-1.5 rounded-md border px-3 text-[12px] font-medium transition cursor-pointer ${
              selectMode
                ? 'border-shell-accent bg-shell-accent/15 text-shell-accent'
                : 'border-shell-line-strong bg-shell-bg text-shell-ink-soft hover:text-shell-ink'
            }`}
          >
            {selectMode ? <FaCheckSquare aria-hidden="true" /> : <FaRegSquare aria-hidden="true" />}
            <span>{selectMode ? 'Terminar selección' : 'Seleccionar'}</span>
          </button>
        </div>

        {/* Zona compacta de drag & drop o progreso activo */}
        {uploadingState?.active ? (
          <div className="rounded-md border border-shell-accent/40 bg-shell-bg p-3">
            <div className="mb-1.5 flex items-center justify-between text-[12px]">
              <span className="truncate font-medium text-shell-ink">
                Subiendo: {uploadingState.currentName}
              </span>
              <span className="shrink-0 tabular-nums text-shell-accent">
                {uploadingState.done} / {uploadingState.total}
              </span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-shell-raised">
              <div
                className="h-full bg-shell-accent transition-all duration-200"
                style={{
                  width: `${Math.max(
                    8,
                    Math.round((uploadingState.done / Math.max(1, uploadingState.total)) * 100)
                  )}%`,
                }}
              />
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={openDropzonePicker}
            className="flex w-full items-center justify-center gap-2 rounded-md border border-dashed border-shell-line-strong bg-shell-bg/60 px-3 py-2.5 text-[12px] text-shell-ink-soft transition hover:border-shell-accent hover:text-shell-ink cursor-pointer"
          >
            <FaCloudUploadAlt className="text-shell-accent" aria-hidden="true" />
            <span>
              Arrastra fotos aquí desde tu PC o toca para subir desde tu celular a{' '}
              <strong className="font-semibold text-shell-ink">
                {sectionMode === 'covers'
                  ? 'Portadas'
                  : currentAlbum?.isRoot
                    ? 'Inicio'
                    : currentAlbum?.name || 'Inicio'}
              </strong>
            </span>
          </button>
        )}
      </div>

      {/* Estado de búsqueda activa */}
      {trimmedSearch && (
        <div className="flex items-center justify-between text-[12px] text-shell-muted">
          <span>
            Resultados para <strong className="text-shell-ink">“{searchQuery.trim()}”</strong>:{' '}
            {visibleFolders.length} carpeta(s), {visiblePhotos.length} foto(s)
          </span>
        </div>
      )}

      {/* Sección Carpetas */}
      {visibleFolders.length > 0 && (
        <section aria-label="Carpetas">
          <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-[11px] font-bold uppercase tracking-[0.08em] text-shell-muted">
              Carpetas ({reorderMode ? reorderedFolders.length : visibleFolders.length})
            </h3>
            {!trimmedSearch && visibleFolders.length > 1 && !reorderMode && (
              <button
                type="button"
                onClick={startFolderReorder}
                className="inline-flex items-center gap-1.5 rounded-md border border-shell-line-strong bg-shell-surface px-2.5 py-1 text-[11.5px] font-medium text-shell-ink-soft transition hover:border-shell-accent hover:text-shell-ink cursor-pointer"
              >
                <FaSort className="text-[10px] text-shell-accent" aria-hidden="true" />
                <span>Ordenar carpetas</span>
              </button>
            )}
          </div>

          {reorderMode ? (
            <div className="space-y-3 rounded-lg border border-shell-accent/40 bg-shell-surface p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-shell-line pb-2.5">
                <p className="text-[12px] text-shell-ink-soft">
                  Arrastra las carpetas o usa las flechas ↑ ↓ para definir su orden en el catálogo.
                </p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={savingReorder}
                    onClick={() => {
                      setReorderMode(false);
                      setReorderedFolders([]);
                    }}
                    className="rounded-md border border-shell-line-strong bg-shell-raised px-3 py-1.5 text-[12px] font-medium text-shell-ink-soft hover:text-shell-ink disabled:opacity-50 cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    disabled={savingReorder}
                    onClick={handleSaveFolderOrder}
                    className="rounded-md border border-shell-accent bg-shell-accent px-3.5 py-1.5 text-[12px] font-semibold text-shell-accent-ink hover:opacity-90 disabled:opacity-50 cursor-pointer"
                  >
                    {savingReorder ? 'Guardando…' : 'Guardar orden'}
                  </button>
                </div>
              </div>

              <div className="space-y-2">
                {reorderedFolders.map((folder, idx) => {
                  const directPhotos = photosByAlbum.get(folder.id) || [];
                  const childCount = (subAlbumsByParent.get(folder.id) || []).length;
                  const thumb = folder.coverUrl || directPhotos[0]?.thumbUrl || null;
                  const isDragging = draggedFolderId === folder.id;

                  return (
                    <div
                      key={folder.id}
                      draggable={!savingReorder}
                      onDragStart={() => setDraggedFolderId(folder.id)}
                      onDragEnd={() => setDraggedFolderId(null)}
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={(e) => {
                        e.preventDefault();
                        if (!draggedFolderId || draggedFolderId === folder.id) return;
                        const fromIdx = reorderedFolders.findIndex((f) => f.id === draggedFolderId);
                        if (fromIdx !== -1) moveReorderedFolder(fromIdx, idx);
                        setDraggedFolderId(null);
                      }}
                      className={`flex items-center gap-2.5 rounded-lg border bg-shell-bg p-2.5 transition ${
                        isDragging
                          ? 'border-shell-accent opacity-60'
                          : 'border-shell-line hover:border-shell-line-strong'
                      }`}
                    >
                      <span
                        className="hidden cursor-grab text-shell-muted sm:inline-flex"
                        aria-hidden="true"
                        title="Arrastrar para reordenar"
                      >
                        <FaGripVertical />
                      </span>
                      <span className="grid h-6 w-6 shrink-0 place-items-center rounded bg-shell-raised text-[11px] font-bold text-shell-accent tabular-nums">
                        {idx + 1}
                      </span>
                      <div className="grid h-10 w-10 shrink-0 place-items-center overflow-hidden rounded border border-shell-line bg-shell-raised">
                        {thumb ? (
                          <img src={thumb} alt={folder.name} className="h-full w-full object-cover" />
                        ) : (
                          <FaFolder className="text-sm text-shell-accent" aria-hidden="true" />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-[13px] font-semibold text-shell-ink">
                          {folder.name}
                        </div>
                        <div className="text-[11px] text-shell-muted tabular-nums">
                          {directPhotos.length} foto{directPhotos.length === 1 ? '' : 's'}
                          {childCount > 0 ? ` · ${childCount} subcarpeta${childCount === 1 ? '' : 's'}` : ''}
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          aria-label={`Subir ${folder.name}`}
                          disabled={idx === 0 || savingReorder}
                          onClick={() => moveReorderedFolder(idx, idx - 1)}
                          className="grid h-8 w-8 place-items-center rounded-md border border-shell-line-strong bg-shell-raised text-shell-ink transition hover:border-shell-accent disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
                        >
                          <FaArrowUp className="text-[11px]" />
                        </button>
                        <button
                          type="button"
                          aria-label={`Bajar ${folder.name}`}
                          disabled={idx === reorderedFolders.length - 1 || savingReorder}
                          onClick={() => moveReorderedFolder(idx, idx + 1)}
                          className="grid h-8 w-8 place-items-center rounded-md border border-shell-line-strong bg-shell-raised text-shell-ink transition hover:border-shell-accent disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
                        >
                          <FaArrowDown className="text-[11px]" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
              {visibleFolders.map((folder) => {
                const directPhotos = photosByAlbum.get(folder.id) || [];
                const childCount = (subAlbumsByParent.get(folder.id) || []).length;
                const thumb = folder.coverUrl || directPhotos[0]?.thumbUrl || null;
                const menuOpen = openMenuId === `album:${folder.id}`;

                return (
                  <div
                    key={folder.id}
                    className="relative flex items-center gap-3 rounded-lg border border-shell-line bg-shell-surface p-2.5 transition hover:border-shell-line-strong"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setSearchQuery('');
                        setReorderMode(false);
                        setCurrentFolderId(folder.id);
                      }}
                      className="flex min-w-0 flex-1 items-center gap-3 text-left cursor-pointer"
                    >
                    <div className="grid h-12 w-12 shrink-0 place-items-center overflow-hidden rounded-md border border-shell-line bg-shell-raised">
                      {thumb ? (
                        <img
                          src={thumb}
                          alt={folder.name}
                          className="h-full w-full object-cover"
                          loading="lazy"
                        />
                      ) : (
                        <FaFolder className="text-lg text-shell-accent" aria-hidden="true" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[13.5px] font-semibold text-shell-ink">
                        {folder.name}
                      </div>
                      <div className="mt-0.5 text-[11.5px] text-shell-muted tabular-nums">
                        {directPhotos.length} foto{directPhotos.length === 1 ? '' : 's'}
                        {childCount > 0 ? ` · ${childCount} subcarpeta${childCount === 1 ? '' : 's'}` : ''}
                      </div>
                    </div>
                  </button>

                  <button
                    type="button"
                    aria-label={`Opciones de ${folder.name}`}
                    onClick={() => setOpenMenuId(menuOpen ? null : `album:${folder.id}`)}
                    className="grid h-8 w-8 shrink-0 place-items-center rounded-md text-shell-muted hover:bg-shell-raised hover:text-shell-ink cursor-pointer"
                  >
                    <FaEllipsisV className="text-[12px]" />
                  </button>

                  {menuOpen && (
                    <div className="absolute right-2 top-12 z-30 w-48 rounded-lg border border-shell-line-strong bg-shell-surface p-1 shadow-lg">
                      {onOpenCoverSelector && (
                        <button
                          type="button"
                          onClick={() => {
                            setOpenMenuId(null);
                            onOpenCoverSelector(folder.id);
                          }}
                          className="flex w-full items-center gap-2 rounded px-2.5 py-2 text-left text-[12.5px] text-shell-ink hover:bg-shell-raised cursor-pointer"
                        >
                          <FaImage className="text-[11px] text-shell-accent" />
                          <span>{folder.cover_photo_r2_key ? 'Cambiar portada' : 'Elegir portada'}</span>
                        </button>
                      )}
                      {folder.cover_photo_r2_key && (
                        <button
                          type="button"
                          onClick={() => handleResetAlbumCover(folder)}
                          className="flex w-full items-center gap-2 rounded px-2.5 py-2 text-left text-[12.5px] text-shell-ink-soft hover:bg-shell-raised hover:text-shell-ink cursor-pointer"
                        >
                          <FaUndo className="text-[11px] text-shell-muted" />
                          <span>Quitar portada</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setOpenMenuId(null);
                          setNameModal({
                            open: true,
                            mode: 'rename_album',
                            targetId: folder.id,
                            title: 'Renombrar carpeta',
                            value: folder.name,
                            submitting: false,
                          });
                        }}
                        className="flex w-full items-center gap-2 rounded px-2.5 py-2 text-left text-[12.5px] text-shell-ink hover:bg-shell-raised cursor-pointer"
                      >
                        <FaEdit className="text-[11px] text-shell-muted" />
                        <span>Renombrar</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setOpenMenuId(null);
                          setMoveModal({
                            open: true,
                            type: 'album',
                            albumId: folder.id,
                            photoIds: [],
                            targetAlbumId: rootAlbumId || '',
                            submitting: false,
                          });
                        }}
                        className="flex w-full items-center gap-2 rounded px-2.5 py-2 text-left text-[12.5px] text-shell-ink hover:bg-shell-raised cursor-pointer"
                      >
                        <FaExchangeAlt className="text-[11px] text-shell-muted" />
                        <span>Mover a…</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => requestDeleteAlbum(folder)}
                        className="flex w-full items-center gap-2 rounded px-2.5 py-2 text-left text-[12.5px] text-shell-danger hover:bg-shell-raised cursor-pointer"
                      >
                        <FaTrash className="text-[11px]" />
                        <span>Eliminar carpeta</span>
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
            </div>
          )}
        </section>
      )}

      {/* Sección Fotos */}
      <section aria-label="Fotos">
        <div className="mb-2.5 flex items-center justify-between">
          <h3 className="text-[11px] font-bold uppercase tracking-[0.08em] text-shell-muted">
            Fotos ({visiblePhotos.length})
          </h3>
          {selectMode && visiblePhotos.length > 0 && (
            <button
              type="button"
              onClick={() => {
                const allSelected = visiblePhotos.every((p) => selectedPhotoIds.has(p.id));
                if (allSelected) {
                  setSelectedPhotoIds(new Set());
                } else {
                  setSelectedPhotoIds(new Set(visiblePhotos.map((p) => p.id)));
                }
              }}
              className="text-[12px] font-medium text-shell-accent hover:underline cursor-pointer"
            >
              {visiblePhotos.every((p) => selectedPhotoIds.has(p.id))
                ? 'Deseleccionar visibles'
                : 'Seleccionar todas'}
            </button>
          )}
        </div>

        {visiblePhotos.length === 0 ? (
          visibleFolders.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-lg border border-shell-line bg-shell-surface px-4 py-12 text-center">
              <FaFolderOpen className="mb-2.5 text-2xl text-shell-muted" aria-hidden="true" />
              <p className="text-[13.5px] font-medium text-shell-ink">
                {trimmedSearch
                  ? 'No encontramos resultados para tu búsqueda'
                  : sectionMode === 'covers'
                    ? 'No tienes portadas aún'
                    : 'Esta carpeta está vacía'}
              </p>
              <p className="mt-1 max-w-sm text-[12px] text-shell-muted">
                {trimmedSearch
                  ? 'Prueba con otro nombre.'
                  : sectionMode === 'covers'
                    ? 'Sube aquí las imágenes que usarás como portada para tus carpetas o para el diseño de tu tienda.'
                    : 'Crea subcarpetas para organizar categorías o sube tus primeras fotos ahora.'}
              </p>
            </div>
          ) : (
            <p className="rounded-md border border-shell-line bg-shell-surface px-3 py-2.5 text-[12px] text-shell-muted">
              No hay fotos sueltas en este nivel; entra en una carpeta o sube imágenes aquí mismo.
            </p>
          )
        ) : (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
            {visiblePhotos.map((photo) => {
              const isSelected = selectedPhotoIds.has(photo.id);
              const menuOpen = openMenuId === `photo:${photo.id}`;
              const parentAlbum = albumMap.get(photo.album_id);
              const isCurrentCover = parentAlbum?.cover_photo_r2_key === photo.r2_key;
              const isReplacing = replacingPhotoId === photo.id;

              return (
                <div
                  key={photo.id}
                  className={`relative flex flex-col overflow-hidden rounded-lg border bg-shell-surface transition ${
                    isSelected ? 'border-shell-accent ring-1 ring-shell-accent' : 'border-shell-line'
                  }`}
                >
                  {/* Imagen / Zona clicable */}
                  <div
                    onClick={() => {
                      if (selectMode) togglePhotoSelection(photo.id);
                      else setPreviewPhoto(photo);
                    }}
                    className="relative aspect-square w-full overflow-hidden bg-shell-raised cursor-pointer"
                  >
                    <img
                      src={photo.gridUrl || photo.thumbUrl}
                      alt={photo.name}
                      className={`h-full w-full object-contain transition ${isReplacing ? 'opacity-40' : ''}`}
                      loading="lazy"
                    />

                    {isReplacing && (
                      <div className="absolute inset-0 grid place-items-center bg-shell-bg/60">
                        <FaSync className="animate-spin text-lg text-shell-accent" />
                      </div>
                    )}

                    {selectMode && (
                      <span
                        className={`absolute left-2 top-2 grid h-6 w-6 place-items-center rounded border text-[12px] ${
                          isSelected
                            ? 'border-shell-accent bg-shell-accent text-shell-accent-ink'
                            : 'border-shell-line-strong bg-shell-surface/90 text-shell-ink'
                        }`}
                      >
                        {isSelected ? '✓' : ''}
                      </span>
                    )}

                    {isCurrentCover && (
                      <span className="absolute bottom-1.5 left-1.5 inline-flex items-center gap-1 rounded bg-shell-bg/85 px-1.5 py-0.5 text-[10px] font-semibold text-shell-accent">
                        <FaStar className="text-[9px]" />
                        Portada
                      </span>
                    )}
                  </div>

                  {/* Pie con nombre y menú */}
                  <div className="flex items-center justify-between gap-1.5 p-2">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[12px] font-medium text-shell-ink" title={photo.name}>
                        {photo.name}
                      </p>
                      <p className="truncate text-[10.5px] text-shell-muted tabular-nums">
                        {trimmedSearch && parentAlbum
                          ? `${parentAlbum.isRoot ? 'Inicio' : parentAlbum.name} · `
                          : ''}
                        {formatBytes(photo.size_bytes)}
                        {photo.width && photo.height ? ` · ${photo.width}×${photo.height}` : ''}
                      </p>
                    </div>

                    {!selectMode && (
                      <button
                        type="button"
                        aria-label={`Opciones de ${photo.name}`}
                        onClick={() => setOpenMenuId(menuOpen ? null : `photo:${photo.id}`)}
                        className="grid h-7 w-7 shrink-0 place-items-center rounded text-shell-muted hover:bg-shell-raised hover:text-shell-ink cursor-pointer"
                      >
                        <FaEllipsisV className="text-[11px]" />
                      </button>
                    )}
                  </div>

                  {/* Menú contextual táctil */}
                  {menuOpen && (
                    <div className="absolute bottom-10 right-1.5 z-30 w-44 rounded-lg border border-shell-line-strong bg-shell-surface p-1 shadow-lg">
                      <button
                        type="button"
                        onClick={() => {
                          setOpenMenuId(null);
                          setPreviewPhoto(photo);
                        }}
                        className="flex w-full items-center gap-2 rounded px-2.5 py-1.5 text-left text-[12px] text-shell-ink hover:bg-shell-raised cursor-pointer"
                      >
                        <FaEye className="text-[11px] text-shell-muted" />
                        <span>Ver detalle</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setOpenMenuId(null);
                          setNameModal({
                            open: true,
                            mode: 'rename_photo',
                            targetId: photo.id,
                            title: 'Renombrar imagen',
                            value: photo.name,
                            submitting: false,
                          });
                        }}
                        className="flex w-full items-center gap-2 rounded px-2.5 py-1.5 text-left text-[12px] text-shell-ink hover:bg-shell-raised cursor-pointer"
                      >
                        <FaEdit className="text-[11px] text-shell-muted" />
                        <span>Renombrar</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => triggerReplacePhoto(photo.id)}
                        className="flex w-full items-center gap-2 rounded px-2.5 py-1.5 text-left text-[12px] text-shell-ink hover:bg-shell-raised cursor-pointer"
                      >
                        <FaImages className="text-[11px] text-shell-muted" />
                        <span>Reemplazar imagen</span>
                      </button>
                      {sectionMode === 'catalog' && parentAlbum && !parentAlbum.isRoot && (
                        <button
                          type="button"
                          onClick={() => handleSetAsAlbumCover(photo)}
                          className="flex w-full items-center gap-2 rounded px-2.5 py-1.5 text-left text-[12px] text-shell-ink hover:bg-shell-raised cursor-pointer"
                        >
                          <FaStar className="text-[11px] text-shell-accent" />
                          <span>Usar como portada</span>
                        </button>
                      )}
                      {sectionMode === 'catalog' && (
                        <button
                          type="button"
                          onClick={() => {
                            setOpenMenuId(null);
                            setMoveModal({
                              open: true,
                              type: 'photos',
                              photoIds: [photo.id],
                              targetAlbumId: photo.album_id,
                              submitting: false,
                            });
                          }}
                          className="flex w-full items-center gap-2 rounded px-2.5 py-1.5 text-left text-[12px] text-shell-ink hover:bg-shell-raised cursor-pointer"
                        >
                          <FaExchangeAlt className="text-[11px] text-shell-muted" />
                          <span>Mover a…</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => requestDeleteSinglePhoto(photo)}
                        className="flex w-full items-center gap-2 rounded px-2.5 py-1.5 text-left text-[12px] text-shell-danger hover:bg-shell-raised cursor-pointer"
                      >
                        <FaTrash className="text-[11px]" />
                        <span>Eliminar</span>
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Barra flotante inferior de selección múltiple (móvil + desktop) */}
      {selectedPhotoIds.size > 0 && (
        <div className="fixed bottom-4 left-4 right-4 z-40 mx-auto flex max-w-xl flex-wrap items-center justify-between gap-2 rounded-xl border border-shell-accent/50 bg-shell-surface px-4 py-3 shadow-2xl">
          <span className="text-[13px] font-semibold text-shell-ink tabular-nums">
            {selectedPhotoIds.size} seleccionada{selectedPhotoIds.size === 1 ? '' : 's'}
          </span>
          <div className="flex items-center gap-2">
            {sectionMode === 'catalog' && (
              <button
                type="button"
                onClick={() =>
                  setMoveModal({
                    open: true,
                    type: 'photos',
                    photoIds: Array.from(selectedPhotoIds),
                    targetAlbumId: currentFolderId || rootAlbumId || '',
                    submitting: false,
                  })
                }
                className="rounded-md border border-shell-line-strong bg-shell-raised px-3 py-1.5 text-[12px] font-medium text-shell-ink hover:border-shell-muted cursor-pointer"
              >
                Mover a…
              </button>
            )}
            <button
              type="button"
              onClick={requestBulkDelete}
              className="rounded-md border border-shell-danger/50 bg-shell-danger px-3 py-1.5 text-[12px] font-semibold text-shell-accent-ink hover:opacity-90 cursor-pointer"
            >
              Eliminar ({selectedPhotoIds.size})
            </button>
            <button
              type="button"
              onClick={() => {
                setSelectedPhotoIds(new Set());
                setSelectMode(false);
              }}
              aria-label="Cancelar selección"
              className="rounded-md px-2 py-1.5 text-[12px] text-shell-muted hover:text-shell-ink cursor-pointer"
            >
              Cancelar
            </button>
          </div>
        </div>
      )}

      {/* Modal: Crear / Renombrar */}
      {nameModal.open && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-shell-bg/80 p-4">
          <form
            onSubmit={handleSubmitNameModal}
            className="w-full max-w-md rounded-lg border border-shell-line-strong bg-shell-surface p-5 shadow-xl"
          >
            <h3 className="text-[15px] font-semibold text-shell-ink">{nameModal.title}</h3>
            <input
              type="text"
              autoFocus
              required
              maxLength={nameModal.mode === 'rename_photo' ? 160 : 80}
              value={nameModal.value}
              onChange={(e) => setNameModal((p) => ({ ...p, value: e.target.value }))}
              placeholder={
                nameModal.mode === 'create_album' ? 'Ej. Polos Oversize' : 'Nuevo nombre...'
              }
              className="mt-3 h-[38px] w-full rounded-md border border-shell-line bg-shell-bg px-3 text-[13px] text-shell-ink focus:border-shell-accent focus:outline-none"
            />
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                disabled={nameModal.submitting}
                onClick={() => setNameModal((p) => ({ ...p, open: false }))}
                className="rounded-md border border-shell-line-strong bg-shell-raised px-3 py-1.5 text-[12.5px] font-medium text-shell-ink-soft hover:text-shell-ink cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={nameModal.submitting || !nameModal.value.trim()}
                className="rounded-md border border-shell-accent bg-shell-accent px-4 py-1.5 text-[12.5px] font-semibold text-shell-accent-ink disabled:opacity-50 cursor-pointer"
              >
                {nameModal.submitting ? 'Guardando…' : 'Guardar'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: Mover carpeta o fotos con buscador interactivo */}
      {moveModal.open && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-shell-bg/80 p-4 backdrop-blur-xs"
          onClick={() => !moveModal.submitting && setMoveModal((p) => ({ ...p, open: false }))}
        >
          <form
            onSubmit={handleSubmitMoveModal}
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[85dvh] w-full max-w-md flex-col rounded-xl border border-shell-line-strong bg-shell-surface p-5 shadow-2xl"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-[15px] font-semibold text-shell-ink">
                {moveModal.type === 'album'
                  ? 'Mover carpeta a…'
                  : `Mover ${moveModal.photoIds.length} foto(s) a…`}
              </h3>
              <button
                type="button"
                disabled={moveModal.submitting}
                onClick={() => setMoveModal((p) => ({ ...p, open: false }))}
                aria-label="Cerrar selector de destino"
                className="grid h-7 w-7 cursor-pointer place-items-center rounded-lg text-shell-muted hover:bg-shell-raised hover:text-shell-ink"
              >
                <FaTimes className="text-[11px]" />
              </button>
            </div>

            {/* Buscador instantáneo de carpeta destino */}
            <div className="relative mt-3">
              <FaSearch
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[11px] text-shell-muted"
                aria-hidden="true"
              />
              <input
                type="text"
                autoFocus
                aria-label="Buscar carpeta destino"
                value={moveSearchQuery}
                onChange={(e) => setMoveSearchQuery(e.target.value)}
                placeholder="Buscar carpeta destino..."
                className="h-[38px] w-full rounded-lg border border-shell-line-strong bg-shell-bg pl-8 pr-8 text-[12.5px] text-shell-ink placeholder:text-shell-muted focus:border-shell-accent focus:outline-none"
              />
              {moveSearchQuery && (
                <button
                  type="button"
                  onClick={() => setMoveSearchQuery('')}
                  aria-label="Limpiar búsqueda"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 cursor-pointer text-[11px] text-shell-muted hover:text-shell-ink"
                >
                  <FaTimes />
                </button>
              )}
            </div>

            {/* Lista filtrable de carpetas destino */}
            <div
              role="listbox"
              aria-label="Carpetas disponibles"
              className="mt-3 min-h-0 flex-1 space-y-1 overflow-y-auto rounded-lg border border-shell-line bg-shell-bg/60 p-1.5"
              style={{ maxHeight: '260px' }}
            >
              {moveDestinationOptions.length === 0 ? (
                <div className="py-8 text-center font-mono text-[11.5px] text-shell-muted">
                  No se encontraron carpetas para &quot;{moveSearchQuery}&quot;
                </div>
              ) : (
                moveDestinationOptions.map(({ album, label, parentTrail }) => {
                  const selected = moveModal.targetAlbumId === album.id;
                  return (
                    <button
                      key={album.id}
                      type="button"
                      role="option"
                      aria-selected={selected}
                      onClick={() => setMoveModal((p) => ({ ...p, targetAlbumId: album.id }))}
                      className={`flex w-full cursor-pointer items-center justify-between gap-2.5 rounded-lg border px-3 py-2 text-left transition ${
                        selected
                          ? 'border-shell-accent bg-shell-raised text-shell-ink'
                          : 'border-transparent text-shell-ink-soft hover:bg-shell-raised/70 hover:text-shell-ink'
                      }`}
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        {selected ? (
                          <FaFolderOpen className="h-3.5 w-3.5 shrink-0 text-shell-accent" aria-hidden="true" />
                        ) : (
                          <FaFolder className="h-3.5 w-3.5 shrink-0 text-shell-muted" aria-hidden="true" />
                        )}
                        <div className="min-w-0">
                          <div className="truncate text-[12.5px] font-semibold text-shell-ink">
                            {label}
                          </div>
                          <div className="truncate font-mono text-[10px] text-shell-muted">
                            {parentTrail}
                          </div>
                        </div>
                      </div>
                      {selected && (
                        <FaCheckCircle className="h-3.5 w-3.5 shrink-0 text-shell-accent" aria-hidden="true" />
                      )}
                    </button>
                  );
                })
              )}
            </div>

            <div className="mt-4 flex items-center justify-between gap-2 border-t border-shell-line pt-3">
              <span className="truncate font-mono text-[10.5px] text-shell-muted">
                {moveDestinationOptions.length} {moveDestinationOptions.length === 1 ? 'destino' : 'destinos'}
              </span>
              <div className="flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  disabled={moveModal.submitting}
                  onClick={() => setMoveModal((p) => ({ ...p, open: false }))}
                  className="cursor-pointer rounded-lg border border-shell-line-strong bg-shell-raised px-3 py-1.5 text-[12.5px] font-medium text-shell-ink-soft hover:text-shell-ink"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={moveModal.submitting || !moveModal.targetAlbumId}
                  className="cursor-pointer rounded-lg border border-shell-accent bg-shell-accent px-4 py-1.5 text-[12.5px] font-semibold text-shell-accent-ink disabled:opacity-50"
                >
                  {moveModal.submitting ? 'Moviendo…' : 'Mover aquí'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* Modal: Vista previa rápida de imagen */}
      {previewPhoto && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-shell-bg/85 p-4"
          onClick={() => setPreviewPhoto(null)}
        >
          <div
            className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-lg border border-shell-line-strong bg-shell-surface shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-shell-line px-4 py-3">
              <div className="min-w-0">
                <h3 className="truncate text-[14px] font-semibold text-shell-ink">
                  {previewPhoto.name}
                </h3>
                <p className="text-[11.5px] text-shell-muted tabular-nums">
                  {formatBytes(previewPhoto.size_bytes)}
                  {previewPhoto.width && previewPhoto.height
                    ? ` · ${previewPhoto.width}×${previewPhoto.height} px`
                    : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPreviewPhoto(null)}
                aria-label="Cerrar vista previa"
                className="grid h-8 w-8 place-items-center rounded text-shell-muted hover:bg-shell-raised hover:text-shell-ink cursor-pointer"
              >
                <FaTimes />
              </button>
            </div>

            <div className="flex flex-1 items-center justify-center overflow-auto bg-shell-bg p-4">
              <img
                src={previewPhoto.gridUrl || previewPhoto.fullUrl}
                alt={previewPhoto.name}
                className="max-h-[60vh] w-auto rounded object-contain"
              />
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 border-t border-shell-line px-4 py-3">
              <button
                type="button"
                onClick={() => {
                  const target = previewPhoto;
                  setPreviewPhoto(null);
                  setNameModal({
                    open: true,
                    mode: 'rename_photo',
                    targetId: target.id,
                    title: 'Renombrar imagen',
                    value: target.name,
                    submitting: false,
                  });
                }}
                className="inline-flex items-center gap-1.5 rounded-md border border-shell-line-strong bg-shell-raised px-3 py-1.5 text-[12px] font-medium text-shell-ink hover:border-shell-muted cursor-pointer"
              >
                <FaEdit className="text-[11px]" />
                <span>Renombrar</span>
              </button>
              <button
                type="button"
                onClick={() => triggerReplacePhoto(previewPhoto.id)}
                className="inline-flex items-center gap-1.5 rounded-md border border-shell-line-strong bg-shell-raised px-3 py-1.5 text-[12px] font-medium text-shell-ink hover:border-shell-muted cursor-pointer"
              >
                <FaImages className="text-[11px]" />
                <span>Reemplazar</span>
              </button>
              <button
                type="button"
                onClick={() => requestDeleteSinglePhoto(previewPhoto)}
                className="inline-flex items-center gap-1.5 rounded-md border border-shell-danger/50 bg-shell-danger px-3 py-1.5 text-[12px] font-semibold text-shell-accent-ink hover:opacity-90 cursor-pointer"
              >
                <FaTrash className="text-[11px]" />
                <span>Eliminar</span>
              </button>
            </div>
          </div>
        </div>
      )}

      <ShellConfirmModal
        isOpen={confirmState.isOpen}
        title={confirmState.title}
        message={confirmState.message}
        confirmLabel={confirmState.confirmLabel}
        tone="danger"
        onConfirm={confirmState.onConfirm}
        onCancel={() => setConfirmState((p) => ({ ...p, isOpen: false }))}
      />
    </div>
  );
}
