'use client';

import type { MouseEvent } from 'react';
import { StorefrontBlock } from '@/lib/storefront';
import { sanitizeSafeHref } from '@/lib/safe-redirect';
import { resolveStorefrontImageUrl } from '@/lib/cloudflare-images';

interface PromoGridProps {
    block: StorefrontBlock;
    isPreview?: boolean;
    forceMobile?: boolean;
    onNavigateHref?: (href: string) => void;
}

export default function PromoGrid({
    block,
    isPreview,
    forceMobile = false,
    onNavigateHref,
}: PromoGridProps) {
    if (!block.items || block.items.length < 3) {
        return (
            <div className="my-6 border border-dashed border-gray-300/60 p-6 text-center text-xs text-gray-400">
                El Bento cuadrado requiere al menos 3 elementos (ideal 5 para formato 1 grande + 4 cuadradas).
            </div>
        );
    }

    let spacingClass = 'my-6';
    if (block.spacing === 'none') spacingClass = 'my-0';
    if (block.spacing === 'small') spacingClass = 'my-2';
    if (block.spacing === 'large') spacingClass = 'my-10';

    const showItemTitles = !block.hideItemTitles;
    const isBentoFive = block.items.length >= 5;
    const displayItems = isBentoFive ? block.items.slice(0, 5) : block.items.slice(0, 4);

    const handleClick = (e: MouseEvent<HTMLAnchorElement>, href: string) => {
        if (isPreview) {
            e.preventDefault();
            return;
        }
        if (onNavigateHref && href.startsWith('/')) {
            e.preventDefault();
            onNavigateHref(href);
        }
    };

    const renderTile = (
        item: NonNullable<StorefrontBlock['items']>[number],
        isMain: boolean,
        spanCls: string,
        key: string
    ) => {
        const safeHref = !isPreview ? sanitizeSafeHref(item.linkHref) : null;

        const inner = (
            <div className="group relative block aspect-square w-full overflow-hidden rounded-none bg-gray-100 dark:bg-zinc-900">
                {item.imageUrl ? (
                    /* eslint-disable-next-line @next/next/no-img-element */
                    <img
                        src={resolveStorefrontImageUrl(item.imageUrl, 'card')}
                        alt={item.title || 'Destacado'}
                        loading="lazy"
                        className="h-full w-full object-cover transition-transform duration-700 group-hover:scale-105"
                    />
                ) : (
                    <div className="flex h-full w-full items-center justify-center text-xs text-gray-400">
                        Sin imagen
                    </div>
                )}
                {showItemTitles && item.title && (
                    <>
                        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/70 via-black/15 to-transparent" />
                        <div className="absolute inset-x-3 bottom-3 sm:inset-x-5 sm:bottom-5">
                            <h4
                                className={`font-bold tracking-tight text-white ${
                                    isMain ? 'text-lg sm:text-2xl' : 'text-xs sm:text-base'
                                }`}
                            >
                                {item.title}
                            </h4>
                            {isMain && (
                                <span className="mt-1 inline-block text-[11px] font-semibold uppercase tracking-wider text-white/80 group-hover:text-white">
                                    Ver Colección →
                                </span>
                            )}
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
                    onClick={(e) => handleClick(e, safeHref)}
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

    // 5 elementos -> Bento 1+4 (100% 1:1 en PC y Celular, cero recortes)
    // 3 elementos -> 1+2 en móvil, 3 columnas cuadradas en PC
    // 4 elementos -> 2x2 en móvil, 4 columnas cuadradas en PC
    const gridCls = isBentoFive
        ? forceMobile
            ? 'grid grid-cols-2 gap-2'
            : 'grid grid-cols-2 gap-2 md:grid-cols-4 md:gap-3'
        : displayItems.length === 3
          ? forceMobile
              ? 'grid grid-cols-2 gap-2'
              : 'grid grid-cols-2 gap-2 md:grid-cols-3 md:gap-3'
          : forceMobile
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
                {displayItems.map((item, idx) => {
                    const isMain = idx === 0 && (isBentoFive || displayItems.length === 3);
                    const spanCls = isBentoFive
                        ? idx === 0
                            ? forceMobile
                                ? 'col-span-2'
                                : 'col-span-2 md:col-span-2 md:row-span-2'
                            : 'col-span-1'
                        : displayItems.length === 3 && idx === 0
                          ? forceMobile
                              ? 'col-span-2'
                              : 'col-span-2 md:col-span-1'
                          : 'col-span-1';

                    return renderTile(item, isMain, spanCls, `tile-${idx}`);
                })}
            </div>
        </section>
    );
}
