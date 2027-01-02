'use client';

import { useState, useEffect, useMemo, startTransition } from 'react';
import {
    StorefrontConfig,
    StorefrontBlock,
    StorefrontTemplate,
    StorefrontSeedAlbum,
    BlockType,
    buildStarterTemplateBlocks,
} from '@/lib/storefront';
import { Album } from '@/lib/types';
import {
    FiArrowUp,
    FiArrowDown,
    FiTrash2,
    FiPlus,
    FiMonitor,
    FiSmartphone,
    FiBookmark,
    FiCheck,
    FiCopy,
    FiLayers,
    FiImage,
    FiX,
} from 'react-icons/fi';
import StorefrontView from '../storefront/StorefrontView';
import { AppConfig } from '@/lib/config';
import { resolveStorefrontImageUrl } from '@/lib/cloudflare-images';

interface BrandPreview {
    siteTitle: string;
    primaryColor: string;
    secondaryColor: string;
    textColor: string;
}

interface StorefrontBuilderProps {
    availableCovers: string[];
    allAlbums: Album[];
    allAlbumUrls: string[];
    seedAlbums?: StorefrontSeedAlbum[];
    brandPreview?: BrandPreview;
    onNotify?: (kind: 'ok' | 'error' | 'warn', text: string) => void;
}

type Spacing = NonNullable<StorefrontBlock['spacing']>;
type AspectRatio = NonNullable<StorefrontBlock['aspectRatio']>;
type TextSize = NonNullable<StorefrontBlock['textSize']>;
type TextAlignment = NonNullable<StorefrontBlock['textAlignment']>;
type TextFont = NonNullable<StorefrontBlock['textFont']>;
type TextWeight = NonNullable<StorefrontBlock['textWeight']>;

const BLOCK_TYPES: BlockType[] = [
    'category_pills',
    'hero_split',
    'retail_mosaic',
    'classic_grid',
    'category_carousel',
    'hero_banner',
    'rich_text',
];

const BLOCK_LABELS: Record<BlockType, string> = {
    category_pills: 'Barra categorías',
    hero_split: 'Banner editorial',
    retail_mosaic: 'Mosaico 2+1+1',
    classic_grid: 'Grilla (4 → 2×2)',
    category_carousel: 'Carrusel',
    hero_banner: 'Banner panorámico',
    promo_grid: 'Mosaico 2+1+1',
    rich_text: 'Texto libre',
};

const BLOCK_HINTS: Record<BlockType, string> = {
    category_pills: 'Pestañas horizontales arriba (estilo Falabella)',
    hero_split: 'Texto HTML + 1 sola foto (ideal PC y móvil)',
    retail_mosaic: '1 Medio Banner + 2 portadas (se adapta a tus fotos, izq/der y arriba/abajo)',
    classic_grid: '4 tarjetas en fila en PC, 2×2 en celular (máx. 4 por fila)',
    category_carousel: 'Tarjetas deslizables en horizontal',
    hero_banner: 'Banner ancho panorámico con imagen móvil opcional',
    promo_grid: '1 Medio Banner + 2 portadas (se adapta a tus fotos, izq/der y arriba/abajo)',
    rich_text: 'Título o aviso tipográfico',
};

const fieldCls =
    'w-full rounded-lg border border-shell-line-strong bg-shell-raised px-2.5 py-1.5 text-[12.5px] text-shell-ink placeholder:text-shell-muted focus:outline-none focus:ring-2 focus:ring-shell-accent/50';

const btnCls =
    'inline-flex shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-shell-line-strong bg-shell-raised px-2.5 py-1.5 text-[12px] font-semibold text-shell-ink transition-colors hover:bg-shell-surface disabled:cursor-not-allowed disabled:opacity-40';

const btnPrimaryCls =
    'inline-flex shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-shell-accent bg-shell-accent px-3.5 py-1.5 text-[12px] font-semibold text-shell-accent-ink transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50';

const btnDangerCls =
    'inline-flex shrink-0 cursor-pointer items-center justify-center gap-1 rounded-lg px-2 py-1 text-[12px] text-shell-muted transition-colors hover:bg-shell-danger/10 hover:text-shell-danger disabled:opacity-30';

function cloneBlocks(blocks: StorefrontBlock[]): StorefrontBlock[] {
    return JSON.parse(JSON.stringify(blocks || []));
}

function Switch({
    checked,
    onChange,
    label,
}: {
    checked: boolean;
    onChange: (next: boolean) => void;
    label: string;
}) {
    return (
        <div className="flex items-center gap-2.5">
            <span className="font-mono text-[11.5px] text-shell-muted tabular-nums">
                {checked ? 'Activa' : 'Inactiva'}
            </span>
            <button
                type="button"
                role="switch"
                aria-checked={checked}
                aria-label={label}
                onClick={() => onChange(!checked)}
                className={`flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full p-0.5 transition-colors ${
                    checked ? 'bg-shell-accent' : 'border border-shell-line-strong bg-shell-raised'
                }`}
            >
                <span
                    className={`h-4 w-4 rounded-full bg-shell-bg shadow transition-transform ${
                        checked ? 'translate-x-4' : 'translate-x-0'
                    }`}
                />
            </button>
        </div>
    );
}

