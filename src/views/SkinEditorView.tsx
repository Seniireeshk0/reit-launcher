import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Cloud,
  Download,
  Eraser,
  Eye,
  FlipHorizontal2,
  Layers,
  PaintBucket,
  Palette,
  Pencil,
  Pipette,
  Play,
  Plus,
  RotateCcw,
  Save,
  Shield,
  Square,
  Trash2,
  Upload,
  ZoomIn,
  ZoomOut
} from 'lucide-react';
import { toast } from 'sonner';
import { LanguageCode, LauncherAccount, SavedCape, SavedSkin } from '../types/launcher';
import { t, tr } from '../lib/i18n';
import { activateMicrosoftCape, fetchMicrosoftSkinAndCapes } from '../lib/bridge';
import { SkinHeadAvatar } from '../components/SkinHeadAvatar';

interface SkinEditorViewProps {
  accounts: LauncherAccount[];
  activeAccount: LauncherAccount | undefined;
  savedSkins: SavedSkin[];
  savedCapes?: SavedCape[];
  lang: LanguageCode;
  compact?: boolean;
  onSaveSkin: (skin: Omit<SavedSkin, 'id' | 'createdAt'>) => void;
  onDeleteSavedSkin: (id: string) => void;
  onSaveCape?: (cape: Omit<SavedCape, 'id' | 'createdAt'>) => void;
  onDeleteSavedCape?: (id: string) => void;
  onApplySkinToAccount: (
    accountId: string,
    dataUrl: string,
    skinName?: string,
    capeId?: string,
    skinModel?: 'classic' | 'slim',
    capeDataUrl?: string | null,
    msCapeId?: string
  ) => void;
}

type Tool = 'pencil' | 'eraser' | 'eyedropper' | 'fill';
type Region = 'head' | 'body' | 'rarm' | 'larm' | 'rleg' | 'lleg' | 'full';
type CapeRegion = 'back' | 'front' | 'uvAll';
type SkinLayer = 'base' | 'overlay';
type EditorViewTab = 'skin' | 'cape' | 'library';

interface UvBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

const CAPE_REGIONS: Record<
  CapeRegion,
  { box: UvBox; labelRu: string; labelUk: string; labelEn: string }
> = {
  back: { box: { x: 1, y: 1, w: 10, h: 16 }, labelRu: 'Внешняя (видна)', labelUk: 'Зовнішня (видна)', labelEn: 'Outer Face' },
  front: { box: { x: 12, y: 1, w: 10, h: 16 }, labelRu: 'Внутренняя', labelUk: 'Внутрішня', labelEn: 'Inner Face' },
  uvAll: { box: { x: 0, y: 0, w: 22, h: 17 }, labelRu: 'Весь UV (22×17)', labelUk: 'Увесь UV (22×17)', labelEn: 'Full UV (22×17)' }
};

const REGIONS: Record<
  Region,
  {
    base: UvBox;
    overlay: UvBox;
    labelRu: string;
    labelUk: string;
    labelEn: string;
  }
> = {
  head: {
    base: { x: 0, y: 0, w: 32, h: 16 },
    overlay: { x: 32, y: 0, w: 32, h: 16 },
    labelRu: 'Голова',
    labelUk: 'Голова',
    labelEn: 'Head'
  },
  body: {
    base: { x: 16, y: 16, w: 24, h: 16 },
    overlay: { x: 16, y: 32, w: 24, h: 16 },
    labelRu: 'Торс',
    labelUk: 'Торс',
    labelEn: 'Body'
  },
  rarm: {
    base: { x: 40, y: 16, w: 16, h: 16 },
    overlay: { x: 40, y: 32, w: 16, h: 16 },
    labelRu: 'Пр. рука',
    labelUk: 'Пр. рука',
    labelEn: 'R Arm'
  },
  larm: {
    base: { x: 32, y: 48, w: 16, h: 16 },
    overlay: { x: 48, y: 48, w: 16, h: 16 },
    labelRu: 'Лев. рука',
    labelUk: 'Лев. рука',
    labelEn: 'L Arm'
  },
  rleg: {
    base: { x: 0, y: 16, w: 16, h: 16 },
    overlay: { x: 0, y: 32, w: 16, h: 16 },
    labelRu: 'Пр. нога',
    labelUk: 'Пр. нога',
    labelEn: 'R Leg'
  },
  lleg: {
    base: { x: 16, y: 48, w: 16, h: 16 },
    overlay: { x: 0, y: 48, w: 16, h: 16 },
    labelRu: 'Лев. нога',
    labelUk: 'Лев. нога',
    labelEn: 'L Leg'
  },
  full: {
    base: { x: 0, y: 0, w: 64, h: 64 },
    overlay: { x: 0, y: 0, w: 64, h: 64 },
    labelRu: 'Весь 64×64',
    labelUk: 'Увесь 64×64',
    labelEn: 'Full 64×64'
  }
};

export const FREE_CAPES = [
  { id: 'none', name: 'Без плаща', c1: '#15121e', c2: '#221d30' },
  { id: 'reit-lime', name: 'Reit Brat Lime', c1: '#8ACE00', c2: '#15121e' },
  { id: 'amethyst', name: 'Amethyst Core', c1: '#892CDC', c2: '#3B0764' },
  { id: 'obsidian', name: 'Reit Void', c1: '#1E1B2E', c2: '#8ACE00' },
  { id: 'migrator', name: 'Crimson Legacy', c1: '#DC2626', c2: '#FACC15' }
];

const SWATCHES = [
  '#F4C9A8',
  '#D99E73',
  '#8D5524',
  '#3B2314',
  '#FFFFFF',
  '#18181B',
  '#8ACE00',
  '#892CDC',
  '#38BDF8',
  '#EF4444',
  '#FACC15',
  '#10B981'
];

interface SkinTemplateSpec {
  id: string;
  name: string;
  model: 'classic' | 'slim';
  skin: string;
  hair: string;
  hairOverlay?: string;
  eye: string;
  shirt: string;
  shirtTrim: string;
  pants: string;
  shoes: string;
}

const SKIN_TEMPLATES: SkinTemplateSpec[] = [
  {
    id: 'steve',
    name: 'Steve',
    model: 'classic',
    skin: '#C8926C',
    hair: '#3F281A',
    eye: '#4B5BD7',
    shirt: '#00A2B3',
    shirtTrim: '#007B89',
    pants: '#3B429F',
    shoes: '#52525B'
  },
  {
    id: 'alex',
    name: 'Alex',
    model: 'slim',
    skin: '#F1C5A3',
    hair: '#D16D2E',
    hairOverlay: '#BE5C22',
    eye: '#3B7A3E',
    shirt: '#67983E',
    shirtTrim: '#4E732D',
    pants: '#4E3929',
    shoes: '#78716C'
  },
  {
    id: 'noor',
    name: 'Noor',
    model: 'classic',
    skin: '#8F593C',
    hair: '#1E191B',
    hairOverlay: '#2A2326',
    eye: '#2F1D14',
    shirt: '#D13B34',
    shirtTrim: '#A12722',
    pants: '#4A3C35',
    shoes: '#1F1B18'
  },
  {
    id: 'sunny',
    name: 'Sunny',
    model: 'classic',
    skin: '#F0BC96',
    hair: '#4A2E1B',
    eye: '#2E6287',
    shirt: '#3E8D41',
    shirtTrim: '#2D6C30',
    pants: '#455A94',
    shoes: '#5C3B28'
  },
  {
    id: 'ari',
    name: 'Ari',
    model: 'classic',
    skin: '#E8B899',
    hair: '#C46F38',
    hairOverlay: '#D8854B',
    eye: '#4A5B2C',
    shirt: '#D89E34',
    shirtTrim: '#9F6E1C',
    pants: '#2F465E',
    shoes: '#3B2B23'
  },
  {
    id: 'zuri',
    name: 'Zuri',
    model: 'classic',
    skin: '#573726',
    hair: '#171417',
    eye: '#1E1815',
    shirt: '#C9443B',
    shirtTrim: '#9A2E27',
    pants: '#837A6B',
    shoes: '#352A24'
  },
  {
    id: 'makena',
    name: 'Makena',
    model: 'classic',
    skin: '#9A6345',
    hair: '#241B19',
    hairOverlay: '#362724',
    eye: '#3C2418',
    shirt: '#DFC74C',
    shirtTrim: '#C45338',
    pants: '#345E8C',
    shoes: '#E5E7EB'
  },
  {
    id: 'kai',
    name: 'Kai',
    model: 'classic',
    skin: '#F4CEAE',
    hair: '#D6C9A5',
    hairOverlay: '#E8DCB9',
    eye: '#47769B',
    shirt: '#7A3BB6',
    shirtTrim: '#572588',
    pants: '#232736',
    shoes: '#27272A'
  },
  {
    id: 'efe',
    name: 'Efe',
    model: 'classic',
    skin: '#AC7351',
    hair: '#8A56E2',
    hairOverlay: '#A174F0',
    eye: '#3A2A5E',
    shirt: '#D8DEE9',
    shirtTrim: '#6366F1',
    pants: '#2A2F42',
    shoes: '#8ACE00'
  },
  {
    id: 'reit',
    name: 'Reit Neon',
    model: 'classic',
    skin: '#ECC8AA',
    hair: '#1D182B',
    hairOverlay: '#8ACE00',
    eye: '#8ACE00',
    shirt: '#23263A',
    shirtTrim: '#892CDC',
    pants: '#2F3958',
    shoes: '#8ACE00'
  }
];

