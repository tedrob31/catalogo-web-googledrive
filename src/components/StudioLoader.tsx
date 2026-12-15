'use client';

import { useEffect, useRef, useState } from 'react';

interface StudioLoaderProps {
  label?: string;
  theme?: 'dark' | 'light';
}

// 2 cuadros fluidos de trote del gato pixelado (mirando a la derecha mientras avanza)
const CAT_RUN_FRAMES: readonly string[][] = [
  [
    '0000111110000000',
    '0000100000000100',
    '0000100000001111',
    '0000100110001101',
    '0000111111101111',
    '0000011111111100',
    '0000011111111100',
    '0000011111111100',
    '0000001001000010',
    '0000001001000010',
  ],
  [
    '0000011111000000',
    '0000100000000100',
    '0000100000001111',
    '0000100110001101',
    '0000111111101111',
    '0000011111111100',
    '0000011111111100',
    '0000011111111100',
    '0000010000100010',
    '0000100000010001',
  ],
];

/**
 * Pantalla de carga minimalista Obsidian Studio / Studio Paper:
 * solo el gato pixelado 3D corriendo en el centro sobre su barra de progreso,
 * sin textos ni controles en los bordes.
 */
export default function StudioLoader({
  label = 'Cargando...',
  theme,
}: StudioLoaderProps) {
  const [resolvedTheme, setResolvedTheme] = useState<'dark' | 'light'>(theme || 'dark');
  const stageRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const progressFillRef = useRef<HTMLDivElement | null>(null);
  const percentTextRef = useRef<HTMLSpanElement | null>(null);

  useEffect(() => {
    if (theme) {
      setResolvedTheme(theme);
      return;
    }
    if (typeof window === 'undefined') return;
    const saved = window.localStorage.getItem('c4talogo.shell-theme');
    if (saved === 'light' || saved === 'dark') {
      setResolvedTheme(saved);
    }
  }, [theme]);

  const isDarkRef = useRef(resolvedTheme !== 'light');
  isDarkRef.current = resolvedTheme !== 'light';

  useEffect(() => {
    const stage = stageRef.current;
    const canvas = canvasRef.current;
    if (!stage || !canvas) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let width = 0;
    let height = 0;
    let rafId = 0;
    const startTime = performance.now();
    const cycleDuration = 2400;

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

    const drawCat = (progress: number, elapsed: number, isDark: boolean) => {
      ctx.clearRect(0, 0, width, height);

      const block = Math.max(4, Math.min(7, Math.floor(width / 52)));
      const frameIdx = prefersReduced
        ? 0
        : Math.floor(elapsed / 105) % CAT_RUN_FRAMES.length;
      const grid = CAT_RUN_FRAMES[frameIdx];

      const catW = grid[0].length * block;
      const catH = grid.length * block;

      const minX = 6;
      const maxX = Math.max(minX, width - catW - 10);
      const catX = minX + (maxX - minX) * progress;
      const bounceY = prefersReduced
        ? 0
        : Math.abs(Math.sin(elapsed * 0.026)) * (block * 0.85);
      const catY = height - catH - 4 - bounceY;

      // Estela mínima de velocidad detrás del gato
      if (!prefersReduced && progress > 0.04 && progress < 0.98) {
        ctx.fillStyle = isDark ? 'rgba(255, 255, 255, 0.14)' : 'rgba(9, 9, 11, 0.14)';
        ctx.fillRect(Math.max(0, catX - block * 2.5), catY + catH * 0.45, block * 1.6, 1.5);
        ctx.fillRect(Math.max(0, catX - block * 4), catY + catH * 0.65, block * 2.2, 1.5);
      }

      // Gato voxel con sutil extrusión 3D (4 capas)
      const layers = 4;
      for (let l = layers; l >= 0; l--) {
        const ox = -l * (block * 0.18);
        const oy = l * (block * 0.1);

        for (let r = 0; r < grid.length; r++) {
          for (let c = 0; c < grid[r].length; c++) {
            if (grid[r][c] === '1') {
              if (l === 0) {
                ctx.fillStyle = isDark ? '#F4F4F5' : '#09090B';
              } else {
                ctx.fillStyle = isDark
                  ? `rgba(161, 161, 170, ${0.28 - l * 0.05})`
                  : `rgba(113, 113, 122, ${0.26 - l * 0.05})`;
              }
              ctx.fillRect(
                Math.round(catX + c * block + ox),
                Math.round(catY + r * block + oy),
                block,
                block
              );
            }
          }
        }
      }
    };

    const render = (now: number) => {
      const elapsed = Math.max(0, now - startTime);
      // Curva fluida que llega hasta 96% en ~2.4s y oscila suavemente si tarda más
      const rawT = Math.min(1, elapsed / cycleDuration);
      const eased = 1 - Math.pow(1 - rawT, 1.8);
      const progress = Math.min(0.96, eased * 0.96);
      const pctInt = Math.round(progress * 100);

      if (percentTextRef.current) {
        percentTextRef.current.textContent = `${String(pctInt).padStart(3, '0')}%`;
      }
      if (progressFillRef.current) {
        progressFillRef.current.style.width = `${pctInt}%`;
      }

      drawCat(progress, elapsed, isDarkRef.current);

      if (!prefersReduced) {
        rafId = window.requestAnimationFrame(render);
      }
    };

    if (prefersReduced) {
      if (percentTextRef.current) percentTextRef.current.textContent = '065%';
      if (progressFillRef.current) progressFillRef.current.style.width = '65%';
      drawCat(0.5, 0, isDarkRef.current);
    } else {
      rafId = window.requestAnimationFrame(render);
    }

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
    };
  }, []);

  return (
    <div
      role="status"
      aria-live="polite"
      className={`relative flex h-[100dvh] w-full items-center justify-center overflow-hidden bg-shell-bg px-5 text-shell-ink select-none ${
        resolvedTheme === 'light' ? 'theme-light' : ''
      }`}
    >
      <div className="landing-neko-grain" aria-hidden="true" />

      <div className="relative z-10 mx-auto flex w-full max-w-[300px] flex-col items-center sm:max-w-[360px]">
        <div ref={stageRef} className="relative h-[104px] w-full sm:h-[124px]">
          <canvas ref={canvasRef} className="block h-full w-full" />
        </div>

        <div className="h-[2px] w-full overflow-hidden rounded-full bg-shell-line-strong">
          <div
            ref={progressFillRef}
            className="h-full bg-shell-accent transition-all duration-75"
            style={{ width: '0%' }}
          />
        </div>

        <div className="mt-4 flex w-full items-center justify-between gap-3">
          <p className="truncate font-mono text-[11.5px] font-medium tracking-[0.04em] text-shell-ink-soft sm:text-xs">
            {label}
          </p>
          <span
            ref={percentTextRef}
            className="shrink-0 font-mono text-xs font-bold tabular-nums text-shell-ink"
          >
            000%
          </span>
        </div>
      </div>
    </div>
  );
}
