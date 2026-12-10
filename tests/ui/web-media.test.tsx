import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import MediaSourceSwitcher from '@/components/dashboard/MediaSourceSwitcher';
import DashboardStatusStrip from '@/components/dashboard/DashboardStatusStrip';
import WebMediaTab from '@/components/dashboard/WebMediaTab';
import BrandingTab from '@/components/dashboard/BrandingTab';
import {
  buildUniqueSiblingSlug,
  buildImmutableR2PhotoKey,
  getImageExtensionFromMimeAndName,
  isSupportedImageUpload,
  resolveSafeRasterMimeType,
} from '@/lib/media-utils';

afterEach(() => {
  cleanup();
});

describe('MediaSourceSwitcher', () => {
  it('muestra Drive bloqueado cuando el Gestor Web tiene contenido', () => {
    const onSelect = vi.fn();
    render(
      <MediaSourceSwitcher
        currentSource="internal"
        switching={false}
        hasInternalContent={true}
        onSelectSource={onSelect}
      />
    );

    expect(screen.getByText('Bloqueado')).toBeTruthy();
    expect(screen.getByText('Activa')).toBeTruthy();
    fireEvent.click(screen.getByText('Google Drive'));
    expect(onSelect).toHaveBeenCalledWith('drive');
  });

  it('permite cambiar de Drive a Gestor Web cuando Drive está activo', () => {
    const onSelect = vi.fn();
    render(
      <MediaSourceSwitcher
        currentSource="drive"
        switching={false}
        hasInternalContent={false}
        onSelectSource={onSelect}
      />
    );

    fireEvent.click(screen.getByText('Gestor Web'));
    expect(onSelect).toHaveBeenCalledWith('internal');
  });
});

describe('DashboardStatusStrip en modo Gestor Web', () => {
  it('muestra estado Activo y el botón + Subir fotos en lugar de Sincronizar', () => {
    const onQuickUpload = vi.fn();
    render(
      <DashboardStatusStrip
        mediaSource="internal"
        driveConnected={false}
        syncing={false}
        onSyncNow={vi.fn()}
        onQuickUpload={onQuickUpload}
        photosCount={24}
        photosLimit={500}
        albumsCount={3}
        onOpenNav={vi.fn()}
        theme="dark"
        onToggleTheme={vi.fn()}
      />
    );

    expect(screen.getByText('Activo')).toBeTruthy();
    expect(screen.getByText('24')).toBeTruthy();
    expect(screen.getByText('/ 500')).toBeTruthy();
    expect(screen.queryByText(/MB/)).toBeNull();
    const uploadBtn = screen.getByRole('button', { name: /\+ Subir fotos/i });
    fireEvent.click(uploadBtn);
    expect(onQuickUpload).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('button', { name: /^Sincronizar$/i })).toBeNull();
  });

  it('muestra Publicar (N) activo cuando hay cambios pendientes y Publicado deshabilitado cuando no', () => {
    const onPublish = vi.fn();
    const { rerender } = render(
      <DashboardStatusStrip
        mediaSource="internal"
        driveConnected={false}
        syncing={false}
        onSyncNow={vi.fn()}
        onQuickUpload={vi.fn()}
        pendingMediaChanges={3}
        onPublishMediaChanges={onPublish}
        onOpenNav={vi.fn()}
        theme="dark"
        onToggleTheme={vi.fn()}
      />
    );

    const publishBtn = screen.getByRole('button', { name: /Publicar \(3\)/i }) as HTMLButtonElement;
    expect(publishBtn.disabled).toBe(false);
    fireEvent.click(publishBtn);
    expect(onPublish).toHaveBeenCalledTimes(1);

    rerender(
      <DashboardStatusStrip
        mediaSource="internal"
        driveConnected={false}
        syncing={false}
        onSyncNow={vi.fn()}
        onQuickUpload={vi.fn()}
        pendingMediaChanges={0}
        onPublishMediaChanges={onPublish}
        onOpenNav={vi.fn()}
        theme="dark"
        onToggleTheme={vi.fn()}
      />
    );

    const doneBtn = screen.getByRole('button', { name: /^Publicado$/i }) as HTMLButtonElement;
    expect(doneBtn.disabled).toBe(true);
  });
});

describe('media-utils', () => {
  it('genera slugs únicos entre carpetas hermanas y claves inmutables R2 por hash', () => {
    const existing = new Set(['polos', 'polos-2']);
    expect(buildUniqueSiblingSlug('Polos', existing)).toBe('polos-3');
    expect(buildUniqueSiblingSlug('Pantalón Niño', existing)).toBe('pantalon-nino');

    const key = buildImmutableR2PhotoKey({
      tenantId: 'tenant-123',
      albumSlug: 'Polos Oversize',
      photoName: 'Camisa Verano.JPG',
      fileId: 'local_abcdef123456',
      contentHash: '9f86d081884c7d659a2feaa0c55ad015',
      extension: 'jpg',
    });
    expect(key).toBe(
      'tenants/tenant-123/albums/polos-oversize/camisa-verano-local_abcdef-9f86d081884c.jpg'
    );
    expect(getImageExtensionFromMimeAndName('image/webp', 'foto.png')).toBe('webp');
    expect(isSupportedImageUpload('image/jpeg', 'foto.jpg')).toBe(true);
    expect(isSupportedImageUpload('application/pdf', 'doc.pdf')).toBe(false);
  });
});

