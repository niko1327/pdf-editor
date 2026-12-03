import { useMemo, useState } from 'react';
import { useDocStore } from '../store/documentStore';
import { useDragMove } from '../hooks/useDragMove';
import { rotatedContentBox, type PageFrame } from '../lib/pageFrame';
import type { AddedImage } from '../types';

export function AddedImageBox({
  image,
  frame,
  rotation,
  interactive,
}: {
  pageId: string;
  image: AddedImage;
  frame: PageFrame;
  rotation: 0 | 90 | 180 | 270;
  interactive: boolean;
}) {
  const updateAddedImage = useDocStore((s) => s.updateAddedImage);
  const removeAddedImage = useDocStore((s) => s.removeAddedImage);
  const selectedId = useDocStore((s) => s.selectedId);
  const setSelected = useDocStore((s) => s.setSelected);
  const selected = selectedId === image.id;
  const [resizeDx, setResizeDx] = useState(0);

  const objectUrl = useMemo(() => {
    const blob = new Blob([new Uint8Array(image.bytes)], { type: image.mime });
    return URL.createObjectURL(blob);
  }, [image.bytes, image.mime]);

  const { style: dragStyle, onPointerDown, onPointerMove, onPointerUp, dragging } = useDragMove(frame, (dx, dy) => {
    updateAddedImage(image.id, { x: image.x + dx, y: image.y + dy });
  });

  const rect = frame.toCssRect(image.x, image.y, image.width, image.height);
  const aspect = rect.height / rect.width;
  const liveRect = { width: rect.width + resizeDx, height: (rect.width + resizeDx) * aspect };
  const box = rotatedContentBox(liveRect, rotation);

  return (
    <div
      className="objects-layer__anchor"
      style={{ left: rect.left, top: rect.top, width: liveRect.width, height: liveRect.height, ...dragStyle }}
      onPointerDown={interactive ? onPointerDown : undefined}
      onPointerMove={interactive ? onPointerMove : undefined}
      onPointerUp={interactive ? onPointerUp : undefined}
    >
      <img
        className={`objects-layer__image${selected ? ' objects-layer__image--selected' : ''}`}
        style={{ ...box.style, width: box.naturalWidth, height: box.naturalHeight, cursor: interactive ? 'move' : 'default' }}
        src={objectUrl}
        alt=""
        draggable={false}
        onClick={(e) => {
          e.stopPropagation();
          setSelected(image.id);
        }}
      />
      {selected && !dragging && (
        <>
          <button
            className="objects-layer__delete"
            onClick={(e) => {
              e.stopPropagation();
              removeAddedImage(image.id);
            }}
            title="Delete"
            aria-label="Delete"
            type="button"
          >
            ×
          </button>
          <div
            className="objects-layer__resize-handle"
            onPointerDown={(e) => {
              e.stopPropagation();
              (e.target as HTMLElement).setPointerCapture(e.pointerId);
              const startX = e.clientX;
              const startWidth = rect.width;
              const move = (ev: PointerEvent) => setResizeDx(Math.max(16 - startWidth, ev.clientX - startX));
              const up = (ev: PointerEvent) => {
                window.removeEventListener('pointermove', move);
                window.removeEventListener('pointerup', up);
                const finalCssWidth = Math.max(16, startWidth + (ev.clientX - startX));
                const pdfWidth = finalCssWidth / (rect.width / image.width);
                updateAddedImage(image.id, { width: pdfWidth, height: pdfWidth * (image.height / image.width) });
                setResizeDx(0);
              };
              window.addEventListener('pointermove', move);
              window.addEventListener('pointerup', up);
            }}
          />
        </>
      )}
    </div>
  );
}