function paintTemplateSkin(ctx: CanvasRenderingContext2D, tpl: SkinTemplateSpec) {
  ctx.clearRect(0, 0, 64, 64);
  const fill = (x: number, y: number, w: number, h: number, col: string) => {
    ctx.fillStyle = col;
    ctx.fillRect(x, y, w, h);
  };

  if (tpl.id === 'reit') {
    // Rich cyberpunk Reit Neon streetwear skin (clean UV alignment + crisp leg contrast)
    // Head base (0,0,32,16)
    fill(0, 0, 32, 16, '#ECC8AA');
    fill(8, 0, 8, 8, '#1B1628'); // Top hair
    fill(24, 8, 8, 8, '#1B1628'); // Back hair
    fill(0, 8, 8, 5, '#1B1628'); // Right hair
    fill(16, 8, 8, 5, '#1B1628'); // Left hair
    fill(8, 8, 8, 2, '#241D36'); // Bangs
    fill(8, 10, 2, 1, '#241D36');
    fill(14, 10, 2, 1, '#241D36');
    // Subtle cheek shade + Neon lime eyes
    fill(8, 13, 1, 3, '#DAB18E');
    fill(15, 13, 1, 3, '#DAB18E');
    fill(9, 11, 2, 1, '#FFFFFF');
    fill(10, 11, 1, 1, '#8ACE00');
    fill(13, 11, 2, 1, '#FFFFFF');
    fill(13, 11, 1, 1, '#8ACE00');
    fill(11, 14, 2, 1, '#B38264');

    // Head 2nd layer: cyber headphones + violet/lime visor accent
    fill(40, 0, 8, 8, 'rgba(38, 28, 62, 0.55)');
    fill(40, 2, 8, 1, '#892CDC');
    fill(32, 10, 8, 3, '#252136'); // Right headphone cup
    fill(34, 11, 3, 2, '#8ACE00');
    fill(48, 10, 8, 3, '#252136'); // Left headphone cup
    fill(51, 11, 3, 2, '#892CDC');

    // Torso (16,16,24,16): Obsidian jacket + Amethyst panels + Lime core & belt
    fill(16, 16, 24, 16, '#23263A');
    fill(20, 20, 8, 12, '#1D2030');
    fill(20, 20, 2, 10, '#892CDC'); // Left jacket lapel
    fill(26, 20, 2, 10, '#892CDC'); // Right jacket lapel
    fill(22, 22, 4, 4, '#2B2F47'); // Inner chest panel
    fill(23, 23, 2, 2, '#8ACE00'); // Neon chest core
    fill(20, 30, 8, 2, '#161824'); // Belt base
    fill(23, 30, 2, 2, '#8ACE00'); // Belt buckle
    // Back hoodie emblem (32,20,8,12)
    fill(34, 22, 4, 4, '#892CDC');
    fill(35, 23, 2, 2, '#8ACE00');
    // Jacket 2nd layer collar (16,32,24,16)
    fill(20, 36, 8, 1, '#8ACE00');

    // Arms: Right (40,16,16,16) + Left (32,48,16,16)
    fill(40, 16, 16, 16, '#ECC8AA');
    fill(40, 16, 16, 10, '#23263A');
    fill(40, 22, 16, 2, '#892CDC');
    fill(40, 25, 16, 1, '#8ACE00'); // Neon sleeve cuff
    fill(40, 28, 16, 4, '#292D42'); // Dark fingerless gloves

    fill(32, 48, 16, 16, '#ECC8AA');
    fill(32, 48, 16, 10, '#23263A');
    fill(32, 54, 16, 2, '#892CDC');
    fill(32, 57, 16, 1, '#8ACE00');
    fill(32, 60, 16, 4, '#292D42');

    // Legs: High-contrast slate cargo pants + knee stripes + neon sneakers
    // Right leg (0,16,16,16)
    fill(0, 16, 16, 16, '#303A5C');
    fill(4, 20, 4, 9, '#3B4870'); // Front highlight
    fill(4, 24, 4, 2, '#4A5988'); // Cargo knee pad
    fill(0, 25, 4, 2, '#892CDC'); // Side stripe
    fill(0, 29, 16, 2, '#1C2134'); // Sneaker upper
    fill(4, 29, 4, 1, '#8ACE00'); // Lime laces
    fill(0, 31, 16, 1, '#8ACE00'); // Neon sole

    // Left leg (16,48,16,16)
    fill(16, 48, 16, 16, '#303A5C');
    fill(20, 52, 4, 9, '#3B4870');
    fill(20, 56, 4, 2, '#4A5988');
    fill(24, 57, 4, 2, '#8ACE00');
    fill(16, 61, 16, 2, '#1C2134');
    fill(20, 61, 4, 1, '#892CDC');
    fill(16, 63, 16, 1, '#8ACE00');
    return;
  }

  // Head base (0,0,32,16)
  fill(0, 0, 32, 16, tpl.skin);
  fill(8, 0, 8, 8, tpl.hair); // Top
  fill(24, 8, 8, 8, tpl.hair); // Back hair
  fill(0, 8, 8, 5, tpl.hair); // Right side hair
  fill(16, 8, 8, 5, tpl.hair); // Left side hair
  fill(8, 8, 8, 2, tpl.hair); // Bangs
  fill(8, 10, 1, 2, tpl.hair);
  fill(15, 10, 1, 2, tpl.hair);
  // Face eyes + mouth
  fill(9, 11, 2, 1, '#FFFFFF');
  fill(10, 11, 1, 1, tpl.eye);
  fill(13, 11, 2, 1, '#FFFFFF');
  fill(13, 11, 1, 1, tpl.eye);
  fill(11, 13, 2, 1, 'rgba(0,0,0,0.16)');
  fill(10, 14, 4, 1, 'rgba(90,45,35,0.55)');

  // Optional 2nd-layer hair/visor (32,0,32,16)
  if (tpl.hairOverlay) {
    fill(40, 0, 8, 8, tpl.hairOverlay);
    fill(56, 8, 8, 8, tpl.hairOverlay);
    fill(40, 8, 8, 1, tpl.hairOverlay);
    fill(32, 8, 8, 3, tpl.hairOverlay);
    fill(48, 8, 8, 3, tpl.hairOverlay);
  }

  // Torso (16,16,24,16)
  fill(16, 16, 24, 16, tpl.shirt);
  fill(20, 20, 8, 2, tpl.shirtTrim);
  fill(20, 30, 8, 2, tpl.shirtTrim);
  fill(23, 24, 2, 2, tpl.shirtTrim);
  // Second layer collar accent (16,32,24,16)
  fill(20, 36, 8, 1, tpl.shirtTrim);

  // Arms: R arm (40,16,16,16), L arm (32,48,16,16)
  const armBaseX = tpl.model === 'slim' ? 3 : 4;
  fill(40, 16, 16, 16, tpl.skin);
  fill(40, 16, 16, 8, tpl.shirt);
  fill(44, 23, armBaseX, 1, tpl.shirtTrim);

  fill(32, 48, 16, 16, tpl.skin);
  fill(32, 48, 16, 8, tpl.shirt);
  fill(36, 55, armBaseX, 1, tpl.shirtTrim);

  // Legs: R leg (0,16,16,16), L leg (16,48,16,16)
  fill(0, 16, 16, 16, tpl.pants);
  fill(0, 29, 16, 3, tpl.shoes);
  fill(16, 48, 16, 16, tpl.pants);
  fill(16, 61, 16, 3, tpl.shoes);
}

interface BoxFaceTextures {
  front: string;
  back: string;
  right: string;
  left: string;
  top: string;
  bottom: string;
}

const presetCapeCache = new Map<string, string>();

export function getPresetCapeDataUrl(c1: string, c2: string): string {
  const key = `${c1}:${c2}`;
  const existing = presetCapeCache.get(key);
  if (existing) return existing;
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 32;
  const ctx = c.getContext('2d');
  if (ctx) {
    const grad = ctx.createLinearGradient(0, 0, 0, 17);
    grad.addColorStop(0, c1);
    grad.addColorStop(1, c2);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 22, 17);
    ctx.fillStyle = c1;
    ctx.fillRect(1, 1, 10, 2);
    ctx.fillRect(1, 15, 10, 1);
  }
  const url = c.toDataURL('image/png');
  presetCapeCache.set(key, url);
  return url;
}

function hexToRgbTuple(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const full = clean.length === 3 ? clean.split('').map((ch) => ch + ch).join('') : clean.padEnd(6, '0');
  return [
    parseInt(full.slice(0, 2), 16) || 0,
    parseInt(full.slice(2, 4), 16) || 0,
    parseInt(full.slice(4, 6), 16) || 0
  ];
}

const sharedCropCanvas = typeof document !== 'undefined' ? document.createElement('canvas') : null;

function cropBoxFaces(back: HTMLCanvasElement, u: number, v: number, W: number, H: number, D: number): BoxFaceTextures {
  const slice = (sx: number, sy: number, sw: number, sh: number): string => {
    const c = sharedCropCanvas || document.createElement('canvas');
    if (c.width !== sw) c.width = sw;
    if (c.height !== sh) c.height = sh;
    const ctx = c.getContext('2d');
    if (ctx) {
      ctx.clearRect(0, 0, sw, sh);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(back, sx, sy, sw, sh, 0, 0, sw, sh);
    }
    return c.toDataURL();
  };
  const rawFaces = {
    top: slice(u + D, v, W, D),
    bottom: slice(u + D + W, v, W, D),
    right: slice(u, v + D, D, H),
    front: slice(u + D, v + D, W, H),
    left: slice(u + D + W, v + D, D, H),
    back: slice(u + D + W + D, v + D, W, H)
  };
  return rawFaces;
}

const CapeThumb: React.FC<{ dataUrl: string; alt: string }> = ({ dataUrl, alt }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    const cv = canvasRef.current;
    if (!cv || !dataUrl) return;
    let alive = true;
    const img = new window.Image();
    img.onload = () => {
      if (!alive) return;
      const ctx = cv.getContext('2d');
      if (!ctx) return;
      ctx.clearRect(0, 0, cv.width, cv.height);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(img, 1, 1, 10, 16, 0, 0, cv.width, cv.height);
    };
    img.src = dataUrl;
    return () => {
      alive = false;
    };
  }, [dataUrl]);
  return (
    <canvas
      ref={canvasRef}
      width={24}
      height={38}
      aria-label={alt}
      style={{
        width: 24,
        height: 38,
        imageRendering: 'pixelated',
        borderRadius: 4,
        border: '1px solid var(--border-strong)',
        background: '#121018',
        flexShrink: 0
      }}
    />
  );
};

interface CuboidProps {
  W: number;
  H: number;
  D: number;
  unit: number;
  faces?: BoxFaceTextures;
  gradient?: [string, string];
  scale?: number;
  className?: string;
  style?: React.CSSProperties;
  children?: React.ReactNode;
}

