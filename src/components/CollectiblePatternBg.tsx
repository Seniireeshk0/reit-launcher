import React from 'react';

interface SymbolSvgProps {
  glyph: string;
  size?: number;
  className?: string;
  style?: React.CSSProperties;
}

function getSymbolSvgPath(glyph: string): { viewBox: string; paths: string[] } {
  switch (glyph) {
    case '🌙':
      // Crisp monochrome crescent moon silhouette
      return {
        viewBox: '0 0 24 24',
        paths: ['M19.5 14.6A8.5 8.5 0 0 1 9.4 4.5a.4.4 0 0 0-.52-.47A9.2 9.2 0 1 0 20 15.12a.4.4 0 0 0-.5-.52Z']
      };
    case '⚡':
      return {
        viewBox: '0 0 24 24',
        paths: ['M13.5 2L4.5 13.5h6.2L9.5 22l10-12h-6.4L13.5 2z']
      };
    case '❄':
      return {
        viewBox: '0 0 24 24',
        paths: [
          'M11 2h2v20h-2V2zM2 11h20v2H2v-2z',
          'M4.2 5.6L5.6 4.2 19.8 18.4 18.4 19.8zM18.4 4.2l1.4 1.4L5.6 19.8 4.2 18.4z',
          'M9.2 4.5L12 7l2.8-2.5-.8-1L12 5.3 10 3.5zm0 15L12 17l2.8 2.5-.8 1L12 18.7l-2 1.8z'
        ]
      };
    case '🔥':
      return {
        viewBox: '0 0 24 24',
        paths: [
          'M12.8 2.2c.4 3.2-1.8 4.9-2.8 6.8-.9 1.6-.6 3.5.7 4.4-.2-1.3.5-2.5 1.7-3.4-.3 2.1 1.4 3.4 2.4 5.1 1.1 1.8.8 4.2-.8 5.6 2.9-.7 5-3.4 5-6.7 0-4.6-3.7-7.7-6.2-11.8ZM10.2 6.8C7.1 9.3 5 12.1 5 15.5 5 19.1 7.9 22 11.7 22c-1.8-1-2.7-2.9-2.2-4.8.4-1.5 1.4-2.5 1.9-3.9-.9.6-2 .4-2.4-.5-.5-1.2-.1-3.6 1.2-6Z'
        ]
      };
    case '🍀':
      return {
        viewBox: '0 0 24 24',
        paths: [
          'M12 11.2c-2.5-3.8-6.4-2.6-6.4.4 0 1.8 1.5 3.1 3.4 3.1-1.9 0-3.4 1.3-3.4 3.1 0 3 3.9 4.2 6.4.4 2.5 3.8 6.4 2.6 6.4-.4 0-1.8-1.5-3.1-3.4-3.1 1.9 0 3.4-1.3 3.4-3.1 0-3-3.9-4.2-6.4-.4Zm0-7.7c-2.8 0-3.5 3.6-.1 6.7 3.4-3.1 2.7-6.7-.1-6.7Z',
          'M11.3 18.2h1.4V23h-1.4z'
        ]
      };
    case '💎':
      return {
        viewBox: '0 0 24 24',
        paths: [
          'M6 3h12l4 5.5L12 21 2 8.5 6 3Zm1.4 2L5 8.3h4.2L12 5H7.4Zm6.2 0l2.8 3.3H19L16.6 5h-3ZM12 6.2L9.8 8.3h4.4L12 6.2ZM5.2 10l6.1 8-2.3-8H5.2Zm5.1 0l1.7 7.6L13.7 10h-3.4Zm4.7 0l-2.3 8 6.1-8H15Z'
        ]
      };
    case '👑':
      return {
        viewBox: '0 0 24 24',
        paths: [
          'M3 18h18v2H3v-2Zm0-2l1.6-9.2 5.2 4.3L12 5l2.2 6.1 5.2-4.3L21 16H3Z'
        ]
      };
    default:
      // ✦ 4-point star sparkle
      return {
        viewBox: '0 0 24 24',
        paths: ['M12 2l2.3 7.7L22 12l-7.7 2.3L12 22l-2.3-7.7L2 12l7.7-2.3L12 2z']
      };
  }
}

/**
 * Monochrome crisp white SVG silhouette for collectible gift pattern traits.
 */
