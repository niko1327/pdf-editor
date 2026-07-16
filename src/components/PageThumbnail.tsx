import { useEffect, useRef, useState } from 'react';
import { usePdfDocument } from '../lib/PdfDocContext';
import { renderPageToCanvas } from '../lib/pdfEngine';
import { useInView } from '../hooks/useInView';
import type { PageMeta } from '../types';
import { Icon } from './Icon';

interface Props {
  meta: PageMeta;
  index: number;
  active: boolean;
  isDragging: boolean;
  isDropTarget: boolean;
  onSelect: () => void;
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
  isDragging,
  isDropTarget,
  onSelect,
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
  const [menuOpen, setMenuOpen] = useState(false);

  const rotatedWH =
    meta.rotation === 90 || meta.rotation === 270
      ? { w: meta.height, h: meta.width }
      : { w: meta.width, h: meta.height };
  const scale = 140 / rotatedWH.w;

  useEffect(() => {
    if (!inView || !canvasRef.current) return;
    if (meta.sourceIndex < 0 || !pdfDoc) return;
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
      className={`thumb${active ? ' thumb--active' : ''}${isDragging ? ' thumb--dragging' : ''}${isDropTarget ? ' thumb--drop-target' : ''}`}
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
        {meta.sourceIndex < 0 ? (
          <div className="thumb__blank" />
        ) : (
          <canvas ref={canvasRef} />
        )}
        <div className="thumb__menu-trigger" onClick={(e) => { e.stopPropagation(); setMenuOpen((v) => !v); }}>
          ⋮
        </div>
        {menuOpen && (
          <div className="thumb__menu" onMouseLeave={() => setMenuOpen(false)}>
            <button onClick={(e) => { e.stopPropagation(); onRotate(); setMenuOpen(false); }}>
              <Icon name="rotate" size={14} /> Rotate
            </button>
            <button onClick={(e) => { e.stopPropagation(); onDuplicate(); setMenuOpen(false); }}>
              <Icon name="duplicate" size={14} /> Duplicate
            </button>
            <button onClick={(e) => { e.stopPropagation(); onInsertAfter(); setMenuOpen(false); }}>
              <Icon name="insert" size={14} /> Insert blank after
            </button>
            <button className="thumb__menu-danger" onClick={(e) => { e.stopPropagation(); onDelete(); setMenuOpen(false); }}>
              <Icon name="trash" size={14} /> Delete
            </button>
          </div>
        )}
      </div>
      <span className="thumb__label mono">{index + 1}</span>
    </div>
  );
}
