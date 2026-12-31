// Definiciones de tipos para el constructor visual de Storefront (Página de Inicio)
// En la arquitectura Multi-Tenant, toda la persistencia se realiza en Supabase (tenant_configs.settings.storefront)

export type BlockType =
    | 'category_pills'
    | 'hero_split'
    | 'hero_banner'
    | 'retail_mosaic'
    | 'category_carousel'
    | 'promo_grid'
    | 'classic_grid'
    | 'rich_text';

export interface StorefrontBlockItem {
    imageUrl: string;
    linkHref: string;
    title?: string;
    badge?: string;
}

export interface StorefrontBlock {
    id: string;
    type: BlockType;
    title?: string; // Título opcional sobre el bloque o titular del bloque

    // Para bloques de imagen única (Hero Banner / Hero Split)
    imageUrl?: string;
    mobileImageUrl?: string; // Opcional en Hero Banner para quienes diseñan versión móvil aparte
    linkHref?: string;

    // Para Hero Editorial (Split)
    subtitle?: string;
    ctaLabel?: string;
    splitReverse?: boolean;

    // Para bloques multi-item (Carrusel, Mosaico Retail, Promo Grid, Grilla Simple, Categorías)
    items?: StorefrontBlockItem[];

    // Para bloques de texto enriquecido
    textContent?: string;
    textAlignment?: 'left' | 'center' | 'right';
    textSize?: 'small' | 'medium' | 'large' | 'xlarge' | 'title';
    textFont?: 'sans' | 'serif' | 'mono';
    textWeight?: 'normal' | 'bold' | 'light';

    // Configuraciones de estilo del bloque
    aspectRatio?: 'auto' | 'square' | 'portrait' | 'video' | 'full' | 'intrinsic';
    spacing?: 'none' | 'small' | 'medium' | 'large';
    gridColumnsDesktop?: number;
    gridColumnsMobile?: number;
    hideItemTitles?: boolean; // Oculta títulos/subtítulos sobre o debajo de las fotos (ideal cuando la foto ya trae texto)
}

export interface StorefrontTemplate {
    id: string;
    name: string;
    updatedAt: string;
    blocks: StorefrontBlock[];
}

export interface StorefrontConfig {
    enabled: boolean;
    blocks: StorefrontBlock[];
    activeTemplateId?: string | null;
    savedTemplates?: StorefrontTemplate[];
}

export const DEFAULT_STOREFRONT: StorefrontConfig = {
    enabled: false,
    blocks: [],
    activeTemplateId: null,
    savedTemplates: [],
};

export interface StorefrontSeedAlbum {
    id: string;
    name: string;
    slug?: string;
    path?: string;
    coverUrl?: string;
}

function buildAlbumHref(album: StorefrontSeedAlbum): string {
    const raw = (album.path || album.slug || '').replace(/^\/+|\/+$/g, '');
    return raw ? `/${raw}/` : '/';
}

/**
 * Genera bloques prearmados en 1 clic a partir de los álbumes y portadas actuales del inquilino.
 */
export function buildStarterTemplateBlocks(
    preset: 'retail' | 'boutique',
    albums: StorefrontSeedAlbum[],
    fallbackCovers: string[] = []
): StorefrontBlock[] {
    const now = Date.now();
    const usableAlbums = albums.filter((a) => a.name && !a.name.startsWith('_'));
    const pickImage = (idx: number) =>
        usableAlbums[idx]?.coverUrl || fallbackCovers[idx % Math.max(1, fallbackCovers.length)] || '';

    const pillItems: StorefrontBlockItem[] = usableAlbums.slice(0, 8).map((a, idx) => ({
        title: a.name,
        linkHref: buildAlbumHref(a),
        imageUrl: pickImage(idx),
    }));

    if (preset === 'boutique') {
        const blocks: StorefrontBlock[] = [];
        if (pillItems.length > 0) {
            blocks.push({
                id: `blk_${now}_pills`,
                type: 'category_pills',
                spacing: 'small',
                items: pillItems,
            });
        }
        blocks.push({
            id: `blk_${now}_hero`,
            type: 'hero_split',
            title: usableAlbums[0]?.name || 'Nueva Colección',
            subtitle: 'Explora nuestras prendas seleccionadas de temporada.',
            ctaLabel: 'Ver colección',
            imageUrl: pickImage(0),
            linkHref: usableAlbums[0] ? buildAlbumHref(usableAlbums[0]) : '/',
            spacing: 'medium',
        });
        blocks.push({
            id: `blk_${now}_carousel`,
            type: 'category_carousel',
            title: '',
            aspectRatio: 'square',
            hideItemTitles: true,
            spacing: 'medium',
            items: usableAlbums.slice(0, 6).map((a, idx) => ({
                title: a.name,
                linkHref: buildAlbumHref(a),
                imageUrl: pickImage(idx),
            })),
        });
        if (usableAlbums.length > 0) {
            blocks.push({
                id: `blk_${now}_grid`,
                type: 'classic_grid',
                title: '',
                aspectRatio: 'square',
                hideItemTitles: true,
                gridColumnsDesktop: 4,
                gridColumnsMobile: 2,
                spacing: 'medium',
                items: usableAlbums.slice(0, 12).map((a, idx) => ({
                    title: a.name,
                    linkHref: buildAlbumHref(a),
                    imageUrl: pickImage(idx),
                })),
            });
        }
        return blocks;
    }

    // Preset "retail" (estilo Falabella limpio: barra de categorías + grilla 4→2×2 cuadrada + Bento cuadrado)
    const blocks: StorefrontBlock[] = [];
    if (pillItems.length > 0) {
        blocks.push({
            id: `blk_${now}_pills`,
            type: 'category_pills',
            spacing: 'small',
            items: pillItems,
        });
    }

    const firstRow = usableAlbums.slice(0, 4);
    if (firstRow.length > 0) {
        blocks.push({
            id: `blk_${now}_grid4`,
            type: 'classic_grid',
            title: '',
            aspectRatio: 'square',
            hideItemTitles: true,
            gridColumnsDesktop: 4,
            gridColumnsMobile: 2,
            spacing: 'small',
            items: firstRow.map((a, idx) => ({
                title: a.name,
                linkHref: buildAlbumHref(a),
                imageUrl: a.coverUrl || pickImage(idx),
            })),
        });
    }

    const bentoSource = usableAlbums.length >= 5 ? usableAlbums.slice(0, 5) : usableAlbums.slice(0, 3);
    if (bentoSource.length >= 3) {
        blocks.push({
            id: `blk_${now}_bento`,
            type: 'promo_grid',
            title: '',
            hideItemTitles: true,
            spacing: 'small',
            items: bentoSource.map((a, idx) => ({
                title: a.name,
                linkHref: buildAlbumHref(a),
                imageUrl: a.coverUrl || pickImage(idx),
            })),
        });
    }

    const restSource = usableAlbums.length > 4 ? usableAlbums.slice(4, 12) : [];
    if (restSource.length > 0) {
        blocks.push({
            id: `blk_${now}_grid_rest`,
            type: 'classic_grid',
            title: '',
            aspectRatio: 'square',
            hideItemTitles: true,
            gridColumnsDesktop: 4,
            gridColumnsMobile: 2,
            spacing: 'small',
            items: restSource.map((a, idx) => ({
                title: a.name,
                linkHref: buildAlbumHref(a),
                imageUrl: a.coverUrl || pickImage(idx + 4),
            })),
        });
    }

    return blocks;
}
