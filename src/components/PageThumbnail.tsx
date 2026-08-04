import { useEffect, useRef } from 'react';
import { usePdfDocument } from '../lib/PdfDocContext';
import { renderPageToCanvas } from '../lib/pdfEngine';
import { useInView } from '../hooks/useInView';
import type { PageMeta } from '../types';
import { Icon } from './Icon';

interface Props {
  meta: PageMeta;
  index: number;
  active: boolean;
  checked: boolean;
  isDragging: boolean;
  isDropTarget: boolean;
  onSelect: () => void;
  onToggleCheck: (shiftKey: boolean) => void;
  onDragStart: () => void;
  onDragOver: () => void;
  onDrop: () => void;
  onRotate: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onInsertAfter: () => void;
}

export function PageThumbnail({
  meta,
  index,
  active,
  checked,
  isDragging,
  isDropTarget,
  onSelect,
  onToggleCheck,
  onDragStart,
  onDragOver,
  onDrop,
  onRotate,
  onDuplicate,
  onDelete,
  onInsertAfter,
}: Props) {
  const { ref, inView } = useInView<HTMLDivElement>('600px 0px');
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const pdfDoc = usePdfDocument();

  const rotatedWH =
    meta.rotation === 90 || meta.rotation === 270
      ? { w: meta.height, h: meta.width }
      : { w: meta.width, h: meta.height };
  const scale = 172 / rotatedWH.w;

  useEffect(() => {
    if (!inView || !canvasRef.current) return;
    if (meta.sourceIndex < 0 || !pdfDoc) return;
    if (meta.sourceIndex + 1 > pdfDoc.numPages) return;
    let cancelled = false;
    (async () => {
      const page = await pdfDoc.getPage(meta.sourceIndex + 1);
      if (cancelled || !canvasRef.current) return;
      await renderPageToCanvas(page, canvasRef.current, scale, meta.rotation);
    })();
    return () => {
      cancelled = true;
    };
  }, [inView, pdfDoc, meta.sourceIndex, meta.rotation, scale]);

  return (
    <div
      ref={ref}
      className={`thumb${active ? ' thumb--active' : ''}${checked ? ' thumb--checked' : ''}${isDragging ? ' thumb--dragging' : ''}${isDropTarget ? ' thumb--drop-target' : ''}`}
      draggable
      onDragStart={onDragStart}
      onDragOver={(e) => {
        e.preventDefault();
        onDragOver();
      }}
      onDrop={onDrop}
      onClick={onSelect}
    >
      <div className="thumb__frame" style={{ aspectRatio: `${rotatedWH.w} / ${rotatedWH.h}` }}>
        {meta.sourceIndex < 0 ? <div className="thumb__blank" /> : <canvas ref={canvasRef} />}

        <button
          type="button"
          className="thumb__check"
          aria-label={checked ? 'Deselect page' : 'Select page'}
          onClick={(e) => {
            e.stopPropagation();
            onToggleCheck(e.shiftKey);
          }}
        >
          {checked && <Icon name="check" size={15} />}
        </button>

        <button
          type="button"
          className="thumb__quick-delete"
          title="Delete page"
          onClick={(e) => {
            e.stopPropagation();
            onDelete();
          }}
        >
          <Icon name="trash" size={15} />
        </button>

        <div className="thumb__hover-actions" onClick={(e) => e.stopPropagation()}>
          <button type="button" title="Rotate" onClick={onRotate}>
            <Icon name="rotate" size={16} />
          </button>
          <button type="button" title="Duplicate" onClick={onDuplicate}>
            <Icon name="duplicate" size={16} />
          </button>
          <button type="button" title="Insert blank after" onClick={onInsertAfter}>
            <Icon name="insert" size={16} />
          </button>
        </div>
      </div>
      <span className="thumb__label mono">{index + 1}</span>
    </div>
  );
}
