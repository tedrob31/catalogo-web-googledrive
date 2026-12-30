'use client';

import type { MouseEvent } from 'react';
import { StorefrontBlock } from '@/lib/storefront';
import { sanitizeSafeHref } from '@/lib/safe-redirect';

interface CategoryPillsProps {
    block: StorefrontBlock;
    isPreview?: boolean;
    onNavigateHref?: (href: string) => void;
}

/**
 * Tira superior horizontal de categorías (estilo pestañas/chips de Falabella).
 */
export default function CategoryPills({
    block,
    isPreview,
    onNavigateHref,
}: CategoryPillsProps) {
    if (!block.items || block.items.length === 0) return null;

    let spacingClass = 'my-4';
    if (block.spacing === 'none') spacingClass = 'my-0';
    if (block.spacing === 'small') spacingClass = 'my-2';
    if (block.spacing === 'large') spacingClass = 'my-8';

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

    return (
        <nav
            aria-label={block.title || 'Categorías destacadas'}
            className={`w-full px-2 sm:px-4 ${spacingClass}`}
        >
            {block.title && (
                <h3 className="mb-2.5 text-xs font-bold uppercase tracking-wider opacity-65">
                    {block.title}
                </h3>
            )}
            <div
                className="flex gap-2 overflow-x-auto pb-1.5"
                style={{ scrollbarWidth: 'none' }}
            >
                {block.items.map((item, idx) => {
                    const label = item.title || `Categoría ${idx + 1}`;
                    const safeHref = !isPreview ? sanitizeSafeHref(item.linkHref) : null;
                    const pillCls =
                        'inline-flex shrink-0 items-center gap-2 rounded-full border border-black/15 bg-black/[0.03] px-4 py-2 text-xs font-semibold transition hover:border-black/40 hover:bg-black/[0.07] dark:border-white/15 dark:bg-white/[0.05] dark:hover:border-white/40 sm:text-sm';

                    if (safeHref) {
                        return (
                            <a
                                key={`${label}-${idx}`}
                                href={safeHref}
                                onClick={(e) => handleClick(e, safeHref)}
                                className={pillCls}
                            >
                                {item.imageUrl && (
                                    /* eslint-disable-next-line @next/next/no-img-element */
                                    <img
                                        src={item.imageUrl}
                                        alt=""
                                        className="h-5 w-5 rounded-full object-cover"
                                    />
                                )}
                                <span className="whitespace-nowrap">{label}</span>
                            </a>
                        );
                    }

                    return (
                        <span key={`${label}-${idx}`} className={pillCls}>
                            {item.imageUrl && (
                                /* eslint-disable-next-line @next/next/no-img-element */
                                <img
                                    src={item.imageUrl}
                                    alt=""
                                    className="h-5 w-5 rounded-full object-cover"
                                />
                            )}
                            <span className="whitespace-nowrap">{label}</span>
                        </span>
                    );
                })}
            </div>
        </nav>
    );
}
