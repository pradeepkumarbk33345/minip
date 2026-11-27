import { ReactNode, useCallback, useEffect, useRef, useState } from 'react';

export type SheetSnap = 'peek' | 'half' | 'full';

export const MOBILE_SHEET_PEEK_PX = 96;

interface BottomSheetProps {
  open: boolean;
  snap: SheetSnap;
  onSnapChange: (nextSnap: SheetSnap) => void;
  onHeightChange?: (heightPx: number) => void;
  ariaLabel: string;
  children: ReactNode;
}

export function getSnapHeightPx(snap: SheetSnap, viewportHeight: number): number {
  switch (snap) {
    case 'peek':
      return MOBILE_SHEET_PEEK_PX;
    case 'half':
      return Math.round(viewportHeight * 0.5);
    case 'full':
      return Math.round(viewportHeight * 0.9);
  }
}

export function BottomSheet({
  open,
  snap,
  onSnapChange,
  onHeightChange,
  ariaLabel,
  children,
}: BottomSheetProps) {
  const [viewportHeight, setViewportHeight] = useState<number>(() =>
    typeof window !== 'undefined' ? window.innerHeight : 800
  );
  const [dragHeightPx, setDragHeightPx] = useState<number | null>(null);

  const dragStartRef = useRef<{
    pointerId: number;
    startY: number;
    startHeight: number;
    moved: boolean;
  } | null>(null);

  useEffect(() => {
    const handleResize = () => setViewportHeight(window.innerHeight);
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const targetHeight = open ? getSnapHeightPx(snap, viewportHeight) : 0;
  const activeHeight = open ? (dragHeightPx ?? targetHeight) : 0;

  useEffect(() => {
    onHeightChange?.(activeHeight);
  }, [activeHeight, onHeightChange]);

  const handlePointerDown = useCallback(
    (e: React.PointerEvent<HTMLButtonElement>) => {
      e.currentTarget.setPointerCapture(e.pointerId);
      dragStartRef.current = {
        pointerId: e.pointerId,
        startY: e.clientY,
        startHeight: getSnapHeightPx(snap, viewportHeight),
        moved: false,
      };
    },
    [snap, viewportHeight]
  );

  const handlePointerMove = useCallback(
    (e: React.PointerEvent<HTMLButtonElement>) => {
      const drag = dragStartRef.current;
      if (!drag || drag.pointerId !== e.pointerId) return;
      const deltaY = drag.startY - e.clientY;
      if (Math.abs(deltaY) > 6) {
        drag.moved = true;
      }
      const minH = MOBILE_SHEET_PEEK_PX;
      const maxH = Math.round(viewportHeight * 0.9);
      const nextH = Math.max(minH, Math.min(maxH, drag.startHeight + deltaY));
      setDragHeightPx(nextH);
    },
    [viewportHeight]
  );

  const finishDrag = useCallback(
    (e: React.PointerEvent<HTMLButtonElement>) => {
      const drag = dragStartRef.current;
      if (!drag || drag.pointerId !== e.pointerId) return;
      dragStartRef.current = null;

      if (!drag.moved) {
        // Simple tap cycles peek -> half -> full -> half
        setDragHeightPx(null);
        if (snap === 'peek') onSnapChange('half');
        else if (snap === 'half') onSnapChange('full');
        else onSnapChange('half');
        return;
      }

      const finalH = dragHeightPx ?? drag.startHeight;
      setDragHeightPx(null);

      const candidates: SheetSnap[] = ['peek', 'half', 'full'];
      let closest: SheetSnap = 'half';
      let bestDist = Infinity;
      for (const c of candidates) {
        const d = Math.abs(getSnapHeightPx(c, viewportHeight) - finalH);
        if (d < bestDist) {
          bestDist = d;
          closest = c;
        }
      }
      onSnapChange(closest);
    },
    [dragHeightPx, onSnapChange, snap, viewportHeight]
  );

  if (!open) return null;

  return (
    <section
      aria-label={ariaLabel}
      data-testid="mobile-bottom-sheet"
      data-sheet-snap={snap}
      style={{
        height: `${activeHeight}px`,
        transition:
          dragHeightPx === null ? 'height 220ms cubic-bezier(0.22, 1, 0.36, 1)' : 'none',
      }}
      className="pointer-events-auto flex w-full flex-col overflow-hidden rounded-t-2xl border-t border-slate-200 bg-white/95 shadow-2xl backdrop-blur-md"
    >
      {/* Drag handle */}
      <button
        type="button"
        aria-label={`Resize panel (currently ${snap})`}
        data-testid="bottom-sheet-handle"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishDrag}
        onPointerCancel={finishDrag}
        className="flex h-7 w-full shrink-0 touch-none items-center justify-center focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-blue-600"
      >
        <span className="h-1 w-10 rounded-full bg-slate-300" aria-hidden="true" />
      </button>

      <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-4">
        {children}
      </div>
    </section>
  );
}
