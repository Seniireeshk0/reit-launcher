import React, { useEffect, useRef, useState } from 'react';
import { FunSettings, LanguageCode, TilkaioSkin } from '../types/launcher';

interface FunOverlayProps {
  fun: FunSettings;
}

export interface TilkaioSkinMeta {
  id: TilkaioSkin;
  labelRu: string;
  labelUk: string;
  labelEn: string;
  author: string;
}

export const TILKAIO_SKINS_META: TilkaioSkinMeta[] = [
  { id: 'default', labelRu: 'Обычный', labelUk: 'Звичайний', labelEn: 'Classic', author: 'narezany' },
  { id: 'alien', labelRu: 'Инопланетянин', labelUk: 'Інопланетянин', labelEn: 'Alien', author: 'narezany' },
  { id: 'royal', labelRu: 'Королевский', labelUk: 'Королівський', labelEn: 'Royal', author: 'narezany' },
  { id: 'watermelon', labelRu: 'Арбуз', labelUk: 'Кавун', labelEn: 'Watermelon', author: 'Reit' },
  { id: 'sausage', labelRu: 'Колбаса', labelUk: 'Ковбаса', labelEn: 'Sausage', author: 'Losos' },
  { id: 'santa', labelRu: 'Санта', labelUk: 'Санта', labelEn: 'Santa', author: 'sh_krytoi' },
  { id: 'flawless', labelRu: 'Флоулесс', labelUk: 'Флоулесс', labelEn: 'Flawless', author: 'квукато^^' },
  { id: 'taco', labelRu: 'Тако', labelUk: 'Тако', labelEn: 'Taco', author: 'alowka812' },
  { id: 'rapper', labelRu: 'Рэпер', labelUk: 'Репер', labelEn: 'Rapper', author: 'Рэп' },
  { id: 'snow', labelRu: 'Снежный', labelUk: 'Сніжний', labelEn: 'Snow', author: 'k1chigey' },
  { id: 'custom', labelRu: 'Своя PNG', labelUk: 'Своя PNG', labelEn: 'Custom PNG', author: 'You' }
];

export function getTilkaioLabel(skin: TilkaioSkinMeta, lang: LanguageCode): string {
  if (lang === 'uk') return skin.labelUk;
  if (lang === 'ru') return skin.labelRu;
  return skin.labelEn;
}

export interface SealPetSkinMeta {
  id: string;
  labelRu: string;
  labelUk: string;
  labelEn: string;
  author: string;
}

export const SEAL_PET_SKINS_META: SealPetSkinMeta[] = [
  { id: 'orig', labelRu: 'Оригинал', labelUk: 'Оригінал', labelEn: 'Original', author: 'Sen1ireeshk0' },
  { id: 'whitepup', labelRu: 'Пухлый Белёк', labelUk: 'Пухкий Білок', labelEn: 'Chubby White Pup', author: 'Sen1ireeshk0' },
  { id: 'spotted', labelRu: 'Пятнистый Пухляш', labelUk: 'Плямистий Пухляш', labelEn: 'Round Spotted Seal', author: 'Sen1ireeshk0' },
  { id: 'watermelon', labelRu: 'Арбузный', labelUk: 'Кавуновий', labelEn: 'Watermelon', author: 'Sen1ireeshk0' },
  { id: 'sausage', labelRu: 'Колбасный', labelUk: 'Ковбасний', labelEn: 'Sausage', author: 'Sen1ireeshk0' },
  { id: 'taco', labelRu: 'Тако', labelUk: 'Тако', labelEn: 'Taco', author: 'Sen1ireeshk0' },
  { id: 'snow', labelRu: 'Снежный', labelUk: 'Сніжний', labelEn: 'Snow', author: 'Sen1ireeshk0' },
  { id: 'santa', labelRu: 'Санта', labelUk: 'Санта', labelEn: 'Santa', author: 'Sen1ireeshk0' },
  { id: 'alien', labelRu: 'Инопланетный', labelUk: 'Інопланетний', labelEn: 'Alien', author: 'Sen1ireeshk0' },
  { id: 'swag', labelRu: 'Стильный', labelUk: 'Стильний', labelEn: 'Swag', author: 'Sen1ireeshk0' },
  { id: 'cyber', labelRu: 'Кибер', labelUk: 'Кібер', labelEn: 'Cyber', author: 'Sen1ireeshk0' },
  { id: 'royal', labelRu: 'Королевский', labelUk: 'Королівський', labelEn: 'Royal', author: 'Sen1ireeshk0' },
  { id: 'custom', labelRu: 'Своя PNG', labelUk: 'Своя PNG', labelEn: 'Custom PNG', author: 'You' }
];

