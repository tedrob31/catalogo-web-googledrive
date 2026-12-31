'use client';

import { useState, useMemo, useEffect, useRef, useCallback } from 'react';
import { CacheStructure, Album, PhotoItem, findPathToAlbum, findAlbumBySlugPath } from '@/lib/types';
import { AppConfig } from '@/lib/config';
import { slugify } from '@/lib/utils';
import AlbumCard from './AlbumCard';
import PhotoCard from './PhotoCard';
import Lightbox from "yet-another-react-lightbox";
import "yet-another-react-lightbox/styles.css";
import Zoom from "yet-another-react-lightbox/plugins/zoom";
import Download from "yet-another-react-lightbox/plugins/download";
import { useRouter } from 'next/navigation';

import { FiSearch, FiArrowLeft, FiGrid, FiHome } from 'react-icons/fi';
import { FaWhatsapp, FaInstagram, FaTiktok, FaFacebook } from 'react-icons/fa';
import { StorefrontConfig } from '@/lib/storefront';
import StorefrontView from './storefront/StorefrontView';
import SeasonalEffects from './SeasonalEffects';
import ClickEffects from './ClickEffects';
import { hexToRgba, isColorDark } from '@/lib/theme-presets';
import { optimizeWallpaperUrl } from '@/lib/cloudflare-images';
import { isWidePhotoDimensions, resolveEffectiveGridColumns } from '@/lib/photo-layout';

interface CatalogViewProps {
    data: CacheStructure | null;
    config: AppConfig;
    initialPath?: Album[];
    storefront?: StorefrontConfig;
    tenantId?: string;
}

function formatSocialUrl(value: string, platform: 'instagram' | 'tiktok' | 'facebook'): string {
    const clean = value.trim();
    if (clean.startsWith('http://') || clean.startsWith('https://')) return clean;
    if (platform === 'instagram') {
        const handle = clean.replace(/^@/, '');
        return `https://instagram.com/${handle}`;
    }
    if (platform === 'tiktok') {
        const handle = clean.startsWith('@') ? clean : `@${clean}`;
        return `https://tiktok.com/${handle}`;
    }
    if (platform === 'facebook') {
        return `https://facebook.com/${clean}`;
    }
    return clean;
}