describe('WebMediaTab reordenamiento de carpetas y subcarpetas', () => {
  it('permite reordenar carpetas hermanas con flechas y guardar orden', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('/api/media/tree')) {
        return new Response(
          JSON.stringify({
            mediaSource: 'internal',
            rootAlbumId: 'root-1',
            coversAlbumId: 'covers-1',
            pendingChanges: 0,
            usage: { photosCount: 0, maxPhotos: 500, storageBytes: 0, maxStorageBytes: 1024 * 1024 * 1024 },
            albums: [
              { id: 'root-1', name: 'Catálogo', slug: 'catalogo', path: 'catalogo', parent_id: null, order_index: 0, cover_photo_r2_key: null, coverUrl: null, isRoot: true },
              { id: 'alb-a', name: 'Damas', slug: 'damas', path: 'catalogo/damas', parent_id: 'root-1', order_index: 0, cover_photo_r2_key: null, coverUrl: null, isRoot: false },
              { id: 'alb-b', name: 'Niños', slug: 'ninos', path: 'catalogo/ninos', parent_id: 'root-1', order_index: 1, cover_photo_r2_key: null, coverUrl: null, isRoot: false },
            ],
            photos: [],
            coverPhotos: [],
          }),
          { status: 200 }
        );
      }
      if (url.includes('/api/media/albums/reorder')) {
        return new Response(JSON.stringify({ success: true, pendingChanges: 1 }), { status: 200 });
      }
      return new Response(JSON.stringify({}), { status: 404 });
    });

    vi.stubGlobal('fetch', fetchMock);
    const onNotify = vi.fn();
    const onCatalogChanged = vi.fn();
    const onPendingChangesUpdate = vi.fn();

    render(
      <WebMediaTab
        onNotify={onNotify}
        onCatalogChanged={onCatalogChanged}
        onPendingChangesUpdate={onPendingChangesUpdate}
      />
    );

    const reorderBtn = await screen.findByRole('button', { name: /Ordenar carpetas/i });
    fireEvent.click(reorderBtn);

    fireEvent.click(screen.getByRole('button', { name: 'Bajar Damas' }));
    fireEvent.click(screen.getByRole('button', { name: 'Guardar orden' }));

    await waitFor(() => {
      const reorderCall = fetchMock.mock.calls.find(([u]) => String(u).includes('/api/media/albums/reorder'));
      expect(reorderCall).toBeTruthy();
      const body = JSON.parse(String(reorderCall?.[1]?.body || '{}'));
      expect(body).toEqual({
        parentId: 'root-1',
        orderedIds: ['alb-b', 'alb-a'],
      });
    });

    vi.unstubAllGlobals();
  });

  it('bloquea MIME no raster (HTML/SVG) incluso cuando el nombre termina en .jpg', () => {
    expect(isSupportedImageUpload('text/html', 'payload.jpg')).toBe(false);
    expect(isSupportedImageUpload('image/svg+xml', 'icon.jpg')).toBe(false);
    expect(isSupportedImageUpload('image/jpeg', 'foto.jpg')).toBe(true);
    expect(isSupportedImageUpload('', 'foto.webp')).toBe(true);
    expect(resolveSafeRasterMimeType('text/html', 'payload.jpg')).toBeNull();
    expect(resolveSafeRasterMimeType('image/svg+xml', 'icon.svg')).toBeNull();
    expect(resolveSafeRasterMimeType('image/jpg', 'foto.jpg')).toBe('image/jpeg');
    expect(resolveSafeRasterMimeType('', 'foto.png')).toBe('image/png');
  });
});

describe('BrandingTab validación interactiva de subdominio', () => {
  it('verifica disponibilidad tras dejar de escribir y bloquea guardar si ya está ocupado', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/api/config/check-subdomain/?subdomain=ocupado')) {
        return new Response(
          JSON.stringify({
            available: false,
            subdomain: 'ocupado',
            reason: 'Este subdominio ya está ocupado por otra tienda.',
          }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({ available: true, subdomain: 'libre' }), { status: 200 });
    });

    vi.stubGlobal('fetch', fetchMock);

    const baseConfig = {
      name: 'Mi Tienda',
      subdomain: 'ocupado',
      title: 'Mi Tienda',
      subtitle: '',
      whatsapp: '',
      logo_url: '',
      favicon_url: '',
      og_image: '',
      force_global_og_image: false,
      social_links: { instagram: '', facebook: '', tiktok: '' },
      custom_domain: '',
      custom_domain_enabled: false,
      redirect_to_custom_domain: false,
    };

    render(
      <BrandingTab
        configForm={baseConfig}
        setConfigForm={vi.fn()}
        baseDomain="c4talogo.com"
        savedSubdomain="clientitos"
        savingConfig={false}
        onSaveConfig={vi.fn()}
        onOpenMediaSelector={vi.fn()}
        hasChanges={true}
      />
    );

    expect(
      await screen.findByText('Este subdominio ya está ocupado por otra tienda.')
    ).toBeTruthy();

    const saveBtn = screen.getByRole('button', { name: /Guardar marca y SEO/i }) as HTMLButtonElement;
    expect(saveBtn.disabled).toBe(true);

    vi.unstubAllGlobals();
  });

  it('bloquea MIME no raster (HTML/SVG) incluso cuando el nombre termina en .jpg', () => {
    expect(isSupportedImageUpload('text/html', 'payload.jpg')).toBe(false);
    expect(isSupportedImageUpload('image/svg+xml', 'icon.jpg')).toBe(false);
    expect(isSupportedImageUpload('image/jpeg', 'foto.jpg')).toBe(true);
    expect(isSupportedImageUpload('', 'foto.webp')).toBe(true);
    expect(resolveSafeRasterMimeType('text/html', 'payload.jpg')).toBeNull();
    expect(resolveSafeRasterMimeType('image/svg+xml', 'icon.svg')).toBeNull();
    expect(resolveSafeRasterMimeType('image/jpg', 'foto.jpg')).toBe('image/jpeg');
    expect(resolveSafeRasterMimeType('', 'foto.png')).toBe('image/png');
  });
});
