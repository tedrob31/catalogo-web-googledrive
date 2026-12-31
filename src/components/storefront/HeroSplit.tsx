'use client';

import type { MouseEvent } from 'react';
import { StorefrontBlock } from '@/lib/storefront';
import { sanitizeSafeHref } from '@/lib/safe-redirect';
import { resolveStorefrontImageUrl } from '@/lib/cloudflare-images';
import { AppConfig } from '@/lib/config';

interface HeroSplitProps {
    block: StorefrontBlock;
    appConfig?: AppConfig;
    isPreview?: boolean;
    forceMobile?: boolean;
    onNavigateHref?: (href: string) => void;
}

/**
 * Banner Editorial (Texto HTML + 1 sola foto):
 * Permite tener un banner de portada con estética retail/editorial sin diseñar
 * dos versiones distintas para PC y celular.
 */
export default function HeroSplit({
    block,
    appConfig,
    isPreview,
    forceMobile = false,
    onNavigateHref,
}: HeroSplitProps) {
    let spacingClass = 'my-6';
    if (block.spacing === 'none') spacingClass = 'my-0';
    if (block.spacing === 'small') spacingClass = 'my-2';
    if (block.spacing === 'large') spacingClass = 'my-10';

    const safeHref = !isPreview ? sanitizeSafeHref(block.linkHref) : null;
    const accentColor = appConfig?.primaryColor || '#111827';

    const handleClick = (e: MouseEvent<HTMLAnchorElement>) => {
        if (isPreview) {
            e.preventDefault();
            return;
        }
        if (safeHref && onNavigateHref && safeHref.startsWith('/')) {
            e.preventDefault();
            onNavigateHref(safeHref);
        }
    };

    const gridCls = forceMobile
        ? 'grid grid-cols-1'
        : 'grid grid-cols-1 md:grid-cols-12';

    const textColCls = forceMobile
        ? 'flex flex-col justify-center p-6 text-left'
        : `flex flex-col justify-center p-6 sm:p-10 md:col-span-6 ${
              block.splitReverse ? 'md:order-2' : 'md:order-1'
          }`;

    const mediaColCls = forceMobile
        ? 'relative aspect-square w-full overflow-hidden bg-gray-100 dark:bg-zinc-800'
        : `relative aspect-square md:aspect-auto md:min-h-[340px] w-full overflow-hidden bg-gray-100 dark:bg-zinc-800 md:col-span-6 ${
              block.splitReverse ? 'md:order-1' : 'md:order-2'
          }`;

    return (
        <section className={`w-full px-2 sm:px-4 ${spacingClass}`}>
            <div className={`overflow-hidden rounded-none border border-black/10 bg-black/[0.03] dark:border-white/10 dark:bg-white/[0.04] ${gridCls}`}>
                {/* Lado texto editorial */}
                <div className={textColCls}>
                    <h2 className="text-2xl font-extrabold leading-tight tracking-tight sm:text-4xl">
                        {block.title || 'Nueva Colección'}
                    </h2>
                    {block.subtitle && (
                        <p className="mt-3 max-w-md text-sm leading-relaxed opacity-75 sm:text-base">
                            {block.subtitle}
                        </p>
                    )}
                    <div className="mt-5">
                        {safeHref ? (
                            <a
                                href={safeHref}
                                onClick={handleClick}
                                className="inline-flex items-center gap-2 rounded-full px-5 py-2.5 text-xs font-bold uppercase tracking-wider text-white transition hover:opacity-90 sm:text-sm"
                                style={{ backgroundColor: accentColor }}
                            >
                                <span>{block.ctaLabel || 'Ver colección'}</span>
                                <span aria-hidden="true">→</span>
                            </a>
                        ) : (
                            <span
                                className="inline-flex items-center gap-2 rounded-full px-5 py-2.5 text-xs font-bold uppercase tracking-wider text-white sm:text-sm"
                                style={{ backgroundColor: accentColor }}
                            >
                                <span>{block.ctaLabel || 'Ver colección'}</span>
                                <span aria-hidden="true">→</span>
                            </span>
                        )}
                    </div>
                </div>

                {/* Lado imagen única (encaja sin recortar textos en PC ni celular) */}
                <div className={mediaColCls}>
                    {block.imageUrl ? (
                        /* eslint-disable-next-line @next/next/no-img-element */
                        <img
                            src={resolveStorefrontImageUrl(block.imageUrl, 'card')}
                            alt={block.title || 'Portada'}
                            className="h-full w-full object-cover"
                        />
                    ) : (
                        <div className="flex h-full min-h-[200px] w-full items-center justify-center text-xs text-gray-400">
                            Selecciona una imagen de portada
                        </div>
                    )}
                </div>
            </div>
        </section>
    );
}