export default function CatalogView({ data, config, initialPath, storefront, tenantId }: CatalogViewProps) {
    const rootAlbum = data?.root;
    const router = useRouter();

    // Estado de navegación en cliente instantáneo (0ms)
    const [activePath, setActivePath] = useState<Album[]>(initialPath || (rootAlbum ? [rootAlbum] : []));
    const [searchQuery, setSearchQuery] = useState('');
    const [lightboxPhotoIndex, setLightboxPhotoIndex] = useState<number>(-1);
    const lightboxIndexRef = useRef<number>(-1);
    const lightboxHistoryPushedRef = useRef<boolean>(false);
    lightboxIndexRef.current = lightboxPhotoIndex;
    const [downloadStatus, setDownloadStatus] = useState<'idle' | 'downloading' | 'done'>('idle');
    const downloadingRef = useRef(false);
    const downloadResetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const [measuredWideIds, setMeasuredWideIds] = useState<Record<string, true>>({});

    useEffect(() => {
        return () => {
            if (downloadResetTimerRef.current) clearTimeout(downloadResetTimerRef.current);
        };
    }, []);

    useEffect(() => {
        if (lightboxPhotoIndex < 0 && !downloadingRef.current) {
            setDownloadStatus('idle');
        }
    }, [lightboxPhotoIndex]);
    const handleWideDetected = useCallback((photoId: string) => {
        setMeasuredWideIds((prev) => (prev[photoId] ? prev : { ...prev, [photoId]: true }));
    }, []);

    // Sincronizar si cambia initialPath desde SSR (evitar re-renders y ciclos si los álbumes son idénticos)
    useEffect(() => {
        if (initialPath && initialPath.length > 0) {
            setActivePath(prev => {
                if (
                    prev.length === initialPath.length &&
                    prev.every((alb, idx) => alb.id === initialPath[idx].id)
                ) {
                    return prev;
                }
                return initialPath;
            });
        }
    }, [initialPath]);

    // Refrescar silenciosamente en segundo plano con limitador (mínimo 30 segundos entre peticiones)
    // Esto garantiza que cientos de usuarios simultáneos navegando carpetas o alternando pestañas
    // no saturen el ancho de banda ni el servidor, mientras se mantiene el catálogo siempre actualizado.
    const lastBackgroundRefreshRef = useRef<number>(0);
    const triggerBackgroundRefresh = useCallback((minIntervalMs = 3000) => {
        const now = Date.now();
        if (now - lastBackgroundRefreshRef.current > minIntervalMs) {
            lastBackgroundRefreshRef.current = now;
            router.refresh();
        }
    }, [router]);

    // Refrescar automáticamente con el servidor cuando el usuario vuelve a enfocar la pestaña de la tienda
    useEffect(() => {
        const onVisibilityChange = () => {
            if (document.visibilityState === 'visible') {
                triggerBackgroundRefresh(3000);
            }
        };
        document.addEventListener('visibilitychange', onVisibilityChange);
        window.addEventListener('focus', onVisibilityChange);
        return () => {
            document.removeEventListener('visibilitychange', onVisibilityChange);
            window.removeEventListener('focus', onVisibilityChange);
        };
    }, [triggerBackgroundRefresh]);

    // Mantener sincronizado el álbum actual siempre con los datos frescos de rootAlbum (props)
    const currentAlbum = useMemo(() => {
        if (!rootAlbum) return null;
        const currentTargetId = activePath[activePath.length - 1]?.id;
        if (!currentTargetId || currentTargetId === rootAlbum.id) {
            return rootAlbum;
        }
        const freshPath = findPathToAlbum(rootAlbum, currentTargetId);
        return freshPath ? freshPath[freshPath.length - 1] : rootAlbum;
    }, [rootAlbum, activePath]);

    // Enviar evento de métrica no bloqueante a la API
    const sendMetricPayload = useCallback(
        (
            pathStr: string,
            title: string,
            eventType: 'view' | 'whatsapp',
            isUniqueDaily: boolean = false
        ) => {
            if (!tenantId) return;
            try {
                const payload = JSON.stringify({
                    tenant_id: tenantId,
                    path: pathStr || '/',
                    title: title || 'Catálogo Principal',
                    event_type: eventType,
                    ...(eventType !== 'whatsapp' && isUniqueDaily ? { is_unique_daily: true } : {}),
                });

                if (typeof navigator !== 'undefined' && navigator.sendBeacon) {
                    const blob = new Blob([payload], { type: 'application/json' });
                    navigator.sendBeacon('/api/analytics/track/', blob);
                } else {
                    fetch('/api/analytics/track/', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: payload,
                        keepalive: true,
                    }).catch(() => {});
                }
            } catch {
                // Silencioso para garantizar que no interrumpa al usuario
            }
        },
        [tenantId]
    );

    // Registro separado de:
    // 1) Visitante único diario por dispositivo (localStorage YYYY-MM-DD, máximo +1 por día por tienda)
    // 2) Vista por categoría/sección (ventana de cooldown de 15 min por ruta en la sesión)
    const inMemoryViewsRef = useRef<Map<string, number>>(new Map());
    const inMemoryDailyUniqueRef = useRef<Set<string>>(new Set());
    const trackPageView = useCallback(
        (pathStr: string, title: string) => {
            if (!tenantId || typeof window === 'undefined') return;

            const now = Date.now();
            const VIEW_COOLDOWN_MS = 15 * 60 * 1000; // 15 minutos por categoría en la misma sesión
            const viewKey = `c4t_view_${tenantId}_${pathStr}`;
            const dateStr = new Date().toISOString().split('T')[0];
            const dailyPrefix = `c4t_day_visit_${tenantId}_`;
            const dailyKey = `${dailyPrefix}${dateStr}`;

            let isUniqueDaily = false;
            try {
                if (window.localStorage.getItem(dailyKey) !== '1') {
                    isUniqueDaily = true;
                    window.localStorage.setItem(dailyKey, '1');
                    for (let i = window.localStorage.length - 1; i >= 0; i--) {
                        const existingKey = window.localStorage.key(i);
                        if (existingKey && existingKey.startsWith(dailyPrefix) && existingKey !== dailyKey) {
                            window.localStorage.removeItem(existingKey);
                        }
                    }
                }
            } catch {
                if (!inMemoryDailyUniqueRef.current.has(dailyKey)) {
                    isUniqueDaily = true;
                    inMemoryDailyUniqueRef.current.add(dailyKey);
                }
            }

            let isCooldownActive = false;
            try {
                const lastTracked = Number(sessionStorage.getItem(viewKey) || 0);
                if (lastTracked && now - lastTracked < VIEW_COOLDOWN_MS) {
                    isCooldownActive = true;
                } else {
                    sessionStorage.setItem(viewKey, String(now));
                }
            } catch {
                const lastTracked = inMemoryViewsRef.current.get(viewKey) || 0;
                if (lastTracked && now - lastTracked < VIEW_COOLDOWN_MS) {
                    isCooldownActive = true;
                } else {
                    inMemoryViewsRef.current.set(viewKey, now);
                }
            }

            // Si ya se registró esta ruta recientemente y tampoco es el primer ingreso único del día, omitir
            if (isCooldownActive && !isUniqueDaily) {
                return;
            }

            sendMetricPayload(pathStr, title, 'view', isUniqueDaily);
        },
        [tenantId, sendMetricPayload]
    );

    // Registro de clics a WhatsApp con debounce (mínimo 3 segundos entre clics)
    const lastWhatsappClickRef = useRef<number>(0);
    const trackWhatsappClick = useCallback(
        (pathStr: string, title: string) => {
            if (!tenantId) return;
            const now = Date.now();
            if (now - lastWhatsappClickRef.current < 3000) {
                return;
            }
            lastWhatsappClickRef.current = now;
            sendMetricPayload(pathStr, title, 'whatsapp');
        },
        [tenantId, sendMetricPayload]
    );

    // Construcción de ruta canónica y título para métricas
    const currentPathStr = useMemo(() => {
        if (!activePath || activePath.length <= 1) return '/';
        const segments = activePath.slice(1).map(a => slugify(a.name));
        return segments.length > 0 ? '/' + segments.join('/') : '/';
    }, [activePath]);

    const currentAlbumTitle = useMemo(() => {
        if (!activePath || activePath.length === 0) return rootAlbum?.name || 'Catálogo Principal';
        return activePath[activePath.length - 1]?.name || rootAlbum?.name || 'Catálogo Principal';
    }, [activePath, rootAlbum?.name]);

    // Registrar vista al ingresar o navegar entre álbumes
    useEffect(() => {
        if (!rootAlbum) return;
        trackPageView(currentPathStr, currentAlbumTitle);
    }, [currentPathStr, currentAlbumTitle, rootAlbum, trackPageView]);

    // Search Logic
    const searchResults = useMemo(() => {
        if (!searchQuery || !rootAlbum) return null;

        const term = searchQuery.toLowerCase();
        const foundAlbums: Album[] = [];
        const foundPhotos: PhotoItem[] = [];
        const MAX_PHOTOS = 20;

        const searchRecursive = (album: Album) => {
            if (foundPhotos.length >= MAX_PHOTOS) return;

            if (album.name.toLowerCase().includes(term)) {
                foundAlbums.push(album);
            }

            for (const p of album.photos) {
                if (foundPhotos.length >= MAX_PHOTOS) break;
                if (p.name.toLowerCase().includes(term)) {
                    foundPhotos.push(p);
                }
            }

            album.subAlbums.forEach(searchRecursive);
        };

        rootAlbum.subAlbums.forEach(searchRecursive);

        for (const p of rootAlbum.photos) {
            if (foundPhotos.length >= MAX_PHOTOS) break;
            if (p.name.toLowerCase().includes(term)) foundPhotos.push(p);
        }

        return { albums: foundAlbums, photos: foundPhotos };
    }, [searchQuery, rootAlbum]);

    // Soporte para botones de Atrás / Adelante del navegador y celular (0ms)
    useEffect(() => {
        const handlePopState = () => {
            // 1. Si el Lightbox estaba abierto, cerrarlo siempre primero para evitar modal negro pegado
            if (lightboxIndexRef.current >= 0) {
                lightboxHistoryPushedRef.current = false;
                setLightboxPhotoIndex(-1);
            }

            if (!rootAlbum) return;
            const rawSegments = window.location.pathname.split('/').filter(Boolean);
            const normalizedSegments =
                rawSegments.length > 0 &&
                (rawSegments[0] === 'catalogo' || rawSegments[0] === slugify(rootAlbum.name))
                    ? rawSegments.slice(1)
                    : rawSegments;
            const targetPath =
                normalizedSegments.length === 0
                    ? [rootAlbum]
                    : findAlbumBySlugPath(rootAlbum, rawSegments) ||
                      findAlbumBySlugPath(rootAlbum, normalizedSegments) || [rootAlbum];

            setActivePath((prev) => {
                if (
                    prev.length === targetPath.length &&
                    prev.every((alb, idx) => alb.id === targetPath[idx].id)
                ) {
                    return prev;
                }
                return targetPath;
            });
        };

        window.addEventListener('popstate', handlePopState);
        return () => window.removeEventListener('popstate', handlePopState);
    }, [rootAlbum]);

    // Memoizado y ANTES del return temprano: un hook no puede quedar despues de una salida
    // anticipada, o el orden de hooks cambia entre renders.
    const plugins = useMemo(() => {
        return config.allowPhotoDownload ? [Zoom, Download] : [Zoom];
    }, [config.allowPhotoDownload]);

    if (!rootAlbum) {
        return (
            <div className="flex h-screen items-center justify-center p-8 bg-white dark:bg-black text-black dark:text-white">
                <div className="text-center">
                    <h1 className="text-2xl font-bold mb-4">Catálogo no sincronizado</h1>
                    <p className="text-gray-500 dark:text-gray-400">Por favor configura y sincroniza el catálogo en el panel de Administración.</p>
                </div>
            </div>
        );
    }

    // Determine what to show
    const isSearching = !!searchQuery;
    const visibleAlbums = isSearching ? searchResults!.albums : currentAlbum?.subAlbums || [];
    const visiblePhotos = isSearching ? searchResults!.photos : currentAlbum?.photos || [];
    const configuredDesktopCols = config.gridColumns || 5;
    const configuredMobileCols = config.mobileGridColumns || 2;
    const hasWideVisiblePhoto = visiblePhotos.some(
        (photo) => measuredWideIds[photo.id] || isWidePhotoDimensions(photo.width, photo.height)
    );
    const effectiveDesktopCols = resolveEffectiveGridColumns(configuredDesktopCols, hasWideVisiblePhoto);

    // Handlers con navegación instantánea (0ms) y sincronización de URL
    const constructUrl = (path: Album[]) => {
        const segments = path.slice(1).map(a => slugify(a.name));
        return segments.length > 0 ? '/' + segments.join('/') + '/' : '/';
    };

    const handleNavigate = (album: Album) => {
        setSearchQuery('');
        lightboxHistoryPushedRef.current = false;
        setLightboxPhotoIndex(-1);

        let newPath: Album[];
        if (isSearching && rootAlbum) {
            const absolutePath = findPathToAlbum(rootAlbum, album.id);
            newPath = absolutePath || [...activePath, album];
        } else {
            newPath = [...activePath, album];
        }

        // 1. Navegación instantánea en memoria (0ms)
        setActivePath(newPath);

        // 2. Sincronizar URL en el navegador sin bloquear con peticiones de servidor
        const newUrl = constructUrl(newPath);
        window.history.pushState({ path: newPath.map(a => a.id) }, '', newUrl);
        window.scrollTo({ top: 0, behavior: 'smooth' });

        // 3. Refrescar silenciosamente en background solo si ha pasado suficiente tiempo (throttle)
        triggerBackgroundRefresh();
    };

    const handleBack = () => {
        if (activePath.length > 1) {
            lightboxHistoryPushedRef.current = false;
            setLightboxPhotoIndex(-1);
            const newPath = activePath.slice(0, -1);
            setActivePath(newPath);
            const newUrl = constructUrl(newPath);
            window.history.pushState({ path: newPath.map(a => a.id) }, '', newUrl);
            window.scrollTo({ top: 0, behavior: 'smooth' });
            triggerBackgroundRefresh();
        }
    };

    const handleBreadcrumb = (index: number) => {
        lightboxHistoryPushedRef.current = false;
        setLightboxPhotoIndex(-1);
        const newPath = activePath.slice(0, index + 1);
        setActivePath(newPath);
        const newUrl = constructUrl(newPath);
        window.history.pushState({ path: newPath.map(a => a.id) }, '', newUrl);
        window.scrollTo({ top: 0, behavior: 'smooth' });
        triggerBackgroundRefresh();
    };

    // Lightbox handlers con soporte nativo para botón Atrás del navegador / celular
    const openLightbox = (index: number) => {
        if (typeof window !== 'undefined' && !lightboxHistoryPushedRef.current) {
            window.history.pushState(
                { ...(window.history.state || {}), c4tLightbox: true },
                '',
                window.location.href
            );
            lightboxHistoryPushedRef.current = true;
        }
        setLightboxPhotoIndex(index);
    };

    const closeLightbox = () => {
        setLightboxPhotoIndex(-1);
        if (typeof window !== 'undefined' && lightboxHistoryPushedRef.current) {
            lightboxHistoryPushedRef.current = false;
            window.history.back();
        }
    };

    const isWhiteColor = !config.secondaryColor || config.secondaryColor.toLowerCase() === '#ffffff' || config.secondaryColor.toLowerCase() === '#fff';
    const hasCustomBgColor = !isWhiteColor;
    const isDark = hasCustomBgColor ? isColorDark(config.secondaryColor) : false;

    const textColor = config.textColor || (isDark ? '#f8fafc' : '#0f172a');
    const headerBgColor = hexToRgba(config.secondaryColor || (isDark ? '#090d16' : '#ffffff'), 0.88);
    const headerBorderColor = config.cardBorderColor || (isDark ? 'rgba(255, 255, 255, 0.1)' : 'rgba(0, 0, 0, 0.08)');

    const mainStyle: React.CSSProperties = {
        backgroundColor: hasCustomBgColor && !config.backgroundImage ? config.secondaryColor : undefined,
        color: hasCustomBgColor ? textColor : undefined,
    };

    const hasSocialLinks = Boolean(
        config.socialLinks?.instagram ||
        config.socialLinks?.tiktok ||
        config.socialLinks?.facebook ||
        config.whatsappNumber
    );

    return (
        <div
            className={`min-h-screen flex flex-col transition-colors relative ${hasCustomBgColor && isDark ? 'dark' : ''} ${
                config.backgroundImage
                    ? 'bg-transparent'
                    : hasCustomBgColor
                    ? ''
                    : 'bg-white dark:bg-zinc-950 text-gray-900 dark:text-gray-100'
            }`}
            style={mainStyle}
        >
            {/* Foto de fondo fija (wallpaper) con aceleración por hardware aislada en GPU (0ms lag en celulares) */}
            {config.backgroundImage && (
                <>
                    <div
                        className="fixed top-0 left-0 w-full h-[100dvh] pointer-events-none -z-10 bg-cover bg-center bg-no-repeat [transform:translate3d(0,0,0)] [backface-visibility:hidden] will-change-transform"
                        style={{
                            backgroundImage: `url(${optimizeWallpaperUrl(config.backgroundImage)})`,
                        }}
                    />
                    {/* Filtro scrim de opacidad para garantizar lectura y contraste de fotos */}
                    <div
                        className="fixed inset-0 pointer-events-none -z-10"
                        style={{
                            backgroundColor: hasCustomBgColor ? config.secondaryColor : (isDark ? '#000000' : '#ffffff'),
                            opacity: isDark ? 0.45 : 0.25,
                        }}
                    />
                </>
            )}

            <SeasonalEffects config={config} />
            <ClickEffects config={config} />

            {/* Header / Search Bar con Adaptación Translúcida Dinámica según el Tema */}
            <header
                className={`sticky top-0 z-40 backdrop-blur-md border-b p-3.5 sm:p-4 transition-colors relative ${
                    hasCustomBgColor
                        ? ''
                        : 'bg-white/85 dark:bg-zinc-950/85 border-gray-200 dark:border-zinc-800 text-gray-900 dark:text-gray-100'
                }`}
                style={
                    hasCustomBgColor
                        ? {
                              backgroundColor: headerBgColor,
                              borderColor: headerBorderColor,
                              color: textColor,
                          }
                        : undefined
                }
            >
                <div className="max-w-7xl mx-auto flex gap-3 sm:gap-4 items-center">
                    {/* Navigation Controls con contraste permanente garantizado */}
                    {(activePath.length > 1 || searchQuery) && (
                        <button
                            onClick={() => {
                                if (searchQuery) {
                                    setSearchQuery('');
                                    if (rootAlbum) {
                                        setActivePath([rootAlbum]);
                                        window.history.pushState({}, '', constructUrl([rootAlbum]));
                                    }
                                } else {
                                    handleBack();
                                }
                            }}
                            className={`p-2 rounded-full transition-colors cursor-pointer shrink-0 ${
                                hasCustomBgColor
                                    ? ''
                                    : 'text-gray-800 dark:text-gray-100 hover:bg-gray-100 dark:hover:bg-zinc-800 bg-black/5 dark:bg-white/10'
                            }`}
                            style={
                                hasCustomBgColor
                                    ? {
                                          color: textColor,
                                          backgroundColor: isDark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(0, 0, 0, 0.05)',
                                      }
                                    : undefined
                            }
                            title={searchQuery ? "Ir al Inicio" : "Atrás"}
                        >
                            {searchQuery ? (
                                <FiHome size={20} className="sm:w-[22px] sm:h-[22px]" />
                            ) : (
                                <FiArrowLeft size={20} className="sm:w-[22px] sm:h-[22px]" />
                            )}
                        </button>
                    )}

                    <div
                        className={`flex-1 flex items-center gap-2 rounded-full px-4 py-2 border transition-colors ${
                            hasCustomBgColor
                                ? ''
                                : 'bg-gray-100 dark:bg-zinc-900 border-transparent focus-within:border-blue-500/60'
                        }`}
                        style={
                            hasCustomBgColor
                                ? {
                                      backgroundColor: isDark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(0, 0, 0, 0.04)',
                                      borderColor: isDark ? 'rgba(255, 255, 255, 0.12)' : 'rgba(0, 0, 0, 0.08)',
                                  }
                                : undefined
                        }
                    >
                        <FiSearch
                            className={`shrink-0 ${hasCustomBgColor ? 'opacity-60' : 'text-gray-400 dark:text-gray-500'}`}
                            style={hasCustomBgColor ? { color: textColor } : undefined}
                        />
                        <input
                            type="text"
                            placeholder="Buscar álbumes y fotos..."
                            className={`bg-transparent border-none outline-none w-full text-sm ${
                                hasCustomBgColor
                                    ? 'placeholder:opacity-50'
                                    : 'text-gray-900 dark:text-white placeholder:text-gray-500 dark:placeholder:text-gray-400'
                            }`}
                            style={hasCustomBgColor ? { color: textColor } : undefined}
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                        />
                    </div>

                    {/* Simple Stats or Branding */}
                    <div
                        className={`hidden sm:block text-sm font-semibold truncate max-w-xs ${
                            hasCustomBgColor
                                ? 'opacity-80'
                                : 'text-gray-700 dark:text-gray-300'
                        }`}
                        style={hasCustomBgColor ? { color: textColor } : undefined}
                    >
                        {rootAlbum.name}
                    </div>
                </div>

                {/* Breadcrumbs for browsing con contraste adaptado al tema */}
                {!isSearching && (
                    <div className="max-w-7xl mx-auto mt-2 px-1 flex gap-2 overflow-x-auto text-xs sm:text-sm no-scrollbar">
                        {activePath.map((album, idx) => (
                            <div key={album.id} className="flex items-center whitespace-nowrap">
                                {idx > 0 && (
                                    <span className={`mx-2 ${hasCustomBgColor ? 'opacity-40' : 'text-gray-400 dark:text-gray-600'}`}>
                                        /
                                    </span>
                                )}
                                <button
                                    onClick={() => handleBreadcrumb(idx)}
                                    className={`hover:underline transition-colors ${
                                        idx === activePath.length - 1
                                            ? hasCustomBgColor ? 'font-bold' : 'font-bold text-gray-900 dark:text-white'
                                            : hasCustomBgColor ? 'opacity-70' : 'text-gray-600 dark:text-gray-300'
                                    }`}
                                    style={hasCustomBgColor ? { color: textColor } : undefined}
                                >
                                    {album.name}
                                </button>
                            </div>
                        ))}
                    </div>
                )}
            </header>

            {/* Main Content */}
            <main className="flex-1 max-w-7xl w-full mx-auto p-4 space-y-6 animate-in fade-in duration-300">
                {/* --- STOREFRONT BUILDER INJECTION --- */}
                {!isSearching && activePath.length === 1 && storefront?.enabled && storefront.blocks.length > 0 ? (
                    <StorefrontView
                        storefront={storefront}
                        appConfig={config}
                        onNavigateHref={(href) => {
                            if (!rootAlbum) return;
                            const rawSegments = href.split('?')[0].split('#')[0].split('/').filter(Boolean);
                            if (rawSegments.length === 0) {
                                setActivePath([rootAlbum]);
                                window.history.pushState({ path: [rootAlbum.id] }, '', '/');
                                return;
                            }

                            // 1) Intento directo por ruta de slugs
                            let found = findAlbumBySlugPath(rootAlbum, rawSegments);

                            // 2) Si la ruta guardada trae prefijo de carpeta raíz (ej. /catalogo/damas/), quitarlo y buscar
                            if (
                                !found &&
                                rawSegments.length > 1 &&
                                (rawSegments[0] === 'catalogo' || rawSegments[0] === slugify(rootAlbum.name))
                            ) {
                                found = findAlbumBySlugPath(rootAlbum, rawSegments.slice(1));
                            }

                            // 3) Fallback por último segmento en todo el árbol para garantizar navegación 0ms sin recarga
                            if (!found) {
                                const targetSlug = rawSegments[rawSegments.length - 1];
                                const findByLastSlug = (node: Album): Album[] | null => {
                                    for (const sub of node.subAlbums) {
                                        if (slugify(sub.name) === targetSlug) {
                                            return [node, sub];
                                        }
                                        const deeper = findByLastSlug(sub);
                                        if (deeper) return [node, ...deeper];
                                    }
                                    return null;
                                };
                                found = findByLastSlug(rootAlbum);
                            }

                            if (found && found.length > 0) {
                                setSearchQuery('');
                                lightboxHistoryPushedRef.current = false;
                                setLightboxPhotoIndex(-1);
                                setActivePath(found);
                                window.history.pushState(
                                    { path: found.map((a) => a.id) },
                                    '',
                                    constructUrl(found)
                                );
                                window.scrollTo({ top: 0, behavior: 'smooth' });
                                triggerBackgroundRefresh();
                            } else {
                                window.location.assign(href);
                            }
                        }}
                    />
                ) : (
                    <>
                        {/* Albums Grid */}
                        {visibleAlbums.length > 0 && (
                            <section>
                                <h2
                                    className={`text-xl font-bold mb-4 flex items-center gap-2 ${
                                        hasCustomBgColor ? '' : 'text-gray-900 dark:text-gray-100'
                                    }`}
                                    style={hasCustomBgColor ? { color: textColor } : undefined}
                                >
                                    <FiGrid /> {isSearching ? 'Álbumes encontrados' : 'Álbumes'}
                                </h2>
                                <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-5 md:gap-6 gap-x-4 gap-y-6">
                                    {visibleAlbums.map((album, idx) => (
                                        <AlbumCard
                                            key={album.id}
                                            album={album}
                                            config={config}
                                            priority={idx < 6}
                                            onClick={() => handleNavigate(album)}
                                        />
                                    ))}
                                </div>
                            </section>
                        )}

                        {/* Photos Grid */}
                        {visiblePhotos.length > 0 && (
                            <section>
                                <h2
                                    className={`text-xl font-bold mb-4 mt-8 ${
                                        hasCustomBgColor ? '' : 'text-gray-900 dark:text-gray-100'
                                    }`}
                                    style={hasCustomBgColor ? { color: textColor } : undefined}
                                >
                                    {isSearching ? 'Fotos encontradas' : 'Fotos'}
                                </h2>
                                <div className="grid gap-1 sm:gap-4 md:gap-6">
                                    <div
                                        className="dynamic-catalog-grid grid grid-flow-row-dense items-start gap-1 sm:gap-4 md:gap-6"
                                        style={{
                                            '--grid-cols-desktop': effectiveDesktopCols,
                                            '--grid-cols-mobile': configuredMobileCols
                                        } as any}
                                    >
                                        {visiblePhotos.map((photo, idx) => (
                                            <PhotoCard
                                                key={photo.id}
                                                photo={photo}
                                                config={config}
                                                desktopCols={effectiveDesktopCols}
                                                mobileCols={configuredMobileCols}
                                                priority={idx < 2}
                                                onWideDetected={handleWideDetected}
                                                onClick={() => openLightbox(idx)}
                                            />
                                        ))}
                                    </div>
                                </div>
                            </section>
                        )}

                        {visibleAlbums.length === 0 && visiblePhotos.length === 0 && (
                            <div
                                className={`text-center py-12 ${
                                    hasCustomBgColor ? 'opacity-60' : 'text-gray-500 dark:text-gray-400'
                                }`}
                                style={hasCustomBgColor ? { color: textColor } : undefined}
                            >
                                <p>No se encontró contenido.</p>
                            </div>
                        )}
                    </>
                )}
            </main>

            {/* Footer con Redes Sociales y Marca Oficial (Compacto & Armónico) */}
            <footer
                className={`mt-8 py-6 border-t text-center relative z-10 transition-colors ${
                    hasCustomBgColor
                        ? ''
                        : 'border-gray-200/80 dark:border-zinc-800/80 text-gray-900 dark:text-gray-100'
                }`}
                style={
                    hasCustomBgColor
                        ? {
                              borderColor: headerBorderColor,
                              color: textColor,
                          }
                        : undefined
                }
            >
                <div className="max-w-4xl mx-auto px-4 space-y-3">
                    <h3
                        className={`text-sm font-bold tracking-tight ${
                            hasCustomBgColor ? '' : 'text-gray-900 dark:text-gray-100'
                        }`}
                        style={hasCustomBgColor ? { color: textColor } : undefined}
                    >
                        {config.siteTitle}
                    </h3>
                    {config.siteDescription && (
                        <p
                            className={`text-xs max-w-md mx-auto line-clamp-2 ${
                                hasCustomBgColor ? 'opacity-75' : 'text-gray-500 dark:text-gray-400'
                            }`}
                            style={hasCustomBgColor ? { color: textColor } : undefined}
                        >
                            {config.siteDescription}
                        </p>
                    )}

                    {/* Botones / Enlaces a Redes Sociales */}
                    {hasSocialLinks && (
                        <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
                            {config.socialLinks?.instagram && (
                                <a
                                    href={formatSocialUrl(config.socialLinks.instagram, 'instagram')}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-semibold bg-gray-100 hover:bg-gradient-to-r hover:from-purple-500 hover:to-pink-500 hover:text-white dark:bg-zinc-900 dark:hover:from-purple-500 dark:hover:to-pink-500 text-gray-800 dark:text-gray-200 border border-gray-200 dark:border-zinc-800 transition-all shadow-sm group"
                                >
                                    <FaInstagram className="text-xs text-pink-500 group-hover:text-white transition-colors" />
                                    <span>Instagram</span>
                                </a>
                            )}
                            {config.socialLinks?.tiktok && (
                                <a
                                    href={formatSocialUrl(config.socialLinks.tiktok, 'tiktok')}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-semibold bg-gray-100 hover:bg-black hover:text-white dark:bg-zinc-900 dark:hover:bg-black text-gray-800 dark:text-gray-200 border border-gray-200 dark:border-zinc-800 transition-all shadow-sm group"
                                >
                                    <FaTiktok className="text-xs text-rose-500 group-hover:text-white transition-colors" />
                                    <span>TikTok</span>
                                </a>
                            )}
                            {config.socialLinks?.facebook && (
                                <a
                                    href={formatSocialUrl(config.socialLinks.facebook, 'facebook')}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-semibold bg-gray-100 hover:bg-[#1877F2] hover:text-white dark:bg-zinc-900 dark:hover:bg-[#1877F2] text-gray-800 dark:text-gray-200 border border-gray-200 dark:border-zinc-800 transition-all shadow-sm group"
                                >
                                    <FaFacebook className="text-xs text-blue-600 group-hover:text-white transition-colors" />
                                    <span>Facebook</span>
                                </a>
                            )}
                            {config.whatsappNumber && (
                                <a
                                    href={`https://wa.me/${config.whatsappNumber.replace(/[^0-9]/g, '')}`}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    onClick={() => {
                                        trackWhatsappClick(currentPathStr, 'Pie de página');
                                    }}
                                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-semibold bg-gray-100 hover:bg-[#25D366] hover:text-white dark:bg-zinc-900 dark:hover:bg-[#25D366] text-gray-800 dark:text-gray-200 border border-gray-200 dark:border-zinc-800 transition-all shadow-sm group"
                                >
                                    <FaWhatsapp className="text-xs text-emerald-500 group-hover:text-white transition-colors" />
                                    <span>WhatsApp</span>
                                </a>
                            )}
                        </div>
                    )}

                    <div
                        className={`pt-2 text-[11px] ${
                            hasCustomBgColor ? 'opacity-50' : 'text-gray-400 dark:text-gray-500'
                        }`}
                        style={hasCustomBgColor ? { color: textColor } : undefined}
                    >
                        © {new Date().getFullYear()} {config.siteTitle}. Todos los derechos reservados.
                    </div>
                </div>
            </footer>

            {/* Lightbox Overlay con carga progresiva y descarga directa desde Cloudflare R2 */}
            <Lightbox
                open={lightboxPhotoIndex >= 0 && lightboxPhotoIndex < visiblePhotos.length}
                close={closeLightbox}
                index={lightboxPhotoIndex}
                slides={visiblePhotos.map(p => {
                    const w = p.width || 1080;
                    const h = p.height || 1080;
                    const rawPhotoUrl = p.fullLink || p.thumbnailLink || '';
                    const baseName = (p.name || 'foto').replace(/\.[a-zA-Z0-9]{3,4}$/, '');
                    const cleanFilename = `${baseName.replace(/[/\\?%*:|"<>]/g, '_')}.jpg`;
                    return {
                        src: rawPhotoUrl,
                        alt: p.name,
                        width: w,
                        height: h,
                        download: config.allowPhotoDownload
                            ? {
                                  url: rawPhotoUrl,
                                  filename: cleanFilename,
                              }
                            : undefined,
                        srcSet: [
                            {
                                src: p.thumbnailLink || '',
                                width: 800,
                                height: Math.round((800 * h) / w),
                            },
                            {
                                src: rawPhotoUrl,
                                width: 1600,
                                height: h,
                            },
                        ],
                    };
                })}
                plugins={plugins}
                zoom={{ maxZoomPixelRatio: 3 }}
                labels={{
                    Download:
                        downloadStatus === 'downloading'
                            ? 'Descargando imagen...'
                            : downloadStatus === 'done'
                              ? 'Imagen descargada'
                              : 'Descargar imagen',
                }}
                render={
                    config.allowPhotoDownload
                        ? {
                              iconDownload: () => {
                                  if (downloadStatus === 'downloading') {
                                      return (
                                          <span
                                              className="relative inline-flex h-7 w-7 items-center justify-center"
                                              aria-hidden="true"
                                          >
                                              <span className="absolute inset-0 rounded-full border-2 border-white/25 border-t-white animate-spin" />
                                              <svg
                                                  className="h-3.5 w-3.5 text-white animate-pulse"
                                                  viewBox="0 0 24 24"
                                                  fill="currentColor"
                                              >
                                                  <path d="M18 15v3H6v-3H4v3c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2v-3h-2zm-1-4-1.41-1.41L13 12.17V4h-2v8.17L8.41 9.59 7 11l5 5 5-5z" />
                                              </svg>
                                          </span>
                                      );
                                  }
                                  if (downloadStatus === 'done') {
                                      return (
                                          <span
                                              className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-emerald-500/20 text-emerald-400"
                                              aria-hidden="true"
                                          >
                                              <svg
                                                  className="h-4 w-4"
                                                  viewBox="0 0 24 24"
                                                  fill="none"
                                                  stroke="currentColor"
                                                  strokeWidth="2.5"
                                                  strokeLinecap="round"
                                                  strokeLinejoin="round"
                                              >
                                                  <polyline points="20 6 9 17 4 12" />
                                              </svg>
                                          </span>
                                      );
                                  }
                                  return (
                                      <svg
                                          className="yarl__icon"
                                          xmlns="http://www.w3.org/2000/svg"
                                          viewBox="0 0 24 24"
                                          width="24"
                                          height="24"
                                          fill="currentColor"
                                          aria-hidden="true"
                                      >
                                          <path d="M18 15v3H6v-3H4v3c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2v-3h-2zm-1-4-1.41-1.41L13 12.17V4h-2v8.17L8.41 9.59 7 11l5 5 5-5z" />
                                      </svg>
                                  );
                              },
                          }
                        : undefined
                }
                download={
                    config.allowPhotoDownload
                        ? {
                              download: async ({ slide, saveAs }) => {
                                  if (downloadingRef.current) return;
                                  downloadingRef.current = true;
                                  if (downloadResetTimerRef.current) {
                                      clearTimeout(downloadResetTimerRef.current);
                                  }
                                  setDownloadStatus('downloading');

                                  const rawUrl =
                                      (typeof slide.download === 'object' ? slide.download.url : slide.src) || '';
                                  const rawFilename =
                                      (typeof slide.download === 'object' ? slide.download.filename : '') ||
                                      'foto.jpg';
                                  const baseName = rawFilename.replace(/\.[a-zA-Z0-9]{3,4}$/, '');
                                  const cleanFilename = `${baseName.replace(/[/\\?%*:|"<>]/g, '_')}.jpg`;
                                  const downloadEndpoint = `/api/download/?url=${encodeURIComponent(rawUrl)}&filename=${encodeURIComponent(cleanFilename)}`;

                                  try {
                                      // 1. Descarga vía endpoint mismo origen (CORS-free, sin 308) y saveAs directo
                                      const res = await fetch(downloadEndpoint);
                                      if (!res.ok) throw new Error(`HTTP ${res.status}`);
                                      const blob = await res.blob();
                                      saveAs(blob, cleanFilename);
                                  } catch {
                                      // 2. Fallback nativo: clic automático a endpoint con Content-Disposition: attachment
                                      const link = document.createElement('a');
                                      link.href = downloadEndpoint;
                                      link.download = cleanFilename;
                                      document.body.appendChild(link);
                                      link.click();
                                      document.body.removeChild(link);
                                  } finally {
                                      downloadingRef.current = false;
                                      setDownloadStatus('done');
                                      downloadResetTimerRef.current = setTimeout(() => {
                                          setDownloadStatus('idle');
                                      }, 1600);
                                  }
                              },
                          }
                        : undefined
                }
                controller={{ closeOnBackdropClick: true }}
            />

            {/* Botón flotante de WhatsApp con tracking de pedidos */}
            {config.whatsappNumber && (
                <a
                    href={`https://wa.me/${config.whatsappNumber.replace(/[^0-9]/g, '')}?text=${encodeURIComponent(
                        `Hola, estoy viendo su catálogo en línea (${currentAlbum?.name || 'Catálogo Principal'}). Quisiera consultar sobre sus productos.`
                    )}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => {
                        trackWhatsappClick(currentPathStr, currentAlbum?.name || 'Catálogo Principal');
                    }}
                    className="fixed bottom-6 right-6 z-40 bg-[#25D366] hover:bg-[#20ba59] text-white p-3.5 sm:p-4 rounded-full shadow-2xl transition transform hover:scale-110 active:scale-95 flex items-center justify-center text-2xl sm:text-3xl"
                    title="Hacer pedido por WhatsApp"
                    aria-label="Contactar por WhatsApp"
                >
                    <FaWhatsapp />
                </a>
            )}
        </div>
    );
}
