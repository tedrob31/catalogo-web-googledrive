'use client';

import { useEffect, useRef, useState } from 'react';

type CatKey = 'copito' | 'oro' | 'negra';

interface NekoParadeStageProps {
  visible: boolean;
  collapsed: boolean;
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
 * Carril inferior fijo Neko con tres mascotas animadas:
 * Copito (blanco), Oro (atigrado dorado) y Negra (gatita negra gordita).
 */
export default function NekoParadeStage({
  visible,
  collapsed,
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
    copito: { x: 40, dir: 1, speed: 0.52, pausedUntil: 0 },
    oro: { x: 240, dir: -1, speed: 0.42, pausedUntil: 0 },
    negra: { x: 440, dir: 1, speed: 0.34, pausedUntil: 0 },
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
    showBubble('copito', '¡Corriendo a sincronizar! 🐾⚡', 2600);
    showBubble('oro', '¡Leyendo carpetas de Drive! 🐈', 2600);
    showBubble('negra', '¡Gordita pero veloz! ⚡🖤', 2600);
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
        const maxW = Math.max(120, stage.clientWidth - 78);
        const speedMult = syncingRef.current ? 3.2 : 1;

        (['copito', 'oro', 'negra'] as CatKey[]).forEach((key) => {
          const cat = catsRef.current[key];
          if (now >= cat.pausedUntil) {
            cat.x += cat.dir * cat.speed * speedMult;
            if (cat.x >= maxW) {
              cat.x = maxW;
              cat.dir = -1;
            } else if (cat.x <= 8) {
              cat.x = 8;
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
        `¡Miau! ${formattedPhotos} fotos listas 🐾`,
        syncing ? '¡Sincronizando a toda pata! ⚡' : '¡Ronroneo de catálogo! ✨',
        mediaSource === 'internal' ? 'Gestor Web activo 🐾' : 'Solo lectura en tu Drive 💕',
      ],
      oro: [
        driveConnected ? 'Purrr... Drive conectado ⚡' : 'Recuerda conectar tu Drive 🐈',
        `${albumsCount} álbumes ordenaditos 🐈`,
        '¡Listo para vender hoy! 🛍️',
      ],
      negra: [
        '¡Miau! Soy Negra, la guardiana 🖤',
        syncing ? '¡Corriendo aunque esté gordita! ⚡' : 'Cuidando tus portadas y fotos 🐾',
        `${formattedPhotos} fotos vigiladas ✨`,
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
      className={`neko-cat-stage pointer-events-none fixed bottom-0 left-0 right-0 z-30 h-[54px] overflow-visible transition-all duration-200 ${leftCls}`}
    >
      <div className="pointer-events-none absolute inset-x-5 top-1.5 flex items-center justify-between font-mono text-[10px] text-shell-muted/70">
        <span>🐾 Copito, Oro &amp; Negra</span>
        <span className="hidden sm:inline">Haz clic en cualquier gatito para saludarlo</span>
      </div>

      {/* GATITO 1: COPITO (blanco con orejitas rosadas) */}
      <div
        ref={(el) => {
          actorRefs.current.copito = el;
        }}
        onClick={() => petCat('copito')}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => e.key === 'Enter' && petCat('copito')}
        title="Copito (Haz clic para acariciar)"
        className={`pointer-events-auto absolute bottom-1 left-0 h-[44px] w-[64px] cursor-pointer select-none will-change-transform ${stateCls('copito')}`}
      >
        {bubbles.copito && (
          <div role="status" className="neko-cat-bubble pointer-events-none absolute bottom-[48px] left-1/2 z-50 -translate-x-1/2 whitespace-nowrap rounded-full border border-shell-accent bg-shell-surface px-2.5 py-1 text-[11px] font-semibold text-shell-ink">
            {bubbles.copito}
          </div>
        )}
        <div
          ref={(el) => {
            spriteRefs.current.copito = el;
          }}
          className="h-full w-full transition-transform duration-150 hover:scale-105"
        >
          <svg viewBox="0 0 64 46" className="h-full w-full overflow-visible" aria-hidden="true">
            <path className="neko-tail" d="M16 26 Q6 20 8 11 Q10 8 12 12 Q11 19 18 24" fill="none" stroke="var(--neko-copito-body)" strokeWidth="4" strokeLinecap="round" />
            <path className="neko-tail" d="M16 26 Q6 20 8 11 Q10 8 12 12 Q11 19 18 24" fill="none" stroke="var(--neko-copito-stroke)" strokeWidth="1" strokeLinecap="round" />
            <rect className="neko-leg-bl" x="19" y="31" width="4.5" height="11" rx="2.2" fill="var(--neko-copito-leg)" stroke="var(--neko-copito-stroke)" strokeWidth="0.8" />
            <rect className="neko-leg-br" x="24" y="31" width="4.5" height="11" rx="2.2" fill="var(--neko-copito-body)" stroke="var(--neko-copito-stroke)" strokeWidth="0.8" />
            <rect className="neko-leg-fl" x="41" y="31" width="4.5" height="11" rx="2.2" fill="var(--neko-copito-leg)" stroke="var(--neko-copito-stroke)" strokeWidth="0.8" />
            <rect className="neko-leg-fr" x="46" y="31" width="4.5" height="11" rx="2.2" fill="var(--neko-copito-body)" stroke="var(--neko-copito-stroke)" strokeWidth="0.8" />
            <g className="neko-body-group">
              <rect x="16" y="21" width="34" height="14" rx="7" fill="var(--neko-copito-body)" stroke="var(--neko-copito-stroke)" strokeWidth="1" />
              <circle cx="48" cy="19" r="10.5" fill="var(--neko-copito-body)" stroke="var(--neko-copito-stroke)" strokeWidth="1" />
              <polygon points="40,12 41,3 47,9" fill="var(--neko-copito-body)" stroke="var(--neko-copito-stroke)" strokeWidth="1" />
              <polygon points="41.5,11 42,5 45.5,9" fill="var(--neko-copito-ear)" />
              <polygon points="49,9 54,3 56,12" fill="var(--neko-copito-body)" stroke="var(--neko-copito-stroke)" strokeWidth="1" />
              <polygon points="50.5,9 53.5,5 54.5,11" fill="var(--neko-copito-ear)" />
              <path d="M40 26 Q48 29 55 25" fill="none" stroke="var(--neko-copito-collar)" strokeWidth="2.2" strokeLinecap="round" />
              <circle cx="52" cy="27.5" r="2" fill="var(--neko-copito-bell)" />
              <g className="neko-eyes">
                <circle cx="46.5" cy="18.5" r="1.4" fill="var(--neko-copito-eye)" />
                <circle cx="53.5" cy="18.5" r="1.4" fill="var(--neko-copito-eye)" />
              </g>
              <polygon points="49.5,20.5 51.5,20.5 50.5,22" fill="var(--neko-copito-nose)" />
              <line x1="55" y1="20" x2="61" y2="19" stroke="var(--neko-copito-whisker)" strokeWidth="0.8" />
              <line x1="55" y1="22" x2="61" y2="23" stroke="var(--neko-copito-whisker)" strokeWidth="0.8" />
            </g>
          </svg>
        </div>
      </div>

      {/* GATITO 2: ORO (atigrado dorado-naranja) */}
      <div
        ref={(el) => {
          actorRefs.current.oro = el;
        }}
        onClick={() => petCat('oro')}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => e.key === 'Enter' && petCat('oro')}
        title="Oro (Haz clic para acariciar)"
        className={`pointer-events-auto absolute bottom-1 left-0 h-[44px] w-[64px] cursor-pointer select-none will-change-transform ${stateCls('oro')}`}
      >
        {bubbles.oro && (
          <div role="status" className="neko-cat-bubble pointer-events-none absolute bottom-[48px] left-1/2 z-50 -translate-x-1/2 whitespace-nowrap rounded-full border border-shell-accent bg-shell-surface px-2.5 py-1 text-[11px] font-semibold text-shell-ink">
            {bubbles.oro}
          </div>
        )}
        <div
          ref={(el) => {
            spriteRefs.current.oro = el;
          }}
          className="h-full w-full transition-transform duration-150 hover:scale-105"
        >
          <svg viewBox="0 0 64 46" className="h-full w-full overflow-visible" aria-hidden="true">
            <path className="neko-tail" d="M16 26 Q5 19 9 10 Q11 7 13 11 Q11 18 18 24" fill="none" stroke="var(--neko-oro-body)" strokeWidth="4.2" strokeLinecap="round" />
            <rect className="neko-leg-bl" x="19" y="31" width="4.5" height="11" rx="2.2" fill="var(--neko-oro-dark)" />
            <rect className="neko-leg-br" x="24" y="31" width="4.5" height="11" rx="2.2" fill="var(--neko-oro-body)" />
            <rect className="neko-leg-fl" x="41" y="31" width="4.5" height="11" rx="2.2" fill="var(--neko-oro-dark)" />
            <rect className="neko-leg-fr" x="46" y="31" width="4.5" height="11" rx="2.2" fill="var(--neko-oro-body)" />
            <g className="neko-body-group">
              <rect x="16" y="21" width="34" height="14" rx="7" fill="var(--neko-oro-body)" stroke="var(--neko-oro-stroke)" strokeWidth="0.8" />
              <path d="M25 21.5 L25 25 M30 21.5 L30 26 M35 21.5 L35 25" stroke="var(--neko-oro-stroke)" strokeWidth="1.8" strokeLinecap="round" />
              <circle cx="48" cy="19" r="10.5" fill="var(--neko-oro-body)" stroke="var(--neko-oro-stroke)" strokeWidth="0.8" />
              <polygon points="40,12 41,3 47,9" fill="var(--neko-oro-body)" stroke="var(--neko-oro-stroke)" strokeWidth="0.8" />
              <polygon points="41.5,11 42,5 45.5,9" fill="var(--neko-oro-ear)" />
              <polygon points="49,9 54,3 56,12" fill="var(--neko-oro-body)" stroke="var(--neko-oro-stroke)" strokeWidth="0.8" />
              <polygon points="50.5,9 53.5,5 54.5,11" fill="var(--neko-oro-ear)" />
              <path d="M40 26 Q48 29 55 25" fill="none" stroke="var(--neko-oro-collar)" strokeWidth="2.2" strokeLinecap="round" />
              <g className="neko-eyes">
                <circle cx="46.5" cy="18.5" r="1.4" fill="var(--neko-oro-eye)" />
                <circle cx="53.5" cy="18.5" r="1.4" fill="var(--neko-oro-eye)" />
              </g>
              <polygon points="49.5,20.5 51.5,20.5 50.5,22" fill="var(--neko-oro-nose)" />
              <line x1="55" y1="20" x2="61" y2="19" stroke="var(--neko-oro-whisker)" strokeWidth="0.8" />
              <line x1="55" y1="22" x2="61" y2="23" stroke="var(--neko-oro-whisker)" strokeWidth="0.8" />
            </g>
          </svg>
        </div>
      </div>

      {/* GATITO 3: NEGRA (gatita negra gordita) */}
      <div
        ref={(el) => {
          actorRefs.current.negra = el;
        }}
        onClick={() => petCat('negra')}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => e.key === 'Enter' && petCat('negra')}
        title="Negra (Haz clic para acariciar)"
        className={`pointer-events-auto absolute bottom-1 left-0 h-[46px] w-[70px] cursor-pointer select-none will-change-transform ${stateCls('negra')}`}
      >
        {bubbles.negra && (
          <div role="status" className="neko-cat-bubble pointer-events-none absolute bottom-[50px] left-1/2 z-50 -translate-x-1/2 whitespace-nowrap rounded-full border border-shell-accent bg-shell-surface px-2.5 py-1 text-[11px] font-semibold text-shell-ink">
            {bubbles.negra}
          </div>
        )}
        <div
          ref={(el) => {
            spriteRefs.current.negra = el;
          }}
          className="h-full w-full transition-transform duration-150 hover:scale-105"
        >
          <svg viewBox="0 0 68 48" className="h-full w-full overflow-visible" aria-hidden="true">
            {/* Colita regordeta */}
            <path className="neko-tail" d="M15 26 Q4 20 7 11 Q9 8 12 12 Q10 18 17 24" fill="none" stroke="var(--neko-negra-body)" strokeWidth="5.2" strokeLinecap="round" />
            <path className="neko-tail" d="M15 26 Q4 20 7 11 Q9 8 12 12 Q10 18 17 24" fill="none" stroke="var(--neko-negra-stroke)" strokeWidth="1" strokeLinecap="round" />
            {/* Patitas cortitas y anchitas */}
            <rect className="neko-leg-bl" x="18" y="33" width="5.5" height="9.5" rx="2.7" fill="var(--neko-negra-leg)" stroke="var(--neko-negra-stroke)" strokeWidth="0.9" />
            <rect className="neko-leg-br" x="24.5" y="33" width="5.5" height="9.5" rx="2.7" fill="var(--neko-negra-body)" stroke="var(--neko-negra-stroke)" strokeWidth="0.9" />
            <rect className="neko-leg-fl" x="40.5" y="33" width="5.5" height="9.5" rx="2.7" fill="var(--neko-negra-leg)" stroke="var(--neko-negra-stroke)" strokeWidth="0.9" />
            <rect className="neko-leg-fr" x="46.5" y="33" width="5.5" height="9.5" rx="2.7" fill="var(--neko-negra-body)" stroke="var(--neko-negra-stroke)" strokeWidth="0.9" />
            <g className="neko-body-group">
              {/* Pancita redonda y gordita */}
              <rect x="13" y="18" width="38" height="19" rx="9.5" fill="var(--neko-negra-body)" stroke="var(--neko-negra-stroke)" strokeWidth="1.1" />
              <ellipse cx="32" cy="30" rx="12" ry="5.5" fill="var(--neko-negra-belly)" />
              {/* Cabecita redonda con cachetes */}
              <circle cx="49" cy="18.5" r="11.5" fill="var(--neko-negra-body)" stroke="var(--neko-negra-stroke)" strokeWidth="1.1" />
              <circle cx="44" cy="21" r="4" fill="var(--neko-negra-belly)" />
              <circle cx="54" cy="21" r="4" fill="var(--neko-negra-belly)" />
              {/* Orejitas */}
              <polygon points="40,12 41,2.5 48,8.5" fill="var(--neko-negra-body)" stroke="var(--neko-negra-stroke)" strokeWidth="1" />
              <polygon points="41.8,10.5 42.3,4.8 46.2,8.5" fill="var(--neko-negra-ear)" />
              <polygon points="50,8.5 56,2.5 57.5,12" fill="var(--neko-negra-body)" stroke="var(--neko-negra-stroke)" strokeWidth="1" />
              <polygon points="51.5,8.5 55.2,4.8 56,10.5" fill="var(--neko-negra-ear)" />
              {/* Collar rosado/coral con cascabel dorado */}
              <path d="M40 26.5 Q49 30.5 57.5 25.5" fill="none" stroke="var(--neko-negra-collar)" strokeWidth="2.5" strokeLinecap="round" />
              <circle cx="53.5" cy="28.5" r="2.3" fill="var(--neko-negra-bell)" />
              {/* Ojitos brillantes Cyber-Lime */}
              <g className="neko-eyes">
                <circle cx="46.5" cy="18" r="2.1" fill="var(--neko-negra-eye)" />
                <circle cx="54" cy="18" r="2.1" fill="var(--neko-negra-eye)" />
                <circle cx="46.8" cy="18" r="1" fill="var(--neko-negra-pupil)" />
                <circle cx="54.3" cy="18" r="1" fill="var(--neko-negra-pupil)" />
              </g>
              <polygon points="49.5,20.5 51.8,20.5 50.6,22.2" fill="var(--neko-negra-nose)" />
              <line x1="56.5" y1="19.5" x2="63" y2="18.5" stroke="var(--neko-negra-whisker)" strokeWidth="0.9" />
              <line x1="56.5" y1="22" x2="63" y2="23" stroke="var(--neko-negra-whisker)" strokeWidth="0.9" />
            </g>
          </svg>
        </div>
      </div>
    </div>
  );
}
