'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

interface CatalogNotFoundProps {
  /** Subdominio o dominio solicitado cuando la tienda no existe o está inactiva. */
  subdomain?: string;
}

interface CatParticle {
  nx: number;
  ny: number;
  ox: number;
  oy: number;
  vx: number;
  vy: number;
  zone: 'head' | 'ear' | 'eye' | 'nose';
  phase: number;
}

const SCRAMBLE_GLYPHS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789/#*';

// Mini gato pixelado que patrulla la línea base al hacer clic en el radar
const MINI_CAT: readonly string[] = [
  '0000011110',
  '0100000010',
  '1111000010',
  '1011011010',
  '1111111110',
  '0111111100',
  '0100100100',
];

function buildCatParticles(): CatParticle[] {
  const particles: CatParticle[] = [];
  const step = 0.048;

  for (let ny = -1.12; ny <= 0.86; ny += step) {
    for (let nx = -1.08; nx <= 1.08; nx += step) {
      const ax = Math.abs(nx);
      let inside = false;
      let zone: CatParticle['zone'] = 'head';

      const cheekW =
        ny < 0.05 ? 0.74 + (ny + 0.45) * 0.2 : 0.84 - (ny - 0.05) * 0.58;
      const topY = -0.45 + ax * ax * 0.16;
      const botY = 0.76 - ax * ax * 0.34;

      if (ax <= cheekW && ny >= topY && ny <= botY) {
        inside = true;
      }

      if (ny >= -1.08 && ny <= -0.32) {
        const p = (ny - -1.08) / 0.76;
        const center = 0.45 - p * 0.04;
        const halfW = p * 0.26;
        if (Math.abs(ax - center) <= halfW) {
          inside = true;
          zone = 'ear';
        }
      }

      if (!inside) continue;

      if (ny >= 0.25 && ny <= 0.37 && ax <= (1 - (ny - 0.25) / 0.12) * 0.11) {
        zone = 'nose';
      }

      const eyeX = 0.33;
      const eyeY = 0.03;
      if (Math.abs(ax - eyeX) < 0.14 && Math.abs(ny - eyeY) < 0.035) {
        zone = 'eye';
      }

      particles.push({
        nx,
        ny,
        ox: 0,
        oy: 0,
        vx: 0,
        vy: 0,
        zone,
        phase: Math.random() * Math.PI * 2,
      });
    }
  }

  return particles;
}

