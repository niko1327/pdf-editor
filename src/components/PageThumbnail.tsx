import { useEffect, useRef } from 'react';
import { usePdfDocument } from '../lib/PdfDocContext';
import { paintPage } from '../lib/pdfEngine';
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
  edited: boolean;
  onDragEnd: () => void;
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
  edited,
  onDragEnd,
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
  // Only sets queue priority; kept in a ref so reordering pages doesn't repaint thumbnails.
  const indexRef = useRef(index);
  indexRef.current = index;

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
    let job: { cancel: () => void } | null = null;
    pdfDoc.getPage(meta.sourceIndex + 1).then((page) => {
      if (cancelled || !canvasRef.current) return;
      // Thumbnails wait behind the main pages and never need more than 2x sharpness.
      job = paintPage(page, canvasRef.current, scale, meta.rotation, 1e6 + indexRef.current, 2);
    });
    return () => {
      cancelled = true;
      job?.cancel();
    };
  }, [inView, pdfDoc, meta.sourceIndex, meta.rotation, scale]);

  return (
    <div
      ref={ref}
      className={`thumb${active ? ' thumb--active' : ''}${checked ? ' thumb--checked' : ''}${isDragging ? ' thumb--dragging' : ''}${isDropTarget ? ' thumb--drop-target' : ''}`}
      draggable
      role="button"
      tabIndex={0}
      aria-label={`Page ${index + 1}${edited ? ', edited' : ''}${active ? ', current' : ''}`}
      aria-current={active ? 'page' : undefined}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget) return;
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onSelect();
        }
      }}
      onDragStart={(e) => {
        // Firefox won't start a drag without data.
        e.dataTransfer.setData('text/plain', `page-${index + 1}`);
        e.dataTransfer.effectAllowed = 'move';
        onDragStart();
      }}
      onDragEnd={onDragEnd}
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
          title={`Delete page ${index + 1}`}
          aria-label={`Delete page ${index + 1}`}
          onClick={(e) => {
            e.stopPropagation();
            onDelete();
          }}
        >
          <Icon name="trash" size={15} />
        </button>

        <div className="thumb__hover-actions" onClick={(e) => e.stopPropagation()}>
          <button type="button" title="Rotate 90°" aria-label={`Rotate page ${index + 1}`} onClick={onRotate}>
            <Icon name="rotate" size={16} />
          </button>
          <button type="button" title="Duplicate" aria-label={`Duplicate page ${index + 1}`} onClick={onDuplicate}>
            <Icon name="duplicate" size={16} />
          </button>
          <button type="button" title="Insert blank page after" aria-label={`Insert blank page after page ${index + 1}`} onClick={onInsertAfter}>
            <Icon name="insert" size={16} />
          </button>
        </div>
      </div>
      <span className="thumb__label mono">
        {index + 1}
        {edited && <span className="thumb__edited" title="This page has edits" />}
      </span>
    </div>
  );
}
