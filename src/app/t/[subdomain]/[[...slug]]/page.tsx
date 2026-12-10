import { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { loadTenantCatalog } from '@/lib/catalog-db';
import { getCanonicalStorefrontOrigin } from '@/lib/seo';
import CatalogView from '@/components/CatalogView';
import CatalogNotFound from '@/components/CatalogNotFound';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

type Props = {
  params: Promise<{
    subdomain: string;
    slug?: string[];
  }>;
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { subdomain, slug = [] } = await params;
  const payload = await loadTenantCatalog(subdomain, slug);

  if (!payload) {
    return {
      title: 'Tienda no encontrada | c4talogo.com',
      robots: { index: false, follow: false },
    };
  }

  const { config, initialPath } = payload;
  const canonicalOrigin = getCanonicalStorefrontOrigin({
    subdomain: payload.tenant.subdomain,
    customDomain: payload.tenant.custom_domain,
    customDomainEnabled: payload.tenant.custom_domain_enabled,
    redirectToCustomDomain: config.redirectToCustomDomain,
    accessedKey: subdomain,
  });
  const canonicalPath = slug.length > 0 ? `/${slug.join('/')}/` : '/';
    const currentAlbum = initialPath[initialPath.length - 1];
    const pageTitle =
      currentAlbum && currentAlbum.id !== payload.data.root.id
        ? `${currentAlbum.name} | ${config.siteTitle}`
        : config.siteTitle;

    let ogImageUrl = config.ogImage || config.logoUrl;
    if (!config.forceGlobalOgImage && currentAlbum) {
      if (config.folderCovers?.[currentAlbum.id]) {
        ogImageUrl = config.folderCovers[currentAlbum.id];
      } else if (currentAlbum.photos && currentAlbum.photos.length > 0) {
        ogImageUrl = currentAlbum.photos[0].fullLink || currentAlbum.photos[0].thumbnailLink;
      }
    }

    return {
      title: pageTitle,
      description: config.siteDescription || `Catálogo de productos de ${payload.tenant.name}`,
      icons: config.favicon ? [{ rel: 'icon', url: config.favicon }] : undefined,
      alternates: {
        canonical: `${canonicalOrigin}${canonicalPath}`,
      },
      robots: {
        index: true,
        follow: true,
      },
      openGraph: {
        title: pageTitle,
        description: config.siteDescription || undefined,
        images: ogImageUrl ? [ogImageUrl] : [],
      },
      twitter: {
        card: 'summary_large_image',
        title: pageTitle,
        description: config.siteDescription || undefined,
        images: ogImageUrl ? [ogImageUrl] : [],
      },
    };
  }

export default async function TenantCatalogPage({ params }: Props) {
  const { subdomain, slug = [] } = await params;
  const payload = await loadTenantCatalog(subdomain, slug);

  if (!payload) {
    return <CatalogNotFound subdomain={subdomain} />;
  }

  // Redirección Automática si el inquilino tiene dominio propio activo y configuró redirigir
  const shouldRedirect = Boolean(payload.config.redirectToCustomDomain);
  const isAccessingViaSubdomain = subdomain.toLowerCase() === payload.tenant.subdomain?.toLowerCase();

  if (
    isAccessingViaSubdomain &&
    payload.tenant.custom_domain &&
    payload.tenant.custom_domain_enabled &&
    shouldRedirect
  ) {
    const targetPath = slug.length > 0 ? `/${slug.join('/')}` : '';
    redirect(`https://${payload.tenant.custom_domain}${targetPath}`);
  }

  return (
    <CatalogView
      key={slug.join('/') || 'root'}
      data={payload.data}
      config={payload.config}
      initialPath={payload.initialPath}
      storefront={payload.storefront}
      tenantId={payload.tenant.id}
    />
  );
}
