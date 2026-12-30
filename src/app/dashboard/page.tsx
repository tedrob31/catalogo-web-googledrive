'use client';

import { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { createClient } from '@/lib/supabase/client';
import { useRouter } from 'next/navigation';
import { FaGoogle, FaSync, FaCheckCircle, FaLock } from 'react-icons/fa';

import DashboardSidebar from '@/components/dashboard/DashboardSidebar';
import DashboardStatusStrip from '@/components/dashboard/DashboardStatusStrip';
import DriveTab, { AlbumItem } from '@/components/dashboard/DriveTab';
import MediaSourceSwitcher from '@/components/dashboard/MediaSourceSwitcher';
import NekoParadeStage from '@/components/dashboard/NekoParadeStage';
import WebMediaTab, { WebMediaUsage } from '@/components/dashboard/WebMediaTab';
import DesignTab from '@/components/dashboard/DesignTab';
import EffectsTab from '@/components/dashboard/EffectsTab';
import BrandingTab from '@/components/dashboard/BrandingTab';
import HistoryTab from '@/components/dashboard/HistoryTab';
import ShellToastStack, { ShellToastItem } from '@/components/dashboard/ShellToast';
import ShellConfirmModal from '@/components/dashboard/ShellConfirmModal';
import CoverSelectorModal from '@/components/dashboard/CoverSelectorModal';
import AccountSecurityModal from '@/components/dashboard/AccountSecurityModal';
import StudioLoader from '@/components/StudioLoader';
import StorefrontBuilder from '@/components/admin/StorefrontBuilder';
import AnalyticsDashboard from '@/components/AnalyticsDashboard';
import { ImageProfiles, optimizeWallpaperUrl } from '@/lib/cloudflare-images';
import { isDriveAuthOrScopeError } from '@/lib/drive-session';

export const dynamic = 'force-dynamic';

export default function TenantDashboard() {
  const router = useRouter();
  const supabase = createClient();

  const [loading, setLoading] = useState(true);
  const [user, setUser] = useState<any>(null);
  const [tenant, setTenant] = useState<any>(null);
  const [plan, setPlan] = useState<any>(null);
  const [integration, setIntegration] = useState<any>(null);

  // Pestaña activa
  const [activeTab, setActiveTab] = useState<
    'drive' | 'design' | 'effects' | 'branding' | 'storefront' | 'analytics' | 'history'
  >('drive');

  // Shell: cajón de navegación (móvil) y tema (escritorio mantiene el sidebar fijo).
  const [navOpen, setNavOpen] = useState(false);
  const [shellTheme, setShellTheme] = useState<'dark' | 'light'>('dark');
  const [showCats, setShowCats] = useState(true);

  // El tema se lee después de montar: leerlo en el render rompe la hidratación.
  useEffect(() => {
    const saved = window.localStorage.getItem('c4talogo.shell-theme');
    if (saved === 'light' || saved === 'dark') setShellTheme(saved);
    const savedCats = window.localStorage.getItem('c4talogo.neko-cats');
    if (savedCats === 'false') setShowCats(false);
  }, []);

  const toggleShellTheme = () => {
    setShellTheme((prev) => {
      const next = prev === 'dark' ? 'light' : 'dark';
      window.localStorage.setItem('c4talogo.shell-theme', next);
      return next;
    });
  };

  const toggleCats = () => {
    setShowCats((prev) => {
      const next = !prev;
      window.localStorage.setItem('c4talogo.neko-cats', String(next));
      return next;
    });
  };

  // Estado de Drive y Carpetas
  const [searchQuery, setSearchQuery] = useState('');
  const [searchingFolders, setSearchingFolders] = useState(false);
  const [folders, setFolders] = useState<Array<{ id: string; name: string }>>([]);
  const [selectedCatalogFolder, setSelectedCatalogFolder] = useState<{ id: string; name: string } | null>(null);
  const [selectedCoverFolder, setSelectedCoverFolder] = useState<{ id: string; name: string } | null>(null);
  const [savingFolders, setSavingFolders] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [cancellingSync, setCancellingSync] = useState(false);
  const [activeSyncLogId, setActiveSyncLogId] = useState<string | null>(null);
  const [syncProgress, setSyncProgress] = useState<{ processed: number; total: number; albums: number } | null>(null);
  const pollIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const [toasts, setToasts] = useState<ShellToastItem[]>([]);
  const [confirmDialog, setConfirmDialog] = useState<{
    isOpen: boolean;
    title: string;
    message: string;
    warningText?: string;
    requireText?: string;
    countdownSeconds?: number;
    confirmLabel?: string;
    tone?: 'danger' | 'warn' | 'accent';
    onConfirm: () => void | Promise<void>;
  }>({ isOpen: false, title: '', message: '', onConfirm: () => {} });

  const pushToast = useCallback((kind: ShellToastItem['kind'], text: string) => {
    const id = Date.now() + Math.floor(Math.random() * 1000);
    setToasts((prev) => [...prev.slice(-3), { id, kind, text }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((item) => item.id !== id));
    }, 4500);
  }, []);

  useEffect(() => {
    return () => {
      if (pollIntervalRef.current) clearInterval(pollIntervalRef.current);
    };
  }, []);
  const [authExpiredModalOpen, setAuthExpiredModalOpen] = useState(false);
  const [securityModalOpen, setSecurityModalOpen] = useState(false);

  // Álbumes e Imágenes para el gestor de portadas
  const [albums, setAlbums] = useState<AlbumItem[]>([]);
  const [availableCovers, setAvailableCovers] = useState<string[]>([]);
  const [detailedPhotos, setDetailedPhotos] = useState<any[]>([]);

  // Para Storefront Builder
  const [tenantAlbums, setTenantAlbums] = useState<any[]>([]);
  const [tenantAlbumUrls, setTenantAlbumUrls] = useState<string[]>([]);

  // Configuración Unificada (tenant_configs + settings JSONB)
  const [savingConfig, setSavingConfig] = useState(false);
  const [configForm, setConfigForm] = useState({
    name: '',
    subdomain: '',
    title: '',
    subtitle: '',
    whatsapp: '',
    logo_url: '',
    favicon_url: '',
    og_image: '',
    force_global_og_image: false,
    primary_color: '#111827',
    secondary_color: '#ffffff',
    text_color: '#000000',
    background_image: '',
    theme: 'light',
    grid_columns: 5,
    mobile_grid_columns: 2,
    card_border_width: 1,
    card_border_color: '#e5e7eb',
    hide_album_titles: false,
    hide_photo_names: false,
    photo_sort_order: 'desc' as 'desc' | 'asc',
    allow_photo_download: false,
    social_links: {
      instagram: '',
      facebook: '',
      tiktok: '',
    },
    seasonal_effect: 'none',
    seasonal_custom_icon: '',
    seasonal_duration: 0,
    click_effect: 'none',
    folder_covers: {} as Record<string, string>,
    custom_domain: '',
    custom_domain_enabled: false,
    redirect_to_custom_domain: false,
  });

  // Copia de respaldo guardada en Supabase para detección de cambios campo por campo
  const [savedConfig, setSavedConfig] = useState<typeof configForm | null>(null);
  const [savedFolderCovers, setSavedFolderCovers] = useState<Record<string, string>>({});

  // Logs
  const [logs, setLogs] = useState<any[]>([]);
  const [disconnectingDrive, setDisconnectingDrive] = useState(false);
  const [switchingSource, setSwitchingSource] = useState(false);
  const [quickUploadSignal, setQuickUploadSignal] = useState(0);
  const [pendingMediaChanges, setPendingMediaChanges] = useState(0);
  const [publishingMediaChanges, setPublishingMediaChanges] = useState(false);
  const [webMediaSectionSignal, setWebMediaSectionSignal] = useState<{
    mode: 'catalog' | 'covers';
    nonce: number;
  } | null>(null);
  const [webTreeRefreshSignal, setWebTreeRefreshSignal] = useState(0);

  // Modal de selección de portadas
  const [coverModal, setCoverModal] = useState<{
    isOpen: boolean;
    targetType: 'album' | 'media';
    targetId: string;
    title: string;
  }>({
    isOpen: false,
    targetType: 'album',
    targetId: '',
    title: '',
  });

  useEffect(() => {
    loadDashboardData();
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const err = params.get('error');
    const tabParam = params.get('tab');
    const connected = params.get('connected');

    if (tabParam === 'drive') {
      setActiveTab('drive');
    }

    if (err === 'insufficient_scope') {
      pushToast(
        'error',
        'Faltan permisos de Google Drive. Al reconectar, marca la casilla de ver/descargar archivos de Drive.'
      );
      setAuthExpiredModalOpen(true);
    } else if (err === 'oauth_denied') {
      pushToast('warn', 'Cancelaste la vinculación con Google Drive.');
    } else if (err) {
      pushToast('error', 'No se pudo completar la vinculación con Google Drive. Intenta nuevamente.');
    } else if (connected === 'true') {
      pushToast('ok', 'Cuenta de Google Drive vinculada (sesión válida por 7 días).');
    }

    if (err || connected) {
      const cleanUrl = tabParam ? `${window.location.pathname}?tab=${encodeURIComponent(tabParam)}` : window.location.pathname;
      window.history.replaceState({}, '', cleanUrl);
    }
  }, [pushToast]);

  async function loadDashboardData() {
    setLoading(true);
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      router.push('/login');
      return;
    }
    setUser(user);

    // 1. Cargar membresía y tenant
    let { data: membership } = await supabase
      .from('tenant_users')
      .select('role, tenant_id, tenants (*, subscription_plans (*))')
      .eq('user_id', user.id)
      .maybeSingle();

    if (!membership || !membership.tenants) {
      // Intentar auto-aprovisionamiento si el usuario está en la lista blanca o si la beta está abierta
      try {
        const provRes = await fetch('/api/tenant/auto-provision', {
          method: 'POST',
        });
        if (provRes.ok) {
          const provData = await provRes.json();
          if (provData.authorized && provData.tenant) {
            membership = {
              role: 'owner',
              tenant_id: provData.tenant.id,
              tenants: provData.tenant,
            };
          }
        }
      } catch (provErr) {
        console.error('Error auto-aprovisionando tienda:', provErr);
      }
    }

    if (!membership || !membership.tenants) {
      setLoading(false);
      return;
    }

    const t = membership.tenants as any;
    setTenant(t);
    setPlan(t.subscription_plans);

    // 2. Cargar configuración completa desde Supabase
    const { data: cfg } = await supabase
      .from('tenant_configs')
      .select('*')
      .eq('tenant_id', t.id)
      .single();

    if (cfg) {
      const rawSettings = (cfg.settings as Record<string, any>) || {};
      const loadedCovers = (rawSettings.folder_covers as Record<string, string>) || {};
      setSavedFolderCovers(loadedCovers);
      setPendingMediaChanges(Math.max(0, Number(rawSettings.media_pending_changes) || 0));
      const loadedData = {
        name: t.name,
        subdomain: t.subdomain,
        title: cfg.title || t.name,
        subtitle: cfg.subtitle || '',
        whatsapp: cfg.whatsapp || '',
        logo_url: cfg.logo_url || '',
        favicon_url: cfg.favicon_url || '',
        og_image: rawSettings.og_image || '',
        force_global_og_image: Boolean(rawSettings.force_global_og_image),
        primary_color: cfg.primary_color || '#111827',
        secondary_color: rawSettings.secondary_color || '#ffffff',
        text_color: rawSettings.text_color || '#000000',
        background_image: rawSettings.background_image || '',
        theme: cfg.theme || 'light',
        grid_columns: rawSettings.grid_columns || 5,
        mobile_grid_columns: rawSettings.mobile_grid_columns || 2,
        card_border_width:
          rawSettings.card_border_width !== undefined ? Number(rawSettings.card_border_width) : 1,
        card_border_color: rawSettings.card_border_color || '#e5e7eb',
        hide_album_titles: Boolean(rawSettings.hide_album_titles),
        hide_photo_names: Boolean(rawSettings.hide_photo_names),
        photo_sort_order: (rawSettings.photo_sort_order === 'asc' ? 'asc' : 'desc') as 'desc' | 'asc',
        allow_photo_download: Boolean(rawSettings.allow_photo_download),
        social_links: {
          instagram: (cfg.social_links as any)?.instagram || rawSettings.instagram || '',
          facebook: (cfg.social_links as any)?.facebook || rawSettings.facebook || '',
          tiktok: (cfg.social_links as any)?.tiktok || rawSettings.tiktok || '',
        },
        seasonal_effect: rawSettings.seasonal_effect || 'none',
        seasonal_custom_icon: rawSettings.seasonal_custom_icon || '',
        seasonal_duration: Number(rawSettings.seasonal_duration) || 0,
        click_effect: rawSettings.click_effect || 'none',
        folder_covers: loadedCovers,
        custom_domain: t.custom_domain || '',
        custom_domain_enabled: Boolean(t.custom_domain_enabled),
        redirect_to_custom_domain: Boolean(rawSettings.redirect_to_custom_domain),
      };
      setConfigForm(loadedData);
      setSavedConfig(loadedData);
    }

    // 3. Cargar google_integrations
    const { data: integ } = await supabase
      .from('google_integrations')
      .select(
        'tenant_id, google_email, catalog_folder_id, catalog_folder_name, cover_folder_id, cover_folder_name, last_synced_at, connected_at, is_connected'
      )
      .eq('tenant_id', t.id)
      .single();

    if (integ) {
      setIntegration(integ);
      if (integ.catalog_folder_id) {
        setSelectedCatalogFolder({
          id: integ.catalog_folder_id,
          name: integ.catalog_folder_name || 'Carpeta Principal',
        });
      }
      if (integ.cover_folder_id) {
        setSelectedCoverFolder({
          id: integ.cover_folder_id,
          name: integ.cover_folder_name || 'Carpeta de Portadas',
        });
      }
    }

    // 4. Cargar portadas y fotos disponibles vía API
    let photosMap = new Map<string, any>();
    try {
      const res = await fetch('/api/covers/');
      const data = await res.json();
      if (data.covers) setAvailableCovers(data.covers);
      if (data.photos) {
        setDetailedPhotos(data.photos);
        data.photos.forEach((p: any) => {
          photosMap.set(p.id, p);
          photosMap.set(p.r2_key, p);
        });
      }
    } catch (err) {
      console.error('Error cargando portadas:', err);
    }

    // 5. Cargar álbumes para el gestor de portadas y Storefront
    const { data: dbAlbums } = await supabase
      .from('albums')
      .select('id, name, slug, path, parent_id, cover_photo_r2_key, photos(id, r2_key, name)')
      .eq('tenant_id', t.id)
      .not('path', 'like', '_covers%')
      .order('order_index');

    if (dbAlbums) {
      const mappedAlbums: AlbumItem[] = dbAlbums.map((a: any) => {
        const albumPhotos = a.photos || [];
        const firstP = albumPhotos[0];
        const matchFirst = firstP ? photosMap.get(firstP.id) || photosMap.get(firstP.r2_key) : null;
        const matchCover = a.cover_photo_r2_key ? photosMap.get(a.cover_photo_r2_key) : null;

        return {
          id: a.id,
          name: a.name,
          slug: a.slug,
          path: a.path,
          parent_id: a.parent_id,
          photosCount: albumPhotos.length,
          firstPhotoThumb: matchFirst?.thumbnailUrl || matchFirst?.url || undefined,
          coverPhotoUrl: matchCover?.url || matchCover?.thumbnailUrl || undefined,
          cover_photo_r2_key: a.cover_photo_r2_key,
        };
      });
      setAlbums(mappedAlbums);

      setTenantAlbums(
        dbAlbums.map((a) => ({ id: a.id, name: a.name, photos: [], subAlbums: [] }))
      );
      setTenantAlbumUrls(dbAlbums.map((a) => a.path || a.slug));
    }

    // 6. Cargar historial de logs
    const { data: dbLogs } = await supabase
      .from('sync_logs')
      .select('*')
      .eq('tenant_id', t.id)
      .order('started_at', { ascending: false })
      .limit(6);

    if (dbLogs) {
      setLogs(dbLogs);
      if (dbLogs[0]?.status === 'syncing') {
        setSyncing(true);
        pollSync(dbLogs[0].id);
      }
    }

    setLoading(false);
  }

  async function handleSearchFolders() {
    if (!integration?.is_connected) {
      pushToast('warn', 'Debes conectar tu cuenta de Google Drive primero.');
      return;
    }
    setSearchingFolders(true);
    try {
      const res = await fetch(`/api/drive/folders?q=${encodeURIComponent(searchQuery)}`);
      const data = await res.json();
      if (data.folders) {
        setFolders(data.folders);
      } else if (data.error) {
        const errMsg = String(data.error);
        if (isDriveAuthOrScopeError(errMsg)) {
          setAuthExpiredModalOpen(true);
          loadDashboardData();
        } else {
          pushToast('error', `Error al buscar carpetas: ${errMsg}`);
        }
      }
    } catch (err: any) {
      console.error(err);
      if (isDriveAuthOrScopeError(err)) {
        setAuthExpiredModalOpen(true);
        loadDashboardData();
      }
    } finally {
      setSearchingFolders(false);
    }
  }

  async function executeSaveFolders(shouldAutoSync: boolean) {
    if (!selectedCatalogFolder) return;
    setSavingFolders(true);
    try {
      const res = await fetch('/api/drive/folders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          catalog_folder_id: selectedCatalogFolder.id,
          catalog_folder_name: selectedCatalogFolder.name,
          cover_folder_id: selectedCoverFolder?.id || null,
          cover_folder_name: selectedCoverFolder?.name || null,
        }),
      });
      const data = await res.json();
      if (data.success) {
        if (shouldAutoSync) {
          pushToast('ok', 'Carpetas actualizadas. Iniciando sincronización del catálogo…');
          await loadDashboardData();
          handleSyncNow();
        } else {
          pushToast('ok', 'Carpetas configuradas correctamente.');
          loadDashboardData();
        }
      } else {
        pushToast('error', data.error || 'Error al guardar carpetas.');
      }
    } catch (err) {
      console.error(err);
      pushToast('error', 'Error de conexión al guardar carpetas.');
    } finally {
      setSavingFolders(false);
    }
  }

  function handleSaveFolders() {
    if (!selectedCatalogFolder) {
      pushToast('warn', 'Por favor selecciona la carpeta principal de tu catálogo.');
      return;
    }
    const previousFolderId = integration?.catalog_folder_id;
    const isCatalogFolderChanged = Boolean(previousFolderId && previousFolderId !== selectedCatalogFolder.id);
    const previousCoverFolderId = integration?.cover_folder_id;
    const isCoverFolderChanged = (previousCoverFolderId || null) !== (selectedCoverFolder?.id || null);
    const hasSyncedPhotos = albums.some((a) => (a.photosCount || 0) > 0) || albums.length > 0;

    if (isCatalogFolderChanged) {
      setConfirmDialog({
        isOpen: true,
        title: '¿Cambiar carpeta principal del catálogo?',
        message:
          `Carpeta anterior: "${integration?.catalog_folder_name || 'Anterior'}"\n` +
          `Nueva carpeta: "${selectedCatalogFolder.name}"`,
        warningText: hasSyncedPhotos
          ? 'Atención: al guardar y sincronizar con otra carpeta, se perderán los álbumes, fotos y portadas sincronizadas de la carpeta anterior y se reemplazarán por la nueva.'
          : 'Al guardar se sincronizará la estructura de la nueva carpeta seleccionada.',
        requireText: hasSyncedPhotos ? 'CAMBIAR CARPETA' : undefined,
        countdownSeconds: hasSyncedPhotos ? 5 : 0,
        confirmLabel: 'Guardar y sincronizar',
        tone: hasSyncedPhotos ? 'danger' : 'warn',
        onConfirm: async () => {
          setConfirmDialog((prev) => ({ ...prev, isOpen: false }));
          await executeSaveFolders(true);
        },
      });
      return;
    }

    if (isCoverFolderChanged && hasSyncedPhotos && previousCoverFolderId) {
      setConfirmDialog({
        isOpen: true,
        title: '¿Cambiar carpeta de portadas?',
        message:
          `Portadas anteriores: "${integration?.cover_folder_name || 'Anterior'}"\n` +
          `Nueva selección: "${selectedCoverFolder?.name || 'Automática (1ra foto)'}"`,
        warningText:
          'Atención: al cambiar o quitar la carpeta de portadas se reemplazarán las carátulas sincronizadas actualmente en tu catálogo.',
        requireText: 'CAMBIAR PORTADAS',
        countdownSeconds: 5,
        confirmLabel: 'Guardar y sincronizar',
        tone: 'warn',
        onConfirm: async () => {
          setConfirmDialog((prev) => ({ ...prev, isOpen: false }));
          await executeSaveFolders(true);
        },
      });
      return;
    }

    executeSaveFolders(isCoverFolderChanged);
  }

  function handleDisconnectDrive() {
    setConfirmDialog({
      isOpen: true,
      title: 'Desvincular cuenta de Google Drive',
      message:
        '• Se cerrará la conexión con tu cuenta de Google Drive.\n' +
        '• La sincronización quedará en pausa hasta que vuelvas a conectarla.',
      confirmLabel: 'Desvincular Drive',
      tone: 'danger',
      onConfirm: async () => {
        setConfirmDialog((prev) => ({ ...prev, isOpen: false }));
        setDisconnectingDrive(true);
        try {
          const res = await fetch('/api/auth/google/disconnect', { method: 'POST' });
          const data = await res.json();
          if (data.success) {
            pushToast('ok', 'Cuenta de Google Drive desvinculada correctamente.');
            setSelectedCatalogFolder(null);
            setSelectedCoverFolder(null);
            setIntegration(null);
            await loadDashboardData();
          } else {
            pushToast('error', data.error || 'Error al desvincular la cuenta.');
          }
        } catch (err) {
          console.error('Error desvinculando cuenta:', err);
          pushToast('error', 'Error de conexión al intentar desvincular la cuenta.');
        } finally {
          setDisconnectingDrive(false);
        }
      },
    });
  }

  function pollSync(logId: string) {
    if (pollIntervalRef.current) {
      clearInterval(pollIntervalRef.current);
    }
    setActiveSyncLogId(logId);

    const interval = setInterval(async () => {
      try {
        const res = await fetch(`/api/sync/?logId=${logId}`);
        const data = await res.json();
        if (data.success && data.log) {
          setSyncProgress({
            processed: Number(data.log.items_processed || 0),
            total: Number(data.log.total_photos || 0),
            albums: Number(data.log.total_albums || 0),
          });

          if (data.log.status === 'completed') {
            clearInterval(interval);
            pollIntervalRef.current = null;
            setSyncing(false);
            setCancellingSync(false);
            setActiveSyncLogId(null);
            setSyncProgress(null);
            pushToast('ok', `Sincronización completada: ${data.log.items_processed || 0} fotos procesadas.`);
            loadDashboardData();
          } else if (data.log.status === 'failed') {
            clearInterval(interval);
            pollIntervalRef.current = null;
            setSyncing(false);
            setCancellingSync(false);
            setActiveSyncLogId(null);
            setSyncProgress(null);

            const errMsg = String(data.log.error_message || '');

            if (isDriveAuthOrScopeError(errMsg)) {
              setAuthExpiredModalOpen(true);
            } else if (errMsg.toLowerCase().includes('cancelada')) {
              pushToast('warn', 'Sincronización cancelada.');
            } else {
              pushToast('error', `Error en sincronización: ${errMsg || 'Desconocido'}`);
            }
            loadDashboardData();
          }
        }
      } catch (e) {
        console.error('Error en polling de sincronización:', e);
      }
    }, 3000);
    pollIntervalRef.current = interval;
  }

  async function handleCancelSync() {
    setCancellingSync(true);
    try {
      const url = activeSyncLogId ? `/api/sync/?logId=${activeSyncLogId}` : '/api/sync/';
      const res = await fetch(url, { method: 'DELETE' });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        pushToast('error', data.error || 'No se pudo cancelar la sincronización.');
        setCancellingSync(false);
      } else {
        pushToast('warn', 'Cancelando sincronización en curso…');
      }
    } catch {
      pushToast('error', 'Error de conexión al cancelar sincronización.');
      setCancellingSync(false);
    }
  }

  async function handleSyncNow() {
    setSyncing(true);
    setSyncProgress({ processed: 0, total: 0, albums: 0 });
    try {
      const res = await fetch('/api/sync/', { method: 'POST' });
      const data = await res.json();
      if (data.success && data.logId) {
        pollSync(data.logId);
      } else {
        const errMsg = String(data.error || data.message || '');

        if (isDriveAuthOrScopeError(errMsg)) {
          setAuthExpiredModalOpen(true);
          loadDashboardData();
        } else {
          pushToast('error', errMsg || 'Error al iniciar sincronización.');
        }
        setSyncing(false);
        setSyncProgress(null);
      }
    } catch (err: any) {
      const errMsg = String(err?.message || '');
      if (isDriveAuthOrScopeError(errMsg)) {
        setAuthExpiredModalOpen(true);
        loadDashboardData();
      } else {
        pushToast('error', errMsg || 'Error durante la sincronización.');
      }
      setSyncing(false);
      setSyncProgress(null);
    }
  }

  // Recarga liviana de álbumes y portadas sin reiniciar la vista activa (usada tras editar en Gestor Web)
  const refreshMediaMetadata = useCallback(async () => {
    if (!tenant?.id) return;
    try {
      let photosMap = new Map<string, any>();
      const res = await fetch('/api/covers/');
      const data = await res.json();
      if (data.covers) setAvailableCovers(data.covers);
      if (data.photos) {
        setDetailedPhotos(data.photos);
        data.photos.forEach((p: any) => {
          photosMap.set(p.id, p);
          photosMap.set(p.r2_key, p);
        });
      }

      const { data: dbAlbums } = await supabase
        .from('albums')
        .select('id, name, slug, path, parent_id, cover_photo_r2_key, photos(id, r2_key, name)')
        .eq('tenant_id', tenant.id)
        .not('path', 'like', '_covers%')
        .order('order_index');

      if (dbAlbums) {
        const mappedAlbums: AlbumItem[] = dbAlbums.map((a: any) => {
          const albumPhotos = a.photos || [];
          const firstP = albumPhotos[0];
          const matchFirst = firstP ? photosMap.get(firstP.id) || photosMap.get(firstP.r2_key) : null;
          const matchCover = a.cover_photo_r2_key ? photosMap.get(a.cover_photo_r2_key) : null;

          return {
            id: a.id,
            name: a.name,
            slug: a.slug,
            path: a.path,
            parent_id: a.parent_id,
            photosCount: albumPhotos.length,
            firstPhotoThumb: matchFirst?.thumbnailUrl || matchFirst?.url || undefined,
            coverPhotoUrl: matchCover?.url || matchCover?.thumbnailUrl || undefined,
            cover_photo_r2_key: a.cover_photo_r2_key,
          };
        });
        setAlbums(mappedAlbums);
        setTenantAlbums(
          dbAlbums.map((a) => ({ id: a.id, name: a.name, photos: [], subAlbums: [] }))
        );
        setTenantAlbumUrls(dbAlbums.map((a) => a.path || a.slug));
      }
    } catch (err) {
      console.error('Error refrescando metadatos de media:', err);
    }
  }, [tenant?.id, supabase]);

  const handleUsageUpdate = useCallback((usage: WebMediaUsage) => {
    setTenant((prev: any) =>
      prev
        ? {
            ...prev,
            current_photos_count: usage.photosCount,
            current_storage_bytes: usage.storageBytes,
          }
        : prev
    );
  }, []);

  async function handlePublishMediaChanges() {
    if (publishingMediaChanges || pendingMediaChanges === 0) return;
    setPublishingMediaChanges(true);
    try {
      const res = await fetch('/api/media/publish/', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) {
        pushToast('error', data.error || 'No se pudieron publicar los cambios.');
        return;
      }
      setPendingMediaChanges(0);
      if (data.usage) handleUsageUpdate(data.usage);
      pushToast('ok', data.message || 'Cambios publicados en tu catálogo público.');
      await refreshMediaMetadata();
    } catch {
      pushToast('error', 'Error de conexión al publicar cambios.');
    } finally {
      setPublishingMediaChanges(false);
    }
  }

  async function executeSourceChange(targetSource: 'drive' | 'internal', clearCatalogFirst = false) {
    setConfirmDialog((prev) => ({ ...prev, isOpen: false }));
    setSwitchingSource(true);
    try {
      const res = await fetch('/api/media/source/', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ targetSource, clearCatalogFirst }),
      });
      const data = await res.json();
      if (!res.ok) {
        pushToast('error', data.error || 'No se pudo cambiar la fuente.');
        return;
      }
      pushToast('ok', data.message || 'Fuente actualizada.');
      await loadDashboardData();
    } catch {
      pushToast('error', 'Error de conexión al cambiar la fuente.');
    } finally {
      setSwitchingSource(false);
    }
  }

  function handleSelectMediaSource(target: 'drive' | 'internal') {
    const currentSource: 'drive' | 'internal' = tenant?.media_source === 'internal' ? 'internal' : 'drive';
    if (target === currentSource || switchingSource) return;

    const totalPhotosCount = albums.reduce((n, a) => n + (a.photosCount || 0), 0);
    const nonRootAlbumsCount = albums.filter((a) => a.parent_id !== null).length;

    if (target === 'internal') {
      setConfirmDialog({
        isOpen: true,
        title: '¿Cambiar a Gestor Web Interno?',
        message:
          totalPhotosCount > 0 || nonRootAlbumsCount > 0
            ? 'Tus carpetas y fotos actuales se conservarán en el panel para gestionarlas directamente desde la web.'
            : 'Activarás el Gestor Web para crear carpetas y subir fotos directo desde tu PC o celular sin usar Google Drive.',
        warningText:
          'Atención: esta acción detiene la sincronización con Google Drive y desvincula su estructura. Si después quieres volver a Google Drive, no podrás migrar tus fotos de vuelta y tendrás que vaciar primero todo el catálogo web.',
        requireText: 'ACTIVAR GESTOR WEB',
        countdownSeconds: 5,
        confirmLabel: 'Activar Gestor Web',
        tone: 'warn',
        onConfirm: () => executeSourceChange('internal', false),
      });
      return;
    }

    // Caso internal -> drive
    const hasContent = totalPhotosCount > 0 || nonRootAlbumsCount > 0;
    if (hasContent) {
      setConfirmDialog({
        isOpen: true,
        title: 'Cambio a Google Drive bloqueado',
        message: `Tu Gestor Web tiene ${totalPhotosCount} foto(s) y ${nonRootAlbumsCount} carpeta(s). Google Drive solo funciona en modo lectura y no permite migrar archivos desde la web.`,
        warningText:
          'Para volver a Google Drive debes vaciar primero todo tu catálogo web. Esto eliminará permanentemente las carpetas y fotos actuales de tu catálogo web.',
        requireText: 'VACIAR Y USAR DRIVE',
        countdownSeconds: 5,
        confirmLabel: 'Vaciar Gestor Web y usar Drive',
        tone: 'danger',
        onConfirm: () => executeSourceChange('drive', true),
      });
      return;
    }

    setConfirmDialog({
      isOpen: true,
      title: 'Cambiar a Google Drive',
      message: 'Tu catálogo web está vacío. Cambiarás la fuente a Google Drive para sincronizar tus carpetas desde Google.',
      confirmLabel: 'Usar Google Drive',
      tone: 'accent',
      onConfirm: () => executeSourceChange('drive', false),
    });
  }

  // Detección precisa de cambios por cada pestaña para habilitar botones y enviar solo lo modificado
  const hasBrandingChanges = useMemo(() => {
    if (!savedConfig) return false;
    return (
      configForm.name !== savedConfig.name ||
      configForm.subdomain !== savedConfig.subdomain ||
      configForm.custom_domain !== savedConfig.custom_domain ||
      Boolean(configForm.redirect_to_custom_domain) !== Boolean(savedConfig.redirect_to_custom_domain) ||
      configForm.title !== savedConfig.title ||
      configForm.subtitle !== savedConfig.subtitle ||
      configForm.whatsapp !== savedConfig.whatsapp ||
      configForm.logo_url !== savedConfig.logo_url ||
      configForm.favicon_url !== savedConfig.favicon_url ||
      configForm.og_image !== savedConfig.og_image ||
      Boolean(configForm.force_global_og_image) !== Boolean(savedConfig.force_global_og_image) ||
      configForm.social_links?.instagram !== savedConfig.social_links?.instagram ||
      configForm.social_links?.facebook !== savedConfig.social_links?.facebook ||
      configForm.social_links?.tiktok !== savedConfig.social_links?.tiktok
    );
  }, [configForm, savedConfig]);

  const hasDesignChanges = useMemo(() => {
    if (!savedConfig) return false;
    return (
      configForm.primary_color !== savedConfig.primary_color ||
      configForm.secondary_color !== savedConfig.secondary_color ||
      configForm.text_color !== savedConfig.text_color ||
      configForm.background_image !== savedConfig.background_image ||
      Boolean(configForm.allow_photo_download) !== Boolean(savedConfig.allow_photo_download) ||
      configForm.theme !== savedConfig.theme ||
      configForm.grid_columns !== savedConfig.grid_columns ||
      configForm.mobile_grid_columns !== savedConfig.mobile_grid_columns ||
      Boolean(configForm.hide_album_titles) !== Boolean(savedConfig.hide_album_titles) ||
      Boolean(configForm.hide_photo_names) !== Boolean(savedConfig.hide_photo_names) ||
      configForm.photo_sort_order !== savedConfig.photo_sort_order ||
      configForm.card_border_width !== savedConfig.card_border_width ||
      configForm.card_border_color !== savedConfig.card_border_color
    );
  }, [configForm, savedConfig]);

  const hasEffectsChanges = useMemo(() => {
    if (!savedConfig) return false;
    return (
      configForm.seasonal_effect !== savedConfig.seasonal_effect ||
      configForm.seasonal_custom_icon !== savedConfig.seasonal_custom_icon ||
      configForm.seasonal_duration !== savedConfig.seasonal_duration ||
      configForm.click_effect !== savedConfig.click_effect
    );
  }, [configForm, savedConfig]);

  async function handleSaveBrandingConfig(e?: React.FormEvent) {
    if (e) e.preventDefault();
    if (!hasBrandingChanges || !savedConfig) return;

    setSavingConfig(true);
    try {
      const payload: Record<string, any> = {};

      if (configForm.name !== savedConfig.name) payload.name = configForm.name;
      if (configForm.subdomain !== savedConfig.subdomain) {
        payload.subdomain = configForm.subdomain.trim().toLowerCase().replace(/[^a-z0-9-]/g, '');
      }
      if (configForm.custom_domain !== savedConfig.custom_domain) {
        payload.custom_domain = configForm.custom_domain;
      }
      if (Boolean(configForm.redirect_to_custom_domain) !== Boolean(savedConfig.redirect_to_custom_domain)) {
        payload.redirectToCustomDomain = configForm.redirect_to_custom_domain;
      }
      if (configForm.title !== savedConfig.title) payload.siteTitle = configForm.title;
      if (configForm.subtitle !== savedConfig.subtitle) payload.siteDescription = configForm.subtitle;
      if (configForm.whatsapp !== savedConfig.whatsapp) payload.whatsappNumber = configForm.whatsapp;
      if (configForm.logo_url !== savedConfig.logo_url) payload.logoUrl = configForm.logo_url;
      if (configForm.favicon_url !== savedConfig.favicon_url) payload.favicon = configForm.favicon_url;
      if (configForm.og_image !== savedConfig.og_image) payload.ogImage = configForm.og_image;
      if (Boolean(configForm.force_global_og_image) !== Boolean(savedConfig.force_global_og_image)) {
        payload.forceGlobalOgImage = configForm.force_global_og_image;
      }
      if (
        configForm.social_links?.instagram !== savedConfig.social_links?.instagram ||
        configForm.social_links?.facebook !== savedConfig.social_links?.facebook ||
        configForm.social_links?.tiktok !== savedConfig.social_links?.tiktok
      ) {
        payload.social_links = configForm.social_links;
      }

      const res = await fetch('/api/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Error al guardar la configuración');

      if (data.updated) {
        setTenant((prev: any) => ({
          ...prev,
          name: data.updated.name ?? prev?.name,
          subdomain: data.updated.subdomain ?? prev?.subdomain,
          custom_domain: data.updated.custom_domain !== undefined ? data.updated.custom_domain : prev?.custom_domain,
        }));
      }

      pushToast('ok', 'Marca y SEO guardados exitosamente.');
      await loadDashboardData();
    } catch (err: any) {
      pushToast('error', err.message || 'Error guardando cambios.');
    } finally {
      setSavingConfig(false);
    }
  }

  async function handleSaveDesignConfig(e?: React.FormEvent) {
    if (e) e.preventDefault();
    if (!hasDesignChanges || !savedConfig) return;

    setSavingConfig(true);
    try {
      const payload: Record<string, any> = {};

      if (configForm.primary_color !== savedConfig.primary_color) payload.primaryColor = configForm.primary_color;
      if (configForm.secondary_color !== savedConfig.secondary_color) payload.secondaryColor = configForm.secondary_color;
      if (configForm.text_color !== savedConfig.text_color) payload.textColor = configForm.text_color;
      if (configForm.background_image !== savedConfig.background_image) payload.backgroundImage = configForm.background_image;
      if (Boolean(configForm.allow_photo_download) !== Boolean(savedConfig.allow_photo_download)) {
        payload.allowPhotoDownload = configForm.allow_photo_download;
      }
      if (configForm.theme !== savedConfig.theme) payload.theme = configForm.theme;
      if (configForm.grid_columns !== savedConfig.grid_columns) payload.gridColumns = configForm.grid_columns;
      if (configForm.mobile_grid_columns !== savedConfig.mobile_grid_columns) payload.mobileGridColumns = configForm.mobile_grid_columns;
      if (Boolean(configForm.hide_album_titles) !== Boolean(savedConfig.hide_album_titles)) payload.hideAlbumTitles = configForm.hide_album_titles;
      if (Boolean(configForm.hide_photo_names) !== Boolean(savedConfig.hide_photo_names)) payload.hidePhotoNames = configForm.hide_photo_names;
      if (configForm.photo_sort_order !== savedConfig.photo_sort_order) payload.photoSortOrder = configForm.photo_sort_order;
      if (configForm.card_border_width !== savedConfig.card_border_width) payload.cardBorderWidth = configForm.card_border_width;
      if (configForm.card_border_color !== savedConfig.card_border_color) payload.cardBorderColor = configForm.card_border_color;

      const res = await fetch('/api/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Error al guardar diseño');

      pushToast('ok', 'Diseño guardado exitosamente.');
      await loadDashboardData();
    } catch (err: any) {
      pushToast('error', err.message || 'Error guardando diseño.');
    } finally {
      setSavingConfig(false);
    }
  }

  async function handleSaveEffectsConfig(e?: React.FormEvent) {
    if (e) e.preventDefault();
    if (!hasEffectsChanges || !savedConfig) return;

    setSavingConfig(true);
    try {
      const payload: Record<string, any> = {};

      if (configForm.seasonal_effect !== savedConfig.seasonal_effect) payload.seasonalEffect = configForm.seasonal_effect;
      if (configForm.seasonal_custom_icon !== savedConfig.seasonal_custom_icon) payload.seasonalCustomIcon = configForm.seasonal_custom_icon;
      if (configForm.seasonal_duration !== savedConfig.seasonal_duration) payload.seasonalDuration = configForm.seasonal_duration;
      if (configForm.click_effect !== savedConfig.click_effect) payload.clickEffect = configForm.click_effect;

      const res = await fetch('/api/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Error al guardar efectos');

      pushToast('ok', 'Efectos guardados exitosamente.');
      await loadDashboardData();
    } catch (err: any) {
      pushToast('error', err.message || 'Error guardando efectos.');
    } finally {
      setSavingConfig(false);
    }
  }

  // Manejo de Selección de Portada
  function handleOpenCoverSelector(albumId: string) {
    const album = albums.find((a) => a.id === albumId);
    setCoverModal({
      isOpen: true,
      targetType: 'album',
      targetId: albumId,
      title: `Elegir Portada para: ${album?.name || 'Álbum'}`,
    });
  }

  function handleOpenMediaSelector(field: '__LOGO__' | '__FAVICON__' | '__OG__' | '__BACKGROUND__') {
    const titles: Record<string, string> = {
      __LOGO__: 'Seleccionar Imagen para el Logotipo',
      __FAVICON__: 'Seleccionar Icono para el Favicon',
      __OG__: 'Seleccionar Portada para Redes Sociales (OG Image)',
      __BACKGROUND__: 'Seleccionar Foto de Fondo Fija para el Catálogo',
    };
    setCoverModal({
      isOpen: true,
      targetType: 'media',
      targetId: field,
      title: titles[field] || 'Seleccionar Imagen',
    });
  }

  const [pendingR2Keys, setPendingR2Keys] = useState<Record<string, string | null>>({});
  const [savingCovers, setSavingCovers] = useState<boolean>(false);

  // Detección precisa de cambios comparando estado actual vs guardado en Supabase
  const hasCoverChanges = useMemo(() => {
    const savedKeys = Object.keys(savedFolderCovers);
    const currentKeys = Object.keys(configForm.folder_covers);

    if (savedKeys.length !== currentKeys.length) return true;
    for (const key of currentKeys) {
      if (configForm.folder_covers[key] !== savedFolderCovers[key]) return true;
    }
    return false;
  }, [savedFolderCovers, configForm.folder_covers]);

  const pendingCoverCount = useMemo(() => {
    let count = 0;
    const allKeys = new Set([...Object.keys(savedFolderCovers), ...Object.keys(configForm.folder_covers)]);
    for (const k of allKeys) {
      if (configForm.folder_covers[k] !== savedFolderCovers[k]) count++;
    }
    return count;
  }, [savedFolderCovers, configForm.folder_covers]);

  async function handleSelectCover(url: string, r2Key?: string) {
    if (!coverModal.targetId) return;

    if (coverModal.targetType === 'album') {
      const albumId = coverModal.targetId;
      const newCovers = { ...configForm.folder_covers, [albumId]: url };
      setConfigForm((prev) => ({ ...prev, folder_covers: newCovers }));

      if (tenant?.media_source === 'internal') {
        try {
          const res = await fetch(`/api/media/albums/${albumId}/`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ coverPhotoR2Key: r2Key || null }),
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || 'Error asignando portada.');
          if (typeof data.pendingChanges === 'number') {
            setPendingMediaChanges(data.pendingChanges);
          }
          setWebTreeRefreshSignal((n) => n + 1);
          await refreshMediaMetadata();
          pushToast('ok', 'Portada asignada en borrador. Pulsa «Publicar cambios» al finalizar.');
        } catch (err: any) {
          pushToast('error', err?.message || 'No se pudo guardar la portada.');
        }
        return;
      }

      if (r2Key) {
        setPendingR2Keys((prev) => ({ ...prev, [albumId]: r2Key }));
      }
    } else if (coverModal.targetType === 'media') {
      if (coverModal.targetId === '__LOGO__') {
        setConfigForm((prev) => ({ ...prev, logo_url: url }));
      } else if (coverModal.targetId === '__FAVICON__') {
        setConfigForm((prev) => ({ ...prev, favicon_url: url }));
      } else if (coverModal.targetId === '__OG__') {
        setConfigForm((prev) => ({ ...prev, og_image: url }));
      } else if (coverModal.targetId === '__BACKGROUND__') {
        const bgUrl = r2Key ? ImageProfiles.wallpaper(r2Key) : optimizeWallpaperUrl(url);
        setConfigForm((prev) => ({ ...prev, background_image: bgUrl }));
      }
    }
  }

  function handleResetCover(albumId: string) {
    setConfigForm((prev) => {
      const next = { ...prev.folder_covers };
      delete next[albumId];
      return { ...prev, folder_covers: next };
    });
    setPendingR2Keys((prev) => ({ ...prev, [albumId]: null }));
  }

  function handleDiscardCoverChanges() {
    setConfigForm((prev) => ({ ...prev, folder_covers: savedFolderCovers }));
    setPendingR2Keys({});
  }

  async function handleSaveCoverChanges() {
    setSavingCovers(true);
    try {
      // 1. Actualizar primero las claves R2 en albums antes de invalidar RAM/CDN en /api/config
      for (const [albumId, r2Key] of Object.entries(pendingR2Keys)) {
        const { error: albErr } = await supabase
          .from('albums')
          .update({ cover_photo_r2_key: r2Key, updated_at: new Date().toISOString() })
          .eq('id', albumId);
        if (albErr) {
          throw new Error(albErr.message || 'Error al actualizar portada de álbum');
        }
      }

      // 2. Guardar en tenant_configs (invalida RAM y purga Cloudflare una sola vez)
      const res = await fetch('/api/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ folderCovers: configForm.folder_covers }),
      });

      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || 'Error al guardar portadas');
      }

      setSavedFolderCovers(configForm.folder_covers);
      setPendingR2Keys({});
      pushToast('ok', 'Portadas guardadas y catálogo actualizado.');
      await loadDashboardData();
    } catch (err: any) {
      pushToast('error', err.message || 'Error guardando portadas.');
    } finally {
      setSavingCovers(false);
    }
  }

  const handleSignOut = () => supabase.auth.signOut().then(() => router.push('/login'));

  const baseDomain = process.env.NEXT_PUBLIC_BASE_DOMAIN || 'c4talogo.com';

  if (loading) {
    return <StudioLoader label="Cargando panel de inquilino..." theme={shellTheme} />;
  }

  // Si el usuario no tiene ninguna tienda asignada (no autorizado en fase beta)
  if (!tenant) {
    return (
      <div className="min-h-screen bg-shell-bg text-shell-ink flex flex-col items-center justify-center p-6 text-center">
        <div className="w-14 h-14 rounded-2xl bg-shell-warn/10 border border-shell-warn/30 text-shell-warn flex items-center justify-center mb-4 text-xl shadow-sm">
          <FaLock />
        </div>
        <h1 className="text-2xl font-bold mb-2 tracking-tight text-shell-ink">Acceso No Autorizado</h1>
        <p className="text-shell-ink-soft max-w-md text-xs mb-4 leading-relaxed">
          Has iniciado sesión como <span className="text-shell-ink font-semibold">{user?.email}</span>, pero esta cuenta no tiene una tienda autorizada ni se encuentra en la lista de acceso de la fase de pruebas de <strong className="text-shell-accent">c4talogo.com</strong>.
        </p>
        <p className="text-shell-muted max-w-sm text-xs mb-6">
          Si eres cliente o dueño de una tienda y deseas activar tu catálogo, solicita tu alta con el administrador de la plataforma.
        </p>
        <button
          onClick={handleSignOut}
          className="neko-btn-lime px-5 py-2.5 rounded-xl text-xs cursor-pointer"
        >
          Cerrar Sesión
        </button>
      </div>
    );
  }

  const mediaSource: 'drive' | 'internal' = tenant?.media_source === 'internal' ? 'internal' : 'drive';
  const totalPhotosCount = albums.reduce((n, a) => n + (a.photosCount || 0), 0);
  const nonRootAlbumsCount = albums.filter((a) => a.parent_id !== null).length;
  const hasInternalContent = mediaSource === 'internal' && (totalPhotosCount > 0 || nonRootAlbumsCount > 0);
  const isCustomDomainActive = Boolean(tenant?.custom_domain && tenant?.custom_domain_enabled);
  const tenantDisplayHost = isCustomDomainActive
    ? tenant.custom_domain
    : tenant?.subdomain
      ? `${tenant.subdomain}.${baseDomain}`
      : baseDomain;
  const storefrontHref = isCustomDomainActive
    ? `https://${tenant.custom_domain}`
    : tenant?.subdomain
      ? `https://${tenant.subdomain}.${baseDomain}`
      : undefined;

  return (
    <div
      className={`min-h-screen bg-shell-bg text-shell-ink flex flex-col font-sans lg:pl-[252px] ${
        shellTheme === 'light' ? 'theme-light' : ''
      }`}
    >
      {/* 0. Navegación lateral persistente Obsidian Studio */}
      <DashboardSidebar
        activeTab={activeTab}
        onTabChange={setActiveTab}
        baseDomain={baseDomain}
        mediaSource={mediaSource}
        onSelectSource={handleSelectMediaSource}
        driveConnected={integration ? Boolean(integration.is_connected) : null}
        driveConnectedAt={integration?.connected_at ?? null}
        planName={plan?.name || 'Plan'}
        albumsCount={albums.length}
        photosCount={totalPhotosCount}
        photosLimit={plan?.max_photos ?? null}
        badge={<>{plan?.name || 'Plan'} · {albums.length} álbumes</>}
        onOpenSecurityModal={() => setSecurityModalOpen(true)}
        onSignOut={handleSignOut}
        open={navOpen}
        onClose={() => setNavOpen(false)}
      />

      {/* Main Container */}
      <main className={`w-full flex-1 ${showCats ? 'pb-20' : 'pb-8'}`}>
        {/* 1. Header único unificado (identidad de tienda + estado + telemetría sin MB + acciones) */}
        <DashboardStatusStrip
          tenantName={tenant?.name || 'Mi Tienda'}
          tenantHost={tenantDisplayHost}
          storefrontHref={storefrontHref}
          isCustomDomainActive={isCustomDomainActive}
          mediaSource={mediaSource}
          driveConnected={integration ? Boolean(integration.is_connected) : null}
          driveConnectedAt={integration?.connected_at ?? null}
          syncing={syncing}
          onSyncNow={handleSyncNow}
          onQuickUpload={() => {
            setActiveTab('drive');
            setQuickUploadSignal((n) => n + 1);
          }}
          pendingMediaChanges={pendingMediaChanges}
          publishingMediaChanges={publishingMediaChanges}
          onPublishMediaChanges={handlePublishMediaChanges}
          onCancelSync={handleCancelSync}
          cancellingSync={cancellingSync}
          syncProgress={syncProgress}
          lastSyncAt={integration?.last_synced_at ?? null}
          photosCount={totalPhotosCount}
          photosLimit={plan?.max_photos ?? null}
          albumsCount={albums.length}
          onOpenNav={() => setNavOpen(true)}
          theme={shellTheme}
          onToggleTheme={toggleShellTheme}
          showCats={showCats}
          onToggleCats={toggleCats}
        />

        {/* Contenido: ancho acotado y padding propio */}
        <div className="mx-auto max-w-[1140px] px-4 py-6 sm:px-6 sm:py-8">


        {/* 4. Contenido Modular de Cada Pestaña */}
        {activeTab === 'drive' && (
          <div>
            <MediaSourceSwitcher
              currentSource={mediaSource}
              switching={switchingSource}
              hasInternalContent={hasInternalContent}
              onSelectSource={handleSelectMediaSource}
            />
            {mediaSource === 'internal' ? (
              <WebMediaTab
                onNotify={pushToast}
                onCatalogChanged={refreshMediaMetadata}
                onUsageUpdate={handleUsageUpdate}
                quickUploadSignal={quickUploadSignal}
                pendingChanges={pendingMediaChanges}
                publishingChanges={publishingMediaChanges}
                onPublishChanges={handlePublishMediaChanges}
                onPendingChangesUpdate={setPendingMediaChanges}
                onOpenCoverSelector={handleOpenCoverSelector}
                sectionSwitchSignal={webMediaSectionSignal}
                treeRefreshSignal={webTreeRefreshSignal}
              />
            ) : (
              <DriveTab
                integration={integration}
                searchQuery={searchQuery}
                setSearchQuery={setSearchQuery}
                searchingFolders={searchingFolders}
                folders={folders}
                selectedCatalogFolder={selectedCatalogFolder}
                setSelectedCatalogFolder={setSelectedCatalogFolder}
                selectedCoverFolder={selectedCoverFolder}
                setSelectedCoverFolder={setSelectedCoverFolder}
                savingFolders={savingFolders}
                onSearchFolders={handleSearchFolders}
                onSaveFolders={handleSaveFolders}
                albums={albums}
                folderCovers={configForm.folder_covers}
                savedFolderCovers={savedFolderCovers}
                hasPendingChanges={hasCoverChanges}
                pendingCount={pendingCoverCount}
                onSaveCoverChanges={handleSaveCoverChanges}
                onDiscardCoverChanges={handleDiscardCoverChanges}
                onResetCover={handleResetCover}
                savingCovers={savingCovers}
                onOpenCoverSelector={handleOpenCoverSelector}
                onDisconnectDrive={handleDisconnectDrive}
                disconnectingDrive={disconnectingDrive}
                syncing={syncing}
                cancellingSync={cancellingSync}
                syncProgress={syncProgress}
                onSyncNow={handleSyncNow}
                onCancelSync={handleCancelSync}
                photosCount={totalPhotosCount}
              />
            )}
          </div>
        )}

        {activeTab === 'design' && (
          <DesignTab
            configForm={configForm}
            setConfigForm={setConfigForm}
            savingConfig={savingConfig}
            onSaveConfig={handleSaveDesignConfig}
            onOpenMediaSelector={handleOpenMediaSelector}
            hasChanges={hasDesignChanges}
          />
        )}

        {activeTab === 'effects' && (
          <EffectsTab
            configForm={configForm}
            setConfigForm={setConfigForm}
            savingConfig={savingConfig}
            onSaveConfig={handleSaveEffectsConfig}
            hasChanges={hasEffectsChanges}
          />
        )}

        {activeTab === 'branding' && (
          <BrandingTab
            configForm={configForm}
            setConfigForm={setConfigForm}
            baseDomain={baseDomain}
            savedSubdomain={savedConfig?.subdomain || ''}
            savingConfig={savingConfig}
            onSaveConfig={handleSaveBrandingConfig}
            onOpenMediaSelector={handleOpenMediaSelector}
            hasChanges={hasBrandingChanges}
          />
        )}

        {activeTab === 'storefront' && (
          <StorefrontBuilder
            availableCovers={availableCovers}
            allAlbums={tenantAlbums}
            allAlbumUrls={tenantAlbumUrls}
            seedAlbums={albums.map((a) => ({
              id: a.id,
              name: a.name,
              slug: a.slug,
              path: a.path,
              coverUrl: configForm.folder_covers?.[a.id] || a.coverPhotoUrl || a.firstPhotoThumb || '',
            }))}
            brandPreview={{
              siteTitle: configForm.title || tenant?.name || 'Mi Tienda',
              primaryColor: configForm.primary_color || '#111827',
              secondaryColor: configForm.secondary_color || '#ffffff',
              textColor: configForm.text_color || '#0f172a',
            }}
            onNotify={pushToast}
          />
        )}

        {activeTab === 'analytics' && <AnalyticsDashboard />}

        {activeTab === 'history' && <HistoryTab logs={logs} />}
        </div>
      </main>

      {/* 5. Modal Reutilizable de Selección de Portadas */}
      <CoverSelectorModal
        isOpen={coverModal.isOpen}
        onClose={() => setCoverModal({ isOpen: false, targetType: 'album', targetId: '', title: '' })}
        onSelect={handleSelectCover}
        title={coverModal.title}
        availableCovers={availableCovers}
        detailedPhotos={detailedPhotos}
        emptyActionLabel={mediaSource === 'internal' ? 'Subir imágenes a Portadas' : undefined}
        onEmptyAction={
          mediaSource === 'internal'
            ? () => {
                setActiveTab('drive');
                setWebMediaSectionSignal({ mode: 'covers', nonce: Date.now() });
              }
            : undefined
        }
      />

      {/* 6. Modal Amigable de Sesión Expirada (7 días en Beta) */}
      {authExpiredModalOpen && (
        <div className="fixed inset-0 z-50 bg-shell-bg/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="neko-card border-shell-warn/40 rounded-2xl max-w-md w-full p-6 shadow-2xl animate-in fade-in zoom-in-95 duration-200">
            <div className="w-12 h-12 rounded-full bg-shell-warn/10 border border-shell-warn/30 text-shell-warn flex items-center justify-center mb-4 text-xl">
              <FaGoogle />
            </div>
            <h3 className="text-base font-bold text-shell-ink mb-2">
              Tu sesión de Google Drive necesita renovarse
            </h3>
            <p className="text-xs text-shell-ink-soft leading-relaxed mb-4">
              Por políticas de seguridad de Google en fase de prueba (Beta), la vinculación caduca cada <strong>7 días</strong> (o si faltan permisos de lectura en Drive).
            </p>
            <div className="p-3 bg-shell-raised rounded-xl border border-shell-line text-xs text-shell-ink-soft mb-6">
              <p className="flex items-center gap-1.5 text-shell-accent font-semibold mb-1">
                <FaCheckCircle className="text-xs" />
                <span>Tu catálogo público sigue funcionando</span>
              </p>
              Tus clientes pueden seguir viendo tus productos con normalidad. Al reconectar conservarás tus carpetas ya seleccionadas.
            </div>
            <div className="flex flex-col sm:flex-row gap-2">
              <a
                href="/api/auth/google"
                className="neko-btn-lime flex-1 py-2.5 px-4 text-xs rounded-xl text-center flex items-center justify-center gap-2"
              >
                <FaGoogle />
                <span>Reconectar Google Drive</span>
              </a>
              <button
                onClick={() => setAuthExpiredModalOpen(false)}
                className="py-2.5 px-4 bg-shell-raised border border-shell-line hover:border-shell-line-strong text-shell-ink-soft text-xs rounded-xl font-medium transition cursor-pointer"
              >
                Cerrar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Gatitos Neko caminando abajo: Copito, Oro y Negra */}
      <NekoParadeStage
        visible={showCats}
        syncing={syncing}
        driveConnected={integration ? Boolean(integration.is_connected) : null}
        mediaSource={mediaSource}
        photosCount={totalPhotosCount}
        albumsCount={albums.length}
      />

      {/* 7. Modal de Seguridad y Asignación de Contraseña */}
      <AccountSecurityModal
        isOpen={securityModalOpen}
        onClose={() => setSecurityModalOpen(false)}
        userEmail={user?.email || ''}
      />

      <ShellConfirmModal
        isOpen={confirmDialog.isOpen}
        title={confirmDialog.title}
        message={confirmDialog.message}
        warningText={confirmDialog.warningText}
        requireText={confirmDialog.requireText}
        countdownSeconds={confirmDialog.countdownSeconds}
        confirmLabel={confirmDialog.confirmLabel}
        tone={confirmDialog.tone}
        onConfirm={confirmDialog.onConfirm}
        onCancel={() => setConfirmDialog((prev) => ({ ...prev, isOpen: false }))}
      />

      <ShellToastStack
        toasts={toasts}
        onDismiss={(id) => setToasts((prev) => prev.filter((item) => item.id !== id))}
      />
    </div>
  );
}
