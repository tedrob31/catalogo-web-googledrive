'use client';

import type { MouseEvent } from 'react';
import { StorefrontBlock } from '@/lib/storefront';
import { sanitizeSafeHref } from '@/lib/safe-redirect';
import { resolveStorefrontImageUrl } from '@/lib/cloudflare-images';

interface CategoryCarouselProps {
    block: StorefrontBlock;
    isPreview?: boolean;
    forceMobile?: boolean;
    onNavigateHref?: (href: string) => void;
}

export default function CategoryCarousel({
    block,
    isPreview,
    forceMobile = false,
    onNavigateHref,
}: CategoryCarouselProps) {
    if (!block.items || block.items.length === 0) return null;

    let aspectClass = 'aspect-square';
    if (block.aspectRatio === 'portrait') {
        aspectClass = 'aspect-[4/5]';
    }
    if (block.aspectRatio === 'intrinsic') aspectClass = '';

    const showItemTitles = !block.hideItemTitles;

    let spacingClass = 'my-6';
    if (block.spacing === 'none') spacingClass = 'my-0';
    if (block.spacing === 'small') spacingClass = 'my-2';
    if (block.spacing === 'large') spacingClass = 'my-10';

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

    const cardWidthCls =
        block.aspectRatio === 'intrinsic'
            ? forceMobile
                ? 'w-[80%]'
                : 'w-[82vw] md:w-full max-w-4xl'
            : forceMobile
              ? 'w-40'
              : 'w-44 md:w-60';

    return (
        <section className={`w-full ${spacingClass}`}>
            {block.title && (
                <h3 className="mb-3.5 px-2 text-lg font-bold tracking-tight sm:px-4 sm:text-2xl">
                    {block.title}
                </h3>
            )}

            <div className="relative">
                <div
                    className="flex snap-x snap-mandatory gap-2 overflow-x-auto px-2 pb-2 sm:px-4 md:gap-3"
                    style={{ scrollbarWidth: 'none' }}
                >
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
                                            className={`w-full object-cover transition-transform duration-500 group-hover:scale-105 ${
                                                aspectClass ? 'h-full' : 'block h-auto'
                                            }`}
                                        />
                                    ) : (
                                        <div className="flex h-full min-h-[140px] items-center justify-center p-2 text-center text-xs text-gray-400">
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

                        const wrapperCls = `group block flex-none snap-start ${cardWidthCls}`;
                        const safeHref = !isPreview ? sanitizeSafeHref(item.linkHref) : null;

                        if (safeHref) {
                            return (
                                <a
                                    key={idx}
                                    href={safeHref}
                                    onClick={(e) => handleClick(e, safeHref)}
                                    className={wrapperCls}
                                >
                                    {content}
                                </a>
                            );
                        }
                        return (
                            <div key={idx} className={wrapperCls}>
                                {content}
                            </div>
                        );
                    })}
                </div>
            </div>
        </section>
    );
}
