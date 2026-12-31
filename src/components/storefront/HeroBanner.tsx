'use client';

import type { MouseEvent } from 'react';
import { StorefrontBlock } from '@/lib/storefront';
import { sanitizeSafeHref } from '@/lib/safe-redirect';
import { resolveStorefrontImageUrl } from '@/lib/cloudflare-images';

interface HeroBannerProps {
    block: StorefrontBlock;
    isPreview?: boolean;
    forceMobile?: boolean;
    onNavigateHref?: (href: string) => void;
}

export default function HeroBanner({
    block,
    isPreview,
    forceMobile = false,
    onNavigateHref,
}: HeroBannerProps) {
    if (!block.imageUrl && !block.mobileImageUrl) return null;

    const desktopSrc = resolveStorefrontImageUrl(block.imageUrl || block.mobileImageUrl || '', 'banner');
    const mobileSrc = resolveStorefrontImageUrl(block.mobileImageUrl || block.imageUrl || '', 'card');

    let aspectClass = forceMobile ? 'aspect-[4/3]' : 'aspect-[4/3] md:aspect-[21/9]';
    if (block.aspectRatio === 'video') aspectClass = 'aspect-video';
    if (block.aspectRatio === 'square') aspectClass = 'aspect-square';
    if (block.aspectRatio === 'portrait') aspectClass = 'aspect-[4/5]';
    if (block.aspectRatio === 'full') aspectClass = forceMobile ? 'h-[60vh]' : 'h-[65vh] md:h-[82vh]';
    if (block.aspectRatio === 'intrinsic') aspectClass = 'h-auto';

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

    const imgCls =
        block.aspectRatio === 'intrinsic'
            ? 'w-full h-auto object-cover transition-transform duration-700 group-hover:scale-105'
            : 'h-full w-full object-cover transition-transform duration-700 group-hover:scale-105';

    const content = (
        <div
            className={`group relative w-full overflow-hidden rounded-none bg-gray-100 dark:bg-zinc-900 ${aspectClass} ${spacingClass}`}
        >
            {forceMobile ? (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img src={mobileSrc} alt={block.title || 'Banner'} className={imgCls} />
            ) : block.mobileImageUrl && block.imageUrl ? (
                <picture className="block h-full w-full">
                    <source media="(max-width: 767px)" srcSet={mobileSrc} />
                    <img src={desktopSrc} alt={block.title || 'Banner'} className={imgCls} />
                </picture>
            ) : (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img src={desktopSrc} alt={block.title || 'Banner'} className={imgCls} />
            )}

            <div className="pointer-events-none absolute inset-0 bg-black/10 transition-colors duration-500 group-hover:bg-black/0" />
            {block.title && (
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center px-4 text-center">
                    <h2
                        className={`font-bold tracking-tight text-white drop-shadow-lg ${
                            forceMobile ? 'text-2xl' : 'text-2xl md:text-5xl'
                        }`}
                    >
                        {block.title}
                    </h2>
                </div>
            )}
        </div>
    );

    const safeHref = !isPreview ? sanitizeSafeHref(block.linkHref) : null;
    if (safeHref) {
        return (
            <div className="w-full px-2 sm:px-4">
                <a
                    href={safeHref}
                    onClick={(e) => handleClick(e, safeHref)}
                    className="block w-full"
                >
                    {content}
                </a>
            </div>
        );
    }
    return <div className="w-full px-2 sm:px-4">{content}</div>;
}
