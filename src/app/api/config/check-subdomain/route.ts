import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { checkRateLimit } from '@/lib/rate-limit';
import { normalizeSubdomainInput, validateSubdomainFormat } from '@/lib/subdomain-validation';

export const dynamic = 'force-dynamic';

/**
 * GET /api/config/check-subdomain/?subdomain=mitienda
 * Verifica disponibilidad de subdominio de forma segura para miembros autenticados del panel.
 * Nunca expone datos de otras tiendas; solo devuelve booleano `available` y motivo legible.
 */
export async function GET(request: NextRequest) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: 'No autenticado' }, { status: 401 });
    }

    const rl = checkRateLimit(`check_subdomain:${user.id}`, 30, 60 * 1000);
    if (!rl.allowed) {
      return NextResponse.json(
        { error: 'Demasiadas consultas seguidas. Espera unos segundos.' },
        { status: 429, headers: { 'Retry-After': String(rl.retryAfterSeconds) } }
      );
    }

    const { data: membership } = await supabase
      .from('tenant_users')
      .select('tenant_id, role, tenants ( subdomain )')
      .eq('user_id', user.id)
      .single();

    if (!membership || !['owner', 'admin', 'superadmin'].includes(membership.role)) {
      return NextResponse.json({ error: 'Sin permisos' }, { status: 403 });
    }

    const { searchParams } = new URL(request.url);
    const rawSubdomain = searchParams.get('subdomain') || '';
    const cleanSub = normalizeSubdomainInput(rawSubdomain);

    const format = validateSubdomainFormat(cleanSub);
    if (!format.valid) {
      return NextResponse.json(
        {
          available: false,
          subdomain: cleanSub,
          reason: format.reason,
        },
        { status: 200, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    const currentSub = normalizeSubdomainInput((membership.tenants as any)?.subdomain || '');
    if (cleanSub === currentSub) {
      return NextResponse.json(
        {
          available: true,
          isCurrent: true,
          subdomain: cleanSub,
        },
        { status: 200, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    const adminClient = createAdminClient();
    const { data: existing, error } = await adminClient
      .from('tenants')
      .select('id')
      .eq('subdomain', cleanSub)
      .neq('id', membership.tenant_id)
      .maybeSingle();

    if (error) {
      return NextResponse.json({ error: 'Error verificando disponibilidad' }, { status: 500 });
    }

    return NextResponse.json(
      {
        available: !existing,
        subdomain: cleanSub,
        reason: existing ? 'Este subdominio ya está ocupado por otra tienda.' : undefined,
      },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    console.error('[API Check Subdomain] Error:', err);
    return NextResponse.json({ error: 'Error interno al verificar subdominio' }, { status: 500 });
  }
}