export const CollectibleSymbolIcon: React.FC<SymbolSvgProps> = React.memo(({ glyph, size = 14, className, style }) => {
  const { viewBox, paths } = getSymbolSvgPath(glyph);
  return (
    <svg
      viewBox={viewBox}
      width={size}
      height={size}
      fill="currentColor"
      className={className}
      style={{ display: 'inline-block', verticalAlign: 'middle', flexShrink: 0, ...style }}
      aria-hidden="true"
    >
      {paths.map((d, idx) => (
        <path key={idx} d={d} />
      ))}
    </svg>
  );
});

// Staggered Telegram-gift-style halo & field coordinates (% across entire backdrop)
const STAGE_SPOTS: { x: number; y: number; s: number; rot: number; o: number }[] = [
  { x: 10, y: 12, s: 18, rot: -18, o: 0.14 },
  { x: 28, y: 9, s: 14, rot: 14, o: 0.19 },
  { x: 50, y: 7, s: 13, rot: -8, o: 0.14 },
  { x: 72, y: 10, s: 15, rot: 22, o: 0.19 },
  { x: 90, y: 13, s: 17, rot: -24, o: 0.13 },

  { x: 8, y: 31, s: 16, rot: 16, o: 0.16 },
  { x: 22, y: 26, s: 20, rot: -14, o: 0.24 },
  { x: 37, y: 21, s: 14, rot: 20, o: 0.22 },
  { x: 63, y: 21, s: 14, rot: -20, o: 0.22 },
  { x: 78, y: 26, s: 20, rot: 12, o: 0.24 },
  { x: 92, y: 32, s: 16, rot: -16, o: 0.16 },

  { x: 14, y: 50, s: 17, rot: -12, o: 0.17 },
  { x: 32, y: 45, s: 15, rot: 25, o: 0.21 },
  { x: 68, y: 45, s: 15, rot: -25, o: 0.21 },
  { x: 86, y: 50, s: 17, rot: 14, o: 0.17 },

  { x: 9, y: 70, s: 15, rot: 20, o: 0.13 },
  { x: 26, y: 66, s: 14, rot: -15, o: 0.15 },
  { x: 50, y: 64, s: 14, rot: 10, o: 0.13 },
  { x: 74, y: 66, s: 14, rot: 15, o: 0.15 },
  { x: 91, y: 70, s: 15, rot: -18, o: 0.13 },

  { x: 16, y: 88, s: 14, rot: -22, o: 0.11 },
  { x: 40, y: 89, s: 13, rot: 12, o: 0.12 },
  { x: 60, y: 89, s: 13, rot: -12, o: 0.12 },
  { x: 84, y: 88, s: 14, rot: 22, o: 0.11 }
];

const TILE_SPOTS: { x: number; y: number; s: number; rot: number; o: number }[] = [
  { x: 16, y: 18, s: 12, rot: -15, o: 0.20 },
  { x: 50, y: 14, s: 10, rot: 14, o: 0.18 },
  { x: 84, y: 18, s: 12, rot: 20, o: 0.20 },
  { x: 15, y: 52, s: 11, rot: 18, o: 0.18 },
  { x: 85, y: 52, s: 11, rot: -18, o: 0.18 },
  { x: 20, y: 84, s: 11, rot: -14, o: 0.17 },
  { x: 52, y: 86, s: 10, rot: 10, o: 0.16 },
  { x: 82, y: 84, s: 11, rot: 16, o: 0.17 }
];

/**
 * Full-card monochrome white silhouette backdrop pattern inspired by collectible gifts.
 */
export const CollectiblePatternBg: React.FC<{ glyph: string; compact?: boolean }> = React.memo(({ glyph, compact = false }) => {
  const spots = compact ? TILE_SPOTS : STAGE_SPOTS;
  return (
    <div className="ree-collectible-pattern-svg" aria-hidden="true">
      {spots.map((pt, idx) => (
        <span
          key={idx}
          style={{
            position: 'absolute',
            left: `${pt.x}%`,
            top: `${pt.y}%`,
            transform: `translate(-50%, -50%) rotate(${pt.rot}deg)`,
            color: '#ffffff',
            opacity: pt.o,
            lineHeight: 0
          }}
        >
          <CollectibleSymbolIcon glyph={glyph} size={pt.s} />
        </span>
      ))}
    </div>
  );
});
