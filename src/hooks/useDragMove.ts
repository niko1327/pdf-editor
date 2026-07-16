import { useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react';
import type { PageFrame } from '../lib/pageFrame';

/** Drag-to-move for an object positioned in PDF space. Tracks the drag live in CSS pixels
 * (cheap, no store writes) and converts to a single PDF-space delta only on release, so
 * dragging never spams the undo history. */
export function useDragMove(frame: PageFrame, onCommit: (dx: number, dy: number) => void) {
  const [drag, setDrag] = useState<{ startX: number; startY: number; dx: number; dy: number } | null>(null);

  const onPointerDown = (e: ReactPointerEvent) => {
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    setDrag({ startX: e.clientX, startY: e.clientY, dx: 0, dy: 0 });
  };
  const onPointerMove = (e: ReactPointerEvent) => {
    if (!drag) return;
    e.stopPropagation();
    setDrag({ ...drag, dx: e.clientX - drag.startX, dy: e.clientY - drag.startY });
  };
  const onPointerUp = (e: ReactPointerEvent) => {
    if (!drag) return;
    e.stopPropagation();
    if (Math.abs(drag.dx) > 1 || Math.abs(drag.dy) > 1) {
      const origin = frame.toPdf(0, 0);
      const moved = frame.toPdf(drag.dx, drag.dy);
      onCommit(moved.x - origin.x, moved.y - origin.y);
    }
    setDrag(null);
  };

  const style: CSSProperties = drag ? { transform: `translate(${drag.dx}px, ${drag.dy}px)`, zIndex: 50 } : {};
  return { style, onPointerDown, onPointerMove, onPointerUp, dragging: drag !== null };
}
