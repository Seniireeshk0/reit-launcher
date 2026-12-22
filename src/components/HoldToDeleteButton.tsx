import React, { useEffect, useRef, useState } from 'react';
import { Trash2 } from 'lucide-react';

interface HoldToDeleteButtonProps {
  idleLabel: string;
  holdLabel: string;
  onConfirm: () => void;
}

export const HoldToDeleteButton: React.FC<HoldToDeleteButtonProps> = ({
  idleLabel,
  holdLabel,
  onConfirm
}) => {
  const [holding, setHolding] = useState(false);
  const timerRef = useRef<number | null>(null);

  const clearTimer = () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setHolding(false);
  };

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  const startHold = () => {
    clearTimer();
    setHolding(true);
    timerRef.current = window.setTimeout(() => {
      setHolding(false);
      timerRef.current = null;
      onConfirm();
    }, 1200);
  };

  return (
    <button
      type="button"
      className={`btn-hold-delete ${holding ? 'holding' : ''}`}
      onPointerDown={startHold}
      onPointerUp={clearTimer}
      onPointerLeave={clearTimer}
      onPointerCancel={clearTimer}
      onBlur={clearTimer}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          if (!holding) startHold();
        }
      }}
      onKeyUp={clearTimer}
      title={idleLabel}
    >
      <Trash2 size={14} />
      <span>{idleLabel}</span>
      <span className="btn-hold-fill" aria-hidden="true">
        <Trash2 size={14} />
        <span>{holdLabel}</span>
      </span>
    </button>
  );
};