export const PENGUIN_PET_SKINS_META: SealPetSkinMeta[] = [
  { id: 'penguin_chick', labelRu: 'Пингвинёнок', labelUk: 'Пінгвіненя', labelEn: 'Emperor Chick', author: 'Sen1ireeshk0' },
  { id: 'penguin_crested', labelRu: 'Хохлатый Пингвин', labelUk: 'Чубатий Пінгвін', labelEn: 'Crested Penguin', author: 'Sen1ireeshk0' },
  { id: 'custom', labelRu: 'Своя PNG', labelUk: 'Своя PNG', labelEn: 'Custom PNG', author: 'You' }
];

export const SealPetBadge: React.FC<{ skin?: string; customPng?: string; size?: number }> = ({
  skin = 'orig',
  customPng,
  size = 48
}) => {
  const src = skin === 'custom' && customPng ? customPng : `./seals/${skin === 'custom' ? 'orig' : skin || 'orig'}.png`;
  return (
    <img
      src={src}
      alt={skin || 'orig'}
      style={{ width: size, height: size, objectFit: 'contain', display: 'block', pointerEvents: 'none' }}
    />
  );
};

export const PenguinPetBadge: React.FC<{ skin?: string; customPng?: string; size?: number }> = ({
  skin = 'penguin_chick',
  customPng,
  size = 48
}) => {
  const src =
    skin === 'custom' && customPng
      ? customPng
      : `./seals/${skin === 'custom' ? 'penguin_chick' : skin || 'penguin_chick'}.png`;
  return (
    <img
      src={src}
      alt={skin || 'penguin_chick'}
      style={{ width: size, height: size, objectFit: 'contain', display: 'block', pointerEvents: 'none' }}
    />
  );
};

type TilkaioMood = 'walk' | 'chase' | 'sit' | 'sleep' | 'jump' | 'drag';

interface TilkaioPet {
  id: number;
  kind: 'tilkaio' | 'seal' | 'penguin';
  x: number;
  y: number;
  vx: number;
  vy: number;
  facing: 1 | -1;
  mood: TilkaioMood;
  reaction: string;
  reactionTimer: number;
  hopPhase: number;
  idleTimer: number;
  tilt: number;
}