export default function StorefrontBuilder({
    availableCovers,
    allAlbums,
    allAlbumUrls,
    seedAlbums = [],
    brandPreview,
    onNotify,
}: StorefrontBuilderProps) {
    const [config, setConfig] = useState<StorefrontConfig | null>(null);
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [selectedBlockId, setSelectedBlockId] = useState<string | null>(null);
    const [leftTab, setLeftTab] = useState<'blocks' | 'templates'>('blocks');
    const [previewDevice, setPreviewDevice] = useState<'desktop' | 'mobile'>('desktop');
    const [newTemplateName, setNewTemplateName] = useState('');
    const [coverPickerTarget, setCoverPickerTarget] = useState<{
        blockId: string;
        field: 'imageUrl' | 'mobileImageUrl';
        itemIdx?: number;
    } | null>(null);
    const [coverFilter, setCoverFilter] = useState('');

    useEffect(() => {
        fetch('/api/storefront')
            .then((res) => res.json())
            .then((data) => {
                const normalized: StorefrontConfig = {
                    enabled: Boolean(data?.enabled),
                    blocks: Array.isArray(data?.blocks) ? data.blocks : [],
                    activeTemplateId: data?.activeTemplateId || null,
                    savedTemplates: Array.isArray(data?.savedTemplates) ? data.savedTemplates : [],
                };
                setConfig(normalized);
                if (normalized.blocks.length > 0) {
                    setSelectedBlockId(normalized.blocks[0].id);
                }
                setLoading(false);
            })
            .catch((err) => {
                console.error('Error fetching storefront:', err);
                setConfig({ enabled: false, blocks: [], savedTemplates: [] });
                setLoading(false);
            });
    }, []);

    // Opciones de portadas: disponibles + portadas de álbumes deduplicadas
    const allSelectableCovers = useMemo(() => {
        const set = new Set<string>();
        seedAlbums.forEach((a) => {
            if (a.coverUrl) set.add(a.coverUrl);
        });
        availableCovers.forEach((c) => {
            if (c) set.add(c);
        });
        return Array.from(set);
    }, [seedAlbums, availableCovers]);

    const filteredCovers = useMemo(() => {
        const q = coverFilter.trim().toLowerCase();
        if (!q) return allSelectableCovers;
        return allSelectableCovers.filter((url) => url.toLowerCase().includes(q));
    }, [allSelectableCovers, coverFilter]);

    // Álbumes destino con etiqueta legible y URL canónica
    const albumLinkOptions = useMemo(() => {
        if (seedAlbums.length > 0) {
            return seedAlbums
                .filter((a) => a.name && !a.name.startsWith('_'))
                .map((a) => {
                    const clean = (a.path || a.slug || '').replace(/^\/+|\/+$/g, '');
                    return {
                        id: a.id,
                        name: a.name,
                        href: clean ? `/${clean}/` : '/',
                        coverUrl: a.coverUrl || '',
                    };
                });
        }
        return allAlbums.map((a, idx) => {
            const rawUrl = allAlbumUrls[idx] || '';
            const clean = rawUrl.replace(/^\/+|\/+$/g, '');
            return {
                id: a.id,
                name: a.name,
                href: clean ? `/${clean}/` : '/',
                coverUrl: '',
            };
        });
    }, [seedAlbums, allAlbums, allAlbumUrls]);

    const notify = (kind: 'ok' | 'error' | 'warn', text: string) => {
        if (onNotify) onNotify(kind, text);
    };

    const persistConfig = async (nextConfig: StorefrontConfig, successMsg?: string) => {
        setSaving(true);
        try {
            const res = await fetch('/api/storefront', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(nextConfig),
            });
            if (!res.ok) throw new Error('Error guardando portada');
            notify('ok', successMsg || 'Portada y plantillas guardadas correctamente.');
        } catch (err) {
            console.error(err);
            notify('error', 'No se pudo guardar la portada. Intenta de nuevo.');
        } finally {
            setSaving(false);
        }
    };

    const handleSave = () => {
        if (!config) return;
        persistConfig(config);
    };

    const handleApplyStarter = (preset: 'retail' | 'boutique') => {
        if (!config) return;
        const starterBlocks = buildStarterTemplateBlocks(preset, seedAlbums, allSelectableCovers);
        setConfig({
            ...config,
            blocks: starterBlocks,
            activeTemplateId: null,
        });
        setSelectedBlockId(starterBlocks[0]?.id || null);
        notify(
            'ok',
            preset === 'retail'
                ? 'Plantilla Retail cargada con tus álbumes. Revisa la vista previa y guarda cuando estés listo.'
                : 'Plantilla Boutique cargada con tus álbumes. Revisa la vista previa y guarda cuando estés listo.'
        );
    };

    const handleSaveAsTemplate = () => {
        if (!config) return;
        const cleanName = newTemplateName.trim();
        if (!cleanName) {
            notify('warn', 'Escribe un nombre para guardar tu plantilla (ej. Verano 2026).');
            return;
        }
        const tpl: StorefrontTemplate = {
            id: `tpl_${Date.now()}`,
            name: cleanName,
            updatedAt: new Date().toISOString(),
            blocks: cloneBlocks(config.blocks),
        };
        const nextTemplates = [tpl, ...(config.savedTemplates || [])];
        const nextConfig: StorefrontConfig = {
            ...config,
            activeTemplateId: tpl.id,
            savedTemplates: nextTemplates,
        };
        setConfig(nextConfig);
        setNewTemplateName('');
        persistConfig(nextConfig, `Plantilla "${cleanName}" guardada.`);
    };

    const handleLoadTemplate = (tpl: StorefrontTemplate) => {
        if (!config) return;
        const loadedBlocks = cloneBlocks(tpl.blocks);
        setConfig({
            ...config,
            blocks: loadedBlocks,
            activeTemplateId: tpl.id,
        });
        setSelectedBlockId(loadedBlocks[0]?.id || null);
        notify('ok', `Plantilla "${tpl.name}" cargada en el editor.`);
    };

    const handleOverwriteTemplate = (tpl: StorefrontTemplate) => {
        if (!config) return;
        const nextTemplates = (config.savedTemplates || []).map((item) =>
            item.id === tpl.id
                ? {
                      ...item,
                      updatedAt: new Date().toISOString(),
                      blocks: cloneBlocks(config.blocks),
                  }
                : item
        );
        const nextConfig: StorefrontConfig = {
            ...config,
            activeTemplateId: tpl.id,
            savedTemplates: nextTemplates,
        };
        setConfig(nextConfig);
        persistConfig(nextConfig, `Plantilla "${tpl.name}" actualizada con el diseño actual.`);
    };

    const handleDeleteTemplate = (tpl: StorefrontTemplate) => {
        if (!config) return;
        const nextTemplates = (config.savedTemplates || []).filter((item) => item.id !== tpl.id);
        const nextConfig: StorefrontConfig = {
            ...config,
            activeTemplateId: config.activeTemplateId === tpl.id ? null : config.activeTemplateId,
            savedTemplates: nextTemplates,
        };
        setConfig(nextConfig);
        persistConfig(nextConfig, `Plantilla "${tpl.name}" eliminada.`);
    };

    const handleAddBlock = (type: BlockType) => {
        if (!config) return;
        const id = `blk_${Date.now()}`;
        let newBlock: StorefrontBlock;

        if (type === 'category_pills') {
            newBlock = {
                id,
                type,
                spacing: 'small',
                items: albumLinkOptions.slice(0, 6).map((a) => ({
                    title: a.name,
                    linkHref: a.href,
                    imageUrl: a.coverUrl,
                })),
            };
        } else if (type === 'hero_split') {
            const first = albumLinkOptions[0];
            newBlock = {
                id,
                type,
                title: first?.name || 'Nueva Colección',
                subtitle: 'Descubre lo último disponible en nuestro catálogo.',
                ctaLabel: 'Ver colección',
                imageUrl: first?.coverUrl || allSelectableCovers[0] || '',
                linkHref: first?.href || '/',
                spacing: 'medium',
            };
        } else if (type === 'retail_mosaic') {
            newBlock = {
                id,
                type,
                title: '',
                aspectRatio: 'auto',
                splitReverse: false,
                hideItemTitles: true,
                spacing: 'small',
                items: [0, 1, 2].map((i) => ({
                    title: albumLinkOptions[i]?.name || `Colección ${i + 1}`,
                    linkHref: albumLinkOptions[i]?.href || '/',
                    imageUrl: albumLinkOptions[i]?.coverUrl || allSelectableCovers[i] || '',
                })),
            };
        } else if (type === 'classic_grid') {
            newBlock = {
                id,
                type,
                title: '',
                aspectRatio: 'square',
                hideItemTitles: true,
                gridColumnsDesktop: 4,
                gridColumnsMobile: 2,
                spacing: 'small',
                items: albumLinkOptions.slice(0, 4).map((a) => ({
                    title: a.name,
                    linkHref: a.href,
                    imageUrl: a.coverUrl,
                })),
            };
        } else if (type === 'category_carousel' || type === 'promo_grid') {
            const count = type === 'promo_grid' ? 3 : 4;
            newBlock = {
                id,
                type,
                title: '',
                aspectRatio: 'square',
                hideItemTitles: true,
                spacing: 'small',
                items: Array.from({ length: count }).map((_, i) => ({
                    title: albumLinkOptions[i]?.name || `Elemento ${i + 1}`,
                    linkHref: albumLinkOptions[i]?.href || '/',
                    imageUrl: albumLinkOptions[i]?.coverUrl || allSelectableCovers[i] || '',
                })),
            };
        } else if (type === 'hero_banner') {
            newBlock = {
                id,
                type,
                title: '',
                imageUrl: allSelectableCovers[0] || '',
                mobileImageUrl: '',
                linkHref: albumLinkOptions[0]?.href || '/',
                aspectRatio: 'intrinsic',
                spacing: 'small',
            };
        } else {
            newBlock = {
                id,
                type: 'rich_text',
                textContent: 'Bienvenido a nuestra tienda',
                textAlignment: 'center',
                textSize: 'large',
                textWeight: 'bold',
                textFont: 'sans',
                spacing: 'medium',
            };
        }

        setConfig({ ...config, blocks: [...config.blocks, newBlock] });
        setSelectedBlockId(id);
    };

    const handleRemoveBlock = (id: string) => {
        if (!config) return;
        const remaining = config.blocks.filter((b) => b.id !== id);
        startTransition(() => {
            setConfig({ ...config, blocks: remaining });
            if (selectedBlockId === id) {
                setSelectedBlockId(remaining[0]?.id || null);
            }
        });
    };

    const moveBlock = (index: number, direction: 'up' | 'down') => {
        if (!config) return;
        const next = [...config.blocks];
        if (direction === 'up' && index > 0) {
            [next[index], next[index - 1]] = [next[index - 1], next[index]];
        } else if (direction === 'down' && index < next.length - 1) {
            [next[index], next[index + 1]] = [next[index + 1], next[index]];
        }
        startTransition(() => setConfig({ ...config, blocks: next }));
    };

    const updateBlock = (index: number, updates: Partial<StorefrontBlock>) => {
        if (!config) return;
        const next = [...config.blocks];
        next[index] = { ...next[index], ...updates };
        setConfig({ ...config, blocks: next });
    };

    const handleSelectCover = (coverUrl: string) => {
        if (!config || !coverPickerTarget) return;
        const blockIndex = config.blocks.findIndex((b) => b.id === coverPickerTarget.blockId);
        if (blockIndex === -1) return;
        const block = config.blocks[blockIndex];

        if (coverPickerTarget.itemIdx !== undefined && block.items) {
            const nextItems = [...block.items];
            nextItems[coverPickerTarget.itemIdx] = {
                ...nextItems[coverPickerTarget.itemIdx],
                imageUrl: coverUrl,
            };
            updateBlock(blockIndex, { items: nextItems });
        } else {
            updateBlock(blockIndex, { [coverPickerTarget.field]: coverUrl });
        }
        setCoverPickerTarget(null);
    };

    if (loading || !config) {
        return (
            <div className="py-12 text-center font-mono text-xs text-shell-muted">
                Cargando constructor de portada…
            </div>
        );
    }

    const selectedBlockIndex = config.blocks.findIndex((b) => b.id === selectedBlockId);
    const selectedBlock = selectedBlockIndex >= 0 ? config.blocks[selectedBlockIndex] : null;
    const savedTemplates = config.savedTemplates || [];

    const previewAppConfig: AppConfig = {
        siteTitle: brandPreview?.siteTitle || 'Mi Tienda',
        primaryColor: brandPreview?.primaryColor || '',
        secondaryColor: brandPreview?.secondaryColor || '',
        textColor: brandPreview?.textColor || '',
        gridColumns: 4,
        mobileGridColumns: 2,
    };

    return (
        <div className="space-y-6">
            {/* Cabecera + Acción principal de guardado */}
            <div className="flex flex-col justify-between gap-4 border-b border-shell-line pb-5 sm:flex-row sm:items-center">
                <div>
                    <h1 className="text-[22px] font-bold tracking-tight text-shell-ink">
                        Bloques de inicio
                    </h1>
                    <p className="mt-1 max-w-2xl text-[12.5px] leading-relaxed text-shell-ink-soft">
                        Diseña la portada de tu tienda con bloques adaptables a PC y celular, guarda tus propias plantillas y previsualiza antes de activar.
                    </p>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                    <div className="rounded-xl border border-shell-line bg-shell-surface px-3 py-2">
                        <Switch
                            checked={config.enabled}
                            onChange={(next) => setConfig({ ...config, enabled: next })}
                            label="Activar portada personalizada"
                        />
                    </div>
                    <button
                        type="button"
                        onClick={handleSave}
                        disabled={saving}
                        className={btnPrimaryCls}
                    >
                        <FiCheck className="h-3.5 w-3.5" />
                        <span>{saving ? 'Guardando…' : 'Guardar cambios'}</span>
                    </button>
                </div>
            </div>

            {/* Espacio de trabajo en 2 columnas: Editor (izquierda) + Vista Previa Fija (derecha) */}
            <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-12">
                {/* Columna Izquierda: Pestañas Bloques / Plantillas + Editor */}
                <div className="space-y-4 xl:col-span-5">
                    {/* Selector compacto Bloques | Plantillas */}
                    <div className="flex items-center justify-between gap-2 rounded-2xl border border-shell-line bg-shell-surface p-1.5">
                        <div className="grid flex-1 grid-cols-2 gap-1">
                            <button
                                type="button"
                                onClick={() => setLeftTab('blocks')}
                                className={`inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-xl px-3 py-2 font-mono text-[11px] font-bold uppercase tracking-[0.08em] transition ${
                                    leftTab === 'blocks'
                                        ? 'bg-shell-accent text-shell-accent-ink'
                                        : 'text-shell-ink-soft hover:bg-shell-raised hover:text-shell-ink'
                                }`}
                            >
                                <FiLayers className="h-3.5 w-3.5" />
                                <span>Bloques ({config.blocks.length})</span>
                            </button>
                            <button
                                type="button"
                                onClick={() => setLeftTab('templates')}
                                className={`inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-xl px-3 py-2 font-mono text-[11px] font-bold uppercase tracking-[0.08em] transition ${
                                    leftTab === 'templates'
                                        ? 'bg-shell-accent text-shell-accent-ink'
                                        : 'text-shell-ink-soft hover:bg-shell-raised hover:text-shell-ink'
                                }`}
                            >
                                <FiBookmark className="h-3.5 w-3.5" />
                                <span>Plantillas ({savedTemplates.length})</span>
                            </button>
                        </div>
                    </div>

                    {leftTab === 'templates' ? (
                        <section className="space-y-4 rounded-2xl border border-shell-line bg-shell-surface p-4">
                            <div>
                                <h2 className="font-mono text-[11px] font-bold uppercase tracking-[0.12em] text-shell-muted">
                                    Plantillas listas
                                </h2>
                                <p className="mt-1 text-[12px] text-shell-ink-soft">
                                    Carga una estructura limpia en 1 clic usando tus álbumes actuales.
                                </p>
                                <div className="mt-3 grid grid-cols-2 gap-2">
                                    <button
                                        type="button"
                                        onClick={() => {
                                            handleApplyStarter('retail');
                                            setLeftTab('blocks');
                                        }}
                                        className={btnCls}
                                        title="Barra de categorías + grilla 4→2×2 + Bento 1+4 cuadrado"
                                    >
                                        <FiLayers className="h-3.5 w-3.5" />
                                        <span>Retail (1:1)</span>
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => {
                                            handleApplyStarter('boutique');
                                            setLeftTab('blocks');
                                        }}
                                        className={btnCls}
                                        title="Portada editorial + carrusel cuadrado + grilla"
                                    >
                                        <FiLayers className="h-3.5 w-3.5" />
                                        <span>Boutique</span>
                                    </button>
                                </div>
                            </div>

                            <div className="border-t border-shell-line pt-3.5">
                                <h2 className="font-mono text-[11px] font-bold uppercase tracking-[0.12em] text-shell-muted">
                                    Guardar diseño actual
                                </h2>
                                <div className="mt-2 flex flex-col gap-2 sm:flex-row">
                                    <input
                                        type="text"
                                        value={newTemplateName}
                                        onChange={(e) => setNewTemplateName(e.target.value)}
                                        onKeyDown={(e) => e.key === 'Enter' && handleSaveAsTemplate()}
                                        placeholder="Ej. Verano 2026, Campaña Escolar..."
                                        className={`${fieldCls} flex-1`}
                                    />
                                    <button
                                        type="button"
                                        onClick={handleSaveAsTemplate}
                                        disabled={saving || !newTemplateName.trim()}
                                        className={btnCls}
                                    >
                                        <FiCopy className="h-3.5 w-3.5" />
                                        <span>Guardar</span>
                                    </button>
                                </div>
                            </div>

                            {savedTemplates.length > 0 && (
                                <div className="space-y-2 border-t border-shell-line pt-3.5">
                                    <h2 className="font-mono text-[11px] font-bold uppercase tracking-[0.12em] text-shell-muted">
                                        Mis plantillas guardadas
                                    </h2>
                                    <div className="space-y-1.5">
                                        {savedTemplates.map((tpl) => {
                                            const isActive = config.activeTemplateId === tpl.id;
                                            return (
                                                <div
                                                    key={tpl.id}
                                                    className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 ${
                                                        isActive
                                                            ? 'border-shell-accent bg-shell-raised'
                                                            : 'border-shell-line bg-shell-raised/50'
                                                    }`}
                                                >
                                                    <div className="min-w-0">
                                                        <div className="truncate text-[12.5px] font-semibold text-shell-ink">
                                                            {tpl.name}
                                                        </div>
                                                        <div className="font-mono text-[10px] text-shell-muted">
                                                            {tpl.blocks.length}{' '}
                                                            {tpl.blocks.length === 1 ? 'bloque' : 'bloques'}
                                                        </div>
                                                    </div>
                                                    <div className="flex shrink-0 items-center gap-1">
                                                        <button
                                                            type="button"
                                                            onClick={() => {
                                                                handleLoadTemplate(tpl);
                                                                setLeftTab('blocks');
                                                            }}
                                                            className="cursor-pointer rounded-md border border-shell-line-strong bg-shell-surface px-2 py-1 font-mono text-[10.5px] font-semibold text-shell-ink hover:border-shell-accent"
                                                        >
                                                            Cargar
                                                        </button>
                                                        <button
                                                            type="button"
                                                            onClick={() => handleOverwriteTemplate(tpl)}
                                                            title="Actualizar esta plantilla con los bloques actuales"
                                                            className="cursor-pointer rounded-md border border-shell-line bg-shell-surface px-2 py-1 font-mono text-[10.5px] text-shell-ink-soft hover:text-shell-ink"
                                                        >
                                                            Guardar
                                                        </button>
                                                        <button
                                                            type="button"
                                                            onClick={() => handleDeleteTemplate(tpl)}
                                                            aria-label={`Eliminar plantilla ${tpl.name}`}
                                                            className={btnDangerCls}
                                                        >
                                                            <FiTrash2 className="h-3.5 w-3.5" />
                                                        </button>
                                                    </div>
                                                </div>
                                            );
                                        })}
                                    </div>
                                </div>
                            )}
                        </section>
                    ) : (
                        <>
                            {/* Lista de bloques + paleta rápida */}
                            <section className="rounded-2xl border border-shell-line bg-shell-surface p-3.5">
                                {config.blocks.length === 0 ? (
                                    <div className="rounded-xl border border-dashed border-shell-line bg-shell-raised/40 px-4 py-5 text-center text-[12px] text-shell-muted">
                                        Aún no tienes bloques. Carga una plantilla o agrega un bloque abajo.
                                    </div>
                                ) : (
                                    <div className="max-h-[220px] space-y-1.5 overflow-y-auto pr-1">
                                        {config.blocks.map((block, idx) => {
                                            const isSelected = block.id === selectedBlockId;
                                            return (
                                                <div
                                                    key={block.id}
                                                    onClick={() => setSelectedBlockId(block.id)}
                                                    className={`flex cursor-pointer items-center justify-between gap-2 rounded-xl border px-3 py-2 transition ${
                                                        isSelected
                                                            ? 'border-shell-accent bg-shell-raised'
                                                            : 'border-shell-line bg-shell-raised/40 hover:border-shell-line-strong'
                                                    }`}
                                                >
                                                    <div className="min-w-0">
                                                        <div className="flex items-center gap-2">
                                                            <span className="font-mono text-[10px] font-bold text-shell-muted">
                                                                {String(idx + 1).padStart(2, '0')}
                                                            </span>
                                                            <span className="truncate text-[12.5px] font-semibold text-shell-ink">
                                                                {BLOCK_LABELS[block.type]}
                                                            </span>
                                                        </div>
                                                        {block.title && (
                                                            <p className="mt-0.5 truncate pl-5 text-[11px] text-shell-muted">
                                                                {block.title}
                                                            </p>
                                                        )}
                                                    </div>

                                                    <div
                                                        className="flex shrink-0 items-center gap-0.5"
                                                        onClick={(e) => e.stopPropagation()}
                                                    >
                                                        <button
                                                            type="button"
                                                            disabled={idx === 0}
                                                            onClick={() => moveBlock(idx, 'up')}
                                                            aria-label="Subir bloque"
                                                            className="cursor-pointer rounded p-1 text-shell-muted hover:text-shell-ink disabled:opacity-30"
                                                        >
                                                            <FiArrowUp className="h-3.5 w-3.5" />
                                                        </button>
                                                        <button
                                                            type="button"
                                                            disabled={idx === config.blocks.length - 1}
                                                            onClick={() => moveBlock(idx, 'down')}
                                                            aria-label="Bajar bloque"
                                                            className="cursor-pointer rounded p-1 text-shell-muted hover:text-shell-ink disabled:opacity-30"
                                                        >
                                                            <FiArrowDown className="h-3.5 w-3.5" />
                                                        </button>
                                                        <button
                                                            type="button"
                                                            onClick={() => handleRemoveBlock(block.id)}
                                                            aria-label="Eliminar bloque"
                                                            className={btnDangerCls}
                                                        >
                                                            <FiTrash2 className="h-3.5 w-3.5" />
                                                        </button>
                                                    </div>
                                                </div>
                                            );
                                        })}
                                    </div>
                                )}

                                {/* Paleta para agregar nuevos bloques */}
                                <div className="mt-3 border-t border-shell-line pt-3">
                                    <p className="mb-2 font-mono text-[10px] font-bold uppercase tracking-[0.12em] text-shell-muted">
                                        Agregar bloque
                                    </p>
                                    <div className="grid grid-cols-2 gap-1.5">
                                        {BLOCK_TYPES.map((type) => (
                                            <button
                                                key={type}
                                                type="button"
                                                onClick={() => handleAddBlock(type)}
                                                title={BLOCK_HINTS[type]}
                                                className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-shell-line bg-shell-raised px-2.5 py-1.5 text-left text-[11.5px] font-medium text-shell-ink transition hover:border-shell-accent"
                                            >
                                                <FiPlus className="h-3 w-3 shrink-0 text-shell-muted" />
                                                <span className="truncate">{BLOCK_LABELS[type]}</span>
                                            </button>
                                        ))}
                                    </div>
                                </div>
                            </section>

                            {/* Editor del bloque seleccionado */}
                            <section>
                                {selectedBlock ? (
                                    <div className="space-y-4 rounded-2xl border border-shell-line bg-shell-surface p-4">
                            <div className="flex items-center justify-between border-b border-shell-line pb-3">
                                <div>
                                    <h3 className="text-[14px] font-bold text-shell-ink">
                                        Editando: {BLOCK_LABELS[selectedBlock.type]}
                                    </h3>
                                    <p className="text-[11.5px] text-shell-muted">
                                        {BLOCK_HINTS[selectedBlock.type]}
                                    </p>
                                </div>
                                <select
                                    aria-label="Espaciado vertical"
                                    value={selectedBlock.spacing || 'medium'}
                                    onChange={(e) =>
                                        updateBlock(selectedBlockIndex, {
                                            spacing: e.target.value as Spacing,
                                        })
                                    }
                                    className="rounded-lg border border-shell-line-strong bg-shell-raised px-2 py-1 font-mono text-[11px] text-shell-ink"
                                >
                                    <option value="none">Espacio: 0</option>
                                    <option value="small">Espacio: S</option>
                                    <option value="medium">Espacio: M</option>
                                    <option value="large">Espacio: L</option>
                                </select>
                            </div>

                            {/* Título del bloque */}
                            {selectedBlock.type !== 'rich_text' && (
                                <div>
                                    <label className="mb-1 block font-mono text-[10.5px] uppercase tracking-[0.08em] text-shell-muted">
                                        {selectedBlock.type === 'hero_split' || selectedBlock.type === 'hero_banner'
                                            ? 'Título sobre el banner (opcional)'
                                            : 'Título de sección (opcional)'}
                                    </label>
                                    <input
                                        type="text"
                                        value={selectedBlock.title || ''}
                                        onChange={(e) =>
                                            updateBlock(selectedBlockIndex, { title: e.target.value })
                                        }
                                        placeholder="Ej. Destacados de temporada"
                                        className={fieldCls}
                                    />
                                </div>
                            )}

                            {/* Campos específicos: HERO SPLIT */}
                            {selectedBlock.type === 'hero_split' && (
                                <div className="space-y-3">
                                    <div>
                                        <label className="mb-1 block font-mono text-[10.5px] uppercase tracking-[0.08em] text-shell-muted">
                                            Subtítulo
                                        </label>
                                        <input
                                            type="text"
                                            value={selectedBlock.subtitle || ''}
                                            onChange={(e) =>
                                                updateBlock(selectedBlockIndex, { subtitle: e.target.value })
                                            }
                                            placeholder="Ej. Envíos a todo el país"
                                            className={fieldCls}
                                        />
                                    </div>
                                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                                        <div>
                                            <label className="mb-1 block font-mono text-[10.5px] uppercase tracking-[0.08em] text-shell-muted">
                                                Texto del botón
                                            </label>
                                            <input
                                                type="text"
                                                value={selectedBlock.ctaLabel || ''}
                                                onChange={(e) =>
                                                    updateBlock(selectedBlockIndex, { ctaLabel: e.target.value })
                                                }
                                                placeholder="Ver colección"
                                                className={fieldCls}
                                            />
                                        </div>
                                        <div>
                                            <label className="mb-1 block font-mono text-[10.5px] uppercase tracking-[0.08em] text-shell-muted">
                                                Enlace destino
                                            </label>
                                            <select
                                                value={selectedBlock.linkHref || '/'}
                                                onChange={(e) =>
                                                    updateBlock(selectedBlockIndex, { linkHref: e.target.value })
                                                }
                                                className={fieldCls}
                                            >
                                                <option value="/">Inicio (/)</option>
                                                {albumLinkOptions.map((a) => (
                                                    <option key={a.id} value={a.href}>
                                                        {a.name}
                                                    </option>
                                                ))}
                                            </select>
                                        </div>
                                    </div>
                                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-shell-line bg-shell-raised p-3">
                                        <div className="flex items-center gap-3 min-w-0">
                                            {selectedBlock.imageUrl ? (
                                                /* eslint-disable-next-line @next/next/no-img-element */
                                                <img
                                                    src={selectedBlock.imageUrl}
                                                    alt=""
                                                    className="h-12 w-12 shrink-0 rounded-lg object-cover border border-shell-line"
                                                />
                                            ) : (
                                                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg border border-shell-line bg-shell-surface text-shell-muted">
                                                    <FiImage />
                                                </div>
                                            )}
                                            <div className="min-w-0">
                                                <div className="text-[12px] font-semibold text-shell-ink">
                                                    Imagen principal (1 sola foto para PC y celular)
                                                </div>
                                                <label className="mt-1 inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-shell-muted">
                                                    <input
                                                        type="checkbox"
                                                        checked={Boolean(selectedBlock.splitReverse)}
                                                        onChange={(e) =>
                                                            updateBlock(selectedBlockIndex, {
                                                                splitReverse: e.target.checked,
                                                            })
                                                        }
                                                    />
                                                    <span>Foto a la izquierda en PC</span>
                                                </label>
                                            </div>
                                        </div>
                                        <button
                                            type="button"
                                            onClick={() =>
                                                setCoverPickerTarget({
                                                    blockId: selectedBlock.id,
                                                    field: 'imageUrl',
                                                })
                                            }
                                            className={btnCls}
                                        >
                                            Elegir foto
                                        </button>
                                    </div>
                                </div>
                            )}

                            {/* Campos específicos: HERO BANNER (con imagen móvil opcional) */}
                            {selectedBlock.type === 'hero_banner' && (
                                <div className="space-y-3">
                                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                                        <div>
                                            <label className="mb-1 block font-mono text-[10.5px] uppercase tracking-[0.08em] text-shell-muted">
                                                Proporción
                                            </label>
                                            <select
                                                value={selectedBlock.aspectRatio || 'auto'}
                                                onChange={(e) =>
                                                    updateBlock(selectedBlockIndex, {
                                                        aspectRatio: e.target.value as AspectRatio,
                                                    })
                                                }
                                                className={fieldCls}
                                            >
                                                <option value="auto">Automática (21:9 PC / 4:3 móvil)</option>
                                                <option value="video">Panorámica (16:9)</option>
                                                <option value="square">Cuadrada (1:1)</option>
                                                <option value="intrinsic">Altura natural de la foto</option>
                                            </select>
                                        </div>
                                        <div>
                                            <label className="mb-1 block font-mono text-[10.5px] uppercase tracking-[0.08em] text-shell-muted">
                                                Enlace destino
                                            </label>
                                            <select
                                                value={selectedBlock.linkHref || '/'}
                                                onChange={(e) =>
                                                    updateBlock(selectedBlockIndex, { linkHref: e.target.value })
                                                }
                                                className={fieldCls}
                                            >
                                                <option value="/">Sin enlace</option>
                                                {albumLinkOptions.map((a) => (
                                                    <option key={a.id} value={a.href}>
                                                        {a.name}
                                                    </option>
                                                ))}
                                            </select>
                                        </div>
                                    </div>

                                    {/* Imagen Desktop / Principal */}
                                    <div className="flex items-center justify-between gap-3 rounded-xl border border-shell-line bg-shell-raised p-3">
                                        <div className="flex items-center gap-3 min-w-0">
                                            {selectedBlock.imageUrl ? (
                                                /* eslint-disable-next-line @next/next/no-img-element */
                                                <img
                                                    src={selectedBlock.imageUrl}
                                                    alt=""
                                                    className="h-11 w-16 shrink-0 rounded-lg object-cover border border-shell-line"
                                                />
                                            ) : (
                                                <div className="flex h-11 w-16 shrink-0 items-center justify-center rounded-lg border border-shell-line bg-shell-surface text-shell-muted">
                                                    <FiImage />
                                                </div>
                                            )}
                                            <div className="min-w-0">
                                                <div className="text-[12px] font-semibold text-shell-ink">
                                                    Imagen principal (PC / General)
                                                </div>
                                                <div className="text-[11px] text-shell-muted">
                                                    Se usa en ambos dispositivos si no subes versión móvil.
                                                </div>
                                            </div>
                                        </div>
                                        <button
                                            type="button"
                                            onClick={() =>
                                                setCoverPickerTarget({
                                                    blockId: selectedBlock.id,
                                                    field: 'imageUrl',
                                                })
                                            }
                                            className={btnCls}
                                        >
                                            Elegir
                                        </button>
                                    </div>

                                    {/* Imagen Celular (Opcional) */}
                                    <div className="flex items-center justify-between gap-3 rounded-xl border border-dashed border-shell-line bg-shell-raised/40 p-3">
                                        <div className="flex items-center gap-3 min-w-0">
                                            {selectedBlock.mobileImageUrl ? (
                                                /* eslint-disable-next-line @next/next/no-img-element */
                                                <img
                                                    src={selectedBlock.mobileImageUrl}
                                                    alt=""
                                                    className="h-11 w-11 shrink-0 rounded-lg object-cover border border-shell-line"
                                                />
                                            ) : (
                                                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-shell-line bg-shell-surface text-shell-muted">
                                                    <FiSmartphone />
                                                </div>
                                            )}
                                            <div className="min-w-0">
                                                <div className="text-[12px] font-semibold text-shell-ink">
                                                    Imagen para celular (opcional)
                                                </div>
                                                <div className="text-[11px] text-shell-muted">
                                                    Solo si diseñaste una versión centrada aparte para móvil.
                                                </div>
                                            </div>
                                        </div>
                                        <div className="flex shrink-0 items-center gap-1.5">
                                            {selectedBlock.mobileImageUrl && (
                                                <button
                                                    type="button"
                                                    onClick={() =>
                                                        updateBlock(selectedBlockIndex, { mobileImageUrl: '' })
                                                    }
                                                    className={btnDangerCls}
                                                >
                                                    Quitar
                                                </button>
                                            )}
                                            <button
                                                type="button"
                                                onClick={() =>
                                                    setCoverPickerTarget({
                                                        blockId: selectedBlock.id,
                                                        field: 'mobileImageUrl',
                                                    })
                                                }
                                                className={btnCls}
                                            >
                                                Elegir
                                            </button>
                                        </div>
                                    </div>
                                </div>
                            )}

                            {/* Campos específicos: RETAIL MOSAIC / PROMO GRID (Medio Banner + 2 portadas) */}
                            {(selectedBlock.type === 'retail_mosaic' ||
                                selectedBlock.type === 'promo_grid') && (
                                <div className="space-y-2.5">
                                    <div>
                                        <label className="mb-1 block font-mono text-[10.5px] uppercase tracking-[0.08em] text-shell-muted">
                                            Posición del Medio Banner
                                        </label>
                                        <div className="grid grid-cols-2 gap-1.5">
                                            <button
                                                type="button"
                                                onClick={() =>
                                                    updateBlock(selectedBlockIndex, { splitReverse: false })
                                                }
                                                className={`cursor-pointer rounded-lg border px-2.5 py-2 text-[11.5px] font-semibold transition ${
                                                    !selectedBlock.splitReverse
                                                        ? 'border-shell-accent bg-shell-accent text-shell-accent-ink'
                                                        : 'border-shell-line bg-shell-raised text-shell-ink-soft hover:text-shell-ink'
                                                }`}
                                            >
                                                Izquierda · Arriba móvil
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() =>
                                                    updateBlock(selectedBlockIndex, { splitReverse: true })
                                                }
                                                className={`cursor-pointer rounded-lg border px-2.5 py-2 text-[11.5px] font-semibold transition ${
                                                    selectedBlock.splitReverse
                                                        ? 'border-shell-accent bg-shell-accent text-shell-accent-ink'
                                                        : 'border-shell-line bg-shell-raised text-shell-ink-soft hover:text-shell-ink'
                                                }`}
                                            >
                                                Derecha · Abajo móvil
                                            </button>
                                        </div>
                                    </div>
                                    <div>
                                        <label className="mb-1 block font-mono text-[10.5px] uppercase tracking-[0.08em] text-shell-muted">
                                            Proporción de las fotos
                                        </label>
                                        <select
                                            value={selectedBlock.aspectRatio || 'auto'}
                                            onChange={(e) =>
                                                updateBlock(selectedBlockIndex, {
                                                    aspectRatio: e.target.value as AspectRatio,
                                                })
                                            }
                                            className={fieldCls}
                                        >
                                            <option value="auto">Automática (respeta tus fotos sin recortar)</option>
                                            <option value="portrait">Forzar 16:10 + 4:5 (Falabella)</option>
                                            <option value="square">Forzar 2:1 + 1:1 (Cuadradas)</option>
                                        </select>
                                    </div>
                                </div>
                            )}

                            {/* Campos específicos: CLASSIC GRID */}
                            {selectedBlock.type === 'classic_grid' && (
                                <div className="space-y-2.5">
                                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                                        <div>
                                            <label className="mb-1 block font-mono text-[10.5px] uppercase tracking-[0.08em] text-shell-muted">
                                                Columnas PC
                                            </label>
                                            <select
                                                value={selectedBlock.gridColumnsDesktop || 4}
                                                onChange={(e) =>
                                                    updateBlock(selectedBlockIndex, {
                                                        gridColumnsDesktop: Number(e.target.value),
                                                    })
                                                }
                                                className={fieldCls}
                                            >
                                                <option value={2}>2 grandes</option>
                                                <option value={3}>3 columnas</option>
                                                <option value={4}>4 en fila (Falabella)</option>
                                                <option value={5}>5 columnas</option>
                                            </select>
                                        </div>
                                        <div>
                                            <label className="mb-1 block font-mono text-[10.5px] uppercase tracking-[0.08em] text-shell-muted">
                                                Columnas Móvil
                                            </label>
                                            <select
                                                value={selectedBlock.gridColumnsMobile || 2}
                                                onChange={(e) =>
                                                    updateBlock(selectedBlockIndex, {
                                                        gridColumnsMobile: Number(e.target.value),
                                                    })
                                                }
                                                className={fieldCls}
                                            >
                                                <option value={1}>1 columna</option>
                                                <option value={2}>2×2 (recomendado)</option>
                                                <option value={3}>3 columnas</option>
                                            </select>
                                        </div>
                                        <div>
                                            <label className="mb-1 block font-mono text-[10.5px] uppercase tracking-[0.08em] text-shell-muted">
                                                Formato tarjeta
                                            </label>
                                            <select
                                                value={selectedBlock.aspectRatio || 'square'}
                                                onChange={(e) =>
                                                    updateBlock(selectedBlockIndex, {
                                                        aspectRatio: e.target.value as AspectRatio,
                                                    })
                                                }
                                                className={fieldCls}
                                            >
                                                <option value="square">Cuadrada (1:1)</option>
                                                <option value="portrait">Vertical (4:5)</option>
                                                <option value="auto">Original (sin recorte)</option>
                                            </select>
                                        </div>
                                    </div>
                                    <p className="rounded-lg border border-shell-line bg-shell-raised/50 px-3 py-2 text-[11px] text-shell-muted">
                                        {selectedBlock.aspectRatio === 'portrait'
                                            ? 'Medida recomendada: portadas verticales 4:5 (ej. 800×1000). Límite de 4 elementos por bloque.'
                                            : selectedBlock.aspectRatio === 'auto'
                                              ? 'Respeta la proporción original de tus fotos sin recortar. Límite de 4 elementos por bloque.'
                                              : 'Medida recomendada: portadas cuadradas 1:1 (ej. 1000×1000). Límite de 4 elementos por bloque.'}
                                    </p>
                                </div>
                            )}

                            {/* Formato tarjeta para Carrusel */}
                            {selectedBlock.type === 'category_carousel' && (
                                <div>
                                    <label className="mb-1 block font-mono text-[10.5px] uppercase tracking-[0.08em] text-shell-muted">
                                        Formato tarjeta
                                    </label>
                                    <select
                                        value={selectedBlock.aspectRatio || 'square'}
                                        onChange={(e) =>
                                            updateBlock(selectedBlockIndex, {
                                                aspectRatio: e.target.value as AspectRatio,
                                            })
                                        }
                                        className={fieldCls}
                                    >
                                        <option value="square">Cuadrada (1:1)</option>
                                        <option value="portrait">Vertical (4:5)</option>
                                        <option value="intrinsic">Natural</option>
                                    </select>
                                </div>
                            )}

                            {/* Opción de mostrar/ocultar subtítulos sobre o debajo de las fotos */}
                            {(selectedBlock.type === 'classic_grid' ||
                                selectedBlock.type === 'promo_grid' ||
                                selectedBlock.type === 'retail_mosaic' ||
                                selectedBlock.type === 'category_carousel') && (
                                <label className="flex cursor-pointer items-center justify-between gap-2 rounded-xl border border-shell-line bg-shell-raised/60 px-3 py-2 text-[12px] text-shell-ink">
                                    <span>Mostrar títulos en las fotos</span>
                                    <input
                                        type="checkbox"
                                        checked={!selectedBlock.hideItemTitles}
                                        onChange={(e) =>
                                            updateBlock(selectedBlockIndex, {
                                                hideItemTitles: !e.target.checked,
                                            })
                                        }
                                    />
                                </label>
                            )}

                            {/* Campos específicos: RICH TEXT */}
                            {selectedBlock.type === 'rich_text' && (
                                <div className="space-y-3">
                                    <textarea
                                        rows={3}
                                        value={selectedBlock.textContent || ''}
                                        onChange={(e) =>
                                            updateBlock(selectedBlockIndex, { textContent: e.target.value })
                                        }
                                        placeholder="Escribe tu título o mensaje..."
                                        className={fieldCls}
                                    />
                                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                                        <select
                                            value={selectedBlock.textSize || 'large'}
                                            onChange={(e) =>
                                                updateBlock(selectedBlockIndex, {
                                                    textSize: e.target.value as TextSize,
                                                })
                                            }
                                            className={fieldCls}
                                        >
                                            <option value="small">Pequeño</option>
                                            <option value="medium">Mediano</option>
                                            <option value="large">Grande</option>
                                            <option value="xlarge">Extra grande</option>
                                            <option value="title">Titular</option>
                                        </select>
                                        <select
                                            value={selectedBlock.textAlignment || 'center'}
                                            onChange={(e) =>
                                                updateBlock(selectedBlockIndex, {
                                                    textAlignment: e.target.value as TextAlignment,
                                                })
                                            }
                                            className={fieldCls}
                                        >
                                            <option value="left">Izquierda</option>
                                            <option value="center">Centro</option>
                                            <option value="right">Derecha</option>
                                        </select>
                                        <select
                                            value={selectedBlock.textWeight || 'bold'}
                                            onChange={(e) =>
                                                updateBlock(selectedBlockIndex, {
                                                    textWeight: e.target.value as TextWeight,
                                                })
                                            }
                                            className={fieldCls}
                                        >
                                            <option value="light">Ligera</option>
                                            <option value="normal">Normal</option>
                                            <option value="bold">Negrita</option>
                                        </select>
                                        <select
                                            value={selectedBlock.textFont || 'sans'}
                                            onChange={(e) =>
                                                updateBlock(selectedBlockIndex, {
                                                    textFont: e.target.value as TextFont,
                                                })
                                            }
                                            className={fieldCls}
                                        >
                                            <option value="sans">Sans</option>
                                            <option value="serif">Editorial</option>
                                            <option value="mono">Mono</option>
                                        </select>
                                    </div>
                                </div>
                            )}

                            {/* Editor de elementos (para bloques multi-item) */}
                            {selectedBlock.items && (() => {
                                const maxItems =
                                    selectedBlock.type === 'retail_mosaic' ||
                                    selectedBlock.type === 'promo_grid'
                                        ? 3
                                        : selectedBlock.type === 'classic_grid'
                                          ? Math.max(2, selectedBlock.gridColumnsDesktop || 4)
                                          : null;
                                const isFixedThree =
                                    selectedBlock.type === 'retail_mosaic' ||
                                    selectedBlock.type === 'promo_grid';
                                const canAddItem = maxItems === null || selectedBlock.items.length < maxItems;

                                return (
                                <div className="space-y-2.5 border-t border-shell-line pt-3.5">
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                        <span className="font-mono text-[10.5px] font-bold uppercase tracking-[0.1em] text-shell-muted">
                                            Elementos ({selectedBlock.items.length}
                                            {maxItems ? ` / ${maxItems}` : ''})
                                        </span>
                                        <div className="flex items-center gap-1.5">
                                            {albumLinkOptions.length > 0 && (
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        const limit = maxItems ?? 8;
                                                        updateBlock(selectedBlockIndex, {
                                                            items: albumLinkOptions.slice(0, limit).map((a) => ({
                                                                title: a.name,
                                                                linkHref: a.href,
                                                                imageUrl: a.coverUrl,
                                                            })),
                                                        });
                                                    }}
                                                    className={btnCls}
                                                >
                                                    Autollenar con álbumes
                                                </button>
                                            )}
                                            {canAddItem && (
                                                <button
                                                    type="button"
                                                    onClick={() =>
                                                        updateBlock(selectedBlockIndex, {
                                                            items: [
                                                                ...(selectedBlock.items || []),
                                                                {
                                                                    title: '',
                                                                    linkHref: '/',
                                                                    imageUrl: '',
                                                                },
                                                            ],
                                                        })
                                                    }
                                                    className={btnCls}
                                                >
                                                    <FiPlus className="h-3 w-3" />
                                                    <span>Añadir</span>
                                                </button>
                                            )}
                                        </div>
                                    </div>

                                    <div className="max-h-[340px] space-y-2 overflow-y-auto pr-1">
                                        {selectedBlock.items.map((item, itemIdx) => {
                                            const slotBadge =
                                                selectedBlock.type === 'retail_mosaic' ||
                                                selectedBlock.type === 'promo_grid'
                                                    ? itemIdx === 0
                                                        ? 'Slot 1 · Medio Banner (horizontal)'
                                                        : `Slot ${itemIdx + 1} · Portada (4:5 o 1:1)`
                                                    : null;

                                            return (
                                            <div
                                                key={itemIdx}
                                                className="flex flex-col gap-2 rounded-xl border border-shell-line bg-shell-raised/60 p-3"
                                            >
                                                {slotBadge && (
                                                    <span className="font-mono text-[10px] font-bold uppercase tracking-[0.08em] text-shell-muted">
                                                        {slotBadge}
                                                    </span>
                                                )}
                                                <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
                                                    <button
                                                        type="button"
                                                        onClick={() =>
                                                            setCoverPickerTarget({
                                                                blockId: selectedBlock.id,
                                                                field: 'imageUrl',
                                                                itemIdx,
                                                            })
                                                        }
                                                        title="Cambiar imagen"
                                                        className="relative flex h-14 w-14 shrink-0 cursor-pointer items-center justify-center overflow-hidden rounded-lg border border-shell-line-strong bg-shell-surface text-shell-muted hover:border-shell-accent"
                                                    >
                                                        {item.imageUrl ? (
                                                            /* eslint-disable-next-line @next/next/no-img-element */
                                                            <img
                                                                src={resolveStorefrontImageUrl(item.imageUrl, 'card')}
                                                                alt=""
                                                                className="h-full w-full object-cover"
                                                            />
                                                        ) : (
                                                            <FiImage className="h-4 w-4" />
                                                        )}
                                                    </button>

                                                    <div className="grid flex-1 grid-cols-1 gap-2 sm:grid-cols-2">
                                                        <input
                                                            type="text"
                                                            value={item.title || ''}
                                                            onChange={(e) => {
                                                                const nextItems = [...(selectedBlock.items || [])];
                                                                nextItems[itemIdx] = {
                                                                    ...nextItems[itemIdx],
                                                                    title: e.target.value,
                                                                };
                                                                updateBlock(selectedBlockIndex, { items: nextItems });
                                                            }}
                                                            placeholder={
                                                                selectedBlock.type === 'retail_mosaic' && itemIdx === 0
                                                                    ? 'Título Medio Banner (opcional)'
                                                                    : 'Título (opcional)'
                                                            }
                                                            className={fieldCls}
                                                        />
                                                        <select
                                                            value={item.linkHref || '/'}
                                                            onChange={(e) => {
                                                                const href = e.target.value;
                                                                const matched = albumLinkOptions.find(
                                                                    (a) => a.href === href
                                                                );
                                                                const nextItems = [...(selectedBlock.items || [])];
                                                                nextItems[itemIdx] = {
                                                                    ...nextItems[itemIdx],
                                                                    linkHref: href,
                                                                    title: nextItems[itemIdx].title || matched?.name || '',
                                                                    imageUrl:
                                                                        nextItems[itemIdx].imageUrl ||
                                                                        matched?.coverUrl ||
                                                                        '',
                                                                };
                                                                updateBlock(selectedBlockIndex, { items: nextItems });
                                                            }}
                                                            className={fieldCls}
                                                        >
                                                            <option value="/">Elegir álbum destino…</option>
                                                            {albumLinkOptions.map((a) => (
                                                                <option key={a.id} value={a.href}>
                                                                    {a.name}
                                                                </option>
                                                            ))}
                                                        </select>
                                                    </div>

                                                    {(!isFixedThree || (selectedBlock.items?.length || 0) > 3) && (
                                                        <button
                                                            type="button"
                                                            onClick={() => {
                                                                const nextItems = (selectedBlock.items || []).filter(
                                                                    (_, i) => i !== itemIdx
                                                                );
                                                                updateBlock(selectedBlockIndex, { items: nextItems });
                                                            }}
                                                            aria-label="Quitar elemento"
                                                            className={btnDangerCls}
                                                        >
                                                            <FiTrash2 className="h-3.5 w-3.5" />
                                                        </button>
                                                    )}
                                                </div>
                                            </div>
                                            );
                                        })}
                                    </div>
                                </div>
                                );
                            })()}
                                    </div>
                                ) : (
                                    <div className="flex min-h-[160px] items-center justify-center rounded-2xl border border-dashed border-shell-line bg-shell-surface/50 p-6 text-center text-[12px] text-shell-muted">
                                        Selecciona un bloque arriba para editarlo, o carga una plantilla en la pestaña Plantillas.
                                    </div>
                                )}
                            </section>
                        </>
                    )}
                </div>

                {/* Columna Derecha Fija: Vista Previa Real en Vivo (Escritorio / Celular) */}
                <section className="rounded-2xl border border-shell-line bg-shell-surface p-4 xl:sticky xl:top-20 xl:col-span-7">
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-shell-line pb-3">
                        <div>
                            <h2 className="font-mono text-[11px] font-bold uppercase tracking-[0.12em] text-shell-muted">
                                Vista previa en vivo
                            </h2>
                            <p className="mt-0.5 text-[11px] text-shell-ink-soft">
                                Los cambios se reflejan al instante.
                            </p>
                        </div>

                        <div className="inline-flex rounded-xl border border-shell-line-strong bg-shell-raised p-1">
                            <button
                                type="button"
                                onClick={() => setPreviewDevice('desktop')}
                                className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-2.5 py-1 font-mono text-[11px] font-semibold transition ${
                                    previewDevice === 'desktop'
                                        ? 'bg-shell-accent text-shell-accent-ink'
                                        : 'text-shell-ink-soft hover:text-shell-ink'
                                }`}
                            >
                                <FiMonitor className="h-3.5 w-3.5" />
                                <span>Escritorio</span>
                            </button>
                            <button
                                type="button"
                                onClick={() => setPreviewDevice('mobile')}
                                className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-2.5 py-1 font-mono text-[11px] font-semibold transition ${
                                    previewDevice === 'mobile'
                                        ? 'bg-shell-accent text-shell-accent-ink'
                                        : 'text-shell-ink-soft hover:text-shell-ink'
                                }`}
                            >
                                <FiSmartphone className="h-3.5 w-3.5" />
                                <span>Celular</span>
                            </button>
                        </div>
                    </div>

                    <div className="flex max-h-[calc(100dvh-13rem)] justify-center overflow-y-auto rounded-xl border border-shell-line bg-shell-bg p-2.5 sm:p-4">
                        <div
                            className={`h-fit w-full overflow-hidden rounded-xl border border-shell-line-strong shadow-lg transition-all duration-300 ${
                                previewDevice === 'mobile' ? 'max-w-[390px]' : 'max-w-full'
                            }`}
                            style={{
                                backgroundColor: brandPreview?.secondaryColor || undefined,
                                color: brandPreview?.textColor || undefined,
                            }}
                        >
                            {/* Barra simulada de la tienda */}
                            <div className="flex items-center justify-between border-b border-shell-line px-4 py-2 text-xs font-semibold opacity-80">
                                <span className="truncate">{brandPreview?.siteTitle || 'Tu Catálogo'}</span>
                                <span className="font-mono text-[10px] uppercase opacity-60">
                                    {previewDevice === 'mobile' ? '390px' : 'Escritorio'}
                                </span>
                            </div>

                            {config.blocks.length === 0 ? (
                                <div className="py-16 text-center text-xs opacity-60">
                                    Agrega bloques o elige una plantilla para ver tu portada aquí.
                                </div>
                            ) : (
                                <div className="p-2">
                                    <StorefrontView
                                        storefront={{ ...config, enabled: true }}
                                        appConfig={previewAppConfig}
                                        isPreview
                                        forceMobile={previewDevice === 'mobile'}
                                    />
                                </div>
                            )}
                        </div>
                    </div>
                </section>
            </div>

            {/* Modal Selector de Portada */}
            {coverPickerTarget && (
                <div
                    className="fixed inset-0 z-50 flex items-center justify-center bg-shell-bg/85 p-4 backdrop-blur-xs"
                    onClick={() => setCoverPickerTarget(null)}
                >
                    <div
                        className="flex max-h-[84dvh] w-full max-w-3xl flex-col rounded-2xl border border-shell-line-strong bg-shell-surface p-5 shadow-2xl"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <div className="flex items-center justify-between border-b border-shell-line pb-3">
                            <div>
                                <h3 className="text-[14px] font-bold text-shell-ink">
                                    Elegir imagen de tu catálogo
                                </h3>
                                <p className="mt-0.5 text-[11.5px] text-shell-muted">
                                    {filteredCovers.length}{' '}
                                    {filteredCovers.length === 1 ? 'imagen disponible' : 'imágenes disponibles'}
                                </p>
                            </div>
                            <button
                                type="button"
                                onClick={() => setCoverPickerTarget(null)}
                                aria-label="Cerrar selector"
                                className="cursor-pointer rounded-lg p-1.5 text-shell-muted hover:bg-shell-raised hover:text-shell-ink"
                            >
                                <FiX className="h-4 w-4" />
                            </button>
                        </div>

                        <input
                            type="text"
                            value={coverFilter}
                            onChange={(e) => setCoverFilter(e.target.value)}
                            placeholder="Filtrar por nombre de archivo..."
                            className={`${fieldCls} mt-3 shrink-0`}
                        />

                        <div className="mt-3 min-h-0 flex-1 overflow-y-auto pr-1">
                            {filteredCovers.length === 0 ? (
                                <div className="py-12 text-center text-xs text-shell-muted">
                                    No hay imágenes disponibles. Sube fotos en Gestor Web o sincroniza Drive primero.
                                </div>
                            ) : (
                                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
                                    {filteredCovers.slice(0, 80).map((url, idx) => {
                                        const rawName = decodeURIComponent(
                                            url.split('/').pop()?.split('?')[0] || ''
                                        ).replace(/-[a-f0-9]{16,}(\.[a-z0-9]+)$/i, '$1');
                                        return (
                                            <button
                                                key={`${url}-${idx}`}
                                                type="button"
                                                onClick={() => handleSelectCover(url)}
                                                className="group flex cursor-pointer flex-col overflow-hidden rounded-xl border border-shell-line bg-shell-raised text-left transition hover:border-shell-accent"
                                            >
                                                <div className="relative aspect-square w-full overflow-hidden bg-shell-bg p-1">
                                                    {/* eslint-disable-next-line @next/next/no-img-element */}
                                                    <img
                                                        src={resolveStorefrontImageUrl(url, 'card')}
                                                        alt={rawName || 'Imagen'}
                                                        loading="lazy"
                                                        className="h-full w-full object-contain transition-transform duration-300 group-hover:scale-105"
                                                    />
                                                </div>
                                                {rawName && (
                                                    <span className="truncate border-t border-shell-line px-2 py-1.5 font-mono text-[10px] text-shell-ink-soft">
                                                        {rawName}
                                                    </span>
                                                )}
                                            </button>
                                        );
                                    })}
                                </div>
                            )}
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
