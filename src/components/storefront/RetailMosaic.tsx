'use client';

import type { MouseEvent } from 'react';
import { StorefrontBlock } from '@/lib/storefront';
import { sanitizeSafeHref } from '@/lib/safe-redirect';
import { resolveStorefrontImageUrl } from '@/lib/cloudflare-images';

interface RetailMosaicProps {
    block: StorefrontBlock;
    isPreview?: boolean;
    forceMobile?: boolean;
    onNavigateHref?: (href: string) => void;
}

/**
 * Mosaico Retail 2 + 1 + 1 (estilo Falabella):
 * - Normal (splitReverse=false):
 *   PC (4 cols): [ Medio Banner 2 cols ] [ Portada 4:5 ] [ Portada 4:5 ]
 *   Móvil (2 cols): [ Medio Banner 2 cols ] arriba + [ Portada 4:5 ] [ Portada 4:5 ] abajo
 * - Invertido (splitReverse=true):
 *   PC (4 cols): [ Portada 4:5 ] [ Portada 4:5 ] [ Medio Banner 2 cols ]
 *   Móvil (2 cols): [ Portada 4:5 ] [ Portada 4:5 ] arriba + [ Medio Banner 2 cols ] abajo
 *
 * Geometría exacta sin recortes:
 * Dos columnas 4:5 tienen altura 1.25; el Medio Banner de 2 columnas junto a ellas mide 2 : 1.25 = 8:5 (16:10).
 * Usando aspect-[8/5] en móvil y md:h-full en PC, la misma imagen horizontal 16:10 encaja 100% igual en ambos.
 */
export default function RetailMosaic({
    block,
    isPreview,
    forceMobile = false,
    onNavigateHref,
}: RetailMosaicProps) {
    if (!block.items || block.items.length < 3) {
        return (
            <div className="my-6 border border-dashed border-gray-300/60 p-6 text-center text-xs text-gray-400">
                El Mosaico 2 + 1 + 1 requiere exactamente 3 imágenes (1 Medio Banner + 2 portadas 4:5).
            </div>
        );
    }

    let spacingClass = 'my-6';
    if (block.spacing === 'none') spacingClass = 'my-0';
    if (block.spacing === 'small') spacingClass = 'my-2';
    if (block.spacing === 'large') spacingClass = 'my-10';

    const [featured, card1, card2] = block.items;
    const showItemTitles = !block.hideItemTitles;
    const isReversed = Boolean(block.splitReverse);

    const handleLinkClick = (e: MouseEvent<HTMLAnchorElement>, href: string) => {
        if (isPreview) {
            e.preventDefault();
            return;
        }
        if (onNavigateHref && href.startsWith('/')) {
            e.preventDefault();
            onNavigateHref(href);
        }
    };

    const renderCard = (
        item: NonNullable<StorefrontBlock['items']>[number],
        isFeatured: boolean,
        key: string
    ) => {
        const safeHref = !isPreview ? sanitizeSafeHref(item.linkHref) : null;
        const mode = block.aspectRatio || 'auto';

        // 'auto' respeta la proporción natural de cada foto en móvil (cero recortes)
        // y en PC el Medio Banner iguala la altura exacta de las 2 tarjetas laterales.
        let cardCls: string;
        let imgCls: string;

        if (mode === 'square') {
            cardCls = isFeatured
                ? forceMobile
                    ? 'aspect-[2/1]'
                    : 'aspect-[2/1] md:aspect-auto md:h-full'
                : 'aspect-square';
            imgCls = 'h-full w-full object-cover transition-transform duration-500 group-hover:scale-105';
        } else if (mode === 'portrait') {
            cardCls = isFeatured
                ? forceMobile
                    ? 'aspect-[8/5]'
                    : 'aspect-[8/5] md:aspect-auto md:h-full'
                : 'aspect-[4/5]';
            imgCls = 'h-full w-full object-cover transition-transform duration-500 group-hover:scale-105';
        } else {
            // Modo automático: detecta la proporción natural de cada foto (banner rectangular + 4:5 o 1:1)
            cardCls = isFeatured
                ? forceMobile
                    ? ''
                    : 'md:h-full'
                : '';
            imgCls = isFeatured
                ? forceMobile
                    ? 'block h-auto w-full transition-transform duration-500 group-hover:scale-105'
                    : 'block h-auto w-full md:h-full md:object-cover transition-transform duration-500 group-hover:scale-105'
                : 'block h-auto w-full transition-transform duration-500 group-hover:scale-105';
        }

        const inner = (
            <div
                className={`group relative w-full overflow-hidden rounded-none bg-gray-100 dark:bg-zinc-900 ${cardCls}`}
            >
                {item.imageUrl ? (
                    /* eslint-disable-next-line @next/next/no-img-element */
                    <img
                        src={resolveStorefrontImageUrl(item.imageUrl, isFeatured ? 'banner' : 'card')}
                        alt={item.title || 'Destacado'}
                        loading="lazy"
                        className={imgCls}
                    />
                ) : (
                    <div className="flex aspect-[4/3] w-full items-center justify-center text-xs text-gray-400">
                        {isFeatured ? 'Medio Banner' : 'Portada'}
                    </div>
                )}

                {showItemTitles && item.title && (
                    <>
                        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-t from-black/75 via-black/25 to-transparent" />
                        <div className="absolute inset-x-3 bottom-3 sm:inset-x-4 sm:bottom-4">
                            {item.badge && (
                                <span className="mb-1 inline-block rounded-full bg-white/90 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-black">
                                    {item.badge}
                                </span>
                            )}
                            <h4
                                className={`font-bold leading-tight text-white drop-shadow ${
                                    isFeatured ? 'text-lg sm:text-2xl' : 'text-sm sm:text-base'
                                }`}
                            >
                                {item.title}
                            </h4>
                        </div>
                    </>
                )}
            </div>
        );

        const spanCls = isFeatured ? 'col-span-2 h-full' : 'col-span-1';

        if (safeHref) {
            return (
                <a
                    key={key}
                    href={safeHref}
                    onClick={(e) => handleLinkClick(e, safeHref)}
                    className={`block ${spanCls}`}
                >
                    {inner}
                </a>
            );
        }

        return (
            <div key={key} className={spanCls}>
                {inner}
            </div>
        );
    };

    const gridCls = forceMobile
        ? 'grid grid-cols-2 gap-2'
        : 'grid grid-cols-2 gap-2 md:grid-cols-4 md:gap-3';

    return (
        <section className={`w-full px-2 sm:px-4 ${spacingClass}`}>
            {block.title && (
                <h3 className="mb-3 text-lg font-bold tracking-tight sm:text-2xl">
                    {block.title}
                </h3>
            )}
            <div className={gridCls}>
                {isReversed ? (
                    <>
                        {renderCard(card1, false, 'card1')}
                        {renderCard(card2, false, 'card2')}
                        {renderCard(featured, true, 'featured')}
                    </>
                ) : (
                    <>
                        {renderCard(featured, true, 'featured')}
                        {renderCard(card1, false, 'card1')}
                        {renderCard(card2, false, 'card2')}
                    </>
                )}
            </div>
        </section>
    );
}