const SkinCuboid: React.FC<CuboidProps> = React.memo(({
  W,
  H,
  D,
  unit,
  faces,
  gradient,
  scale = 1,
  className,
  style,
  children
}) => {
  const w = W * unit;
  const h = H * unit;
  const d = D * unit;

  const baseFace = (width: number, height: number, extra: React.CSSProperties): React.CSSProperties => ({
    position: 'absolute',
    width,
    height,
    imageRendering: 'pixelated',
    backgroundSize: '100% 100%',
    backgroundRepeat: 'no-repeat',
    backfaceVisibility: 'visible',
    pointerEvents: 'none',
    ...extra
  });

  const makeBg = (imgUrl?: string, shade = 1): React.CSSProperties => {
    if (gradient) {
      return {
        backgroundImage: `linear-gradient(180deg, ${gradient[0]}, ${gradient[1]})`,
        filter: shade < 1 ? `brightness(${shade})` : undefined
      };
    }
    const safeImgUrl =
      imgUrl &&
      (/^data:image\/png;base64,[A-Za-z0-9+/=]+$/i.test(imgUrl) ||
        (imgUrl.startsWith('./') && !imgUrl.includes('..') && !/[;"'\s<>()\\]/.test(imgUrl)))
        ? imgUrl
        : undefined;
    return {
      backgroundImage: safeImgUrl ? `url("${safeImgUrl}")` : undefined,
      filter: shade < 1 ? `brightness(${shade})` : undefined
    };
  };

  return (
    <div
      className={className}
      style={{
        position: 'absolute',
        width: w,
        height: h,
        left: '50%',
        top: '50%',
        marginLeft: -w / 2,
        marginTop: -h / 2,
        transformStyle: 'preserve-3d',
        transform: scale !== 1 ? `scale3d(${scale}, ${scale}, ${scale})` : undefined,
        ...style
      }}
    >
      {/* Front (+Z) */}
      <div
        style={{
          ...baseFace(w, h, {
            left: 0,
            top: 0,
            transform: `translateZ(${d / 2}px)`
          }),
          ...makeBg(faces?.front, 1)
        }}
      />
      {/* Back (-Z) */}
      <div
        style={{
          ...baseFace(w, h, {
            left: 0,
            top: 0,
            transform: `rotateY(180deg) translateZ(${d / 2}px)`
          }),
          ...makeBg(faces?.back, 0.92)
        }}
      />
      {/* Right (-X) */}
      <div
        style={{
          ...baseFace(d, h, {
            left: (w - d) / 2,
            top: 0,
            transform: `rotateY(-90deg) translateZ(${w / 2}px)`
          }),
          ...makeBg(faces?.right, 0.86)
        }}
      />
      {/* Left (+X) */}
      <div
        style={{
          ...baseFace(d, h, {
            left: (w - d) / 2,
            top: 0,
            transform: `rotateY(90deg) translateZ(${w / 2}px)`
          }),
          ...makeBg(faces?.left, 0.9)
        }}
      />
      {/* Top (-Y) */}
      <div
        style={{
          ...baseFace(w, d, {
            left: 0,
            top: (h - d) / 2,
            transform: `rotateX(90deg) translateZ(${h / 2}px)`
          }),
          ...makeBg(faces?.top, 1.04)
        }}
      />
      {/* Bottom (+Y) */}
      <div
        style={{
          ...baseFace(w, d, {
            left: 0,
            top: (h - d) / 2,
            transform: `rotateX(-90deg) translateZ(${h / 2}px)`
          }),
          ...makeBg(faces?.bottom, 0.78)
        }}
      />
      {children}
    </div>
  );
});

export const SkinEditorView: React.FC<SkinEditorViewProps> = ({
  accounts,
  activeAccount,
  savedSkins,
  savedCapes = [],
  lang,
  compact = false,
  onSaveSkin,
  onDeleteSavedSkin,
  onSaveCape,
  onDeleteSavedCape,
  onApplySkinToAccount
}) => {
  const backingRef = useRef<HTMLCanvasElement | null>(null);
  const capeBackingRef = useRef<HTMLCanvasElement | null>(null);
  const editorRef = useRef<HTMLCanvasElement | null>(null);
  const gridCacheRef = useRef<{ key: string; canvas: HTMLCanvasElement } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const capeInputRef = useRef<HTMLInputElement | null>(null);
  const drawingRef = useRef(false);
  const lastPixelRef = useRef<{ x: number; y: number } | null>(null);
  const previewTimerRef = useRef<number | null>(null);

  const [viewTab, setViewTab] = useState<EditorViewTab>('skin');
  const [tool, setTool] = useState<Tool>('pencil');
  const [region, setRegion] = useState<Region>('head');
  const [capeRegion, setCapeRegion] = useState<CapeRegion>('back');
  const [skinLayer, setSkinLayer] = useState<SkinLayer>('base');
  const [color, setColor] = useState('#8ACE00');
  const [mirrorX, setMirrorX] = useState(false);
  const [model, setModel] = useState<'classic' | 'slim'>(activeAccount?.skinModel || 'classic');
  const [skinName, setSkinName] = useState(activeAccount?.skinName || 'Steve');
  const [capeName, setCapeName] = useState('Custom Cape');
  const [selectedCape, setSelectedCape] = useState<string>(activeAccount?.capeId || 'reit-lime');
  const [capeDataUrl, setCapeDataUrl] = useState<string | null>(
    activeAccount?.capeDataUrl !== undefined
      ? activeAccount.capeDataUrl
      : activeAccount?.capeId === 'none'
        ? null
        : activeAccount?.capeId
          ? (() => {
              const p = FREE_CAPES.find((c) => c.id === activeAccount.capeId);
              return p ? getPresetCapeDataUrl(p.c1, p.c2) : null;
            })()
          : getPresetCapeDataUrl('#8ACE00', '#15121e')
  );
  const [msCapeId, setMsCapeId] = useState<string | undefined>(activeAccount?.msCapeId);
  const [capeFaces, setCapeFaces] = useState<BoxFaceTextures | null>(null);
  const [history, setHistory] = useState<ImageData[]>([]);
  const [capeHistory, setCapeHistory] = useState<ImageData[]>([]);
  const [importingMs, setImportingMs] = useState(false);
  const [syncingMs, setSyncingMs] = useState(false);
  const [publishingPublic, setPublishingPublic] = useState(false);
  const [skinRev, setSkinRev] = useState(0);
  const [dirty, setDirty] = useState(false);
  const [pendingSwitch, setPendingSwitch] = useState<{ label: string; run: () => void } | null>(null);

  // 3D Stage State (CSS keyframe walk -> 0 React re-renders during idle/walk)
  const [rotY, setRotY] = useState(-24);
  const [rotX, setRotX] = useState(12);
  const [zoom3D, setZoom3D] = useState(1);
  const [walking, setWalking] = useState(true);
  const [showParts, setShowParts] = useState({
    head: true,
    body: true,
    arms: true,
    legs: true,
    overlay: true
  });
  const dragRef = useRef<{ x: number; y: number; rx: number; ry: number } | null>(null);
  const stageTransformRef = useRef<HTMLDivElement | null>(null);
  const dragAnglesRef = useRef({ rx: 12, ry: -24 });
  useEffect(() => {
    dragAnglesRef.current = { rx: rotX, ry: rotY };
  }, [rotX, rotY]);

  const isCapeMode = !compact && viewTab === 'cape';

  const activeBox = useMemo(() => {
    if (isCapeMode) return CAPE_REGIONS[capeRegion].box;
    const r = REGIONS[region];
    return skinLayer === 'overlay' ? r.overlay : r.base;
  }, [isCapeMode, capeRegion, region, skinLayer]);

  const draw2DEditor = useCallback(() => {
    const back = isCapeMode ? capeBackingRef.current : backingRef.current;
    const ed = editorRef.current;
    if (!back || !ed) return;

    const edCtx = ed.getContext('2d');
    if (!edCtx) return;

    const cacheKey = `${ed.width}x${ed.height}:${activeBox.w}x${activeBox.h}`;
    if (!gridCacheRef.current || gridCacheRef.current.key !== cacheKey) {
      const gc = document.createElement('canvas');
      gc.width = ed.width;
      gc.height = ed.height;
      const gCtx = gc.getContext('2d');
      if (gCtx) {
        const step = ed.width / activeBox.w;
        for (let py = 0; py < activeBox.h; py++) {
          for (let px = 0; px < activeBox.w; px++) {
            gCtx.fillStyle = (px + py) % 2 === 0 ? '#14111c' : '#1b1726';
            gCtx.fillRect(px * step, py * step, step, step);
          }
        }
        gCtx.strokeStyle = 'rgba(255,255,255,0.06)';
        gCtx.lineWidth = 1;
        for (let i = 1; i < activeBox.w; i++) {
          const x = Math.round(i * step) + 0.5;
          gCtx.beginPath();
          gCtx.moveTo(x, 0);
          gCtx.lineTo(x, ed.height);
          gCtx.stroke();
        }
        for (let j = 1; j < activeBox.h; j++) {
          const y = Math.round(j * step) + 0.5;
          gCtx.beginPath();
          gCtx.moveTo(0, y);
          gCtx.lineTo(ed.width, y);
          gCtx.stroke();
        }
      }
      gridCacheRef.current = { key: cacheKey, canvas: gc };
    }

    edCtx.imageSmoothingEnabled = false;
    edCtx.drawImage(gridCacheRef.current.canvas, 0, 0);

    // Show faint underlying base texture when editing the 2nd overlay layer in skin mode
    if (!isCapeMode && skinLayer === 'overlay' && region !== 'full') {
      const base = REGIONS[region].base;
      edCtx.save();
      edCtx.globalAlpha = 0.25;
      edCtx.drawImage(back, base.x, base.y, base.w, base.h, 0, 0, ed.width, ed.height);
      edCtx.restore();
    }
    edCtx.drawImage(
      back,
      activeBox.x,
      activeBox.y,
      activeBox.w,
      activeBox.h,
      0,
      0,
      ed.width,
      ed.height
    );
  }, [isCapeMode, activeBox, skinLayer, region]);

  const syncCapePreviewFromBacking = useCallback(() => {
    const cb = capeBackingRef.current;
    if (!cb) return;
    const url = cb.toDataURL('image/png');
    setCapeDataUrl(url);
    setMsCapeId(undefined);
    if (!selectedCape || selectedCape === 'none' || selectedCape.startsWith('ms:')) {
      setSelectedCape('custom-drawn');
    }
  }, [selectedCape]);

  const flush3DRefresh = useCallback(() => {
    if (previewTimerRef.current !== null) {
      window.clearTimeout(previewTimerRef.current);
      previewTimerRef.current = null;
    }
    if (isCapeMode) {
      syncCapePreviewFromBacking();
    } else {
      setSkinRev((r) => r + 1);
    }
  }, [isCapeMode, syncCapePreviewFromBacking]);

  const schedule3DRefresh = useCallback(() => {
    if (previewTimerRef.current !== null) return;
    previewTimerRef.current = window.setTimeout(() => {
      previewTimerRef.current = null;
      if (isCapeMode) {
        syncCapePreviewFromBacking();
      } else {
        setSkinRev((r) => r + 1);
      }
    }, 110);
  }, [isCapeMode, syncCapePreviewFromBacking]);

  const renderCanvas = useCallback(() => {
    draw2DEditor();
    flush3DRefresh();
  }, [draw2DEditor, flush3DRefresh]);

  useEffect(() => {
    return () => {
      if (previewTimerRef.current !== null) {
        window.clearTimeout(previewTimerRef.current);
      }
    };
  }, []);

  // Crop 3D cape faces whenever capeDataUrl changes
  useEffect(() => {
    if (!capeDataUrl) {
      setCapeFaces(null);
      return;
    }
    let alive = true;
    const img = new window.Image();
    img.onload = () => {
      if (!alive) return;
      const c = document.createElement('canvas');
      c.width = 64;
      c.height = 32;
      const ctx = c.getContext('2d');
      if (ctx) {
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(img, 0, 0, 64, 32);
        const rawFaces = cropBoxFaces(c, 0, 0, 10, 16, 1);
        // On the player's back (-Z), Mojang's outer cape texture (1,1,10x16 = rawFaces.front)
        // must face outward (-Z -> faces.back) while the inner lining (12,1 = rawFaces.back) faces +Z.
        setCapeFaces({
          top: rawFaces.top,
          bottom: rawFaces.bottom,
          front: rawFaces.back,
          back: rawFaces.front,
          left: rawFaces.right,
          right: rawFaces.left
        });
      }
    };
    img.onerror = () => {
      if (alive) setCapeFaces(null);
    };
    img.src = capeDataUrl;
    return () => {
      alive = false;
    };
  }, [capeDataUrl]);

  // Initialize backing 64x64 skin canvas and 64x32 cape canvas
  useEffect(() => {
    setModel(activeAccount?.skinModel || 'classic');
    const nextCapeId = activeAccount?.capeId || 'reit-lime';
    setSelectedCape(nextCapeId);
    setMsCapeId(activeAccount?.msCapeId);
    const nextCapeUrl =
      activeAccount?.capeDataUrl !== undefined
        ? activeAccount.capeDataUrl
        : nextCapeId === 'none'
          ? null
          : nextCapeId
            ? (() => {
                const p = FREE_CAPES.find((cp) => cp.id === nextCapeId);
                return p ? getPresetCapeDataUrl(p.c1, p.c2) : null;
              })()
            : getPresetCapeDataUrl('#8ACE00', '#15121e');
    setCapeDataUrl(nextCapeUrl);
    setHistory([]);
    setCapeHistory([]);

    let alive = true;
    const cc = document.createElement('canvas');
    cc.width = 64;
    cc.height = 32;
    const ccCtx = cc.getContext('2d');
    if (ccCtx) {
      const seedCapeUrl = nextCapeUrl || getPresetCapeDataUrl('#8ACE00', '#15121e');
      const capeImg = new window.Image();
      capeImg.onload = () => {
        if (!alive) return;
        ccCtx.clearRect(0, 0, 64, 32);
        ccCtx.drawImage(capeImg, 0, 0, 64, 32);
        draw2DEditor();
      };
      capeImg.src = seedCapeUrl;
    }
    capeBackingRef.current = cc;

    const c = document.createElement('canvas');
    c.width = 64;
    c.height = 64;
    const ctx = c.getContext('2d');
    if (ctx) {
      if (activeAccount?.skinDataUrl) {
        setDirty(false);
        const loadedUrl = activeAccount.skinDataUrl;
        const img = new window.Image();
        img.onload = () => {
          if (!alive) return;
          ctx.clearRect(0, 0, 64, 64);
          if (img.width === 64 && img.height === 32) {
            ctx.drawImage(img, 0, 0, 64, 32);
            ctx.drawImage(img, 0, 16, 16, 16, 16, 48, 16, 16);
            ctx.drawImage(img, 40, 16, 16, 16, 32, 48, 16, 16);
          } else {
            ctx.drawImage(img, 0, 0, 64, 64);
          }
          draw2DEditor();
          setSkinRev((r) => r + 1);
        };
        img.src = loadedUrl;
        setSkinName(activeAccount.skinName || activeAccount.username || 'My Skin');
      } else {
        paintTemplateSkin(ctx, SKIN_TEMPLATES[0]);
        setSkinName('Steve');
        const steveImg = new window.Image();
        steveImg.onload = () => {
          if (!alive) return;
          ctx.clearRect(0, 0, 64, 64);
          ctx.drawImage(steveImg, 0, 0, 64, 64);
          setDirty(false);
          draw2DEditor();
          setSkinRev((r) => r + 1);
        };
        steveImg.src = './skins/steve.png';
      }
    }
    backingRef.current = c;
    draw2DEditor();
    setSkinRev((r) => r + 1);
    return () => {
      alive = false;
    };
  }, [activeAccount?.id]);

  useEffect(() => {
    draw2DEditor();
  }, [draw2DEditor]);

  const armW = model === 'slim' ? 3 : 4;

  // Build 3D cuboid face textures whenever canvas changes
  const textures = useMemo(() => {
    const back = backingRef.current;
    if (!back) return null;
    return {
      headBase: cropBoxFaces(back, 0, 0, 8, 8, 8),
      headOver: cropBoxFaces(back, 32, 0, 8, 8, 8),
      bodyBase: cropBoxFaces(back, 16, 16, 8, 12, 4),
      bodyOver: cropBoxFaces(back, 16, 32, 8, 12, 4),
      rArmBase: cropBoxFaces(back, 40, 16, armW, 12, 4),
      rArmOver: cropBoxFaces(back, 40, 32, armW, 12, 4),
      lArmBase: cropBoxFaces(back, 32, 48, armW, 12, 4),
      lArmOver: cropBoxFaces(back, 48, 48, armW, 12, 4),
      rLegBase: cropBoxFaces(back, 0, 16, 4, 12, 4),
      rLegOver: cropBoxFaces(back, 0, 32, 4, 12, 4),
      lLegBase: cropBoxFaces(back, 16, 48, 4, 12, 4),
      lLegOver: cropBoxFaces(back, 0, 48, 4, 12, 4)
    };
  }, [skinRev, armW]);

  const pushHistory = (modeOverride?: 'skin' | 'cape') => {
    const useCape = modeOverride ? modeOverride === 'cape' : isCapeMode;
    if (useCape) {
      const ctx = capeBackingRef.current?.getContext('2d');
      if (!ctx) return;
      setCapeHistory((prev) => [...prev.slice(-19), ctx.getImageData(0, 0, 64, 32)]);
      return;
    }
    const ctx = backingRef.current?.getContext('2d');
    if (!ctx) return;
    setHistory((prev) => [...prev.slice(-19), ctx.getImageData(0, 0, 64, 64)]);
  };

  const handleUndo = () => {
    if (isCapeMode) {
      const ctx = capeBackingRef.current?.getContext('2d');
      if (!ctx || capeHistory.length === 0) return;
      const last = capeHistory[capeHistory.length - 1];
      ctx.putImageData(last, 0, 0);
      setCapeHistory((prev) => prev.slice(0, -1));
      renderCanvas();
      return;
    }
    const ctx = backingRef.current?.getContext('2d');
    if (!ctx || history.length === 0) return;
    const last = history[history.length - 1];
    ctx.putImageData(last, 0, 0);
    setHistory((prev) => prev.slice(0, -1));
    setDirty(true);
    renderCanvas();
  };

  const applyAtEvent = (e: React.PointerEvent<HTMLCanvasElement>, isFirst: boolean) => {
    const ed = editorRef.current;
    const back = isCapeMode ? capeBackingRef.current : backingRef.current;
    if (!ed || !back) return;
    const ctx = back.getContext('2d');
    if (!ctx) return;

    const maxW = isCapeMode ? 64 : 64;
    const maxH = isCapeMode ? 32 : 64;
    const rect = ed.getBoundingClientRect();
    const px = Math.floor(((e.clientX - rect.left) / rect.width) * activeBox.w) + activeBox.x;
    const py = Math.floor(((e.clientY - rect.top) / rect.height) * activeBox.h) + activeBox.y;
    if (px < 0 || py < 0 || px >= maxW || py >= maxH) return;

    if (tool === 'eyedropper') {
      const d = ctx.getImageData(px, py, 1, 1).data;
      if (d[3] > 0) {
        const hex = `#${[d[0], d[1], d[2]].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
        setColor(hex);
        setTool('pencil');
      }
      return;
    }

    if (tool === 'fill') {
      const img = ctx.getImageData(0, 0, maxW, maxH);
      const data = img.data;
      const startOff = (py * maxW + px) * 4;
      const tR = data[startOff];
      const tG = data[startOff + 1];
      const tB = data[startOff + 2];
      const tA = data[startOff + 3];
      const [nR, nG, nB] = hexToRgbTuple(color);
      if (tR === nR && tG === nG && tB === nB && tA === 255) return;
      if (isFirst) pushHistory();

      const visited = new Uint8Array(maxW * maxH);
      const stack: number[] = [px, py];
      const minX = activeBox.x;
      const minY = activeBox.y;
      const maxX = activeBox.x + activeBox.w;
      const maxY = activeBox.y + activeBox.h;

      while (stack.length > 0) {
        const cy = stack.pop()!;
        const cx = stack.pop()!;
        if (cx < minX || cy < minY || cx >= maxX || cy >= maxY) continue;
        const pIdx = cy * maxW + cx;
        if (visited[pIdx]) continue;
        visited[pIdx] = 1;
        const off = pIdx * 4;
        if (data[off] === tR && data[off + 1] === tG && data[off + 2] === tB && data[off + 3] === tA) {
          data[off] = nR;
          data[off + 1] = nG;
          data[off + 2] = nB;
          data[off + 3] = 255;
          stack.push(cx + 1, cy, cx - 1, cy, cx, cy + 1, cx, cy - 1);
        }
      }
      ctx.putImageData(img, 0, 0);
      if (!isCapeMode) setDirty(true);
      renderCanvas();
      return;
    }

    if (isFirst) pushHistory();

    const writePixel = (x: number, y: number) => {
      if (x < activeBox.x || y < activeBox.y || x >= activeBox.x + activeBox.w || y >= activeBox.y + activeBox.h) {
        return;
      }
      if (tool === 'eraser') ctx.clearRect(x, y, 1, 1);
      else {
        ctx.fillStyle = color;
        ctx.fillRect(x, y, 1, 1);
      }
      if (mirrorX) {
        const mx = activeBox.x + (activeBox.w - 1 - (x - activeBox.x));
        if (tool === 'eraser') ctx.clearRect(mx, y, 1, 1);
        else {
          ctx.fillStyle = color;
          ctx.fillRect(mx, y, 1, 1);
        }
      }
    };

    const prev = isFirst ? null : lastPixelRef.current;
    if (prev) {
      let x0 = prev.x;
      let y0 = prev.y;
      const dx = Math.abs(px - x0);
      const dy = Math.abs(py - y0);
      const sx = x0 < px ? 1 : -1;
      const sy = y0 < py ? 1 : -1;
      let err = dx - dy;
      while (true) {
        writePixel(x0, y0);
        if (x0 === px && y0 === py) break;
        const e2 = 2 * err;
        if (e2 > -dy) {
          err -= dy;
          x0 += sx;
        }
        if (e2 < dx) {
          err += dx;
          y0 += sy;
        }
      }
    } else {
      writePixel(px, py);
    }

    lastPixelRef.current = { x: px, y: py };
    if (!isCapeMode && !dirty) setDirty(true);
    draw2DEditor();
    schedule3DRefresh();
  };

  const getPngDataUrl = (): string => backingRef.current?.toDataURL('image/png') || '';
  const getCapePngDataUrl = (): string => capeBackingRef.current?.toDataURL('image/png') || capeDataUrl || '';

  const capeLoadSeqRef = useRef(0);
  const skinLoadSeqRef = useRef(0);
  const editorMountedRef = useRef(true);
  useEffect(() => {
    editorMountedRef.current = true;
    return () => {
      editorMountedRef.current = false;
    };
  }, []);

  const loadCapePngIntoCanvas = (url: string) => {
    const ctx = capeBackingRef.current?.getContext('2d');
    if (!ctx) return;
    const seq = ++capeLoadSeqRef.current;
    const img = new window.Image();
    img.onload = () => {
      if (!editorMountedRef.current || seq !== capeLoadSeqRef.current) return;
      pushHistory('cape');
      ctx.clearRect(0, 0, 64, 32);
      ctx.drawImage(img, 0, 0, 64, 32);
      draw2DEditor();
    };
    img.src = url;
  };

  const loadPngIntoEditor = (dataUrl: string, newModel?: 'classic' | 'slim') => {
    const ctx = backingRef.current?.getContext('2d');
    if (!ctx) return;
    const seq = ++skinLoadSeqRef.current;
    const img = new window.Image();
    img.onload = () => {
      if (!editorMountedRef.current || seq !== skinLoadSeqRef.current) return;
      pushHistory('skin');
      ctx.clearRect(0, 0, 64, 64);
      if (img.width === 64 && img.height === 32) {
        // Legacy 64x32 Minecraft skin upgrade to 64x64
        ctx.drawImage(img, 0, 0, 64, 32);
        ctx.drawImage(img, 0, 16, 16, 16, 16, 48, 16, 16);
        ctx.drawImage(img, 40, 16, 16, 16, 32, 48, 16, 16);
      } else {
        ctx.drawImage(img, 0, 0, 64, 64);
      }
      if (newModel) setModel(newModel);
      draw2DEditor();
      flush3DRefresh();
    };
    img.src = dataUrl;
  };

  const syncMicrosoftSkinAndCape = async (
    acc: LauncherAccount,
    skinUrl: string,
    skinVariant: 'classic' | 'slim',
    capeIdVal: string,
    msCape?: string
  ) => {
    if (acc.type !== 'microsoft' || !window.obsidianAPI?.tools) return;
    const token = (acc.mclcAuth as { access_token?: string } | undefined)?.access_token;
    if (!token && !acc.refreshToken) return;
    try {
      const up = await window.obsidianAPI.tools.uploadMicrosoftSkin({
        accessToken: token,
        refreshToken: acc.refreshToken,
        dataUrl: skinUrl,
        variant: skinVariant
      });
      if (msCape) {
        await activateMicrosoftCape({
          accessToken: token,
          refreshToken: acc.refreshToken,
          capeId: msCape
        });
      } else if (capeIdVal === 'none') {
        await activateMicrosoftCape({
          accessToken: token,
          refreshToken: acc.refreshToken,
          capeId: ''
        });
      }
      if (!up.ok) {
        toast.warning(up.error || 'Microsoft skin sync warning');
      }
    } catch {
      // non-fatal, launch will retry
    }
  };

  const saveCurrentSkin = async () => {
    const url = getPngDataUrl();
    onSaveSkin({ name: skinName || 'Reit Skin', dataUrl: url, model, source: 'editor' });
    if (activeAccount) {
      onApplySkinToAccount(activeAccount.id, url, skinName, selectedCape, model, capeDataUrl, msCapeId);
      if (activeAccount.type === 'microsoft') {
        void syncMicrosoftSkinAndCape(activeAccount, url, model, selectedCape, msCapeId);
      }
    }
    setDirty(false);
    toast.success(t(lang, 'skinSavedApplied'));
  };

  const saveCurrentCape = async () => {
    const cUrl = getCapePngDataUrl();
    if (!cUrl) return;
    const cleanName = capeName.trim() || 'Custom Cape';
    onSaveCape?.({ name: cleanName, dataUrl: cUrl, source: 'custom' });
    const cid = `custom:${cleanName}`;
    setSelectedCape(cid);
    setCapeDataUrl(cUrl);
    setMsCapeId(undefined);
    setRotY(180);
    setRotX(10);
    if (activeAccount) {
      const nextSkinForAcc = dirty ? getPngDataUrl() : (activeAccount.skinDataUrl ?? '');
      onApplySkinToAccount(activeAccount.id, nextSkinForAcc, activeAccount.skinName || skinName, cid, activeAccount.skinModel || model, cUrl, undefined);
    }
    toast.success(
      tr(lang, {
        ru: `Плащ «${cleanName}» сохранён в библиотеку и выбран!`,
        uk: `Плащ «${cleanName}» збережено в бібліотеку та вибрано!`,
        en: `Cape "${cleanName}" saved to library and applied!`
      })
    );
  };

  const handleImportFromMicrosoft = async () => {
    const msAcc = accounts.find((a) => a.type === 'microsoft');
    const accessToken = (msAcc?.mclcAuth as { access_token?: string } | undefined)?.access_token;
    if (!msAcc || (!accessToken && !msAcc.refreshToken)) {
      toast.warning(t(lang, 'skinMsNeedAccount'));
      return;
    }
    setImportingMs(true);
    try {
      const res = await fetchMicrosoftSkinAndCapes({
        accessToken,
        refreshToken: msAcc.refreshToken
      });
      if (!res.ok) {
        toast.error(res.error || 'Microsoft profile error');
        return;
      }
      let nextSkinUrl = getPngDataUrl();
      let nextModel = model;
      let nextSkinTitle = res.name || skinName;
      const importedSkinsList = Array.isArray(res.skins) && res.skins.length > 0
        ? res.skins
        : res.skin?.dataUrl
          ? [{ name: res.name || msAcc.username || 'Microsoft Skin', dataUrl: res.skin.dataUrl, model: res.skin.model || 'classic', active: true }]
          : [];
      let savedSkinsCount = 0;
      for (const skItem of importedSkinsList) {
        if (!skItem?.dataUrl) continue;
        onSaveSkin({
          name: skItem.name || res.name || msAcc.username || 'Microsoft Skin',
          dataUrl: skItem.dataUrl,
          model: skItem.model || 'classic',
          source: 'microsoft'
        });
        savedSkinsCount += 1;
      }
      if (importedSkinsList[0]?.dataUrl) {
        // Prefer loading a custom non-default skin into editor preview if multiple were found, else active skin
        const firstCustom = importedSkinsList.find((_s, idx) => idx > 0) || importedSkinsList[0];
        const chosenForPreview = res.skin?.dataUrl ? (importedSkinsList.length > 1 ? firstCustom : importedSkinsList[0]) : importedSkinsList[0];
        nextSkinUrl = res.skin?.dataUrl || chosenForPreview.dataUrl;
        nextModel = res.skin?.model || chosenForPreview.model || 'classic';
        nextSkinTitle = res.name || chosenForPreview.name || msAcc.username || 'Microsoft Skin';
        loadPngIntoEditor(nextSkinUrl, nextModel);
        setSkinName(nextSkinTitle);
        setDirty(false);
      }
      let activeCapeUrl = capeDataUrl;
      let activeCapeNameId = selectedCape;
      let nextMsCapeId = msCapeId;
      let savedCapesCount = 0;
      if (Array.isArray(res.capes)) {
        for (const c of res.capes) {
          if (c.dataUrl && onSaveCape) {
            onSaveCape({
              name: c.alias || 'Microsoft Cape',
              dataUrl: c.dataUrl,
              msCapeId: c.id,
              source: 'microsoft'
            });
            savedCapesCount += 1;
          }
          if (c.state === 'ACTIVE' && c.dataUrl) {
            activeCapeUrl = c.dataUrl;
            activeCapeNameId = `ms:${c.id}`;
            nextMsCapeId = c.id;
            setCapeDataUrl(c.dataUrl);
            setSelectedCape(activeCapeNameId);
            setMsCapeId(c.id);
            setCapeName(c.alias || 'Microsoft Cape');
            loadCapePngIntoCanvas(c.dataUrl);
          }
        }
      }
      onApplySkinToAccount(
        msAcc.id,
        nextSkinUrl,
        res.name || skinName,
        activeCapeNameId,
        nextModel,
        activeCapeUrl,
        nextMsCapeId
      );
      if (savedSkinsCount === 0 && savedCapesCount === 0) {
        toast.warning(
          tr(lang, {
            ru: 'Не удалось скачать текстуры с серверов Mojang',
            uk: 'Не вдалося завантажити текстури з серверів Mojang',
            en: 'Could not download textures from Mojang servers'
          })
        );
      } else {
        toast.success(
          tr(lang, {
            ru: `Загружено из Microsoft: ${savedSkinsCount} скин(ов) и ${savedCapesCount} плащ(ей) сохранены в библиотеку`,
            uk: `Завантажено з Microsoft: ${savedSkinsCount} скін(ів) і ${savedCapesCount} плащ(ів) збережено в бібліотеку`,
            en: `Imported from Microsoft: ${savedSkinsCount} skin(s) and ${savedCapesCount} cape(s) saved to library`
          })
        );
      }
    } finally {
      setImportingMs(false);
    }
  };

  const applyCustomCapeDataUrl = (fileName: string, dataUrl: string) => {
    const cleanName = fileName.replace(/\.png$/i, '') || 'Custom Cape';
    onSaveCape?.({ name: cleanName, dataUrl, source: 'custom' });
    setSelectedCape(`custom:${cleanName}`);
    setCapeName(cleanName);
    setCapeDataUrl(dataUrl);
    setMsCapeId(undefined);
    loadCapePngIntoCanvas(dataUrl);
    setRotY(180);
    setRotX(10);
    if (activeAccount) {
      onApplySkinToAccount(
        activeAccount.id,
        activeAccount.skinDataUrl ?? getPngDataUrl(),
        activeAccount.skinName || skinName,
        `custom:${cleanName}`,
        activeAccount.skinModel || model,
        dataUrl,
        undefined
      );
    }
    toast.success(
      tr(lang, {
        ru: `Плащ «${cleanName}» добавлен в библиотеку`,
        uk: `Плащ «${cleanName}» додано в бібліотеку`,
        en: `Cape "${cleanName}" added to library`
      })
    );
  };

  const handleUploadCapePng = async () => {
    if (window.obsidianAPI?.system?.pickSkin) {
      const res = await window.obsidianAPI.system.pickSkin();
      if (res?.dataUrl) {
        applyCustomCapeDataUrl(res.fileName, res.dataUrl);
      }
      return;
    }
    capeInputRef.current?.click();
  };

  const guardUnsaved = (label: string, run: () => void) => {
    if (!dirty) {
      run();
      return;
    }
    setPendingSwitch({ label, run });
  };

  const handleImportPng = () => {
    guardUnsaved('PNG', async () => {
      if (window.obsidianAPI?.system?.pickSkin) {
        const res = await window.obsidianAPI.system.pickSkin();
        if (res?.dataUrl) {
          loadPngIntoEditor(res.dataUrl);
          setSkinName(res.fileName.replace(/\.png$/i, ''));
          setDirty(false);
          toast.success(lang === 'ru' ? 'Скин загружен из PNG' : lang === 'uk' ? 'Скін завантажено з PNG' : 'PNG skin loaded');
        }
        return;
      }
      fileInputRef.current?.click();
    });
  };

  const applyTemplateImmediate = (tpl: SkinTemplateSpec) => {
    const ctx = backingRef.current?.getContext('2d');
    if (!ctx) return;
    pushHistory('skin');
    setModel(tpl.model);
    setSkinName(tpl.name);
    if (tpl.id === 'reit') {
      paintTemplateSkin(ctx, tpl);
      setDirty(false);
      renderCanvas();
      return;
    }
    const img = new window.Image();
    img.onload = () => {
      ctx.clearRect(0, 0, 64, 64);
      ctx.drawImage(img, 0, 0, 64, 64);
      setDirty(false);
      renderCanvas();
    };
    img.onerror = () => {
      paintTemplateSkin(ctx, tpl);
      setDirty(false);
      renderCanvas();
    };
    img.src = `./skins/${tpl.id}.png`;
  };

  const handleApplyTemplate = (tpl: SkinTemplateSpec) => {
    guardUnsaved(tpl.name, () => applyTemplateImmediate(tpl));
  };

  const handleUploadMicrosoft = async () => {
    const msAcc = accounts.find((a) => a.type === 'microsoft');
    const token = (msAcc?.mclcAuth as { access_token?: string } | undefined)?.access_token;
    if (!msAcc || (!token && !msAcc.refreshToken) || !window.obsidianAPI?.tools) {
      toast.warning(t(lang, 'skinMsNeedAccount'));
      return;
    }
    setSyncingMs(true);
    try {
      const dataUrl = getPngDataUrl();
      const res = await window.obsidianAPI.tools.uploadMicrosoftSkin({
        accessToken: token,
        refreshToken: msAcc.refreshToken,
        dataUrl,
        variant: model
      });
      if (res.ok) {
        onApplySkinToAccount(msAcc.id, dataUrl, skinName, selectedCape, model, capeDataUrl, msCapeId);
        if (msCapeId) {
          await activateMicrosoftCape({
            accessToken: token,
            refreshToken: msAcc.refreshToken,
            capeId: msCapeId
          });
        }
        toast.success(t(lang, 'skinMsSynced'));
      } else {
        toast.error(res.error || 'Microsoft upload failed');
      }
    } finally {
      setSyncingMs(false);
    }
  };

  const handlePublishPublicSkin = async () => {
    if (!window.obsidianAPI?.tools?.publishPublicSkin) return;
    setPublishingPublic(true);
    try {
      const res = await window.obsidianAPI.tools.publishPublicSkin({
        dataUrl: getPngDataUrl(),
        variant: model
      });
      if (!res.ok || !res.skinCommand) {
        toast.error(res.error || 'Public skin upload failed');
        return;
      }
      try {
        await navigator.clipboard.writeText(res.skinCommand);
      } catch {
        // clipboard fallback ignored
      }
      toast.success(
        tr(lang, {
          ru: `Скопировано: ${res.skinCommand} — вставьте на сервере, чтобы скин видели игроки с любых лаунчеров!`,
          uk: `Скопійовано: ${res.skinCommand} — вставте на сервері, щоб скін бачили гравці з будь-яких лаунчерів!`,
          en: `Copied: ${res.skinCommand} — run it on any SkinsRestorer server so all launchers see your skin!`
        })
      );
    } finally {
      setPublishingPublic(false);
    }
  };

  const capeObj = FREE_CAPES.find((c) => c.id === selectedCape);
  const unit = compact ? 4.35 : 5.5;

  return (
    <div className={compact ? '' : 'view-container'}>
      <input
        ref={fileInputRef}
        type="file"
        accept="image/png"
        style={{ display: 'none' }}
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (!f || f.type !== 'image/png') return;
          const reader = new FileReader();
          reader.onload = () => {
            if (typeof reader.result === 'string' && /^data:image\/png;base64,/i.test(reader.result)) {
              loadPngIntoEditor(reader.result);
              setSkinName(f.name.replace(/\.png$/i, ''));
            }
          };
          reader.readAsDataURL(f);
          e.target.value = '';
        }}
      />
      <input
        ref={capeInputRef}
        type="file"
        accept="image/png"
        style={{ display: 'none' }}
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (!f || f.type !== 'image/png') return;
          const reader = new FileReader();
          reader.onload = () => {
            if (typeof reader.result === 'string' && /^data:image\/png;base64,/i.test(reader.result)) {
              applyCustomCapeDataUrl(f.name, reader.result);
            }
          };
          reader.readAsDataURL(f);
          e.target.value = '';
        }}
      />

      {!compact && (
        <div className="page-header">
          <div className="page-title-group">
            <h1 className="page-title">{t(lang, 'navSkins')}</h1>
            <p className="page-subtitle">{t(lang, 'skinsSubtitle')}</p>
          </div>
          <div className="page-actions" style={{ flexWrap: 'wrap' }}>
            <button type="button" className="btn btn-secondary" disabled={importingMs} onClick={handleImportFromMicrosoft}>
              <Shield size={14} style={{ color: 'var(--lime)' }} />
              <span>
                {importingMs
                  ? '…'
                  : tr(lang, { ru: 'Из Microsoft', uk: 'З Microsoft', en: 'From Microsoft' })}
              </span>
            </button>
            <button type="button" className="btn btn-secondary" onClick={handleImportPng}>
              <Upload size={14} />
              <span>{tr(lang, { ru: 'Скин PNG', uk: 'Скін PNG', en: 'Upload PNG' })}</span>
            </button>
            <button type="button" className="btn btn-secondary" onClick={handleUploadCapePng}>
              <Plus size={14} />
              <span>{tr(lang, { ru: 'Плащ PNG', uk: 'Плащ PNG', en: 'Cape PNG' })}</span>
            </button>
            <button
              type="button"
              className="btn btn-lime-soft"
              onClick={isCapeMode ? saveCurrentCape : saveCurrentSkin}
            >
              <Save size={14} />
              <span>
                {isCapeMode
                  ? tr(lang, { ru: 'Сохранить плащ', uk: 'Зберегти плащ', en: 'Save Cape' })
                  : t(lang, 'saveAndApplySkin')}
              </span>
            </button>
          </div>
        </div>
      )}

      {!compact && (
        <div className="segmented" style={{ alignSelf: 'flex-start' }}>
          <button
            type="button"
            className={`seg-btn ${viewTab === 'skin' ? 'active' : ''}`}
            onClick={() => {
              setViewTab('skin');
              setRotY(-24);
              setRotX(12);
            }}
          >
            {tr(lang, { ru: 'Редактор скина (64×64)', uk: 'Редактор скіна (64×64)', en: 'Skin Editor (64×64)' })}
          </button>
          <button
            type="button"
            className={`seg-btn ${viewTab === 'cape' ? 'active' : ''}`}
            onClick={() => {
              setViewTab('cape');
              setRotY(180);
              setRotX(10);
            }}
          >
            {tr(lang, { ru: 'Рисовать плащ (64×32)', uk: 'Малювати плащ (64×32)', en: 'Paint Cape (64×32)' })}
          </button>
          <button
            type="button"
            className={`seg-btn ${viewTab === 'library' ? 'active' : ''}`}
            onClick={() => setViewTab('library')}
          >
            {tr(lang, {
              ru: `Библиотека (${savedSkins.length + savedCapes.length})`,
              uk: `Бібліотека (${savedSkins.length + savedCapes.length})`,
              en: `Library (${savedSkins.length + savedCapes.length})`
            })}
          </button>
        </div>
      )}

      {/* Templates Bar (Skins in skin/compact mode, Capes in cape mode) */}
      {(compact || viewTab !== 'library') && (
      <section className="panel" style={{ padding: compact ? '10px 12px' : '12px 16px' }}>
        {!isCapeMode ? (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
            <span className="panel-meta" style={{ fontSize: 12, marginRight: 4 }}>
              {lang === 'uk' ? 'Заготовки:' : lang === 'ru' ? 'Заготовки:' : 'Templates:'}
            </span>
            {SKIN_TEMPLATES.map((tpl) => (
              <button
                key={tpl.id}
                type="button"
                className={`seg-btn ${skinName === tpl.name ? 'active' : ''}`}
                style={{
                  height: 26,
                  padding: '0 9px',
                  fontSize: 12,
                  border: skinName === tpl.name ? '1px solid var(--lime-border)' : '1px solid var(--border-subtle)',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 5
                }}
                onClick={() => handleApplyTemplate(tpl)}
              >
                <span
                  style={{
                    width: 8,
                    height: 8,
                    borderRadius: 2,
                    backgroundColor: tpl.shirt,
                    display: 'inline-block'
                  }}
                />
                <span>{tpl.name}</span>
              </button>
            ))}
          </div>

          {compact && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              <button
                type="button"
                className="btn btn-secondary"
                style={{ height: 28, fontSize: 12 }}
                disabled={importingMs}
                onClick={handleImportFromMicrosoft}
              >
                <Shield size={13} style={{ color: 'var(--lime)' }} />
                <span>
                  {importingMs
                    ? '…'
                    : tr(lang, { ru: 'Из Microsoft', uk: 'З Microsoft', en: 'From Microsoft' })}
                </span>
              </button>
              <button type="button" className="btn btn-secondary" style={{ height: 28, fontSize: 12 }} onClick={handleImportPng}>
                <Upload size={13} />
                <span>{tr(lang, { ru: 'Скин PNG', uk: 'Скін PNG', en: 'Upload PNG' })}</span>
              </button>
            </div>
          )}
        </div>
        ) : (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
            <span className="panel-meta" style={{ fontSize: 12, marginRight: 4 }}>
              {tr(lang, { ru: 'Основа плаща:', uk: 'Основа плаща:', en: 'Cape base:' })}
            </span>
            <button
              type="button"
              className="seg-btn"
              style={{ height: 26, padding: '0 9px', fontSize: 12, border: '1px solid var(--border-subtle)' }}
              onClick={() => {
                const blankUrl = getPresetCapeDataUrl('#181424', '#12101A');
                loadCapePngIntoCanvas(blankUrl);
                setCapeDataUrl(blankUrl);
                setCapeName('My Cape');
                setSelectedCape('custom-drawn');
                setMsCapeId(undefined);
              }}
            >
              {tr(lang, { ru: 'Чистый', uk: 'Чистий', en: 'Blank' })}
            </button>
            {FREE_CAPES.filter((c) => c.id !== 'none').map((c) => (
              <button
                key={c.id}
                type="button"
                className="seg-btn"
                style={{
                  height: 26,
                  padding: '0 9px',
                  fontSize: 12,
                  border: '1px solid var(--border-subtle)',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 5
                }}
                onClick={() => {
                  const pUrl = getPresetCapeDataUrl(c.c1, c.c2);
                  loadCapePngIntoCanvas(pUrl);
                  setCapeDataUrl(pUrl);
                  setCapeName(c.name);
                  setSelectedCape(c.id);
                  setMsCapeId(undefined);
                }}
              >
                <span style={{ width: 8, height: 10, borderRadius: 2, background: `linear-gradient(${c.c1}, ${c.c2})` }} />
                <span>{c.name}</span>
              </button>
            ))}
          </div>
          <span className="panel-meta" style={{ fontSize: 11 }}>
            {tr(lang, {
              ru: 'Рисуйте прямо по 64×32 текстуре — изменения видны на спине справа',
              uk: 'Малюйте прямо по 64×32 текстурі — зміни видно на спині праворуч',
              en: 'Paint directly on the 64×32 cape UV — updates live in 3D'
            })}
          </span>
        </div>
        )}

        {pendingSwitch && (
          <div
            className="empty-state-box"
            style={{
              marginTop: 10,
              padding: '10px 12px',
              borderColor: 'var(--lime-border)',
              display: 'flex',
              flexDirection: 'row',
              flexWrap: 'wrap',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: 10
            }}
          >
            <span style={{ fontSize: 13, fontWeight: 500 }}>
              {lang === 'uk'
                ? `Є незбережені зміни у скіні. Зберегти перед переходом на «${pendingSwitch.label}»?`
                : lang === 'ru'
                  ? `Есть несохранённые изменения в скине. Сохранить перед переходом на «${pendingSwitch.label}»?`
                  : `You have unsaved changes. Save before switching to "${pendingSwitch.label}"?`}
            </span>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              <button
                type="button"
                className="btn btn-lime-soft"
                style={{ height: 30, fontSize: 12 }}
                onClick={() => {
                  const fn = pendingSwitch.run;
                  saveCurrentSkin();
                  setPendingSwitch(null);
                  fn();
                }}
              >
                <Save size={13} />
                <span>{lang === 'uk' ? 'Зберегти і змінити' : lang === 'ru' ? 'Сохранить и сменить' : 'Save & Switch'}</span>
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                style={{ height: 30, fontSize: 12 }}
                onClick={() => {
                  const fn = pendingSwitch.run;
                  setDirty(false);
                  setPendingSwitch(null);
                  fn();
                }}
              >
                <span>{lang === 'uk' ? 'Без збереження' : lang === 'ru' ? 'Сменить без сохранения' : 'Discard'}</span>
              </button>
              <button
                type="button"
                className="btn btn-ghost"
                style={{ height: 30, fontSize: 12 }}
                onClick={() => setPendingSwitch(null)}
              >
                <span>{t(lang, 'cancelLaunch')}</span>
              </button>
            </div>
          </div>
        )}
      </section>
      )}

      {(compact || viewTab !== 'library') && (
      <div className="skin-editor-grid">
        {/* Left: NovaSkin-style 2D UV Canvas + Layer Toggle + Tools */}
        <section className="panel" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, justifyContent: 'space-between', alignItems: 'center' }}>
            {isCapeMode ? (
              <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                {(Object.keys(CAPE_REGIONS) as CapeRegion[]).map((cr) => (
                  <button
                    key={cr}
                    type="button"
                    className={`seg-btn ${capeRegion === cr ? 'active' : ''}`}
                    style={{ height: 27, fontSize: 12, border: '1px solid var(--border-subtle)' }}
                    onClick={() => setCapeRegion(cr)}
                  >
                    {tr(lang, { ru: CAPE_REGIONS[cr].labelRu, uk: CAPE_REGIONS[cr].labelUk, en: CAPE_REGIONS[cr].labelEn })}
                  </button>
                ))}
              </div>
            ) : (
            <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
              {(Object.keys(REGIONS) as Region[]).map((r) => (
                <button
                  key={r}
                  type="button"
                  className={`seg-btn ${region === r ? 'active' : ''}`}
                  style={{ height: 27, fontSize: 12, border: '1px solid var(--border-subtle)' }}
                  onClick={() => setRegion(r)}
                >
                  {lang === 'uk' ? REGIONS[r].labelUk : lang === 'ru' ? REGIONS[r].labelRu : REGIONS[r].labelEn}
                </button>
              ))}
            </div>
            )}

            {!isCapeMode && region !== 'full' && (
              <div className="segmented" style={{ padding: 2 }}>
                <button
                  type="button"
                  className={`seg-btn ${skinLayer === 'base' ? 'active' : ''}`}
                  style={{ height: 24, fontSize: 11, padding: '0 8px' }}
                  onClick={() => setSkinLayer('base')}
                >
                  {lang === 'uk' ? 'Основний' : lang === 'ru' ? 'Основной' : 'Base'}
                </button>
                <button
                  type="button"
                  className={`seg-btn ${skinLayer === 'overlay' ? 'active' : ''}`}
                  style={{ height: 24, fontSize: 11, padding: '0 8px' }}
                  onClick={() => setSkinLayer('overlay')}
                >
                  <Layers size={11} style={{ marginRight: 4 }} />
                  {lang === 'uk' ? '2-й шар' : lang === 'ru' ? '2-й слой' : 'Overlay'}
                </button>
              </div>
            )}
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, justifyContent: 'space-between', alignItems: 'center' }}>
            <div style={{ display: 'flex', gap: 4 }}>
              <button
                type="button"
                className={`btn ${tool === 'pencil' ? 'btn-primary' : 'btn-secondary'}`}
                style={{ height: 30, padding: '0 9px' }}
                onClick={() => setTool('pencil')}
                title="Pencil"
              >
                <Pencil size={13} />
              </button>
              <button
                type="button"
                className={`btn ${tool === 'eraser' ? 'btn-primary' : 'btn-secondary'}`}
                style={{ height: 30, padding: '0 9px' }}
                onClick={() => setTool('eraser')}
                title="Eraser"
              >
                <Eraser size={13} />
              </button>
              <button
                type="button"
                className={`btn ${tool === 'eyedropper' ? 'btn-primary' : 'btn-secondary'}`}
                style={{ height: 30, padding: '0 9px' }}
                onClick={() => setTool('eyedropper')}
                title="Eyedropper"
              >
                <Pipette size={13} />
              </button>
              <button
                type="button"
                className={`btn ${tool === 'fill' ? 'btn-primary' : 'btn-secondary'}`}
                style={{ height: 30, padding: '0 9px' }}
                onClick={() => setTool('fill')}
                title="Bucket Fill"
              >
                <PaintBucket size={13} />
              </button>
              <button
                type="button"
                className={`btn ${mirrorX ? 'btn-lime-soft' : 'btn-secondary'}`}
                style={{ height: 30, padding: '0 9px' }}
                onClick={() => setMirrorX((v) => !v)}
                title="Mirror X"
              >
                <FlipHorizontal2 size={13} />
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                style={{ height: 30, padding: '0 9px' }}
                onClick={handleUndo}
                disabled={isCapeMode ? capeHistory.length === 0 : history.length === 0}
                title="Undo"
              >
                <RotateCcw size={13} />
              </button>
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
              <input
                type="color"
                value={color}
                onChange={(e) => setColor(e.target.value)}
                style={{ width: 28, height: 26, border: 'none', background: 'none', cursor: 'pointer' }}
              />
              {SWATCHES.slice(0, 8).map((sw) => (
                <button
                  key={sw}
                  type="button"
                  onClick={() => setColor(sw)}
                  style={{
                    width: 18,
                    height: 18,
                    borderRadius: 4,
                    backgroundColor: sw,
                    border: color.toLowerCase() === sw.toLowerCase() ? '2px solid #fff' : '1px solid var(--border-strong)'
                  }}
                />
              ))}
            </div>
          </div>

          <div className="skin-canvas-wrap">
            <canvas
              ref={editorRef}
              width={isCapeMode ? (capeRegion === 'uvAll' ? 308 : 220) : 320}
              height={
                isCapeMode
                  ? capeRegion === 'uvAll'
                    ? 238
                    : 352
                  : region === 'full'
                    ? 280
                    : Math.round((320 * activeBox.h) / activeBox.w)
              }
              className="skin-pixel-canvas"
              onPointerDown={(e) => {
                (e.currentTarget as HTMLCanvasElement).setPointerCapture(e.pointerId);
                drawingRef.current = true;
                lastPixelRef.current = null;
                applyAtEvent(e, true);
              }}
              onPointerMove={(e) => {
                if (drawingRef.current && tool !== 'fill') applyAtEvent(e, false);
              }}
              onPointerUp={() => {
                drawingRef.current = false;
                lastPixelRef.current = null;
                flush3DRefresh();
              }}
              onPointerCancel={() => {
                drawingRef.current = false;
                lastPixelRef.current = null;
                flush3DRefresh();
              }}
            />
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
            {SWATCHES.slice(8).map((sw) => (
              <button
                key={sw}
                type="button"
                onClick={() => setColor(sw)}
                style={{
                  width: 20,
                  height: 20,
                  borderRadius: 4,
                  backgroundColor: sw,
                  border: color.toLowerCase() === sw.toLowerCase() ? '2px solid #fff' : '1px solid var(--border-strong)'
                }}
              />
            ))}
            <span className="panel-meta" style={{ fontSize: 11, marginLeft: 'auto' }}>
              {lang === 'uk' ? '3D перегляд праворуч — крути мишкою' : lang === 'ru' ? '3D превью справа — крути мышкой' : 'Drag 3D preview to orbit'}
            </span>
          </div>
        </section>

        {/* Right: True Interactive 3D Minecraft Skin Preview + Capes + Sync */}
        <section className="panel" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
            <div className="panel-title">3D {t(lang, 'skinPreview')}</div>
            <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn btn-secondary"
                style={{ height: 26, padding: '0 8px', fontSize: 11 }}
                onClick={() => {
                  setRotY(0);
                  setRotX(6);
                }}
              >
                {lang === 'ru' ? 'Спереди' : lang === 'uk' ? 'Спереду' : 'Front'}
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                style={{ height: 26, padding: '0 8px', fontSize: 11 }}
                onClick={() => {
                  setRotY(-30);
                  setRotX(14);
                }}
              >
                3/4
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                style={{ height: 26, padding: '0 8px', fontSize: 11 }}
                onClick={() => {
                  setRotY(180);
                  setRotX(8);
                }}
              >
                {lang === 'ru' ? 'Сзади / Плащ' : lang === 'uk' ? 'Ззаду / Плащ' : 'Back / Cape'}
              </button>
              <button
                type="button"
                className={`btn ${walking ? 'btn-lime-soft' : 'btn-secondary'}`}
                style={{ height: 26, padding: '0 8px', fontSize: 11 }}
                onClick={() => setWalking((w) => !w)}
                title="Walk / Idle"
              >
                {walking ? <Square size={10} /> : <Play size={10} />}
                <span>
                  {walking
                    ? tr(lang, { ru: 'Стоп', uk: 'Стоп', en: 'Idle' })
                    : tr(lang, { ru: 'Идти', uk: 'Йти', en: 'Walk' })}
                </span>
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                style={{ height: 26, padding: '0 7px' }}
                onClick={() => setZoom3D((z) => Math.max(0.7, +(z - 0.12).toFixed(2)))}
                title="Zoom out"
              >
                <ZoomOut size={12} />
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                style={{ height: 26, padding: '0 7px' }}
                onClick={() => setZoom3D((z) => Math.min(1.45, +(z + 0.12).toFixed(2)))}
                title="Zoom in"
              >
                <ZoomIn size={12} />
              </button>
            </div>
          </div>

          {/* 3D Interactive Stage */}
          <div
            className={`skin-stage skin-stage-3d ${walking ? 'walking' : ''}`}
            style={{
              minHeight: compact ? 220 : 256,
              cursor: 'grab',
              userSelect: 'none',
              touchAction: 'none',
              position: 'relative',
              overflow: 'hidden'
            }}
            onPointerDown={(e) => {
              (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
              dragRef.current = { x: e.clientX, y: e.clientY, rx: rotX, ry: rotY };
              if (stageTransformRef.current) {
                stageTransformRef.current.style.transition = 'none';
              }
            }}
            onPointerMove={(e) => {
              if (!dragRef.current) return;
              const dx = e.clientX - dragRef.current.x;
              const dy = e.clientY - dragRef.current.y;
              const nextRy = dragRef.current.ry + dx * 0.7;
              const nextRx = Math.max(-70, Math.min(70, dragRef.current.rx - dy * 0.55));
              dragAnglesRef.current = { rx: nextRx, ry: nextRy };
              if (stageTransformRef.current) {
                stageTransformRef.current.style.transform = `translate3d(0, ${-2 * unit}px, 0) scale(${zoom3D}) rotateX(${-nextRx}deg) rotateY(${nextRy}deg)`;
              }
            }}
            onPointerUp={() => {
              if (!dragRef.current) return;
              dragRef.current = null;
              if (stageTransformRef.current) {
                stageTransformRef.current.style.transition = 'transform 120ms ease-out';
              }
              setRotY(dragAnglesRef.current.ry);
              setRotX(dragAnglesRef.current.rx);
            }}
            onPointerCancel={() => {
              if (!dragRef.current) return;
              dragRef.current = null;
              setRotY(dragAnglesRef.current.ry);
              setRotX(dragAnglesRef.current.rx);
            }}
          >
            {textures && (
              <div
                style={{
                  perspective: 900,
                  width: '100%',
                  height: compact ? 228 : 254,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  isolation: 'isolate'
                }}
              >
                <div
                  ref={stageTransformRef}
                  style={{
                    position: 'relative',
                    width: 0,
                    height: 0,
                    transformStyle: 'preserve-3d',
                    transform: `translate3d(0, ${-2 * unit}px, 0) scale(${zoom3D}) rotateX(${-rotX}deg) rotateY(${rotY}deg)`,
                    transition: dragRef.current ? 'none' : 'transform 120ms ease-out'
                  }}
                >
                  {/* Head */}
                  {showParts.head && (
                    <SkinCuboid
                      W={8}
                      H={8}
                      D={8}
                      unit={unit}
                      faces={textures.headBase}
                      style={{
                        transform: `translate3d(0, ${-10 * unit}px, 0)`
                      }}
                    >
                      {showParts.overlay && (
                        <SkinCuboid W={8} H={8} D={8} unit={unit} faces={textures.headOver} scale={1.08} />
                      )}
                    </SkinCuboid>
                  )}

                  {/* Body */}
                  {showParts.body && (
                    <SkinCuboid W={8} H={12} D={4} unit={unit} faces={textures.bodyBase}>
                      {showParts.overlay && (
                        <SkinCuboid W={8} H={12} D={4} unit={unit} faces={textures.bodyOver} scale={1.06} />
                      )}
                    </SkinCuboid>
                  )}

                  {/* Right Arm (screen-left on front view) */}
                  {showParts.arms && (
                    <SkinCuboid
                      W={armW}
                      H={12}
                      D={4}
                      unit={unit}
                      faces={textures.rArmBase}
                      className="skin-limb-a"
                      style={
                        {
                          transformOrigin: `50% ${-4 * unit}px`,
                          '--lx': `${-(4 + armW / 2) * unit}px`,
                          '--ly': '0px',
                          transform: `translate3d(${-(4 + armW / 2) * unit}px, 0, 0)`
                        } as React.CSSProperties
                      }
                    >
                      {showParts.overlay && (
                        <SkinCuboid W={armW} H={12} D={4} unit={unit} faces={textures.rArmOver} scale={1.07} />
                      )}
                    </SkinCuboid>
                  )}

                  {/* Left Arm */}
                  {showParts.arms && (
                    <SkinCuboid
                      W={armW}
                      H={12}
                      D={4}
                      unit={unit}
                      faces={textures.lArmBase}
                      className="skin-limb-b"
                      style={
                        {
                          transformOrigin: `50% ${-4 * unit}px`,
                          '--lx': `${(4 + armW / 2) * unit}px`,
                          '--ly': '0px',
                          transform: `translate3d(${(4 + armW / 2) * unit}px, 0, 0)`
                        } as React.CSSProperties
                      }
                    >
                      {showParts.overlay && (
                        <SkinCuboid W={armW} H={12} D={4} unit={unit} faces={textures.lArmOver} scale={1.07} />
                      )}
                    </SkinCuboid>
                  )}

                  {/* Right Leg */}
                  {showParts.legs && (
                    <SkinCuboid
                      W={4}
                      H={12}
                      D={4}
                      unit={unit}
                      faces={textures.rLegBase}
                      className="skin-limb-b"
                      style={
                        {
                          transformOrigin: `50% ${-5 * unit}px`,
                          '--lx': `${-2 * unit}px`,
                          '--ly': `${12 * unit}px`,
                          transform: `translate3d(${-2 * unit}px, ${12 * unit}px, 0)`
                        } as React.CSSProperties
                      }
                    >
                      {showParts.overlay && (
                        <SkinCuboid W={4} H={12} D={4} unit={unit} faces={textures.rLegOver} scale={1.06} />
                      )}
                    </SkinCuboid>
                  )}

                  {/* Left Leg */}
                  {showParts.legs && (
                    <SkinCuboid
                      W={4}
                      H={12}
                      D={4}
                      unit={unit}
                      faces={textures.lLegBase}
                      className="skin-limb-a"
                      style={
                        {
                          transformOrigin: `50% ${-5 * unit}px`,
                          '--lx': `${2 * unit}px`,
                          '--ly': `${12 * unit}px`,
                          transform: `translate3d(${2 * unit}px, ${12 * unit}px, 0)`
                        } as React.CSSProperties
                      }
                    >
                      {showParts.overlay && (
                        <SkinCuboid W={4} H={12} D={4} unit={unit} faces={textures.lLegOver} scale={1.06} />
                      )}
                    </SkinCuboid>
                  )}

                  {/* 3D Cape */}
                  {(selectedCape !== 'none' || capeFaces) && (
                    <SkinCuboid
                      W={10}
                      H={16}
                      D={0.9}
                      unit={unit}
                      faces={capeFaces || undefined}
                      gradient={capeFaces ? undefined : capeObj ? [capeObj.c1, capeObj.c2] : ['#8ACE00', '#15121e']}
                      style={{
                        transformOrigin: '50% 0%',
                        transform: `translate3d(0, ${2 * unit}px, ${-2.45 * unit}px) rotateX(-10deg)`
                      }}
                    />
                  )}
                </div>
              </div>
            )}
          </div>

          {/* NovaSkin-style Body Parts Visibility Row */}
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, alignItems: 'center' }}>
            <Eye size={13} style={{ color: 'var(--ink-muted)' }} />
            {(
              [
                { k: 'head', label: lang === 'uk' ? 'Голова' : lang === 'ru' ? 'Голова' : 'Head' },
                { k: 'body', label: lang === 'uk' ? 'Торс' : lang === 'ru' ? 'Торс' : 'Body' },
                { k: 'arms', label: lang === 'uk' ? 'Руки' : lang === 'ru' ? 'Руки' : 'Arms' },
                { k: 'legs', label: lang === 'uk' ? 'Ноги' : lang === 'ru' ? 'Ноги' : 'Legs' },
                { k: 'overlay', label: lang === 'uk' ? '2-й шар' : lang === 'ru' ? '2-й слой' : 'Overlay' }
              ] as { k: keyof typeof showParts; label: string }[]
            ).map((pt) => (
              <button
                key={pt.k}
                type="button"
                className={`seg-btn ${showParts[pt.k] ? 'active' : ''}`}
                style={{
                  height: 24,
                  padding: '0 8px',
                  fontSize: 11,
                  border: showParts[pt.k] ? '1px solid var(--accent-border)' : '1px solid var(--border-subtle)'
                }}
                onClick={() => setShowParts((prev) => ({ ...prev, [pt.k]: !prev[pt.k] }))}
              >
                {pt.label}
              </button>
            ))}
          </div>

          <div className="field-row">
            <input
              className="input"
              value={isCapeMode ? capeName : skinName}
              onChange={(e) => (isCapeMode ? setCapeName(e.target.value) : setSkinName(e.target.value))}
              placeholder={
                isCapeMode
                  ? tr(lang, { ru: 'Название плаща', uk: 'Назва плаща', en: 'Cape name' })
                  : t(lang, 'skinNamePlaceholder')
              }
            />
            <select
              className="select"
              style={{ width: 124 }}
              value={model}
              onChange={(e) => setModel(e.target.value as 'classic' | 'slim')}
            >
              <option value="classic">Steve (4px)</option>
              <option value="slim">Alex (3px)</option>
            </select>
          </div>

          <div className="field">
            <div className="field-label" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span>{t(lang, 'freeCapesLabel')}</span>
              <button
                type="button"
                className="btn btn-ghost"
                style={{ height: 22, padding: '0 6px', fontSize: 11 }}
                onClick={handleUploadCapePng}
              >
                <Plus size={11} />
                <span>{tr(lang, { ru: 'Свой плащ', uk: 'Свій плащ', en: 'Custom Cape' })}</span>
              </button>
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {FREE_CAPES.map((cape) => (
                <button
                  key={cape.id}
                  type="button"
                  className={`seg-btn ${selectedCape === cape.id ? 'active' : ''}`}
                  style={{
                    border: selectedCape === cape.id ? '1px solid var(--lime-border)' : '1px solid var(--border-subtle)',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6
                  }}
                  onClick={() => {
                    const nextCapeUrl = cape.id === 'none' ? null : getPresetCapeDataUrl(cape.c1, cape.c2);
                    setSelectedCape(cape.id);
                    setCapeDataUrl(nextCapeUrl);
                    setMsCapeId(undefined);
                    if (nextCapeUrl) loadCapePngIntoCanvas(nextCapeUrl);
                    setRotY(180);
                    setRotX(10);
                    if (activeAccount) {
                      onApplySkinToAccount(
                        activeAccount.id,
                        getPngDataUrl(),
                        skinName,
                        cape.id,
                        model,
                        nextCapeUrl,
                        undefined
                      );
                      if (cape.id === 'none' && activeAccount.type === 'microsoft') {
                        void syncMicrosoftSkinAndCape(activeAccount, getPngDataUrl(), model, 'none', undefined);
                      }
                    }
                  }}
                >
                  <span
                    style={{
                      width: 10,
                      height: 14,
                      borderRadius: 2,
                      background: `linear-gradient(${cape.c1}, ${cape.c2})`,
                      display: 'inline-block'
                    }}
                  />
                  <span>{cape.name}</span>
                </button>
              ))}
            </div>
            <div className="panel-meta" style={{ fontSize: 11, marginTop: 4 }}>
              {tr(lang, {
                ru: 'В офлайн-режиме и Horizon показывается любой скин и плащ. На официальных серверах Microsoft (Hypixel и т. д.) видны все скины и официальные плащи Microsoft; свои плащи — на элитрах.',
                uk: 'У офлайн-режимі та Horizon показується будь-який скін і плащ. На офіційних серверах Microsoft видно всі скіни й офіційні плащі Microsoft; власні плащі — на елітрах.',
                en: 'Offline & Horizon render any skin and custom cape. Official Microsoft accounts sync skins & owned Mojang capes globally (custom capes render on Elytra).'
              })}
            </div>
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            <button
              type="button"
              className="btn btn-primary"
              onClick={isCapeMode ? saveCurrentCape : saveCurrentSkin}
            >
              <Plus size={14} />
              <span>
                {isCapeMode
                  ? tr(lang, { ru: 'Сохранить плащ в библиотеку', uk: 'Зберегти плащ у бібліотеку', en: 'Save Cape to Library' })
                  : t(lang, 'saveToLibrary')}
              </span>
            </button>

            <button
              type="button"
              className="btn btn-secondary"
              disabled={syncingMs}
              onClick={handleUploadMicrosoft}
            >
              <Upload size={14} style={{ color: 'var(--lime)' }} />
              <span>{t(lang, 'syncMicrosoftSkin')}</span>
            </button>

            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => {
                const ely = accounts.find((a) => a.type === 'elyby');
                const url = getPngDataUrl();
                if (ely) {
                  onApplySkinToAccount(ely.id, url, skinName, selectedCape, model, capeDataUrl, msCapeId);
                  toast.success(t(lang, 'skinSavedApplied'));
                }
                window.obsidianAPI?.system.openExternal('https://ely.by/skins');
              }}
            >
              <Palette size={14} />
              <span>{t(lang, 'syncElybySkin')}</span>
            </button>

            <button
              type="button"
              className="btn btn-secondary"
              disabled={publishingPublic}
              onClick={handlePublishPublicSkin}
            >
              <Cloud size={14} style={{ color: 'var(--violet-soft)' }} />
              <span>
                {publishingPublic
                  ? '...'
                  : tr(lang, {
                      ru: 'Для других лаунчеров (/skin)',
                      uk: 'Для інших лаунчерів (/skin)',
                      en: 'For All Launchers (/skin)'
                    })}
              </span>
            </button>

            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => {
                const url = isCapeMode ? getCapePngDataUrl() : getPngDataUrl();
                if (!url) return;
                const a = document.createElement('a');
                a.href = url;
                a.download = isCapeMode ? `${capeName || 'cape'}.png` : `${skinName || 'skin'}.png`;
                document.body.appendChild(a);
                a.click();
                a.remove();
              }}
            >
              <Download size={14} />
              <span>PNG</span>
            </button>
          </div>
        </section>
      </div>
      )}

      {/* Saved Skins Library */}
      {!compact && (
        <section className="panel">
          <div className="panel-header">
            <h2 className="panel-title">
              {t(lang, 'savedSkinsLibrary')} ({savedSkins.length})
            </h2>
            <span className="spec-chip" style={{ fontSize: 11 }}>
              <Cloud size={12} style={{ color: 'var(--lime)' }} />
              <span>
                {tr(lang, {
                  ru: 'Синхронизируется в облако Ree ID',
                  uk: 'Синхронізується в хмару Ree ID',
                  en: 'Synced to Ree ID Cloud'
                })}
              </span>
            </span>
          </div>
          {savedSkins.length === 0 ? (
            <div className="panel-meta">{t(lang, 'noSavedSkinsYet')}</div>
          ) : (
            <div className="builds-home-grid">
              {savedSkins.map((sk) => {
                const applied = activeAccount?.skinDataUrl === sk.dataUrl;
                return (
                  <div key={sk.id} className={`build-tile ${applied ? 'selected' : ''}`}>
                    <div
                      className="build-tile-main"
                      onClick={() => {
                        loadPngIntoEditor(sk.dataUrl, sk.model);
                        setSkinName(sk.name);
                        setDirty(false);
                        setViewTab('skin');
                      }}
                      style={{ cursor: 'pointer' }}
                    >
                      <SkinHeadAvatar skinDataUrl={sk.dataUrl} username={sk.name} size={34} />
                      <div style={{ minWidth: 0 }}>
                        <div className="instance-title">{sk.name}</div>
                        <div className="instance-sub">
                          {sk.model}
                          {sk.source ? ` · ${sk.source}` : ''}
                        </div>
                      </div>
                    </div>
                    <div className="build-tile-actions">
                      <button
                        type="button"
                        className="btn btn-secondary"
                        style={{ height: 30, fontSize: 12, color: 'var(--lime)' }}
                        onClick={() => {
                          if (!activeAccount) {
                            toast.warning(t(lang, 'obNeedAccount'));
                            return;
                          }
                          loadPngIntoEditor(sk.dataUrl, sk.model);
                          setSkinName(sk.name);
                          setDirty(false);
                          onApplySkinToAccount(
                            activeAccount.id,
                            sk.dataUrl,
                            sk.name,
                            selectedCape,
                            sk.model,
                            capeDataUrl,
                            msCapeId
                          );
                          if (activeAccount.type === 'microsoft') {
                            void syncMicrosoftSkinAndCape(activeAccount, sk.dataUrl, sk.model, selectedCape, msCapeId);
                          }
                          toast.success(t(lang, 'skinSavedApplied'));
                        }}
                      >
                        <Check size={13} />
                        <span>{t(lang, 'chooseAccount')}</span>
                      </button>
                      <button
                        type="button"
                        className="btn btn-danger-outline"
                        style={{ height: 30, padding: '0 8px' }}
                        onClick={() => onDeleteSavedSkin(sk.id)}
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Saved Capes Library */}
      {!compact && (
        <section className="panel">
          <div className="panel-header">
            <h2 className="panel-title">
              {tr(lang, {
                ru: `Библиотека плащей (${savedCapes.length})`,
                uk: `Бібліотека плащів (${savedCapes.length})`,
                en: `Saved Capes Library (${savedCapes.length})`
              })}
            </h2>
            <button type="button" className="btn btn-secondary" style={{ height: 30, fontSize: 12 }} onClick={() => { setViewTab('cape'); setRotY(180); setRotX(10); }}>
              <Pencil size={13} />
              <span>{tr(lang, { ru: 'Нарисовать плащ', uk: 'Намалювати плащ', en: 'Paint Cape' })}</span>
            </button>
            <button type="button" className="btn btn-secondary" style={{ height: 30, fontSize: 12 }} onClick={handleUploadCapePng}>
              <Plus size={13} />
              <span>{tr(lang, { ru: 'Добавить плащ (PNG)', uk: 'Додати плащ (PNG)', en: 'Add Cape PNG' })}</span>
            </button>
          </div>
          {savedCapes.length === 0 ? (
            <div className="panel-meta">
              {tr(lang, {
                ru: 'Загрузите плащ из Microsoft аккаунта или выберите собственный PNG-файл плаща 64×32.',
                uk: 'Завантажте плащ з Microsoft акаунта або оберіть власний PNG-файл плаща 64×32.',
                en: 'Import capes from your Microsoft account or upload a custom 64×32 PNG cape.'
              })}
            </div>
          ) : (
            <div className="builds-home-grid">
              {savedCapes.map((cp) => {
                const applied = activeAccount?.capeDataUrl === cp.dataUrl;
                return (
                  <div key={cp.id} className={`build-tile ${applied ? 'selected' : ''}`}>
                    <div
                      className="build-tile-main"
                      onClick={() => {
                        const cid = cp.msCapeId ? `ms:${cp.msCapeId}` : `saved:${cp.id}`;
                        setSelectedCape(cid);
                        setCapeName(cp.name);
                        setCapeDataUrl(cp.dataUrl);
                        setMsCapeId(cp.msCapeId);
                        loadCapePngIntoCanvas(cp.dataUrl);
                        setRotY(180);
                        setRotX(10);
                        setViewTab('cape');
                      }}
                      style={{ cursor: 'pointer' }}
                    >
                      <CapeThumb dataUrl={cp.dataUrl} alt={cp.name} />
                      <div style={{ minWidth: 0 }}>
                        <div className="instance-title">{cp.name}</div>
                        <div className="instance-sub">{cp.source || 'custom'}</div>
                      </div>
                    </div>
                    <div className="build-tile-actions">
                      <button
                        type="button"
                        className="btn btn-secondary"
                        style={{ height: 30, fontSize: 12, color: 'var(--lime)' }}
                        onClick={async () => {
                          if (!activeAccount) {
                            toast.warning(t(lang, 'obNeedAccount'));
                            return;
                          }
                          const cid = cp.msCapeId ? `ms:${cp.msCapeId}` : `saved:${cp.id}`;
                          setSelectedCape(cid);
                          setCapeDataUrl(cp.dataUrl);
                          setMsCapeId(cp.msCapeId);
                          setRotY(180);
                          setRotX(10);
                          onApplySkinToAccount(
                            activeAccount.id,
                            getPngDataUrl(),
                            skinName,
                            cid,
                            model,
                            cp.dataUrl,
                            cp.msCapeId
                          );
                          if (cp.msCapeId && activeAccount.type === 'microsoft') {
                            const token = (activeAccount.mclcAuth as { access_token?: string } | undefined)?.access_token;
                            await activateMicrosoftCape({
                              accessToken: token,
                              refreshToken: activeAccount.refreshToken,
                              capeId: cp.msCapeId
                            });
                          }
                          toast.success(t(lang, 'skinSavedApplied'));
                        }}
                      >
                        <Check size={13} />
                        <span>{t(lang, 'chooseAccount')}</span>
                      </button>
                      {onDeleteSavedCape && (
                        <button
                          type="button"
                          className="btn btn-danger-outline"
                          style={{ height: 30, padding: '0 8px' }}
                          onClick={() => onDeleteSavedCape(cp.id)}
                        >
                          <Trash2 size={13} />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}
    </div>
  );
};
