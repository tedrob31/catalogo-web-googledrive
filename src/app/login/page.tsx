'use client';

import { useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import {
  FaGoogle,
  FaEnvelope,
  FaLock,
  FaArrowRight,
  FaShieldAlt,
  FaEye,
  FaEyeSlash,
} from 'react-icons/fa';
import { sanitizeInternalRedirect } from '@/lib/safe-redirect';
import TurnstileWidget from '@/components/auth/TurnstileWidget';

export const dynamic = 'force-dynamic';

export default function LoginPage() {
  const [mode, setMode] = useState<'login' | 'forgot'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [isSuperAdminHost, setIsSuperAdminHost] = useState(false);
  const [shellTheme, setShellTheme] = useState<'dark' | 'light'>('dark');

  const [turnstileSiteKey, setTurnstileSiteKey] = useState<string | null>(
    () => (process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY || '').trim() || null
  );
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const [turnstileReset, setTurnstileReset] = useState(0);

  const router = useRouter();
  const supabase = createClient();

  useEffect(() => {
    if (typeof window === 'undefined') return;
    setIsSuperAdminHost(window.location.hostname.startsWith('app.'));
    const saved = window.localStorage.getItem('c4talogo.shell-theme');
    if (saved === 'light' || saved === 'dark') {
      setShellTheme(saved);
    }
  }, []);

  const toggleTheme = () => {
    setShellTheme((prev) => {
      const next = prev === 'dark' ? 'light' : 'dark';
      if (typeof window !== 'undefined') {
        window.localStorage.setItem('c4talogo.shell-theme', next);
      }
      return next;
    });
  };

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
            throw new Error(
              'Has solicitado demasiados correos seguidos. Intenta de nuevo en unos minutos.'
            );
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
    <div
      className={`min-h-screen bg-shell-bg text-shell-ink flex flex-col font-sans transition-colors duration-200 ${
        shellTheme === 'light' ? 'theme-light' : ''
      }`}
    >
      {/* Barra superior minimalista */}
      <header className="relative z-20 flex w-full items-center justify-between px-5 py-4 sm:px-8">
        <Link
          href="/"
          className="group inline-flex items-center gap-2.5 text-shell-ink transition-opacity hover:opacity-85"
        >
          <span className="grid h-8 w-8 place-items-center rounded-xl border border-shell-line-strong bg-shell-surface">
            <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path
                d="M4 4L8.5 9L12 8.2L15.5 9L20 4L21 13.5L17.5 18.5L12 21L6.5 18.5L3 13.5L4 4Z"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinejoin="round"
              />
              <circle cx="9" cy="13" r="1.1" fill="currentColor" />
              <circle cx="15" cy="13" r="1.1" fill="currentColor" />
            </svg>
          </span>
          <span className="font-mono text-xs font-bold uppercase tracking-[0.16em]">
            {isSuperAdminHost ? 'app.c4talogo.com' : 'c4talogo.com'}
          </span>
        </Link>

        <button
          type="button"
          onClick={toggleTheme}
          aria-label={shellTheme === 'dark' ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'}
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-shell-line bg-shell-surface px-3 py-1.5 font-mono text-[11px] font-medium text-shell-ink-soft transition hover:border-shell-line-strong hover:text-shell-ink"
        >
          {shellTheme === 'dark' ? (
            <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <circle cx="8" cy="8" r="3.2" stroke="currentColor" strokeWidth="1.5" />
              <path
                d="M8 1v1.6M8 13.4V15M1 8h1.6M13.4 8H15M3.1 3.1l1.1 1.1M11.8 11.8l1.1 1.1M12.9 3.1l-1.1 1.1M4.2 11.8l-1.1 1.1"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
              />
            </svg>
          ) : (
            <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <path
                d="M13.5 9.6A5.8 5.8 0 0 1 6.4 2.5a5.8 5.8 0 1 0 7.1 7.1Z"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinejoin="round"
              />
            </svg>
          )}
          <span>{shellTheme === 'dark' ? 'Modo Claro' : 'Modo Oscuro'}</span>
        </button>
      </header>

      {/* Escenario principal split editorial */}
      <main className="mx-auto grid w-full max-w-6xl flex-1 grid-cols-1 items-center gap-10 px-5 pb-10 pt-2 sm:px-8 lg:grid-cols-12 lg:gap-12">
        {/* Columna izquierda editorial (solo desktop) */}
        <section className="relative hidden flex-col justify-between self-stretch overflow-hidden rounded-3xl border border-shell-line bg-shell-surface p-10 lg:col-span-6 lg:flex">
          {/* Trama halftone sutil de fondo */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 opacity-35"
            style={{
              backgroundImage: 'radial-gradient(var(--color-shell-line-strong) 1px, transparent 1px)',
              backgroundSize: '18px 18px',
            }}
          />

          {/* Encabezado de marca */}
          <div className="relative z-10 flex items-center justify-between">
            <span className="inline-flex items-center gap-2 rounded-full border border-shell-line-strong bg-shell-raised px-3 py-1 font-mono text-[10px] font-semibold uppercase tracking-[0.18em] text-shell-ink-soft">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-shell-accent" />
              <span>{isSuperAdminHost ? 'Consola Maestra' : 'C4T Studio Engine'}</span>
            </span>
            <span className="font-mono text-[10px] uppercase tracking-[0.2em] text-shell-muted">
              MIAU MIAU
            </span>
          </div>

          {/* Bloque visual central */}
          <div className="relative z-10 my-10 space-y-6">
            {/* Emblema geométrico felino */}
            <div className="inline-flex h-16 w-16 items-center justify-center rounded-2xl border border-shell-line-strong bg-shell-bg text-shell-ink shadow-sm">
              <svg className="h-8 w-8" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <path
                  d="M4 4L8.5 9L12 8.2L15.5 9L20 4L21 13.5L17.5 18.5L12 21L6.5 18.5L3 13.5L4 4Z"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinejoin="round"
                />
                <circle cx="9" cy="13" r="1.2" fill="currentColor" />
                <circle cx="15" cy="13" r="1.2" fill="currentColor" />
              </svg>
            </div>

            <div className="space-y-3">
              <h2 className="font-mono text-2xl font-bold uppercase leading-tight tracking-[0.04em] text-shell-ink xl:text-3xl">
                {isSuperAdminHost
                  ? 'Control central de la plataforma.'
                  : 'Tu catálogo, siempre al día.'}
              </h2>
              <p className="max-w-md text-[13.5px] leading-relaxed text-shell-ink-soft">
                {isSuperAdminHost
                  ? 'Administra tiendas activas, planes, dominios propios y accesos de la plataforma desde un único panel.'
                  : 'Administra tus carpetas y fotografías con velocidad instantánea, diseño limpio y entrega optimizada para tus clientes.'}
              </p>
            </div>

            {/* 3 puntos técnicos minimalistas */}
            <div className="space-y-3 border-t border-shell-line pt-6">
              <div className="flex items-start gap-3">
                <span className="mt-0.5 font-mono text-[10px] font-bold text-shell-muted">01</span>
                <div>
                  <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.12em] text-shell-ink">
                    Google Drive o Gestor Web
                  </p>
                  <p className="text-[12px] text-shell-muted">
                    Sincroniza tus carpetas automáticamente o sube fotos directo desde tu equipo.
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3">
                <span className="mt-0.5 font-mono text-[10px] font-bold text-shell-muted">02</span>
                <div>
                  <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.12em] text-shell-ink">
                    Entrega global instantánea
                  </p>
                  <p className="text-[12px] text-shell-muted">
                    Imágenes livianas y nítidas optimizadas al vuelo en cualquier dispositivo.
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3">
                <span className="mt-0.5 font-mono text-[10px] font-bold text-shell-muted">03</span>
                <div>
                  <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.12em] text-shell-ink">
                    Subdominio o dominio propio
                  </p>
                  <p className="text-[12px] text-shell-muted">
                    Comparte un enlace profesional listo para WhatsApp, Instagram y buscadores.
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* Pie editorial */}
          <div className="relative z-10 flex items-center justify-between border-t border-shell-line pt-4 font-mono text-[10.5px] text-shell-muted">
            <span>Desarrollado por r4tlabs</span>
            <span>c4talogo.com</span>
          </div>
        </section>

        {/* Columna derecha: Tarjeta de acceso */}
        <section className="mx-auto w-full max-w-md lg:col-span-6">
          <div className="neko-card rounded-2xl p-6 sm:p-8">
            <div className="mb-7 text-center">
              <div className="mb-4 inline-flex h-12 w-12 items-center justify-center rounded-2xl border border-shell-line-strong bg-shell-raised font-mono text-base font-extrabold tracking-tight text-shell-ink">
                C4
              </div>
              <h1 className="font-mono text-xl font-bold tracking-tight text-shell-ink sm:text-2xl">
                {mode === 'forgot'
                  ? 'Recuperar Acceso'
                  : isSuperAdminHost
                    ? 'Consola SuperAdmin'
                    : 'Acceso a tu Catálogo'}
              </h1>
              <p className="mt-1.5 text-[12.5px] text-shell-ink-soft">
                {mode === 'forgot'
                  ? 'Te enviaremos un enlace seguro para definir una nueva contraseña'
                  : 'Ingresa a tu panel con tus credenciales asignadas o cuenta Google'}
              </p>
              <div className="mt-3.5 inline-flex items-center gap-1.5 rounded-full border border-shell-line-strong bg-shell-raised px-3 py-1 font-mono text-[10.5px] font-medium text-shell-ink-soft">
                <FaShieldAlt className="text-[10px] text-shell-ink" aria-hidden="true" />
                <span>Fase de prueba privada por invitación</span>
              </div>
            </div>

            {error && (
              <div
                role="alert"
                className="mb-5 rounded-xl border border-shell-danger/40 bg-shell-danger/10 p-3 text-xs font-medium leading-relaxed text-shell-danger"
              >
                {error}
              </div>
            )}

            {message && (
              <div
                role="status"
                className="mb-5 rounded-xl border border-shell-line-strong bg-shell-raised p-3 text-xs font-medium leading-relaxed text-shell-ink"
              >
                {message}
              </div>
            )}

            {mode === 'login' && (
              <>
                <button
                  type="button"
                  onClick={handleGoogleLogin}
                  className="mb-5 flex w-full cursor-pointer items-center justify-center gap-3 rounded-xl border border-shell-line-strong bg-shell-raised px-4 py-3 text-sm font-semibold text-shell-ink transition hover:border-shell-accent/60 active:scale-[0.99]"
                >
                  <FaGoogle className="text-base" aria-hidden="true" />
                  <span>Continuar con Google</span>
                </button>

                <div className="relative my-5 flex items-center justify-center">
                  <div className="w-full border-t border-shell-line" />
                  <span className="shrink-0 px-3 font-mono text-[10px] uppercase tracking-[0.18em] text-shell-muted">
                    o con tu email
                  </span>
                  <div className="w-full border-t border-shell-line" />
                </div>
              </>
            )}

            <form onSubmit={handleAuth} className="space-y-4">
              <div>
                <label className="mb-1.5 block font-mono text-[11px] font-medium text-shell-ink-soft">
                  Correo Electrónico
                </label>
                <div className="relative">
                  <FaEnvelope
                    className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-xs text-shell-muted"
                    aria-hidden="true"
                  />
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="tu@negocio.com"
                    className="w-full rounded-xl border border-shell-line-strong bg-shell-raised py-2.5 pl-10 pr-4 font-mono text-[13px] text-shell-ink placeholder:text-shell-muted focus:border-shell-accent focus:outline-none"
                  />
                </div>
              </div>

              {mode === 'login' && (
                <div>
                  <div className="mb-1.5 flex items-center justify-between">
                    <label className="block font-mono text-[11px] font-medium text-shell-ink-soft">
                      Contraseña
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setMode('forgot');
                        setError(null);
                        setMessage(null);
                      }}
                      className="cursor-pointer font-mono text-[11px] text-shell-ink-soft underline underline-offset-4 transition hover:text-shell-ink"
                    >
                      ¿Olvidaste tu contraseña?
                    </button>
                  </div>
                  <div className="relative">
                    <FaLock
                      className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-xs text-shell-muted"
                      aria-hidden="true"
                    />
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="••••••••"
                      className="w-full rounded-xl border border-shell-line-strong bg-shell-raised py-2.5 pl-10 pr-10 font-mono text-[13px] text-shell-ink placeholder:text-shell-muted focus:border-shell-accent focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                      className="absolute right-3 top-1/2 -translate-y-1/2 cursor-pointer text-xs text-shell-muted transition hover:text-shell-ink"
                    >
                      {showPassword ? <FaEyeSlash /> : <FaEye />}
                    </button>
                  </div>
                </div>
              )}

              {turnstileSiteKey && (
                <div className="pt-1">
                  <TurnstileWidget
                    siteKey={turnstileSiteKey}
                    resetSignal={turnstileReset}
                    onToken={setTurnstileToken}
                    onExpire={() => setTurnstileToken(null)}
                    onError={() => setTurnstileToken(null)}
                  />
                </div>
              )}

              <button
                type="submit"
                disabled={loading || (mode === 'forgot' && resendCooldown > 0)}
                className="neko-btn-lime mt-2 flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl border border-shell-accent px-4 py-3 text-sm disabled:pointer-events-none disabled:opacity-50"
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
                <FaArrowRight className="text-xs" aria-hidden="true" />
              </button>

              {mode === 'forgot' && (
                <button
                  type="button"
                  onClick={() => {
                    setMode('login');
                    setError(null);
                    setMessage(null);
                  }}
                  className="w-full cursor-pointer py-2 font-mono text-xs text-shell-ink-soft transition hover:text-shell-ink"
                >
                  Volver a iniciar sesión
                </button>
              )}
            </form>

            <div className="mt-6 border-t border-shell-line pt-4 text-center">
              <p className="text-[11px] leading-relaxed text-shell-muted">
                Al continuar, aceptas nuestros{' '}
                <Link href="/terms" className="text-shell-ink-soft underline hover:text-shell-ink">
                  Términos de Servicio
                </Link>{' '}
                y nuestra{' '}
                <Link href="/privacy" className="text-shell-ink-soft underline hover:text-shell-ink">
                  Política de Privacidad
                </Link>
                .
              </p>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}