export const TilkaioBadge: React.FC<{ skin: TilkaioSkin; customPng?: string; size?: number }> = ({
  skin,
  customPng,
  size = 44
}) => {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [skin, customPng]);

  const imgSrc = skin === 'custom' ? customPng : `./tilkaio/${skin}.png`;

  if (imgSrc && !imgFailed) {
    return (
      <img
        src={imgSrc}
        alt={skin}
        onError={() => setImgFailed(true)}
        style={{ width: size, height: size, objectFit: 'contain', display: 'block', pointerEvents: 'none' }}
      />
    );
  }

  const bodyColors: Record<TilkaioSkin, { fur: string; spot: string; belly: string }> = {
    default: { fur: '#C8925A', spot: '#6E4521', belly: '#EBD3B3' },
    alien: { fur: '#33D44A', spot: '#177A28', belly: '#9EFFA8' },
    royal: { fur: '#C8925A', spot: '#6E4521', belly: '#EBD3B3' },
    watermelon: { fur: '#2B8E38', spot: '#144B1C', belly: '#3DBA4B' },
    sausage: { fur: '#B84B39', spot: '#F2C1B6', belly: '#C95A45' },
    santa: { fur: '#C92A2A', spot: '#FFFFFF', belly: '#F4F4F4' },
    flawless: { fur: '#C8925A', spot: '#6E4521', belly: '#EBD3B3' },
    taco: { fur: '#D9A76A', spot: '#92400E', belly: '#FDE68A' },
    rapper: { fur: '#C8925A', spot: '#6E4521', belly: '#EBD3B3' },
    snow: { fur: '#D9DDE4', spot: '#4C5261', belly: '#F5F7FA' },
    custom: { fur: '#C8925A', spot: '#6E4521', belly: '#EBD3B3' }
  };
  const c = bodyColors[skin] || bodyColors.default;

  return (
    <svg width={size} height={size} viewBox="0 0 64 64" fill="none" aria-hidden="true">
      <polygon points="18,22 14,6 26,16" fill={c.fur} />
      <polygon points="40,16 50,6 46,22" fill={c.fur} />
      <polygon points="14,6 11,1 16,4" fill="#2A1C12" />
      <polygon points="50,6 53,1 48,4" fill="#2A1C12" />
      <ellipse cx="32" cy="41" rx="18" ry="13" fill={c.fur} />
      <ellipse cx="32" cy="44" rx="11" ry="8" fill={c.belly} />
      <circle cx="22" cy="39" r="2.2" fill={c.spot} />
      <circle cx="42" cy="39" r="2.2" fill={c.spot} />
      <circle cx="26" cy="45" r="1.8" fill={c.spot} />
      <circle cx="39" cy="45" r="1.8" fill={c.spot} />
      <ellipse cx="22" cy="54" rx="4" ry="2.6" fill={c.fur} />
      <ellipse cx="42" cy="54" rx="4" ry="2.6" fill={c.fur} />
      <circle cx="32" cy="24" r="13" fill={c.fur} />
      <ellipse cx="32" cy="28" rx="6" ry="4" fill={c.belly} />
      <circle cx="26.5" cy="22.5" r="2.3" fill={skin === 'alien' ? '#E4FF00' : '#18141F'} />
      <circle cx="37.5" cy="22.5" r="2.3" fill={skin === 'alien' ? '#E4FF00' : '#18141F'} />
      <circle cx="25.8" cy="21.8" r="0.8" fill="#FFFFFF" />
      <circle cx="36.8" cy="21.8" r="0.8" fill="#FFFFFF" />
      <polygon points="30,26 34,26 32,28.5" fill="#E07B7B" />
      {skin === 'royal' && (
        <path d="M22 12 L25 5 L32 10 L39 5 L42 12 Z" fill="#FACC15" stroke="#B45309" strokeWidth="1" />
      )}
      {skin === 'alien' && (
        <>
          <line x1="25" y1="12" x2="22" y2="5" stroke="#33D44A" strokeWidth="2" />
          <line x1="39" y1="12" x2="42" y2="5" stroke="#33D44A" strokeWidth="2" />
          <circle cx="22" cy="5" r="2.3" fill="#B9FF00" />
          <circle cx="42" cy="5" r="2.3" fill="#B9FF00" />
        </>
      )}
      {skin === 'santa' && <path d="M21 15 Q32 2 43 15 Z" fill="#DC2626" />}
      {skin === 'rapper' && (
        <>
          <rect x="22" y="19" width="8.5" height="5" rx="1.5" fill="#0A0A0D" />
          <rect x="33.5" y="19" width="8.5" height="5" rx="1.5" fill="#0A0A0D" />
          <line x1="30.5" y1="21" x2="33.5" y2="21" stroke="#0A0A0D" strokeWidth="1.5" />
          <path d="M22 36 Q32 42 42 36" stroke="#FACC15" strokeWidth="2.5" fill="none" />
        </>
      )}
    </svg>
  );
};

