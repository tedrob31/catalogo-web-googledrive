'use client';

import { useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { FaGoogle, FaEnvelope, FaLock, FaArrowRight, FaShieldAlt } from 'react-icons/fa';
import { sanitizeInternalRedirect } from '@/lib/safe-redirect';
import TurnstileWidget from '@/components/auth/TurnstileWidget';

export const dynamic = 'force-dynamic';

export default function LoginPage() {
  const [mode, setMode] = useState<'login' | 'forgot'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [turnstileSiteKey, setTurnstileSiteKey] = useState<string | null>(
    () => (process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY || '').trim() || null
  );
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const [turnstileReset, setTurnstileReset] = useState(0);

  const router = useRouter();
  const supabase = createClient();

  useEffect(() => {
    if (turnstileSiteKey || process.env.VITEST) return;
    let active = true;
    fetch('/api/auth/turnstile-config', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (active && data?.siteKey) {
          setTurnstileSiteKey(String(data.siteKey));
        }
      })
      .catch(() => {
        // Silencioso si Turnstile no está habilitado
      });
    return () => {
      active = false;
    };
  }, [turnstileSiteKey]);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = setTimeout(() => {
      setResendCooldown((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => clearTimeout(timer);
  }, [resendCooldown]);

  // Detectar si estamos accediendo desde el subdominio de administración app.c4talogo.com
  const getRedirectTarget = () => {
    if (typeof window === 'undefined') return '/dashboard';
    const params = new URLSearchParams(window.location.search);
    const fallback = window.location.hostname.startsWith('app.') ? '/' : '/dashboard';
    return sanitizeInternalRedirect(params.get('redirect'), fallback);
  };

  const handleAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    if (mode === 'forgot' && resendCooldown > 0) return;

    setError(null);
    setMessage(null);
    setLoading(true);

    try {
      if (turnstileSiteKey && !turnstileToken) {
        throw new Error('Completa la verificación de seguridad antes de continuar.');
      }

      if (mode === 'forgot') {
        const cleanEmail = email.trim();
        if (!cleanEmail) {
          throw new Error('Ingresa tu correo electrónico registrado.');
        }

        const { error: resetError } = await supabase.auth.resetPasswordForEmail(cleanEmail, {
          redirectTo: `${window.location.origin}/reset-password/`,
          ...(turnstileToken ? { captchaToken: turnstileToken } : {}),
        });

        if (resetError) {
          if (resetError.message.toLowerCase().includes('rate limit')) {
            setResendCooldown(60);
            throw new Error('Has solicitado demasiados correos seguidos. Intenta de nuevo en unos minutos.');
          }
          throw resetError;
        }

        setResendCooldown(60);
        setMessage(
          'Si el correo está registrado, enviamos un enlace a tu bandeja (revisa también Spam) para restablecer tu contraseña.'
        );
        return;
      }

      const destination = getRedirectTarget();
      const { error } = await supabase.auth.signInWithPassword({
        email,
        password,
        ...(turnstileToken ? { options: { captchaToken: turnstileToken } } : {}),
      });

      if (error) {
        if (error.message.includes('Invalid login credentials')) {
          throw new Error('Credenciales incorrectas o correo no registrado en la fase de pruebas.');
        }
        throw error;
      }

      router.push(destination);
      router.refresh();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : null;
      setError(msg || 'Ocurrió un error al procesar la solicitud');
    } finally {
      setLoading(false);
      if (turnstileSiteKey) {
        setTurnstileToken(null);
        setTurnstileReset((n) => n + 1);
      }
    }
  };

  const handleGoogleLogin = async () => {
    setError(null);
    try {
      const destination = getRedirectTarget();
      const { error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: `${window.location.origin}${destination}`,
        },
      });
      if (error) throw error;
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : null;
      setError(msg || 'Error al conectar con Google');
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-900 via-gray-900 to-black text-white flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-white/5 backdrop-blur-xl border border-white/10 rounded-2xl p-8 shadow-2xl">
        <div className="text-center mb-8">
          <div className="inline-flex items-center justify-center w-14 h-14 rounded-2xl bg-gradient-to-tr from-amber-500 to-rose-500 mb-4 shadow-lg shadow-rose-500/20">
            <span className="text-2xl font-black text-white">C4</span>
          </div>
          <h1 className="text-2xl font-bold tracking-tight">
            Acceso a tu Catálogo
          </h1>
          <p className="text-xs text-gray-400 mt-2">
            Ingresa a tu panel con tus credenciales asignadas o cuenta Google
          </p>
          <div className="mt-3 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-500/10 border border-amber-500/20 text-[11px] text-amber-400 font-medium">
            <FaShieldAlt className="text-[10px]" />
            <span>Fase de prueba privada por invitación</span>
          </div>
        </div>

        {error && (
          <div className="mb-6 p-3 rounded-lg bg-red-500/10 border border-red-500/20 text-red-400 text-xs font-medium leading-relaxed">
            {error}
          </div>
        )}

        {message && (
          <div className="mb-6 p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 text-xs font-medium">
            {message}
          </div>
        )}

        {mode === 'login' && (
          <>
            <button
              type="button"
              onClick={handleGoogleLogin}
              className="w-full flex items-center justify-center gap-3 py-3 px-4 rounded-xl bg-white text-gray-900 hover:bg-gray-100 font-semibold text-sm transition-all shadow-md active:scale-[0.98] mb-6 cursor-pointer"
            >
              <FaGoogle className="text-red-500 text-lg" />
              <span>Continuar con Google</span>
            </button>

            <div className="relative flex items-center justify-center my-6">
              <div className="border-t border-white/10 w-full" />
              <span className="bg-transparent px-3 text-xs text-gray-500 uppercase tracking-widest font-mono">
                o con tu email
              </span>
              <div className="border-t border-white/10 w-full" />
            </div>
          </>
        )}

        <form onSubmit={handleAuth} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-gray-300 mb-1.5">
              Correo Electrónico
            </label>
            <div className="relative">
              <FaEnvelope className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-500 text-sm" />
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="tu@negocio.com"
                className="w-full pl-10 pr-4 py-2.5 bg-white/5 border border-white/10 rounded-xl text-sm text-white placeholder-gray-500 focus:outline-none focus:border-amber-500 focus:ring-1 focus:ring-amber-500 transition"
              />
            </div>
          </div>

          {mode === 'login' && (
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="block text-xs font-medium text-gray-300">
                  Contraseña
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setMode('forgot');
                    setError(null);
                    setMessage(null);
                  }}
                  className="text-xs text-amber-400 hover:text-amber-300 underline cursor-pointer transition"
                >
                  ¿Olvidaste tu contraseña?
                </button>
              </div>
              <div className="relative">
                <FaLock className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-500 text-sm" />
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full pl-10 pr-4 py-2.5 bg-white/5 border border-white/10 rounded-xl text-sm text-white placeholder-gray-500 focus:outline-none focus:border-amber-500 focus:ring-1 focus:ring-amber-500 transition"
                />
              </div>
            </div>
          )}

          {turnstileSiteKey && (
            <TurnstileWidget
              siteKey={turnstileSiteKey}
              resetSignal={turnstileReset}
              onToken={setTurnstileToken}
              onExpire={() => setTurnstileToken(null)}
              onError={() => setTurnstileToken(null)}
            />
          )}

          <button
            type="submit"
            disabled={loading || (mode === 'forgot' && resendCooldown > 0)}
            className="w-full flex items-center justify-center gap-2 py-3 px-4 rounded-xl bg-gradient-to-r from-amber-500 to-rose-500 hover:from-amber-600 hover:to-rose-600 text-white font-semibold text-sm transition-all shadow-lg shadow-rose-500/25 active:scale-[0.98] disabled:opacity-50 disabled:pointer-events-none mt-2 cursor-pointer"
          >
            <span>
              {mode === 'forgot'
                ? loading
                  ? 'Enviando enlace…'
                  : resendCooldown > 0
                    ? `Reenviar en ${resendCooldown}s`
                    : 'Enviar enlace de recuperación'
                : loading
                  ? 'Iniciando sesión...'
                  : 'Iniciar Sesión'}
            </span>
            <FaArrowRight className="text-xs" />
          </button>

          {mode === 'forgot' && (
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setError(null);
                setMessage(null);
              }}
              className="w-full py-2 text-xs text-gray-400 hover:text-white transition cursor-pointer"
            >
              Volver a iniciar sesión
            </button>
          )}
        </form>

        <div className="text-center mt-6">
          <p className="text-[11px] text-gray-500 mt-4 leading-relaxed">
            Al continuar, aceptas nuestros{' '}
            <Link href="/terms" className="text-gray-400 underline hover:text-amber-400">
              Términos de Servicio
            </Link>{' '}
            y nuestra{' '}
            <Link href="/privacy" className="text-gray-400 underline hover:text-amber-400">
              Política de Privacidad
            </Link>.
          </p>
        </div>
      </div>
    </div>
  );
}
