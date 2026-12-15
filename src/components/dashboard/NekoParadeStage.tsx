'use client';

import { useEffect, useRef, useState } from 'react';

type CatKey = 'copito' | 'oro' | 'negra';

interface NekoParadeStageProps {
  visible: boolean;
  collapsed?: boolean;
  syncing: boolean;
  driveConnected: boolean | null;
  mediaSource: 'drive' | 'internal';
  photosCount: number;
  albumsCount: number;
}

interface CatMotion {
  x: number;
  dir: 1 | -1;
  speed: number;
  pausedUntil: number;
}

/**
 * Carril inferior Obsidian Studio con siluetas geométricas minimalistas de
 * Copito (platino), Oro (titanio/ámbar) y Negra (obsidiana con contorno plateado).
 */
export default function NekoParadeStage({
  visible,
  collapsed = false,
  syncing,
  driveConnected,
  mediaSource,
  photosCount,
  albumsCount,
}: NekoParadeStageProps) {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const actorRefs = useRef<Record<CatKey, HTMLDivElement | null>>({
    copito: null,
    oro: null,
    negra: null,
  });
  const spriteRefs = useRef<Record<CatKey, HTMLDivElement | null>>({
    copito: null,
    oro: null,
    negra: null,
  });

  const catsRef = useRef<Record<CatKey, CatMotion>>({
    copito: { x: 48, dir: 1, speed: 0.46, pausedUntil: 0 },
    oro: { x: 240, dir: -1, speed: 0.38, pausedUntil: 0 },
    negra: { x: 430, dir: 1, speed: 0.32, pausedUntil: 0 },
  });

  const syncingRef = useRef(syncing);
  syncingRef.current = syncing;

  const [bubbles, setBubbles] = useState<Partial<Record<CatKey, string>>>({});
  const [pausedCats, setPausedCats] = useState<Record<CatKey, boolean>>({
    copito: false,
    oro: false,
    negra: false,
  });
  const bubbleTimersRef = useRef<Partial<Record<CatKey, ReturnType<typeof setTimeout>>>>({});

  const showBubble = (key: CatKey, text: string, duration = 2400) => {
    setBubbles((prev) => ({ ...prev, [key]: text }));
    const existing = bubbleTimersRef.current[key];
    if (existing) clearTimeout(existing);
    bubbleTimersRef.current[key] = setTimeout(() => {
      setBubbles((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
    }, duration);
  };

  // Reacción cuando empieza una sincronización
  useEffect(() => {
    if (!visible || !syncing) return;
    showBubble('copito', 'Copito: sincronizando catálogo...', 2600);
    showBubble('oro', 'Oro: indexando carpetas de Drive...', 2600);
    showBubble('negra', 'Negra: verificando portadas...', 2600);
  }, [syncing, visible]);

  // Motor de caminata con requestAnimationFrame optimizado
  useEffect(() => {
    if (!visible) return;
    if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      return;
    }

    let rafId = 0;
    const step = () => {
      const stage = stageRef.current;
      if (stage && !document.hidden) {
        const now = Date.now();
        const maxW = Math.max(120, stage.clientWidth - 68);
        const speedMult = syncingRef.current ? 3.0 : 1;

        (['copito', 'oro', 'negra'] as CatKey[]).forEach((key) => {
          const cat = catsRef.current[key];
          if (now >= cat.pausedUntil) {
            cat.x += cat.dir * cat.speed * speedMult;
            if (cat.x >= maxW) {
              cat.x = maxW;
              cat.dir = -1;
            } else if (cat.x <= 12) {
              cat.x = 12;
              cat.dir = 1;
            }
          }
          const actorEl = actorRefs.current[key];
          const spriteEl = spriteRefs.current[key];
          if (actorEl) actorEl.style.transform = `translateX(${cat.x.toFixed(1)}px)`;
          if (spriteEl) spriteEl.style.transform = `scaleX(${cat.dir})`;
        });
      }
      rafId = window.requestAnimationFrame(step);
    };

    rafId = window.requestAnimationFrame(step);
    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [visible]);

  useEffect(() => {
    const timers = bubbleTimersRef.current;
    return () => {
      Object.values(timers).forEach((t) => t && clearTimeout(t));
    };
  }, []);

  const petCat = (key: CatKey) => {
    const formattedPhotos = photosCount.toLocaleString('es-ES');
    const phrasesByCat: Record<CatKey, string[]> = {
      copito: [
        `Copito · ${formattedPhotos} fotos en línea`,
        syncing ? 'Copito · sincronización en curso' : 'Copito · catálogo al día',
        mediaSource === 'internal' ? 'Copito · Gestor Web activo' : 'Copito · solo lectura en Drive',
      ],
      oro: [
        driveConnected ? 'Oro · Google Drive conectado' : 'Oro · listo para organizar',
        `Oro · ${albumsCount} álbumes activos`,
        'Oro · miau de studio',
      ],
      negra: [
        'Negra · modo estudio nocturno',
        syncing ? 'Negra · acelerando sincronización' : 'Negra · cuidando tus portadas',
        `Negra · ${formattedPhotos} fotos vigiladas`,
      ],
    };

    const list = phrasesByCat[key];
    const msg = list[Math.floor(Math.random() * list.length)];
    catsRef.current[key].pausedUntil = Date.now() + 2400;
    setPausedCats((prev) => ({ ...prev, [key]: true }));
    showBubble(key, msg, 2400);

    setTimeout(() => {
      setPausedCats((prev) => ({ ...prev, [key]: false }));
    }, 2400);
  };

  if (!visible) return null;

  const leftCls = collapsed ? 'lg:left-[56px]' : 'lg:left-[252px]';
  const stateCls = (key: CatKey) =>
    pausedCats[key] ? 'neko-paused' : syncing ? 'neko-running' : 'neko-walking';

  return (
    <div
      ref={stageRef}
      aria-label="Mascotas gatitos caminando"
      className={`neko-cat-stage pointer-events-none fixed bottom-0 left-0 right-0 z-30 h-[48px] overflow-visible transition-all duration-200 ${leftCls}`}
    >
      <div className="pointer-events-none absolute inset-x-5 top-1.5 flex items-center justify-between font-mono text-[9.5px] uppercase tracking-[0.18em] text-shell-muted/75">
        <span>Copito, Oro &amp; Negra</span>
        <span className="hidden sm:inline">Haz clic en cualquier gatito para saludarlo</span>
      </div>

      {/* GATITO 1: COPITO (platino geométrico minimalista) */}
      <div
        ref={(el) => {
          actorRefs.current.copito = el;
        }}
        onClick={() => petCat('copito')}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => e.key === 'Enter' && petCat('copito')}
        title="Copito (Haz clic para saludar)"
        className={`pointer-events-auto absolute bottom-1 left-0 h-[34px] w-[52px] cursor-pointer select-none will-change-transform ${stateCls('copito')}`}
      >
        {bubbles.copito && (
          <div
            role="status"
            className="neko-cat-bubble pointer-events-none absolute bottom-[40px] left-1/2 z-50 -translate-x-1/2 whitespace-nowrap rounded-lg border border-shell-line-strong bg-shell-surface px-2.5 py-1 font-mono text-[10.5px] font-medium text-shell-ink"
          >
            {bubbles.copito}
          </div>
        )}
        <div
          ref={(el) => {
            spriteRefs.current.copito = el;
          }}
          className="h-full w-full transition-transform duration-150 hover:scale-110"
        >
          <svg viewBox="0 0 64 42" className="h-full w-full overflow-visible" aria-hidden="true">
            {/* Cola geométrica con contorno sutil para visibilidad en tema claro */}
            <path
              className="neko-tail"
              d="M16 23 L10 17 L10 10"
              fill="none"
              stroke="var(--neko-copito-stroke)"
              strokeWidth="4.6"
              strokeLinecap="square"
              strokeLinejoin="miter"
            />
            <path
              className="neko-tail"
              d="M16 23 L10 17 L10 10"
              fill="none"
              stroke="var(--neko-copito-body)"
              strokeWidth="2.6"
              strokeLinecap="square"
              strokeLinejoin="miter"
            />
            {/* Patas pixel-geométricas */}
            <rect className="neko-leg-bl" x="18" y="29" width="4" height="9" fill="var(--neko-copito-leg)" stroke="var(--neko-copito-stroke)" strokeWidth="0.7" />
            <rect className="neko-leg-br" x="24" y="29" width="4" height="9" fill="var(--neko-copito-body)" stroke="var(--neko-copito-stroke)" strokeWidth="0.7" />
            <rect className="neko-leg-fl" x="39" y="29" width="4" height="9" fill="var(--neko-copito-leg)" stroke="var(--neko-copito-stroke)" strokeWidth="0.7" />
            <rect className="neko-leg-fr" x="45" y="29" width="4" height="9" fill="var(--neko-copito-body)" stroke="var(--neko-copito-stroke)" strokeWidth="0.7" />
            <g className="neko-body-group">
              {/* Cuerpo estilizado */}
              <polygon points="16,20 48,20 50,30 16,30" fill="var(--neko-copito-body)" stroke="var(--neko-copito-stroke)" strokeWidth="1" />
              {/* Cabeza angular + orejas afiladas */}
              <polygon points="41,10 43,3 48,10 53,10 57,3 59,10 59,22 41,22" fill="var(--neko-copito-body)" stroke="var(--neko-copito-stroke)" strokeWidth="1" />
              {/* Ojos ópticos */}
              <g className="neko-eyes">
                <rect x="46" y="13.5" width="2.4" height="2.4" fill="var(--neko-copito-eye)" />
                <rect x="53" y="13.5" width="2.4" height="2.4" fill="var(--neko-copito-eye)" />
              </g>
            </g>
          </svg>
        </div>
      </div>

      {/* GATITO 2: ORO (titanio / ámbar sobrio geométrico) */}
      <div
        ref={(el) => {
          actorRefs.current.oro = el;
        }}
        onClick={() => petCat('oro')}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => e.key === 'Enter' && petCat('oro')}
        title="Oro (Haz clic para saludar)"
        className={`pointer-events-auto absolute bottom-1 left-0 h-[34px] w-[52px] cursor-pointer select-none will-change-transform ${stateCls('oro')}`}
      >
        {bubbles.oro && (
          <div
            role="status"
            className="neko-cat-bubble pointer-events-none absolute bottom-[40px] left-1/2 z-50 -translate-x-1/2 whitespace-nowrap rounded-lg border border-shell-line-strong bg-shell-surface px-2.5 py-1 font-mono text-[10.5px] font-medium text-shell-ink"
          >
            {bubbles.oro}
          </div>
        )}
        <div
          ref={(el) => {
            spriteRefs.current.oro = el;
          }}
          className="h-full w-full transition-transform duration-150 hover:scale-110"
        >
          <svg viewBox="0 0 64 42" className="h-full w-full overflow-visible" aria-hidden="true">
            <path
              className="neko-tail"
              d="M16 23 L9 16 L11 9"
              fill="none"
              stroke="var(--neko-oro-body)"
              strokeWidth="3.5"
              strokeLinecap="square"
              strokeLinejoin="miter"
            />
            <rect className="neko-leg-bl" x="18" y="29" width="4" height="9" fill="var(--neko-oro-dark)" />
            <rect className="neko-leg-br" x="24" y="29" width="4" height="9" fill="var(--neko-oro-body)" />
            <rect className="neko-leg-fl" x="39" y="29" width="4" height="9" fill="var(--neko-oro-dark)" />
            <rect className="neko-leg-fr" x="45" y="29" width="4" height="9" fill="var(--neko-oro-body)" />
            <g className="neko-body-group">
              <polygon points="16,20 48,20 50,30 16,30" fill="var(--neko-oro-body)" />
              <rect x="24" y="20" width="2" height="5" fill="var(--neko-oro-dark)" />
              <rect x="30" y="20" width="2" height="5" fill="var(--neko-oro-dark)" />
              <polygon points="41,10 43,3 48,10 53,10 57,3 59,10 59,22 41,22" fill="var(--neko-oro-body)" />
              <g className="neko-eyes">
                <rect x="46" y="13.5" width="2.4" height="2.4" fill="var(--neko-oro-eye)" />
                <rect x="53" y="13.5" width="2.4" height="2.4" fill="var(--neko-oro-eye)" />
              </g>
            </g>
          </svg>
        </div>
      </div>

      {/* GATITO 3: NEGRA (obsidiana con contorno plateado y ojos azul hielo) */}
      <div
        ref={(el) => {
          actorRefs.current.negra = el;
        }}
        onClick={() => petCat('negra')}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => e.key === 'Enter' && petCat('negra')}
        title="Negra (Haz clic para saludar)"
        className={`pointer-events-auto absolute bottom-1 left-0 h-[36px] w-[54px] cursor-pointer select-none will-change-transform ${stateCls('negra')}`}
      >
        {bubbles.negra && (
          <div
            role="status"
            className="neko-cat-bubble pointer-events-none absolute bottom-[42px] left-1/2 z-50 -translate-x-1/2 whitespace-nowrap rounded-lg border border-shell-line-strong bg-shell-surface px-2.5 py-1 font-mono text-[10.5px] font-medium text-shell-ink"
          >
            {bubbles.negra}
          </div>
        )}
        <div
          ref={(el) => {
            spriteRefs.current.negra = el;
          }}
          className="h-full w-full transition-transform duration-150 hover:scale-110"
        >
          <svg viewBox="0 0 64 42" className="h-full w-full overflow-visible" aria-hidden="true">
            <path
              className="neko-tail"
              d="M15 23 L8 17 L9 10"
              fill="none"
              stroke="var(--neko-negra-stroke)"
              strokeWidth="4.6"
              strokeLinecap="square"
            />
            <path
              className="neko-tail"
              d="M15 23 L8 17 L9 10"
              fill="none"
              stroke="var(--neko-negra-body)"
              strokeWidth="2.4"
              strokeLinecap="square"
            />
            <rect
              className="neko-leg-bl"
              x="17"
              y="29"
              width="4.5"
              height="9"
              fill="var(--neko-negra-leg)"
              stroke="var(--neko-negra-stroke)"
              strokeWidth="0.9"
            />
            <rect
              className="neko-leg-br"
              x="23.5"
              y="29"
              width="4.5"
              height="9"
              fill="var(--neko-negra-body)"
              stroke="var(--neko-negra-stroke)"
              strokeWidth="0.9"
            />
            <rect
              className="neko-leg-fl"
              x="38.5"
              y="29"
              width="4.5"
              height="9"
              fill="var(--neko-negra-leg)"
              stroke="var(--neko-negra-stroke)"
              strokeWidth="0.9"
            />
            <rect
              className="neko-leg-fr"
              x="44.5"
              y="29"
              width="4.5"
              height="9"
              fill="var(--neko-negra-body)"
              stroke="var(--neko-negra-stroke)"
              strokeWidth="0.9"
            />
            <g className="neko-body-group">
              <polygon
                points="14,19 49,19 51,30 14,30"
                fill="var(--neko-negra-body)"
                stroke="var(--neko-negra-stroke)"
                strokeWidth="1.2"
              />
              <polygon
                points="40,10 42,2.5 47.5,10 52.5,10 57,2.5 59.5,10 59.5,22 40,22"
                fill="var(--neko-negra-body)"
                stroke="var(--neko-negra-stroke)"
                strokeWidth="1.2"
              />
              <g className="neko-eyes">
                <rect x="45.5" y="13.5" width="2.6" height="2.6" fill="var(--neko-negra-eye)" />
                <rect x="52.5" y="13.5" width="2.6" height="2.6" fill="var(--neko-negra-eye)" />
              </g>
            </g>
          </svg>
        </div>
      </div>
    </div>
  );
}
