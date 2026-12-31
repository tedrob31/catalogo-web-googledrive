'use client';

import type { MouseEvent } from 'react';
import { StorefrontBlock } from '@/lib/storefront';
import { sanitizeSafeHref } from '@/lib/safe-redirect';
import { resolveStorefrontImageUrl } from '@/lib/cloudflare-images';

interface ClassicGridProps {
    block: StorefrontBlock;
    isPreview?: boolean;
    forceMobile?: boolean;
    onNavigateHref?: (href: string) => void;
}

const MOBILE_COLS_MAP: Record<number, string> = {
    1: 'grid-cols-1',
    2: 'grid-cols-2',
    3: 'grid-cols-3',
};

const DESKTOP_COLS_MAP: Record<number, string> = {
    2: 'md:grid-cols-2',
    3: 'md:grid-cols-3',
    4: 'md:grid-cols-4',
    5: 'md:grid-cols-5',
    6: 'md:grid-cols-6',
};

export default function ClassicGrid({
    block,
    isPreview,
    forceMobile = false,
    onNavigateHref,
}: ClassicGridProps) {
    if (!block.items || block.items.length === 0) return null;

    let aspectClass = 'aspect-square';
    if (block.aspectRatio === 'portrait') aspectClass = 'aspect-[4/5]';
    if (block.aspectRatio === 'video') aspectClass = 'aspect-video';
    if (block.aspectRatio === 'auto' || block.aspectRatio === 'intrinsic') aspectClass = '';

    let spacingClass = 'my-6';
    if (block.spacing === 'none') spacingClass = 'my-0';
    if (block.spacing === 'small') spacingClass = 'my-2';
    if (block.spacing === 'large') spacingClass = 'my-10';

    const mobileCols = MOBILE_COLS_MAP[block.gridColumnsMobile || 2] || 'grid-cols-2';
    const desktopCols = DESKTOP_COLS_MAP[block.gridColumnsDesktop || 4] || 'md:grid-cols-4';
    const finalGridColsCls = forceMobile ? mobileCols : `${mobileCols} ${desktopCols}`;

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

    const showItemTitles = !block.hideItemTitles;

    return (
        <section className={`w-full px-2 sm:px-4 ${spacingClass}`}>
            {block.title && (
                <h3 className="mb-3 text-lg font-bold tracking-tight sm:text-2xl">
                    {block.title}
                </h3>
            )}

            <div className={`grid gap-2 md:gap-3 ${finalGridColsCls}`}>
                {block.items.map((item, idx) => {
                    const content = (
                        <>
                            <div
                                className={`relative w-full overflow-hidden rounded-none bg-gray-100 dark:bg-zinc-900 ${aspectClass}`}
                            >
                                {item.imageUrl ? (
                                    /* eslint-disable-next-line @next/next/no-img-element */
                                    <img
                                        src={resolveStorefrontImageUrl(item.imageUrl, 'card')}
                                        alt={item.title || `Categoría ${idx + 1}`}
                                        loading="lazy"
                                        className={`w-full transition-transform duration-500 group-hover:scale-105 ${
                                            aspectClass ? 'h-full object-cover' : 'block h-auto'
                                        }`}
                                    />
                                ) : (
                                    <div
                                        className={`flex w-full items-center justify-center text-xs text-gray-400 ${
                                            aspectClass ? 'h-full' : 'h-40'
                                        }`}
                                    >
                                        Sin Imagen
                                    </div>
                                )}
                            </div>
                            {showItemTitles && item.title && (
                                <h4 className="mt-2 truncate text-center text-xs font-semibold group-hover:underline sm:text-sm">
                                    {item.title}
                                </h4>
                            )}
                        </>
                    );

                    const safeHref = !isPreview ? sanitizeSafeHref(item.linkHref) : null;
                    if (safeHref) {
                        return (
                            <a
                                key={idx}
                                href={safeHref}
                                onClick={(e) => handleClick(e, safeHref)}
                                className="group block"
                            >
                                {content}
                            </a>
                        );
                    }

                    return (
                        <div key={idx} className="group block">
                            {content}
                        </div>
                    );
                })}
            </div>
        </section>
    );
}
