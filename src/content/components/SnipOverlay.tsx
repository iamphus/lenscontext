import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { UiStrings } from '../../lib/i18n';
import type { SelectionRect } from '../../types';

interface SnipOverlayProps {
  strings: UiStrings;
  onComplete: (rect: SelectionRect) => void;
  onCancel: () => void;
}

const MIN_SELECTION_PX = 8;

export const SnipOverlay: React.FC<SnipOverlayProps> = ({
  strings,
  onComplete,
  onCancel,
}) => {
  const [origin, setOrigin] = useState<{ x: number; y: number } | null>(null);
  const [rect, setRect] = useState<SelectionRect | null>(null);
  const draggingRef = useRef(false);

  const computeRect = useCallback(
    (startX: number, startY: number, currX: number, currY: number): SelectionRect => {
      const clampedX = Math.max(0, Math.min(currX, window.innerWidth));
      const clampedY = Math.max(0, Math.min(currY, window.innerHeight));
      const x = Math.min(startX, clampedX);
      const y = Math.min(startY, clampedY);
      return {
        x,
        y,
        width: Math.abs(clampedX - startX),
        height: Math.abs(clampedY - startY),
      };
    },
    [],
  );

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onCancel();
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [onCancel]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) {
      e.preventDefault();
      onCancel();
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    draggingRef.current = true;
    const start = { x: e.clientX, y: e.clientY };
    setOrigin(start);
    setRect({ x: start.x, y: start.y, width: 0, height: 0 });
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current || !origin) return;
    e.preventDefault();
    setRect(computeRect(origin.x, origin.y, e.clientX, e.clientY));
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current || !origin) return;
    e.preventDefault();
    e.stopPropagation();
    draggingRef.current = false;

    const finalRect = computeRect(origin.x, origin.y, e.clientX, e.clientY);
    if (finalRect.width < MIN_SELECTION_PX || finalRect.height < MIN_SELECTION_PX) {
      onCancel();
      return;
    }
    onComplete(finalRect);
  };

  // Position the dimension badge cleanly at bottom-right (or top-right if near viewport bottom)
  const pillStyle: React.CSSProperties | undefined = rect
    ? {
        left: `${Math.min(Math.max(8, rect.x + rect.width - 78), window.innerWidth - 96)}px`,
        top:
          rect.y + rect.height + 28 <= window.innerHeight
            ? `${rect.y + rect.height + 6}px`
            : `${Math.max(8, rect.y - 24)}px`,
      }
    : undefined;

  return (
    <div
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onContextMenu={(e) => {
        e.preventDefault();
        onCancel();
      }}
      className="fixed inset-0 z-[2147483647] cursor-crosshair select-none touch-none"
      role="application"
      aria-label="LensContext Region Snip"
    >
      {/* Dimmed backdrop: 4-panel cutout keeps the selected region 100% crisp and un-dimmed */}
      {!rect || (rect.width === 0 && rect.height === 0) ? (
        <div
          className="pointer-events-none fixed inset-0"
          style={{ backgroundColor: 'rgba(0, 0, 0, 0.35)' }}
        />
      ) : (
        <>
          <div
            className="pointer-events-none fixed left-0 right-0 top-0"
            style={{ height: `${rect.y}px`, backgroundColor: 'rgba(0, 0, 0, 0.35)' }}
          />
          <div
            className="pointer-events-none fixed bottom-0 left-0 right-0"
            style={{
              top: `${rect.y + rect.height}px`,
              backgroundColor: 'rgba(0, 0, 0, 0.35)',
            }}
          />
          <div
            className="pointer-events-none fixed left-0"
            style={{
              top: `${rect.y}px`,
              width: `${rect.x}px`,
              height: `${rect.height}px`,
              backgroundColor: 'rgba(0, 0, 0, 0.35)',
            }}
          />
          <div
            className="pointer-events-none fixed right-0"
            style={{
              top: `${rect.y}px`,
              left: `${rect.x + rect.width}px`,
              height: `${rect.height}px`,
              backgroundColor: 'rgba(0, 0, 0, 0.35)',
            }}
          />
        </>
      )}

      {/* Subtle instruction pill before dragging begins */}
      {!origin && (
        <div className="pointer-events-none fixed left-1/2 top-[16px] -translate-x-1/2 flex items-center gap-[8px] rounded-[7px] border border-white/15 bg-[#141416]/95 px-[12px] py-[6px] text-[12px] font-medium tracking-[-0.01em] text-[#F4F4F6]">
          <span>{strings.snipHintDrag}</span>
          <span className="text-[#8E8E98]">·</span>
          <kbd className="rounded-[4px] border border-white/15 bg-white/10 px-[5px] py-[1px] font-mono text-[11px] text-[#F4F4F6]">
            Esc
          </kbd>
          <span className="text-[#8E8E98]">{strings.snipHintCancel}</span>
        </div>
      )}

      {/* Crisp 1px selection box */}
      {rect && rect.width > 0 && rect.height > 0 && (
        <>
          <div
            className="pointer-events-none fixed"
            style={{
              left: `${rect.x}px`,
              top: `${rect.y}px`,
              width: `${rect.width}px`,
              height: `${rect.height}px`,
              border: '1px solid rgba(255, 255, 255, 0.92)',
              outline: '1px solid rgba(0, 0, 0, 0.45)',
            }}
          />
          <div
            className="pointer-events-none fixed rounded-[5px] border border-white/15 bg-[#141416]/95 px-[6px] py-[2px] font-mono text-[11px] leading-[16px] tabular-nums text-[#F4F4F6]"
            style={pillStyle}
          >
            {Math.round(rect.width)} × {Math.round(rect.height)}
          </div>
        </>
      )}
    </div>
  );
};
