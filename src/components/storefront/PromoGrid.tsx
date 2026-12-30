'use client';

import type { MouseEvent } from 'react';
import { StorefrontBlock } from '@/lib/storefront';
import { sanitizeSafeHref } from '@/lib/safe-redirect';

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
            <div className="my-6 rounded-xl border border-dashed border-gray-300/60 p-6 text-center text-xs text-gray-400">
                La Grilla Promo (Bento) requiere al menos 3 elementos (1 grande + 2 apilados).
            </div>
        );
    }

    let spacingClass = 'my-6';
    if (block.spacing === 'none') spacingClass = 'my-0';
    if (block.spacing === 'small') spacingClass = 'my-2';
    if (block.spacing === 'large') spacingClass = 'my-10';

    const [mainItem, sub1, sub2] = block.items;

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
        key: string
    ) => {
        const safeHref = !isPreview ? sanitizeSafeHref(item.linkHref) : null;
        const sizeCls = isMain
            ? forceMobile
                ? 'aspect-square'
                : 'aspect-square md:aspect-auto md:h-[520px]'
            : forceMobile
              ? 'aspect-square'
              : 'aspect-square md:aspect-auto md:h-full';

        const inner = (
            <div
                className={`group relative block w-full overflow-hidden rounded-xl bg-gray-100 dark:bg-zinc-900 ${sizeCls}`}
            >
                {item.imageUrl ? (
                    /* eslint-disable-next-line @next/next/no-img-element */
                    <img
                        src={item.imageUrl}
                        alt={item.title || 'Promo'}
                        loading="lazy"
                        className="h-full w-full object-cover transition-transform duration-700 group-hover:scale-105"
                    />
                ) : (
                    <div className="flex h-full w-full items-center justify-center text-xs text-gray-400">
                        Sin imagen
                    </div>
                )}
                <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/75 via-black/15 to-transparent" />
                {item.title && (
                    <div className="absolute inset-x-4 bottom-4 sm:inset-x-6 sm:bottom-6">
                        <h4
                            className={`font-bold tracking-tight text-white ${
                                isMain ? 'text-xl sm:text-3xl' : 'text-sm sm:text-xl'
                            }`}
                        >
                            {item.title}
                        </h4>
                        {isMain && (
                            <span className="mt-1.5 inline-block text-xs font-semibold uppercase tracking-wider text-white/80 group-hover:text-white">
                                Ver Colección →
                            </span>
                        )}
                    </div>
                )}
            </div>
        );

        if (safeHref) {
            return (
                <a
                    key={key}
                    href={safeHref}
                    onClick={(e) => handleClick(e, safeHref)}
                    className="block h-full"
                >
                    {inner}
                </a>
            );
        }
        return (
            <div key={key} className="h-full">
                {inner}
            </div>
        );
    };

    const outerGridCls = forceMobile
        ? 'grid grid-cols-1 gap-2.5'
        : 'grid grid-cols-1 gap-2.5 md:grid-cols-2 md:gap-3.5';

    const subGridCls = forceMobile
        ? 'grid grid-cols-2 gap-2.5'
        : 'grid grid-cols-2 gap-2.5 md:grid-cols-1 md:grid-rows-2 md:gap-3.5 md:h-[520px]';

    return (
        <section className={`w-full px-2 sm:px-4 ${spacingClass}`}>
            {block.title && (
                <h3 className="mb-3.5 text-lg font-bold tracking-tight sm:text-2xl">
                    {block.title}
                </h3>
            )}

            <div className={outerGridCls}>
                {renderTile(mainItem, true, 'main')}
                <div className={subGridCls}>
                    {renderTile(sub1, false, 'sub1')}
                    {renderTile(sub2, false, 'sub2')}
                </div>
            </div>
        </section>
    );
}
