import { NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import {
  getAuthorizedTenantContext,
  recalculateTenantUsage,
  invalidateAndPurgeTenantCatalog,
  clearMediaPendingChanges,
} from '@/lib/media-manager';

export const dynamic = 'force-dynamic';

/**
 * POST /api/media/publish
 * Consolida y publica todos los cambios acumulados en borrador del Gestor Web:
 * recalcula uso real, invalida RAM/SSR y envía UNA sola purga a Cloudflare Edge.
 */
export async function POST() {
  try {
    const auth = await getAuthorizedTenantContext({ requireInternal: true });
    if (!auth.context) {
      return NextResponse.json({ error: auth.error }, { status: auth.status || 401 });
    }

    const { tenant } = auth.context;
    const adminClient = createAdminClient();

    const usage = await recalculateTenantUsage(adminClient, tenant.id);
    await invalidateAndPurgeTenantCatalog(tenant);
    await clearMediaPendingChanges(adminClient, tenant.id);

    return NextResponse.json({
      success: true,
      pendingChanges: 0,
      usage,
      message: 'Cambios publicados y reflejados en tu catálogo público.',
    });
  } catch (err: any) {
    console.error('[API Media Publish] Error:', err);
    return NextResponse.json(
      { error: err?.message || 'Error interno al publicar cambios.' },
      { status: 500 }
    );
  }
}
