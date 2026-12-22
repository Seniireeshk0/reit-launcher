import React, { useId } from 'react';

interface ReitLogoProps {
  size?: number;
  rounded?: boolean;
}

export const ReitLogo: React.FC<ReitLogoProps> = ({ size = 20, rounded = true }) => {
  const uid = useId().replace(/:/g, '');
  const limeId = `reit-lime-${uid}`;
  const purpleId = `reit-purple-${uid}`;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 128 128"
      fill="none"
      aria-hidden="true"
      style={{ display: 'block', flexShrink: 0 }}
    >
      <defs>
        <linearGradient id={limeId} x1="12" y1="12" x2="40" y2="40" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#00E676" />
          <stop offset="50%" stopColor="#8ACE00" />
          <stop offset="100%" stopColor="#D4FF00" />
        </linearGradient>
        <linearGradient id={purpleId} x1="88" y1="88" x2="116" y2="116" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#D946EF" />
          <stop offset="52%" stopColor="#892CDC" />
          <stop offset="100%" stopColor="#4F7BFF" />
        </linearGradient>
      </defs>

      <rect width="128" height="128" rx={rounded ? 24 : 0} fill="#000000" />

      {/* Top-left 4-point sparkle */}
      <path
        d="M26 11 C26.8 20.8 31.2 25.2 41 26 C31.2 26.8 26.8 31.2 26 41 C25.2 31.2 20.8 26.8 11 26 C20.8 25.2 25.2 20.8 26 11 Z"
        fill={`url(#${limeId})`}
      />

      {/* Centered geometric R */}
      <path
        d="M42 32 H69 C80.5 32 88 38.6 88 49 C88 57.2 83 63.2 74.8 65.2 L89.5 94 H79.2 L65.4 66.2 H51 V94 H42 V32 Z M51 40 V58.4 H68 C74.8 58.4 79 54.8 79 49.2 C79 43.6 74.8 40 68 40 H51 Z"
        fill="#FFFFFF"
      />

      {/* Bottom-right 4-point sparkle */}
      <path
        d="M103 87 C103.7 95.8 107.2 99.3 116 100 C107.2 100.7 103.7 104.2 103 113 C102.3 104.2 98.8 100.7 90 100 C98.8 99.3 102.3 95.8 103 87 Z"
        fill={`url(#${purpleId})`}
      />
    </svg>
  );
};
