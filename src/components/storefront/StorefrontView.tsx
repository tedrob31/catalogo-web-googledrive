import { StorefrontConfig } from '@/lib/storefront';
import HeroBanner from './HeroBanner';
import HeroSplit from './HeroSplit';
import RetailMosaic from './RetailMosaic';
import CategoryPills from './CategoryPills';
import CategoryCarousel from './CategoryCarousel';
import ClassicGrid from './ClassicGrid';
import PromoGrid from './PromoGrid';
import RichTextBlock from './RichTextBlock';
import { AppConfig } from '@/lib/config';

interface StorefrontViewProps {
    storefront: StorefrontConfig;
    appConfig: AppConfig;
    isPreview?: boolean;
    forceMobile?: boolean;
    onNavigateHref?: (href: string) => void;
}

export default function StorefrontView({
    storefront,
    appConfig,
    isPreview = false,
    forceMobile = false,
    onNavigateHref,
}: StorefrontViewProps) {
    if ((!isPreview && !storefront.enabled) || !storefront.blocks || storefront.blocks.length === 0) {
        return null;
    }

    return (
        <div
            suppressHydrationWarning
            className={`mx-auto w-full ${forceMobile ? 'max-w-[390px] pb-8' : 'max-w-[1400px] pb-16'}`}
        >
            {storefront.blocks.map((block) => {
                switch (block.type) {
                    case 'category_pills':
                        return (
                            <CategoryPills
                                key={block.id}
                                block={block}
                                isPreview={isPreview}
                                onNavigateHref={onNavigateHref}
                            />
                        );
                    case 'hero_split':
                        return (
                            <HeroSplit
                                key={block.id}
                                block={block}
                                appConfig={appConfig}
                                isPreview={isPreview}
                                forceMobile={forceMobile}
                                onNavigateHref={onNavigateHref}
                            />
                        );
                    case 'hero_banner':
                        return (
                            <HeroBanner
                                key={block.id}
                                block={block}
                                isPreview={isPreview}
                                forceMobile={forceMobile}
                                onNavigateHref={onNavigateHref}
                            />
                        );
                    case 'retail_mosaic':
                        return (
                            <RetailMosaic
                                key={block.id}
                                block={block}
                                isPreview={isPreview}
                                forceMobile={forceMobile}
                                onNavigateHref={onNavigateHref}
                            />
                        );
                    case 'category_carousel':
                        return (
                            <CategoryCarousel
                                key={block.id}
                                block={block}
                                isPreview={isPreview}
                                forceMobile={forceMobile}
                                onNavigateHref={onNavigateHref}
                            />
                        );
                    case 'classic_grid':
                        return (
                            <ClassicGrid
                                key={block.id}
                                block={block}
                                isPreview={isPreview}
                                forceMobile={forceMobile}
                                onNavigateHref={onNavigateHref}
                            />
                        );
                    case 'promo_grid':
                        return (
                            <PromoGrid
                                key={block.id}
                                block={block}
                                isPreview={isPreview}
                                forceMobile={forceMobile}
                                onNavigateHref={onNavigateHref}
                            />
                        );
                    case 'rich_text':
                        return <RichTextBlock key={block.id} block={block} />;
                    default:
                        return null;
                }
            })}
        </div>
    );
}
