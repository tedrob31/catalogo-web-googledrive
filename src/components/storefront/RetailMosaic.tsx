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
 * Mosaico Retail 2 + 1 + 1 (inspirado en Falabella):
 * - En PC (4 cols): 1 medio banner destacado (2 cols, ~4:3) + 2 tarjetas verticales (1 col c/u).
 * - En Móvil (2 cols): 1 medio banner arriba (col-span-2, ~4:3) + 2 tarjetas abajo lado a lado.
 * Mantiene la misma proporción en PC y móvil usando 1 sola foto por tarjeta.
 */
export default function RetailMosaic({
    block,
    isPreview,
    forceMobile = false,
    onNavigateHref,
}: RetailMosaicProps) {
    if (!block.items || block.items.length < 3) {
        return (
            <div className="my-6 rounded-xl border border-dashed border-gray-300/60 p-6 text-center text-xs text-gray-400">
                El Mosaico Retail (2 + 1 + 1) requiere 3 elementos (1 destacado + 2 laterales).
            </div>
        );
    }

    let spacingClass = 'my-6';
    if (block.spacing === 'none') spacingClass = 'my-0';
    if (block.spacing === 'small') spacingClass = 'my-2';
    if (block.spacing === 'large') spacingClass = 'my-10';

    const [featured, card1, card2] = block.items;
    const showItemTitles = !block.hideItemTitles;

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
        const cardCls = isFeatured
            ? forceMobile
                ? 'col-span-2 aspect-[4/3]'
                : 'col-span-2 aspect-[4/3] md:aspect-auto md:h-full'
            : forceMobile
              ? 'col-span-1 aspect-square'
              : 'col-span-1 aspect-square md:aspect-[4/5]';

        const inner = (
            <div
                className={`group relative overflow-hidden rounded-none bg-gray-100 dark:bg-zinc-900 ${cardCls}`}
            >
                {item.imageUrl ? (
                    /* eslint-disable-next-line @next/next/no-img-element */
                    <img
                        src={resolveStorefrontImageUrl(item.imageUrl, isFeatured ? 'banner' : 'card')}
                        alt={item.title || 'Destacado'}
                        loading="lazy"
                        className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
                    />
                ) : (
                    <div className="flex h-full w-full items-center justify-center text-xs text-gray-400">
                        Sin imagen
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

        if (safeHref) {
            return (
                <a
                    key={key}
                    href={safeHref}
                    onClick={(e) => handleLinkClick(e, safeHref)}
                    className={`block ${isFeatured ? 'col-span-2' : 'col-span-1'}`}
                >
                    {inner}
                </a>
            );
        }

        return (
            <div key={key} className={isFeatured ? 'col-span-2' : 'col-span-1'}>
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
                {renderCard(featured, true, 'featured')}
                {renderCard(card1, false, 'card1')}
                {renderCard(card2, false, 'card2')}
            </div>
        </section>
    );
}
