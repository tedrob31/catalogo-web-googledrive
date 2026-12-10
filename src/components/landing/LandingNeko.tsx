'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

type IntroPhase = 'miau' | 'pixel' | 'done';

interface CatPoint {
  x: number;
  y: number;
  z: number;
  type: 'skin' | 'earInner' | 'eyeSocket' | 'muzzle' | 'nose' | 'whisker';
}

// Matriz Pixel-Art de cuerpo completo de gato (inspirada en yutaabe.com)
const PIXEL_CAT_FRAMES: readonly string[][] = [
  [
    '0000000011111000',
    '0010000000001000',
    '0111100000001000',
    '0101100011001000',
    '0111101111111000',
    '0011111111110000',
    '0011111111110000',
    '0011111111111000',
    '0001000010010000',
    '0001000010010000',
  ],
  [
    '0000000111110000',
    '0010000000001000',
    '0111100000001000',
    '0101100011001000',
    '0111101111111000',
    '0011111111110000',
    '0011111111110000',
    '0011111111111000',
    '0010000100001000',
    '0100000010000100',
  ],
];

function buildSculptedCatMatrix(): CatPoint[] {
  const catPoints: CatPoint[] = [];
  const step = 0.036;

  for (let ny = -1.18; ny <= 0.92; ny += step) {
    for (let nx = -1.15; nx <= 1.15; nx += step) {
      const ax = Math.abs(nx);

      let inHead = false;
      let zDepth = 0;
      let featureType: CatPoint['type'] = 'skin';

      // 1. Cráneo principal (ovalado ancho en pómulos y afinado hacia mentón)
      const cheekWidth =
        ny < 0.05 ? 0.76 + (ny + 0.45) * 0.22 : 0.87 - (ny - 0.05) * 0.62;
      const headTop = -0.46 + ax * ax * 0.16;
      const headBottom = 0.78 - ax * ax * 0.35;

      if (ax <= cheekWidth && ny >= headTop && ny <= headBottom) {
        inHead = true;
        const normX = ax / Math.max(0.1, cheekWidth);
        const normY = (ny - 0.1) / 0.68;
        const r2 = normX * normX + normY * normY;
        zDepth = Math.max(0.05, Math.sqrt(Math.max(0, 1.15 - r2)) * 0.85);
      }

      // 2. Orejas triangulares altas y afiladas
      if (ny >= -1.12 && ny <= -0.32) {
        const earProgress = (ny - -1.12) / 0.8;
        const earCenter = 0.46 - earProgress * 0.04;
        const earHalfW = earProgress * 0.27;
        if (Math.abs(ax - earCenter) <= earHalfW) {
          inHead = true;
          const localEarX = Math.abs(ax - earCenter) / Math.max(0.01, earHalfW);
          zDepth = Math.max(zDepth, (1 - localEarX * 0.65) * 0.55);
          if (localEarX < 0.52 && earProgress > 0.22 && earProgress < 0.85) {
            featureType = 'earInner';
          }
        }
      }

      // 3. Bigotes geométricos laterales sutiles
      if (!inHead && ax > 0.68 && ax < 1.12) {
        const w1 = Math.abs(ny - 0.22 - (ax - 0.68) * 0.18) < 0.016;
        const w2 = Math.abs(ny - 0.34 - (ax - 0.68) * 0.28) < 0.016;
        if (w1 || w2) {
          inHead = true;
          featureType = 'whisker';
          zDepth = 0.25;
        }
      }

      if (!inHead) continue;

      // 4. Relieve del puente nasal y hocico
      if (ax < 0.24 && ny > -0.05 && ny < 0.56) {
        zDepth += (0.24 - ax) * 0.9;
        if (ny > 0.22) featureType = 'muzzle';
      }

      // Nariz triangular invertida
      if (ny >= 0.26 && ny <= 0.39) {
        const noseProgress = (ny - 0.26) / 0.13;
        if (ax <= (1 - noseProgress) * 0.11) {
          featureType = 'nose';
          zDepth += 0.22;
        }
      }

      // 5. Cuencas de los ojos felinos (almendrados e inclinados)
      const eyeCenterX = 0.34;
      const eyeCenterY = 0.02 - (ax - eyeCenterX) * 0.22;
      const dxEye = (ax - eyeCenterX) / 0.17;
      const dyEye = (ny - eyeCenterY) / 0.095;
      if (dxEye * dxEye + dyEye * dyEye < 1.0) {
        featureType = 'eyeSocket';
        zDepth -= 0.12;
      }

      catPoints.push({
        x: nx,
        y: ny,
        z: zDepth,
        type: featureType,
      });
    }
  }

  return catPoints;
}