export const FunOverlay: React.FC<FunOverlayProps> = ({ fun }) => {
  const snowCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const petsRef = useRef<TilkaioPet[]>([
    {
      id: 1,
      kind: 'tilkaio',
      x: 140,
      y: 0,
      vx: 1.45,
      vy: 0,
      facing: 1,
      mood: 'walk',
      reaction: '',
      reactionTimer: 0,
      hopPhase: 0,
      idleTimer: 0,
      tilt: 0
    },
    {
      id: 2,
      kind: 'tilkaio',
      x: 420,
      y: 0,
      vx: -1.3,
      vy: 0,
      facing: -1,
      mood: 'walk',
      reaction: '',
      reactionTimer: 0,
      hopPhase: 1.5,
      idleTimer: 0,
      tilt: 0
    },
    {
      id: 101,
      kind: 'seal',
      x: 240,
      y: 0,
      vx: 1.15,
      vy: 0,
      facing: 1,
      mood: 'walk',
      reaction: '',
      reactionTimer: 0,
      hopPhase: 0.4,
      idleTimer: 0,
      tilt: 0
    },
    {
      id: 102,
      kind: 'seal',
      x: 560,
      y: 0,
      vx: -1.05,
      vy: 0,
      facing: -1,
      mood: 'walk',
      reaction: '',
      reactionTimer: 0,
      hopPhase: 2.1,
      idleTimer: 0,
      tilt: 0
    },
    {
      id: 201,
      kind: 'penguin',
      x: 320,
      y: 0,
      vx: 1.25,
      vy: 0,
      facing: 1,
      mood: 'walk',
      reaction: '',
      reactionTimer: 0,
      hopPhase: 0.9,
      idleTimer: 0,
      tilt: 0
    },
    {
      id: 202,
      kind: 'penguin',
      x: 680,
      y: 0,
      vx: -1.15,
      vy: 0,
      facing: -1,
      mood: 'walk',
      reaction: '',
      reactionTimer: 0,
      hopPhase: 2.7,
      idleTimer: 0,
      tilt: 0
    }
  ]);

  const activePetList = (p: TilkaioPet) =>
    (p.kind === 'tilkaio' && fun.tilkaioEnabled) ||
    (p.kind === 'seal' && Boolean(fun.sealsEnabled)) ||
    (p.kind === 'penguin' && Boolean(fun.penguinsEnabled));

  const outerRefs = useRef<Record<number, HTMLDivElement | null>>({});
  const innerRefs = useRef<Record<number, HTMLDivElement | null>>({});
  const reactionRefs = useRef<Record<number, HTMLSpanElement | null>>({});
  const dragPetRef = useRef<{
    id: number;
    pointerId: number;
    offsetX: number;
    offsetY: number;
    lastX: number;
    lastY: number;
    vx: number;
    vy: number;
    moved: boolean;
  } | null>(null);
  const [confetti, setConfetti] = useState<{ id: number; x: number; y: number; color: string; dx: number; dy: number }[]>([]);

  const applyPetTransform = (p: TilkaioPet) => {
    const outer = outerRefs.current[p.id];
    const inner = innerRefs.current[p.id];
    const reactEl = reactionRefs.current[p.id];
    const isSeal = p.kind === 'seal' || p.kind === 'penguin';
    if (outer) {
      const hopAmp = isSeal ? (p.mood === 'chase' ? 7 : 4.5) : p.mood === 'chase' ? 12 : 8.5;
      const hopBob =
        p.y > 0 || p.mood === 'sit' || p.mood === 'sleep' || p.mood === 'drag'
          ? 0
          : Math.abs(Math.sin(p.hopPhase)) * hopAmp;
      const totalY = p.y + hopBob;
      outer.style.transform = `translate3d(${p.x.toFixed(1)}px, ${(-totalY).toFixed(1)}px, 0)`;
    }
    if (inner) {
      // Seals squash/waddle cutely like bouncy plump chonkers
      const squashWave = isSeal && p.y <= 0 && (p.mood === 'walk' || p.mood === 'chase')
        ? Math.sin(p.hopPhase * 2) * 0.08
        : 0;
      const baseScaleY = p.mood === 'sleep' ? 0.8 : p.mood === 'sit' ? 0.92 : 1;
      const scaleY = baseScaleY - squashWave;
      const scaleX = p.facing * (isSeal ? 1 + squashWave * 0.8 : 1);
      const sealWaddle = isSeal && p.mood !== 'drag' ? Math.sin(p.hopPhase) * (p.mood === 'chase' ? 6 : 4) : 0;
      inner.style.transform = `scaleX(${scaleX.toFixed(3)}) scaleY(${scaleY.toFixed(3)}) rotate(${(p.tilt + sealWaddle).toFixed(1)}deg)`;
    }
    if (reactEl) {
      if (p.reactionTimer > 0 && p.reaction) {
        if (reactEl.textContent !== p.reaction) reactEl.textContent = p.reaction;
        reactEl.style.opacity = '1';
      } else if (reactEl.style.opacity !== '0') {
        reactEl.style.opacity = '0';
      }
    }
  };

  // Global cursor & click awareness for MargyT-style pet reactions
  useEffect(() => {
    if (!fun.tilkaioEnabled && !fun.sealsEnabled && !fun.penguinsEnabled) return;
    const onMove = (e: PointerEvent) => {
      const drag = dragPetRef.current;
      if (drag && drag.pointerId === e.pointerId) {
        const p = petsRef.current.find((item) => item.id === drag.id);
        if (!p) return;
        const bottomBase = (window.innerHeight || 800) - 52;
        const nx = Math.max(8, Math.min((window.innerWidth || 1200) - 54, e.clientX - drag.offsetX));
        const ny = Math.max(0, Math.min(bottomBase - 10, bottomBase - (e.clientY - drag.offsetY)));
        const dx = e.clientX - drag.lastX;
        const dy = e.clientY - drag.lastY;
        if (Math.abs(dx) > 2 || Math.abs(dy) > 2) drag.moved = true;
        drag.vx = Math.max(-10, Math.min(10, dx * 0.55));
        drag.vy = Math.max(-10, Math.min(10, dy * 0.55));
        drag.lastX = e.clientX;
        drag.lastY = e.clientY;
        p.x = nx;
        p.y = ny;
        p.mood = 'drag';
        if (Math.abs(dx) > 0.5) p.facing = dx >= 0 ? 1 : -1;
        p.tilt = Math.max(-22, Math.min(22, dx * 1.4));
        p.reaction = '🐾';
        p.reactionTimer = 30;
        applyPetTransform(p);
      }
    };

    const onUp = (e: PointerEvent) => {
      const drag = dragPetRef.current;
      if (!drag || drag.pointerId !== e.pointerId) return;
      dragPetRef.current = null;
      const p = petsRef.current.find((item) => item.id === drag.id);
      if (!p) return;
      if (!drag.moved) {
        p.vy = 7.4;
        p.mood = 'jump';
        p.tilt = 0;
        p.idleTimer = 0;
        p.reaction = p.kind === 'seal' ? (Math.random() > 0.3 ? '💕' : '🫧') : (Math.random() > 0.35 ? '❤' : '✨');
        p.reactionTimer = 80;
      } else {
        p.vx = drag.vx || p.facing * 1.5;
        p.vy = Math.max(-8, Math.min(8, -drag.vy));
        p.mood = 'jump';
        p.tilt = 0;
        p.idleTimer = 0;
        p.reaction = p.kind === 'seal' ? '🫧' : '✨';
        p.reactionTimer = 60;
      }
      applyPetTransform(p);
    };

    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      dragPetRef.current = null;
    };
  }, [fun.tilkaioEnabled, fun.sealsEnabled, fun.penguinsEnabled]);

  // Smooth native GPU-composited requestAnimationFrame loop (pauses completely when tab/window is hidden)
  useEffect(() => {
    if (!fun.tilkaioEnabled && !fun.sealsEnabled && !fun.penguinsEnabled) return;
    let rafId = 0;
    let lastTs = performance.now();

    const scheduleNext = () => {
      if (!document.hidden && !rafId) {
        rafId = window.requestAnimationFrame(frame);
      }
    };

    const activePetsSnapshot = petsRef.current.filter(activePetList);
    const frame = (ts: number) => {
      rafId = 0;
      if (document.hidden) return;
      const rawDt = Math.min(40, Math.max(4, ts - lastTs));
      lastTs = ts;
      const dt = rawDt / 16.6667; // 1.0 at 60 FPS, delta-scaled cleanly at any refresh rate

      const w = window.innerWidth || 1200;
      const pets = activePetsSnapshot;

      for (const p of pets) {
        if (p.mood === 'drag') {
          applyPetTransform(p);
          continue;
        }

        if (p.reactionTimer > 0) {
          p.reactionTimer = Math.max(0, p.reactionTimer - dt);
        } else {
          p.reaction = '';
        }
        p.idleTimer += dt;

        // Autonomous idle wandering only — pets never chase the user's cursor
        if (p.y > 0 || p.vy > 0) {
          p.x += p.vx * 0.9 * dt;
          p.y += p.vy * 0.85 * dt;
          p.vy -= 0.36 * dt;
          if (p.y <= 0) {
            p.y = 0;
            if (Math.abs(p.vy) > 2.2) {
              p.vy = Math.abs(p.vy) * 0.35;
            } else {
              p.vy = 0;
              p.mood = 'walk';
            }
          }
        } else if (p.mood === 'sleep') {
          if (p.reactionTimer <= 0) {
            p.reaction = '💤';
            p.reactionTimer = 75;
          }
          if (p.idleTimer > 420 && Math.random() < 0.01 * dt) {
            p.mood = 'walk';
            p.vx = p.facing * 1.15;
            p.idleTimer = 0;
          }
        } else if (p.mood === 'sit') {
          if (p.idleTimer > 260) {
            p.mood = 'sleep';
            p.reaction = '💤';
            p.reactionTimer = 75;
          } else if (p.idleTimer > 140 && Math.random() < 0.02 * dt) {
            p.mood = 'walk';
            const dir: 1 | -1 = Math.random() > 0.5 ? 1 : -1;
            p.facing = dir;
            p.vx = dir * (0.95 + Math.random() * 0.45);
            p.idleTimer = 0;
          }
        } else {
          p.mood = 'walk';
          if (Math.abs(p.vx) < 0.5) p.vx = p.facing * 1.05;
          p.x += p.vx * dt;
          if (p.idleTimer > 340 && Math.random() < 0.015 * dt) {
            p.mood = 'sit';
            p.idleTimer = 0;
          }
        }

        if (p.x < 16) {
          p.x = 16;
          p.vx = Math.abs(p.vx) || 1.2;
          p.facing = 1;
        } else if (p.x > w - 64) {
          p.x = w - 64;
          p.vx = -(Math.abs(p.vx) || 1.2);
          p.facing = -1;
        } else if (p.mood === 'walk' || p.mood === 'chase') {
          p.facing = p.vx >= 0 ? 1 : -1;
        }

        const hopSpeed = p.mood === 'chase' ? 0.21 : p.mood === 'walk' ? 0.14 : 0;
        p.hopPhase += hopSpeed * dt;
        p.tilt = 0;
        applyPetTransform(p);
      }

      for (let i = 0; i < pets.length; i++) {
        const a = pets[i];
        if (a.mood === 'drag' || a.reactionTimer > 0) continue;
        for (let j = i + 1; j < pets.length; j++) {
          const b = pets[j];
          if (b.mood === 'drag') continue;
          if (Math.abs(a.x - b.x) < 40 && Math.abs(a.y - b.y) < 16) {
            a.reaction = '❤';
            a.reactionTimer = 85;
            if (a.y === 0) a.vy = 3.2;
            b.reaction = '🐾';
            b.reactionTimer = 85;
            break;
          }
        }
      }

      scheduleNext();
    };

    const onVisibility = () => {
      if (!document.hidden) {
        lastTs = performance.now();
        scheduleNext();
      } else if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
    };

    document.addEventListener('visibilitychange', onVisibility);
    scheduleNext();
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [fun.tilkaioEnabled, fun.sealsEnabled, fun.penguinsEnabled]);

  // Snowfall + Portal Particles settling softly on UI surfaces
  useEffect(() => {
    if (!fun.snowEnabled && !fun.portalParticles) return;
    const canvas = snowCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let shelfRects: DOMRect[] = [];
    const sampleShelves = () => {
      if (document.hidden) return;
      if (!fun.snowEnabled) {
        shelfRects = [];
        return;
      }
      const els = document.querySelectorAll('.btn-play, .launch-strip, .panel');
      shelfRects = Array.from(els)
        .slice(0, 18)
        .map((el) => el.getBoundingClientRect());
    };
    const resize = () => {
      canvas.width = window.innerWidth;
      canvas.height = window.innerHeight;
      sampleShelves();
    };
    resize();
    window.addEventListener('resize', resize);
    const shelfTimer = fun.snowEnabled ? window.setInterval(sampleShelves, 2500) : 0;

    const flakes = Array.from({ length: fun.snowEnabled ? 56 : 24 }, (_, i) => ({
      x: Math.random() * (canvas.width || 1280),
      y: Math.random() * (canvas.height || 800),
      r: 1.5 + Math.random() * 2.3,
      vy: 0.45 + Math.random() * 0.9,
      vx: (Math.random() - 0.5) * 0.35,
      restTimer: 0,
      portal: !fun.snowEnabled || (fun.portalParticles && i % 3 === 0),
      green: i % 2 === 0
    }));

    let rafId = 0;
    let lastTs = performance.now();
    const snowGroup: typeof flakes = [];
    const greenGroup: typeof flakes = [];
    const violetGroup: typeof flakes = [];
    const scheduleDraw = () => {
      if (!document.hidden && !rafId) {
        rafId = window.requestAnimationFrame(draw);
      }
    };
    const draw = (ts: number) => {
      rafId = 0;
      if (document.hidden) return;
      const dt = Math.min(40, Math.max(4, ts - lastTs)) / 16.6667;
      lastTs = ts;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      snowGroup.length = 0;
      greenGroup.length = 0;
      violetGroup.length = 0;
      for (const f of flakes) {
        if (f.restTimer > 0) {
          f.restTimer -= dt;
        } else {
          f.x += f.vx * dt;
          f.y += f.vy * dt;
          if (!f.portal && f.vy > 0) {
            for (const r of shelfRects) {
              if (f.x >= r.left + 4 && f.x <= r.right - 4 && Math.abs(f.y - r.top) < 2 && Math.random() < 0.25) {
                f.y = r.top - 1;
                f.restTimer = 70 + Math.floor(Math.random() * 60);
                break;
              }
            }
          }
          if (f.y > canvas.height + 10) {
            f.y = -8;
            f.x = Math.random() * canvas.width;
          }
          if (f.x < 0) f.x = canvas.width;
          if (f.x > canvas.width) f.x = 0;
        }
        if (f.portal) {
          if (f.green) greenGroup.push(f);
          else violetGroup.push(f);
        } else {
          snowGroup.push(f);
        }
      }
      const paintGroup = (group: typeof flakes, style: string) => {
        if (group.length === 0) return;
        ctx.beginPath();
        ctx.fillStyle = style;
        for (const f of group) {
          ctx.moveTo(f.x + f.r, f.y);
          ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
        }
        ctx.fill();
      };
      paintGroup(snowGroup, 'rgba(244, 242, 250, 0.78)');
      paintGroup(greenGroup, 'rgba(138, 206, 0, 0.72)');
      paintGroup(violetGroup, 'rgba(155, 69, 235, 0.72)');
      scheduleDraw();
    };
    const onVisibility = () => {
      if (!document.hidden) {
        lastTs = performance.now();
        scheduleDraw();
      } else if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    scheduleDraw();

    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      if (rafId) window.cancelAnimationFrame(rafId);
      if (shelfTimer) window.clearInterval(shelfTimer);
      window.removeEventListener('resize', resize);
    };
  }, [fun.snowEnabled, fun.portalParticles]);

  // Click Confetti burst
  useEffect(() => {
    if (!fun.clickConfetti) return;
    const colors = ['#8ACE00', '#892CDC', '#D4FF00', '#38E0FF', '#F472B6'];
    const timers = new Set<number>();
    const onDown = (e: PointerEvent) => {
      const burst = Array.from({ length: 8 }, (_, idx) => {
        const ang = (Math.PI * 2 * idx) / 8;
        return {
          id: Date.now() + idx + Math.random(),
          x: e.clientX,
          y: e.clientY,
          dx: Math.cos(ang) * (24 + Math.random() * 18),
          dy: Math.sin(ang) * (24 + Math.random() * 18),
          color: colors[idx % colors.length]
        };
      });
      setConfetti((prev) => [...prev.slice(-24), ...burst]);
      const tid = window.setTimeout(() => {
        timers.delete(tid);
        setConfetti((prev) => prev.filter((p) => !burst.some((b) => b.id === p.id)));
      }, 460);
      timers.add(tid);
    };
    window.addEventListener('pointerdown', onDown, { passive: true });
    return () => {
      for (const tid of timers) window.clearTimeout(tid);
      timers.clear();
      window.removeEventListener('pointerdown', onDown);
    };
  }, [fun.clickConfetti]);

  const anyActive =
    fun.tilkaioEnabled ||
    Boolean(fun.sealsEnabled) ||
    Boolean(fun.penguinsEnabled) ||
    fun.snowEnabled ||
    fun.portalParticles ||
    fun.clickConfetti;
  if (!anyActive) return null;

  return (
    <div className="fun-overlay" aria-hidden="true">
      {(fun.snowEnabled || fun.portalParticles) && (
        <canvas ref={snowCanvasRef} className="fun-snow-canvas" />
      )}

      {(fun.tilkaioEnabled || fun.sealsEnabled || fun.penguinsEnabled) &&
        petsRef.current.filter(activePetList).map((p) => (
          <div
            key={p.id}
            ref={(el) => {
              outerRefs.current[p.id] = el;
            }}
            className="tilkaio-sprite"
            onPointerDown={(e) => {
              e.stopPropagation();
              try {
                (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
              } catch {}
              const rect = e.currentTarget.getBoundingClientRect();
              dragPetRef.current = {
                id: p.id,
                pointerId: e.pointerId,
                offsetX: e.clientX - rect.left,
                offsetY: e.clientY - rect.top,
                lastX: e.clientX,
                lastY: e.clientY,
                vx: 0,
                vy: 0,
                moved: false
              };
            }}
            style={{
              transform: `translate3d(${p.x}px, ${-p.y}px, 0)`,
              willChange: 'transform'
            }}
          >
            <span
              ref={(el) => {
                reactionRefs.current[p.id] = el;
              }}
              className="tilkaio-heart"
              style={{ opacity: 0, transition: 'opacity 140ms ease' }}
            />
            <div
              ref={(el) => {
                innerRefs.current[p.id] = el;
              }}
              style={{
                transformOrigin: '50% 100%',
                willChange: 'transform'
              }}
            >
              {p.kind === 'seal' ? (
                <SealPetBadge skin={fun.sealPetSkin || 'orig'} customPng={fun.sealCustomPng} size={54} />
              ) : p.kind === 'penguin' ? (
                <PenguinPetBadge skin={fun.penguinPetSkin || 'penguin_chick'} customPng={fun.penguinCustomPng} size={52} />
              ) : (
                <TilkaioBadge skin={fun.tilkaioSkin} customPng={fun.tilkaioCustomPng} size={46} />
              )}
            </div>
          </div>
        ))}

      {confetti.map((c) => (
        <span
          key={c.id}
          className="fun-confetti-dot"
          style={
            {
              left: c.x,
              top: c.y,
              backgroundColor: c.color,
              '--dx': `${c.dx}px`,
              '--dy': `${c.dy}px`
            } as React.CSSProperties
          }
        />
      ))}
    </div>
  );
};
