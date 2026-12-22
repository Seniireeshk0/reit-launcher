import React, { useEffect, useRef, useState } from 'react';

interface SkinHeadAvatarProps {
  skinDataUrl?: string | null;
  username: string;
  size?: number;
  className?: string;
}

export const SkinHeadAvatar: React.FC<SkinHeadAvatarProps> = ({
  skinDataUrl,
  username,
  size = 32,
  className = 'skin-head'
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [imgErr, setImgErr] = useState(false);

  useEffect(() => {
    setImgErr(false);
  }, [username, skinDataUrl]);

  useEffect(() => {
    if (!skinDataUrl || !canvasRef.current) return;
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let alive = true;
    const img = new window.Image();
    img.onload = () => {
      if (!alive) return;
      ctx.imageSmoothingEnabled = false;
      ctx.clearRect(0, 0, size, size);
      // Base face: (8, 8, 8, 8)
      ctx.drawImage(img, 8, 8, 8, 8, 0, 0, size, size);
      // Second-layer hat overlay: (40, 8, 8, 8)
      ctx.drawImage(img, 40, 8, 8, 8, 0, 0, size, size);
    };
    img.src = skinDataUrl;
    return () => {
      alive = false;
      img.onload = null;
    };
  }, [skinDataUrl, size]);

  if (skinDataUrl) {
    return (
      <canvas
        ref={canvasRef}
        width={size}
        height={size}
        className={className}
        style={{ width: size, height: size, imageRendering: 'pixelated', flexShrink: 0 }}
        aria-label={username || 'Player'}
      />
    );
  }

  if (imgErr) {
    return (
      <span
        className={className}
        style={{
          width: size,
          height: size,
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          background: 'var(--bg-active)',
          fontWeight: 700,
          fontSize: Math.max(11, Math.round(size * 0.42)),
          flexShrink: 0
        }}
      >
        {(username || 'P').slice(0, 1).toUpperCase()}
      </span>
    );
  }

  return (
    <img
      src={`https://mc-heads.net/avatar/${encodeURIComponent(username || 'Steve')}/${size}`}
      alt={username || 'Player'}
      className={className}
      style={{ width: size, height: size, flexShrink: 0 }}
      onError={() => setImgErr(true)}
    />
  );
};