export default function LandingNeko() {
  const [introPhase, setIntroPhase] = useState<IntroPhase>('miau');
  const [introVisible, setIntroVisible] = useState(true);
  const [introRunId, setIntroRunId] = useState(0);
  const [liveClock, setLiveClock] = useState<string>('--:-- LIMA');

  const introActiveRef = useRef<boolean>(true);
  const pixelCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const loaderCounterRef = useRef<HTMLSpanElement | null>(null);
  const loaderBarRef = useRef<HTMLDivElement | null>(null);

  const heroContainerRef = useRef<HTMLDivElement | null>(null);
  const halftoneCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const auraRef = useRef<HTMLDivElement | null>(null);
  const coordsHudRef = useRef<HTMLSpanElement | null>(null);

  const finishIntro = useCallback(() => {
    introActiveRef.current = false;
    setIntroPhase('done');
  }, []);

  const replayIntro = useCallback(() => {
    introActiveRef.current = true;
    setIntroVisible(true);
    setIntroPhase('miau');
    setIntroRunId((n) => n + 1);
  }, []);

  // Ocultar el contenedor de la intro tras completar el fade-out
  useEffect(() => {
    if (introPhase !== 'done') return;
    const timer = window.setTimeout(() => {
      if (!introActiveRef.current) {
        setIntroVisible(false);
      }
    }, 700);
    return () => window.clearTimeout(timer);
  }, [introPhase]);

  // Acto 1 (MIAU MIAU) -> Acto 2 (Gato Pixelado 3D Extruido caminando de derecha a izquierda)
  useEffect(() => {
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (prefersReduced) {
      introActiveRef.current = false;
      setIntroPhase('done');
      setIntroVisible(false);
      return;
    }

    introActiveRef.current = true;
    if (loaderCounterRef.current) loaderCounterRef.current.textContent = '000';
    if (loaderBarRef.current) loaderBarRef.current.style.width = '0%';

    let rafId = 0;

    const startPixelCat = () => {
      const canvas = pixelCanvasRef.current;
      if (!canvas) {
        finishIntro();
        return;
      }
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        finishIntro();
        return;
      }

      const resize = () => {
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        canvas.width = window.innerWidth * dpr;
        canvas.height = window.innerHeight * dpr;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      };
      resize();
      window.addEventListener('resize', resize);

      const startTime = performance.now();
      const duration = 1450;

      const drawFrame = (now: number) => {
        if (!introActiveRef.current) {
          window.removeEventListener('resize', resize);
          return;
        }

        const elapsed = Math.max(0, now - startTime);
        const progress = Math.min(1, elapsed / duration);
        const pct = Math.floor(progress * 100);

        if (loaderCounterRef.current) {
          loaderCounterRef.current.textContent = String(pct).padStart(3, '0');
        }
        if (loaderBarRef.current) {
          loaderBarRef.current.style.width = `${pct}%`;
        }

        const w = window.innerWidth;
        const h = window.innerHeight;
        ctx.clearRect(0, 0, w, h);

        const blockSize = Math.max(14, Math.min(28, Math.floor(Math.min(w, h) / 24)));
        const frameIdx = Math.floor(elapsed / 140) % PIXEL_CAT_FRAMES.length;
        const grid = PIXEL_CAT_FRAMES[frameIdx];

        const catWidth = grid[0].length * blockSize;
        const catHeight = grid.length * blockSize;

        // El gato camina de derecha a izquierda
        const startX = w * 0.62;
        const endX = w * 0.28 - catWidth * 0.35;
        const currentX = startX + (endX - startX) * progress;
        const bounceY = Math.abs(Math.sin(elapsed * 0.018)) * (blockSize * 0.35);
        const currentY = h * 0.5 - catHeight * 0.5 - bounceY;

        // Extrusión 3D en profundidad
        const extrudeLayers = 7;
        for (let layer = extrudeLayers; layer >= 0; layer--) {
          const offsetX = layer * (blockSize * 0.14);
          const offsetY = layer * (blockSize * 0.06);

          for (let r = 0; r < grid.length; r++) {
            for (let c = 0; c < grid[r].length; c++) {
              if (grid[r][c] === '1') {
                const px = currentX + c * blockSize + offsetX;
                const py = currentY + r * blockSize + offsetY;

                if (layer === 0) {
                  ctx.fillStyle = '#D4D4D8';
                } else {
                  const shade = Math.max(18, 95 - layer * 11);
                  ctx.fillStyle = `rgb(${shade}, ${shade + 2}, ${shade + 6})`;
                }
                ctx.fillRect(
                  Math.floor(px),
                  Math.floor(py),
                  Math.ceil(blockSize),
                  Math.ceil(blockSize)
                );
              }
            }
          }
        }

        if (progress < 1) {
          rafId = window.requestAnimationFrame(drawFrame);
        } else {
          window.removeEventListener('resize', resize);
          finishIntro();
        }
      };

      rafId = window.requestAnimationFrame(drawFrame);
    };

    const act1Timer = window.setTimeout(() => {
      if (!introActiveRef.current) return;
      setIntroPhase('pixel');
      startPixelCat();
    }, 1150);

    return () => {
      window.clearTimeout(act1Timer);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [introRunId, finishIntro]);

  // Acto 3: Motor 3D de Cabeza de Gato Gigante (Halftone Matrix)
  useEffect(() => {
    const canvas = halftoneCanvasRef.current;
    const container = heroContainerRef.current;
    if (!canvas || !container) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const catPoints = buildSculptedCatMatrix();

    let width = 0;
    let height = 0;
    let rafId = 0;

    const pointer = {
      tx: 0,
      ty: 0,
      cx: 0,
      cy: 0,
      focusPulse: 0,
      waveRadius: 0,
      waveAlpha: 0,
      time: 0,
    };

    const resizeCanvas = () => {
      const rect = container.getBoundingClientRect();
      width = rect.width;
      height = rect.height;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = width * dpr;
      canvas.height = height * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resizeCanvas();
    window.addEventListener('resize', resizeCanvas);

    const onMove = (clientX: number, clientY: number) => {
      if (!width || !height) return;
      const nx = (clientX / width - 0.5) * 2;
      const ny = (clientY / height - 0.5) * 2;
      pointer.tx = Math.max(-1.2, Math.min(1.2, nx));
      pointer.ty = Math.max(-1.2, Math.min(1.2, ny));
      if (coordsHudRef.current) {
        const sx = (pointer.tx >= 0 ? '+' : '') + pointer.tx.toFixed(2);
        const sy = (pointer.ty >= 0 ? '+' : '') + pointer.ty.toFixed(2);
        coordsHudRef.current.textContent = `X:${sx} Y:${sy}`;
      }
    };

    const handleMouseMove = (e: MouseEvent) => onMove(e.clientX, e.clientY);
    const handleTouchMove = (e: TouchEvent) => {
      if (e.touches && e.touches.length > 0) {
        onMove(e.touches[0].clientX, e.touches[0].clientY);
      }
    };
    const handleClick = () => {
      pointer.focusPulse = 1.0;
      pointer.waveRadius = 30;
      pointer.waveAlpha = 0.5;
    };

    window.addEventListener('mousemove', handleMouseMove, { passive: true });
    window.addEventListener('touchmove', handleTouchMove, { passive: true });
    container.addEventListener('click', handleClick);

    const renderOpticalEyes = (
      cx: number,
      cy: number,
      scale: number,
      rotY: number,
      rotX: number
    ) => {
      ([-1, 1] as const).forEach((side) => {
        const baseEx = side * 0.34 * scale + rotY * 42;
        const baseEy = 0.015 * scale + rotX * 28;

        ctx.save();
        ctx.translate(cx + baseEx, cy + baseEy);
        ctx.rotate(side * -0.16);

        const eyeW = scale * 0.165;
        const eyeH = scale * 0.088;

        ctx.beginPath();
        ctx.moveTo(-eyeW, 0);
        ctx.quadraticCurveTo(0, -eyeH * 1.35, eyeW, 0);
        ctx.quadraticCurveTo(0, eyeH * 1.25, -eyeW, 0);
        ctx.closePath();

        ctx.fillStyle = '#050507';
        ctx.fill();
        ctx.clip();

        const gazeX = pointer.cx * (eyeW * 0.35);
        const gazeY = pointer.cy * (eyeH * 0.35);
        const glowR = eyeW * (0.95 + pointer.focusPulse * 0.35);

        const grad = ctx.createRadialGradient(gazeX, gazeY, 1, gazeX, gazeY, glowR);
        grad.addColorStop(0, '#FFFFFF');
        grad.addColorStop(0.35, '#BAE6FD');
        grad.addColorStop(0.7, 'rgba(161, 161, 170, 0.35)');
        grad.addColorStop(1, 'rgba(0, 0, 0, 0)');

        ctx.fillStyle = grad;
        ctx.fillRect(-eyeW * 1.5, -eyeH * 1.5, eyeW * 3, eyeH * 3);

        const pupilW = Math.max(1.8, (2.8 - pointer.focusPulse * 1.4) * (scale / 190));
        const pupilH = eyeH * 0.92;
        ctx.fillStyle = '#020203';
        ctx.beginPath();
        ctx.ellipse(gazeX, gazeY, pupilW, pupilH, 0, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.arc(
          gazeX - pupilW * 1.3,
          gazeY - pupilH * 0.25,
          1.5 * (scale / 190),
          0,
          Math.PI * 2
        );
        ctx.fill();

        ctx.restore();

        ctx.save();
        ctx.translate(cx + baseEx, cy + baseEy);
        ctx.rotate(side * -0.16);
        ctx.beginPath();
        ctx.moveTo(-eyeW, 0);
        ctx.quadraticCurveTo(0, -eyeH * 1.35, eyeW, 0);
        ctx.quadraticCurveTo(0, eyeH * 1.25, -eyeW, 0);
        ctx.strokeStyle = `rgba(228, 228, 231, ${0.4 + pointer.focusPulse * 0.45})`;
        ctx.lineWidth = 1.1;
        ctx.stroke();
        ctx.restore();
      });
    };

    const animate = () => {
      pointer.time += 0.016;
      pointer.cx += (pointer.tx - pointer.cx) * 0.08;
      pointer.cy += (pointer.ty - pointer.cy) * 0.08;
      pointer.focusPulse *= 0.9;

      if (pointer.waveAlpha > 0.005) {
        pointer.waveRadius += 7.5;
        pointer.waveAlpha *= 0.92;
      }

      ctx.clearRect(0, 0, width, height);

      const cx = width * 0.5;
      const cy = height * 0.41 + Math.sin(pointer.time * 1.5) * 4;
      const scale = Math.min(width * 0.36, height * 0.27);

      const rotY = pointer.cx * 0.32 + Math.sin(pointer.time * 0.8) * 0.03;
      const rotX = pointer.cy * 0.24;

      if (auraRef.current) {
        auraRef.current.style.transform = `translate(calc(-50% + ${pointer.cx * 25}px), calc(-50% + ${pointer.cy * 18}px))`;
      }

      if (pointer.waveAlpha > 0.01) {
        ctx.beginPath();
        ctx.arc(cx, cy, pointer.waveRadius, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(186, 230, 253, ${pointer.waveAlpha})`;
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }

      const lightX = pointer.cx * 0.85 + Math.sin(pointer.time * 1.1) * 0.18;
      const lightY = pointer.cy * 0.85 - 0.25;
      const baseDotRadius = Math.max(1.15, scale * 0.0145);

      for (let i = 0; i < catPoints.length; i++) {
        const p = catPoints[i];
        if (p.type === 'eyeSocket') continue;

        const px = cx + (p.x + rotY * p.z * 0.55) * scale;
        const py = cy + (p.y + rotX * p.z * 0.55) * scale;

        const dx = p.x - lightX;
        const dy = p.y - lightY;
        const distToLight = Math.sqrt(dx * dx + dy * dy);
        const specular = Math.max(0, 1 - distToLight / 1.15);

        let intensity = p.z * 0.55 + specular * 0.65 + pointer.focusPulse * 0.25;
        if (p.type === 'whisker') intensity *= 0.45;
        if (p.type === 'nose') intensity = 0.18;

        const radius = baseDotRadius * Math.max(0.28, Math.min(1.48, intensity * 1.15));

        if (specular > 0.68 && p.type !== 'whisker') {
          ctx.fillStyle = `rgba(215, 240, 255, ${Math.min(0.98, 0.65 + specular * 0.35)})`;
        } else if (p.type === 'earInner') {
          ctx.fillStyle = `rgba(255, 255, 255, ${Math.min(0.92, 0.35 + intensity * 0.55)})`;
        } else {
          const greyVal = Math.floor(Math.max(45, Math.min(248, 55 + intensity * 185)));
          ctx.fillStyle = `rgb(${greyVal}, ${greyVal}, ${Math.min(255, greyVal + 4)})`;
        }

        ctx.beginPath();
        ctx.arc(px, py, radius, 0, Math.PI * 2);
        ctx.fill();
      }

      renderOpticalEyes(cx, cy, scale, rotY, rotX);

      rafId = window.requestAnimationFrame(animate);
    };

    rafId = window.requestAnimationFrame(animate);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resizeCanvas);
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('touchmove', handleTouchMove);
      container.removeEventListener('click', handleClick);
    };
  }, []);

  // Reloj en vivo para el HUD lateral
  useEffect(() => {
    const updateClock = () => {
      const now = new Date();
      const timeStr = now.toLocaleTimeString('es-PE', {
        hour: '2-digit',
        minute: '2-digit',
      });
      setLiveClock(`${timeStr} LIMA`);
    };
    updateClock();
    const interval = window.setInterval(updateClock, 15000);
    return () => window.clearInterval(interval);
  }, []);

  return (
    <div className="relative h-[100dvh] w-full overflow-hidden bg-black text-zinc-200 select-none selection:bg-white/20 selection:text-white">
      {/* Grano cinematográfico sutil */}
      <div className="landing-neko-grain" aria-hidden="true" />

      {/* =====================================================================
           ACTO 1 & ACTO 2: SECUENCIA DE INTRO CINEMÁTICA (MIAU MIAU -> PIXEL CAT)
      ====================================================================== */}
      {introVisible && (
        <div
          className={`fixed inset-0 z-50 flex items-center justify-center bg-black transition-opacity duration-700 ${
            introPhase === 'done' ? 'pointer-events-none opacity-0' : 'opacity-100'
          }`}
        >
          {/* Acto 1: Texto centrado "MIAU MIAU" */}
          <div
            className={`pointer-events-none absolute inset-0 flex items-center justify-center transition-opacity duration-300 ${
              introPhase === 'miau' ? 'opacity-100' : 'opacity-0'
            }`}
          >
            <span
              key={`miau-${introRunId}`}
              className="landing-neko-miau font-mono text-xs uppercase tracking-[0.38em] text-zinc-400 sm:text-sm"
            >
              MIAU MIAU
            </span>
          </div>

          {/* Acto 2: Gato Pixelado 3D Extruido + Contador 000 -> 100 */}
          <div
            className={`pointer-events-none absolute inset-0 transition-opacity duration-300 ${
              introPhase === 'pixel' ? 'opacity-100' : 'opacity-0'
            }`}
          >
            <canvas ref={pixelCanvasRef} className="block h-full w-full" />

            <div className="absolute right-5 top-1/2 flex -translate-y-1/2 flex-col items-end gap-1 sm:right-10">
              <span
                ref={loaderCounterRef}
                className="font-mono text-xs tracking-[0.22em] text-zinc-300 tabular-nums sm:text-sm"
              >
                000
              </span>
              <div className="h-[1px] w-8 overflow-hidden bg-zinc-800">
                <div
                  ref={loaderBarRef}
                  className="h-full w-0 bg-zinc-300 transition-all duration-75"
                />
              </div>
            </div>
          </div>

          {/* Botón discreto para saltar intro */}
          <button
            type="button"
            onClick={finishIntro}
            className="absolute bottom-6 right-6 z-10 cursor-pointer rounded-full border border-white/10 bg-white/[0.04] px-3 py-1.5 font-mono text-[10px] uppercase tracking-[0.2em] text-zinc-400 transition-all hover:bg-white/[0.1] hover:text-white"
          >
            SALTAR ↗
          </button>
        </div>
      )}

      {/* =====================================================================
           ACTO 3: ESCENARIO PRINCIPAL (100dvh, ZERO SCROLL)
      ====================================================================== */}
      <main
        className={`relative flex h-[100dvh] w-full flex-col justify-between overflow-hidden bg-black transition-opacity duration-1000 ${
          introPhase === 'done' ? 'opacity-100' : 'opacity-0'
        }`}
      >
        {/* Resplandor volumétrico sutil detrás de la cabeza del gato */}
        <div
          ref={auraRef}
          aria-hidden="true"
          className="pointer-events-none absolute left-1/2 top-[41%] h-[300px] w-[300px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-zinc-400/[0.07] blur-[95px] transition-transform duration-300 sm:h-[460px] sm:w-[460px]"
        />

        {/* CANVAS CENTRAL 3D HALFTONE MATRIX / OBSIDIAN GLASS */}
        <div
          ref={heroContainerRef}
          className="absolute inset-0 z-10 flex cursor-crosshair items-center justify-center"
        >
          <canvas ref={halftoneCanvasRef} className="block h-full w-full" />
        </div>

        {/* Barra Superior HUD */}
        <header className="pointer-events-none relative z-20 grid w-full grid-cols-3 items-center px-5 pt-5 sm:px-9 sm:pt-7">
          {/* Izquierda: Emblema + Dominio (tipografía recta mono) */}
          <div className="pointer-events-auto flex items-center gap-3">
            <button
              type="button"
              onClick={replayIntro}
              title="Repetir secuencia de inicio"
              aria-label="Repetir secuencia de inicio"
              className="group flex h-9 w-9 cursor-pointer items-center justify-center rounded-xl border border-white/15 bg-zinc-950/90 transition-all hover:border-white/40"
            >
              <svg
                className="h-4 w-4 text-zinc-200 transition-transform group-hover:scale-110"
                viewBox="0 0 24 24"
                fill="none"
              >
                <path
                  d="M4 4L8.5 9L12 8.2L15.5 9L20 4L21 13.5L17.5 18.5L12 21L6.5 18.5L3 13.5L4 4Z"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinejoin="round"
                />
                <circle cx="9" cy="13" r="1" fill="#BAE6FD" />
                <circle cx="15" cy="13" r="1" fill="#BAE6FD" />
              </svg>
            </button>
            <div className="flex items-baseline font-mono uppercase tracking-[0.16em]">
              <span className="text-xs font-semibold text-white sm:text-sm">
                c<span className="text-sky-200">4</span>talogo
              </span>
              <span className="ml-0.5 text-[10px] text-zinc-500 sm:text-xs">.com</span>
            </div>
          </div>

          {/* Centro Superior: MIAU MIAU */}
          <div className="flex justify-center">
            <div className="inline-flex items-center gap-2 rounded-full border border-white/[0.06] bg-white/[0.02] px-3 py-1 font-mono text-[10px] uppercase tracking-[0.28em] text-zinc-400">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-sky-200" />
              <span>MIAU MIAU</span>
            </div>
          </div>

          {/* Derecha: espacio limpio para balancear el header */}
          <div />
        </header>

        {/* Telemetría Lateral Izquierda (Desktop) */}
        <div className="pointer-events-none fixed inset-y-0 left-9 z-20 hidden flex-col justify-center gap-1 font-mono text-[10px] uppercase tracking-[0.2em] text-zinc-500 lg:flex">
          <span className="text-zinc-300">{liveClock}</span>
          <span>GOOGLE DRIVE → CATÁLOGO</span>
          <span ref={coordsHudRef} className="mt-1 text-zinc-600">
            X:+0.00 Y:+0.00
          </span>
        </div>

        {/* Telemetría Lateral Derecha (Desktop) */}
        <div className="pointer-events-none fixed inset-y-0 right-9 z-20 hidden flex-col items-end justify-center gap-1 text-right font-mono text-[10px] uppercase tracking-[0.2em] text-zinc-500 lg:flex">
          <span className="text-zinc-300">C4TALOGO RÁPIDO</span>
          <span>MÚLTIPLES CATEGORÍAS</span>
          <span className="mt-1 text-zinc-400">SOLICÍTALO</span>
        </div>

        {/* Bloque Inferior: Contenido real de LandingMinimal + Barra HUD */}
        <div className="pointer-events-none relative z-20 flex w-full flex-col items-center px-5 pb-5 sm:px-9 sm:pb-7">
          <div className="pointer-events-auto mx-auto mb-4 max-w-2xl text-center sm:mb-6">
            {/* Estado real de LandingMinimal */}
            <div className="mb-3 inline-flex items-center gap-2 rounded-full border border-white/[0.08] bg-white/[0.04] px-3.5 py-1 font-mono text-[9px] uppercase tracking-[0.22em] text-zinc-300 sm:text-[10px]">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-amber-400" />
              <span>Pronto más información...</span>
            </div>

            {/* Titular con tipografía recta mono */}
            <h1 className="font-mono text-2xl font-bold uppercase leading-[1.15] tracking-[0.08em] text-white sm:text-4xl md:text-5xl">
              El mejor{' '}
              <span className="landing-neko-c4t-badge">
                <span className="landing-neko-c4t-gradient font-bold">c4t</span>
              </span>
              <span>alogo</span>
            </h1>

            {/* Copy real de LandingMinimal con tipografía recta mono */}
            <p className="mx-auto mt-3 max-w-lg font-mono text-[11px] font-normal leading-relaxed tracking-[0.06em] text-zinc-400 sm:mt-3.5 sm:text-xs">
              ¿Guardas tus fotos en Google Drive? Listo, ya puedes tener tu catálogo en línea
            </p>
          </div>

          {/* Barra Inferior HUD */}
          <footer className="pointer-events-auto grid w-full grid-cols-3 items-center border-t border-white/[0.06] pt-2.5">
            {/* Izquierda: espacio limpio para centrar el crédito */}
            <div />

            {/* Centro: Crédito real de LandingMinimal */}
            <p className="text-center font-mono text-[10px] tracking-[0.14em] text-zinc-500 sm:text-[11px]">
              Desarrollado por{' '}
              <span className="font-semibold text-zinc-300">r4tlabs</span>
            </p>

            {/* Derecha: Repetir Intro */}
            <div className="flex justify-end">
              <button
                type="button"
                onClick={replayIntro}
                className="cursor-pointer font-mono text-[10px] uppercase tracking-[0.2em] text-zinc-500 transition-colors hover:text-zinc-200 sm:text-[11px]"
              >
                ↻ INTRO
              </button>
            </div>
          </footer>
        </div>
      </main>
    </div>
  );
}