export default function CatalogNotFound({ subdomain }: CatalogNotFoundProps) {
  const isTenantNotFound = Boolean(subdomain && subdomain.trim());
  const cleanSub = (subdomain || '').trim();
  const baseDomain = process.env.NEXT_PUBLIC_BASE_DOMAIN || 'c4talogo.com';
  const displayHost = cleanSub.includes('.')
    ? cleanSub
    : cleanSub
      ? `${cleanSub}.${baseDomain}`
      : baseDomain;

  const targetLine1 = isTenantNotFound ? 'C4TALOGO NO' : 'PÁGINA NO';
  const targetLine2 = isTenantNotFound ? 'ENCONTRADO' : 'ENCONTRADA';

  // Dos líneas independientes en fuente mono: nunca colapsa a 1 línea ni salta el layout durante el glitch
  const [line1, setLine1] = useState(targetLine1);
  const [line2, setLine2] = useState(targetLine2);
  const [scanToast, setScanToast] = useState<string | null>(null);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const scrambleTimerRef = useRef<number | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const radarStateRef = useRef({
    scanPulse: 0,
    radarAngle: 0,
    walkerActive: false,
    walkerProgress: 0,
  });

  const runTextScramble = useCallback(() => {
    if (scrambleTimerRef.current !== null) {
      window.clearInterval(scrambleTimerRef.current);
    }

    const maxLen = Math.max(targetLine1.length, targetLine2.length);
    let iteration = 0;

    const scrambleLine = (target: string, iter: number) =>
      target
        .split('')
        .map((char, idx) => {
          if (char === ' ') return ' ';
          if (idx < iter) return target[idx];
          return SCRAMBLE_GLYPHS[Math.floor(Math.random() * SCRAMBLE_GLYPHS.length)];
        })
        .join('');

    scrambleTimerRef.current = window.setInterval(() => {
      setLine1(scrambleLine(targetLine1, iteration));
      setLine2(scrambleLine(targetLine2, iteration));

      if (iteration >= maxLen) {
        setLine1(targetLine1);
        setLine2(targetLine2);
        if (scrambleTimerRef.current !== null) {
          window.clearInterval(scrambleTimerRef.current);
          scrambleTimerRef.current = null;
        }
        return;
      }
      iteration += 0.65;
    }, 28);
  }, [targetLine1, targetLine2]);

  const triggerRadarPulse = useCallback(() => {
    radarStateRef.current.scanPulse = 1.0;
    radarStateRef.current.walkerActive = true;
    radarStateRef.current.walkerProgress = 0;
    runTextScramble();

    const msg = cleanSub
      ? `Escaneando "${cleanSub}"... Sin respuesta activa`
      : 'Escaneando señal... Ruta sin respuesta';
    setScanToast(msg);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setScanToast(null);
    }, 2400);
  }, [cleanSub, runTextScramble]);

  // Decodificación inicial al montar
  useEffect(() => {
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!prefersReduced) {
      runTextScramble();
    }
    return () => {
      if (scrambleTimerRef.current !== null) window.clearInterval(scrambleTimerRef.current);
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    };
  }, [runTextScramble]);

  // Canvas interactivo: Radar óptico + Gato Halftone en suspensión + dispersión de estática
  useEffect(() => {
    const stage = stageRef.current;
    const canvas = canvasRef.current;
    if (!stage || !canvas) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const particles = buildCatParticles();
    let width = 0;
    let height = 0;
    let rafId = 0;

    const pointer = {
      x: -9999,
      y: -9999,
      active: false,
      time: 0,
    };

    const resize = () => {
      const rect = stage.getBoundingClientRect();
      width = rect.width;
      height = rect.height;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = width * dpr;
      canvas.height = height * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    window.addEventListener('resize', resize);

    const updatePointer = (clientX: number, clientY: number) => {
      const rect = stage.getBoundingClientRect();
      pointer.x = clientX - rect.left;
      pointer.y = clientY - rect.top;
      pointer.active = true;
    };

    const onMouseMove = (e: MouseEvent) => updatePointer(e.clientX, e.clientY);
    const onMouseLeave = () => {
      pointer.active = false;
    };
    const onTouchMove = (e: TouchEvent) => {
      if (e.touches && e.touches.length > 0) {
        updatePointer(e.touches[0].clientX, e.touches[0].clientY);
      }
    };
    const onTouchEnd = () => {
      pointer.active = false;
    };

    stage.addEventListener('mousemove', onMouseMove);
    stage.addEventListener('mouseleave', onMouseLeave);
    stage.addEventListener('touchmove', onTouchMove, { passive: true });
    stage.addEventListener('touchend', onTouchEnd);

    const render = () => {
      const radarState = radarStateRef.current;
      pointer.time += 0.02;
      radarState.radarAngle += 0.024;
      radarState.scanPulse *= 0.94;

      ctx.clearRect(0, 0, width, height);

      const cx = width * 0.5;
      const cy = height * 0.48 + Math.sin(pointer.time * 1.4) * 3.2;
      const scale = Math.min(width * 0.25, height * 0.36);

      // 1. Anillos de Radar Óptico
      const maxRadarR = scale * 1.38;
      [0.62, 0.96, 1.3].forEach((mult, idx) => {
        ctx.beginPath();
        ctx.arc(cx, cy, scale * mult, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(255, 255, 255, ${0.04 + idx * 0.015 + radarState.scanPulse * 0.08})`;
        ctx.lineWidth = 1;
        ctx.setLineDash(idx === 1 ? [3, 6] : []);
        ctx.stroke();
        ctx.setLineDash([]);
      });

      // Haz giratorio del radar
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(radarState.radarAngle);
      const sweepGrad = ctx.createLinearGradient(0, 0, maxRadarR, 0);
      sweepGrad.addColorStop(0, 'rgba(186, 230, 253, 0.16)');
      sweepGrad.addColorStop(1, 'rgba(186, 230, 253, 0)');
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, maxRadarR, -0.22, 0.22);
      ctx.closePath();
      ctx.fillStyle = sweepGrad;
      ctx.fill();
      ctx.restore();

      // 2. Partículas del Gato en Suspensión
      const dotR = Math.max(1.2, scale * 0.016);
      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        const homeX = cx + p.nx * scale;
        const homeY = cy + p.ny * scale;

        if (pointer.active) {
          const dx = homeX + p.ox - pointer.x;
          const dy = homeY + p.oy - pointer.y;
          const dist = Math.sqrt(dx * dx + dy * dy);
          const forceRadius = 54;
          if (dist < forceRadius && dist > 0.1) {
            const push = (1 - dist / forceRadius) * 2.6;
            p.vx += (dx / dist) * push;
            p.vy += (dy / dist) * push;
          }
        }

        if (radarState.scanPulse > 0.05) {
          p.vx += p.nx * radarState.scanPulse * 0.7;
          p.vy += p.ny * radarState.scanPulse * 0.7;
        }

        p.vx += -p.ox * 0.08;
        p.vy += -p.oy * 0.08;
        p.vx *= 0.84;
        p.vy *= 0.84;
        p.ox += p.vx;
        p.oy += p.vy;

        const drawX = homeX + p.ox;
        const drawY = homeY + p.oy;
        const flicker = 0.72 + Math.sin(pointer.time * 2.5 + p.phase) * 0.22;

        if (p.zone === 'eye') {
          ctx.fillStyle = `rgba(186, 230, 253, ${0.85 * flicker})`;
        } else if (p.zone === 'nose') {
          ctx.fillStyle = 'rgba(113, 113, 122, 0.55)';
        } else if (p.zone === 'ear') {
          ctx.fillStyle = `rgba(228, 228, 231, ${0.65 * flicker})`;
        } else {
          ctx.fillStyle = `rgba(161, 161, 170, ${0.48 * flicker})`;
        }

        ctx.beginPath();
        ctx.arc(drawX, drawY, dotR, 0, Math.PI * 2);
        ctx.fill();
      }

      // Etiqueta zZz flotando sobre la oreja derecha
      const zFloat = Math.sin(pointer.time * 1.8) * 4;
      ctx.font = '600 10px "JetBrains Mono", monospace';
      ctx.fillStyle = `rgba(186, 230, 253, ${0.45 + Math.sin(pointer.time * 2) * 0.25})`;
      ctx.fillText('zZz', cx + scale * 0.68, cy - scale * 0.82 + zFloat);

      // 3. Línea de horizonte + mini gato pixelado al hacer clic
      const floorY = height - 10;
      ctx.beginPath();
      ctx.moveTo(width * 0.15, floorY);
      ctx.lineTo(width * 0.85, floorY);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
      ctx.lineWidth = 1;
      ctx.stroke();

      if (radarState.walkerActive) {
        radarState.walkerProgress += 0.014;
        if (radarState.walkerProgress >= 1) {
          radarState.walkerActive = false;
        } else {
          const pxSize = 3;
          const catH = MINI_CAT.length * pxSize;
          const walkX = width * 0.82 - radarState.walkerProgress * (width * 0.64);
          const hopY = Math.abs(Math.sin(radarState.walkerProgress * Math.PI * 10)) * 2.5;
          const walkY = floorY - catH - hopY;

          ctx.fillStyle = '#BAE6FD';
          for (let r = 0; r < MINI_CAT.length; r++) {
            for (let c = 0; c < MINI_CAT[r].length; c++) {
              if (MINI_CAT[r][c] === '1') {
                ctx.fillRect(walkX + c * pxSize, walkY + r * pxSize, pxSize, pxSize);
              }
            }
          }
        }
      }

      rafId = window.requestAnimationFrame(render);
    };

    rafId = window.requestAnimationFrame(render);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
      stage.removeEventListener('mousemove', onMouseMove);
      stage.removeEventListener('mouseleave', onMouseLeave);
      stage.removeEventListener('touchmove', onTouchMove);
      stage.removeEventListener('touchend', onTouchEnd);
    };
  }, []);

  const line1Prefix = isTenantNotFound ? line1.slice(0, 3) : '';
  const line1Rest = isTenantNotFound ? line1.slice(3) : line1;

  return (
    <div
      className="relative flex h-[100dvh] w-full flex-col justify-between overflow-hidden bg-[#050507] text-zinc-200 select-none selection:bg-white selection:text-black"
      style={{
        backgroundImage:
          'linear-gradient(to right, rgba(255, 255, 255, 0.025) 1px, transparent 1px), linear-gradient(to bottom, rgba(255, 255, 255, 0.025) 1px, transparent 1px)',
        backgroundSize: '48px 48px',
      }}
    >
      {/* Grano cinematográfico sutil */}
      <div className="landing-neko-grain" aria-hidden="true" />

      {/* Resplandor ambiental sutil */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed left-1/2 top-[38%] h-[320px] w-[320px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-sky-200/[0.045] blur-[100px] sm:h-[440px] sm:w-[440px]"
      />

      {/* Cabecera minimalista */}
      <header className="relative z-20 flex w-full items-center justify-between px-5 pt-5 sm:px-9 sm:pt-7">
        <a
          href={`https://${baseDomain}`}
          className="group inline-flex items-center gap-2.5"
        >
          <span className="flex h-8 w-8 items-center justify-center rounded-xl border border-white/15 bg-zinc-950 transition-colors group-hover:border-white/40">
            <svg className="h-4 w-4 text-white" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path
                d="M4 4L8.5 9L12 8.2L15.5 9L20 4L21 13.5L17.5 18.5L12 21L6.5 18.5L3 13.5L4 4Z"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinejoin="round"
              />
              <circle cx="9" cy="13" r="1" fill="#BAE6FD" />
              <circle cx="15" cy="13" r="1" fill="#BAE6FD" />
            </svg>
          </span>
          <span className="font-mono text-xs font-semibold uppercase tracking-[0.16em] text-white sm:text-sm">
            c<span className="text-sky-200">4</span>talogo
            <span className="ml-0.5 text-[10px] font-normal text-zinc-500 sm:text-xs">.com</span>
          </span>
        </a>

        <div className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.03] px-3 py-1 font-mono text-[10px] uppercase tracking-[0.2em] text-zinc-400">
          <span className="h-1.5 w-1.5 animate-ping rounded-full bg-zinc-400" />
          <span>ERR 404 // SIN SEÑAL</span>
        </div>
      </header>

      {/* Escenario central: Radar + Gato Halftone + Titular estable en 2 líneas */}
      <main className="relative z-10 flex flex-1 flex-col items-center justify-center px-5 text-center">
        {/* Toast sutil de escaneo al hacer clic en el gato */}
        <div
          aria-live="polite"
          className={`pointer-events-none mb-2 h-7 flex items-center justify-center transition-opacity duration-300 ${
            scanToast ? 'opacity-100' : 'opacity-0'
          }`}
        >
          <span className="rounded-full border border-white/12 bg-zinc-900/90 px-3.5 py-1 font-mono text-[10.5px] text-zinc-200 shadow-lg">
            {scanToast || '\u00A0'}
          </span>
        </div>

        {/* Canvas interactivo */}
        <div
          ref={stageRef}
          onClick={triggerRadarPulse}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              triggerRadarPulse();
            }
          }}
          title="Haz clic para enviar pulso de radar"
          className="relative flex h-[230px] w-full max-w-[440px] cursor-crosshair items-center justify-center sm:h-[280px]"
        >
          <canvas ref={canvasRef} className="block h-full w-full" />
        </div>

        {/* Bloque tipográfico principal (cero saltos de línea durante el glitch) */}
        <div className="mx-auto mt-1 max-w-lg sm:mt-2">
          {isTenantNotFound && (
            <div className="mb-3.5 inline-flex items-center gap-2 rounded-lg border border-white/[0.08] bg-white/[0.03] px-3 py-1 font-mono text-[11px] text-zinc-400">
              <span className="text-zinc-500">SUBDOMINIO:</span>
              <span className="font-semibold text-sky-200">{displayHost}</span>
            </div>
          )}

          <h1
            aria-label={`${targetLine1} ${targetLine2}`}
            className="flex flex-col items-center font-mono text-2xl font-bold uppercase leading-[1.16] tracking-[0.1em] text-white sm:text-4xl"
          >
            <span className="block whitespace-nowrap">
              {isTenantNotFound && (
                <span className="landing-neko-c4t-gradient">{line1Prefix}</span>
              )}
              <span>{line1Rest}</span>
            </span>
            <span className="block whitespace-nowrap">{line2}</span>
          </h1>

          <p className="mx-auto mt-3.5 max-w-md font-mono text-[11.5px] leading-relaxed tracking-[0.04em] text-zinc-400 sm:text-xs">
            {isTenantNotFound ? (
              <>
                El catálogo de{' '}
                <strong className="rounded border border-white/10 bg-white/[0.06] px-1.5 py-0.5 font-semibold text-zinc-100">
                  {cleanSub}
                </strong>{' '}
                no existe o se encuentra temporalmente inactivo.
              </>
            ) : (
              'La dirección solicitada no existe o fue movida. Verifica que el enlace esté escrito correctamente.'
            )}
          </p>
        </div>
      </main>

      {/* Footer telemétrico */}
      <footer className="relative z-20 flex w-full items-center justify-between px-5 pb-5 font-mono text-[10px] uppercase tracking-[0.18em] text-zinc-500 sm:px-9">
        <span className="hidden sm:inline">
          MUEVE EL CURSOR SOBRE EL GATO PARA DISPERSAR ESTÁTICA
        </span>
        <span className="sm:hidden">TOCA EL GATO PARA ESCANEAR</span>
        <span>DESARROLLADO POR R4TLABS</span>
      </footer>
    </div>
  );
}
