import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { getOAuth2Client } from '@/lib/google-auth';
import { invalidateTenantCatalogCache } from '@/lib/catalog-db';
import { decryptToken } from '@/lib/token-crypto';

/**
 * POST /api/auth/google/disconnect
 * Desvincula la cuenta de Google Drive del tenant:
 * 1. Revoca el token en los servidores de Google OAuth 2.0 (OWASP ASVS / CASA Requirement).
 * 2. Limpia los tokens y carpetas asociadas en la tabla google_integrations.
 * 3. Invalida la caché del catálogo en memoria.
 */
export async function POST(request: NextRequest) {
  try {
    const supabase = await createClient();
    const { data: { user }, error: authError } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json({ error: 'No autenticado' }, { status: 401 });
    }

    // Verificar pertenencia y rol en el tenant
    const { data: membership } = await supabase
      .from('tenant_users')
      .select('tenant_id, role')
      .eq('user_id', user.id)
      .single();

    if (!membership || !['owner', 'admin', 'superadmin'].includes(membership.role)) {
      return NextResponse.json({ error: 'No tienes permisos para desvincular Google Drive' }, { status: 403 });
    }

    const tenantId = membership.tenant_id;
    const adminSupabase = createAdminClient();

    // Obtener tokens actuales para revocación
    const { data: integration } = await adminSupabase
      .from('google_integrations')
      .select('refresh_token, access_token')
      .eq('tenant_id', tenantId)
      .single();

    // Los tokens viven cifrados; se descifran solo para pasarselos a Google. Se intenta el
    // refresh y despues el access, por si solo uno de los dos esta dañado.
    const candidatos = [integration?.refresh_token, integration?.access_token].filter(
      (valor): valor is string => typeof valor === 'string' && valor.length > 0
    );

    let tokenToRevoke: string | undefined;
    let errorDescifrado: unknown = null;
    for (const guardado of candidatos) {
      try {
        tokenToRevoke = decryptToken(guardado);
        break;
      } catch (descifradoErr) {
        errorDescifrado = descifradoErr;
      }
    }

    // Si hay token guardado pero ninguno se puede descifrar, la revocacion en Google es
    // IMPOSIBLE. No se limpia la fila ni se responde exito: dejar el grant vivo en Google y
    // decirle al usuario que se desconecto seria mentirle, y borrar la fila impediria reintentar
    // una vez corregida la clave. Se corta con un error explicito.
    if (candidatos.length > 0 && !tokenToRevoke) {
      console.error('[Google OAuth] Ningun token descifrable para revocar ante Google:', errorDescifrado);
      return NextResponse.json(
        {
          error:
            'No se pudo revocar el acceso en Google porque los tokens guardados no se pueden descifrar. ' +
            'Revisa TOKEN_ENCRYPTION_KEY. La cuenta sigue vinculada para poder reintentar la desconexion.',
        },
        { status: 502 }
      );
    }

    // 1. Revocar token ante Google
    if (tokenToRevoke) {
      try {
        const oauth2Client = getOAuth2Client();
        await oauth2Client.revokeToken(tokenToRevoke);
        console.log(`[Google OAuth] Token revocado exitosamente ante Google para tenant ${tenantId}`);
      } catch (revokeErr: any) {
        // Si el usuario ya lo revocó en myaccount.google.com o expiró, registramos y continuamos
        console.warn(`[Google OAuth] Advertencia al revocar token en Google (continuando con limpieza local):`, revokeErr?.message || revokeErr);
      }
    }

    // 2. Limpiar datos de integración en la base de datos
    const { error: dbError } = await adminSupabase
      .from('google_integrations')
      .update({
        refresh_token: null,
        access_token: null,
        token_expires_at: null,
        connected_at: null,
        google_email: null,
        catalog_folder_id: null,
        catalog_folder_name: null,
        cover_folder_id: null,
        cover_folder_name: null,
        updated_at: new Date().toISOString(),
      })
      .eq('tenant_id', tenantId);

    if (dbError) {
      console.error('[Google OAuth] Error limpiando tokens en Supabase:', dbError);
      return NextResponse.json({ error: 'Error al limpiar tokens en la base de datos' }, { status: 500 });
    }

    // 3. Invalidar la memoria RAM del catálogo para este tenant
    try {
      invalidateTenantCatalogCache(tenantId);
    } catch (cacheErr) {
      console.warn('[Google OAuth] Error invalidando caché en RAM:', cacheErr);
    }

    return NextResponse.json({
      success: true,
      message: 'Cuenta de Google Drive desvinculada y tokens revocados correctamente.',
    });
  } catch (err) {
    console.error('[Google OAuth] Error general en disconnect:', err);
    return NextResponse.json({ error: 'Error inesperado al desvincular cuenta' }, { status: 500 });
  }
}
