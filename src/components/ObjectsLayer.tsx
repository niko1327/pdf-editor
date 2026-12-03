import { useRef, useState } from 'react';
import { useDocStore } from '../store/documentStore';
import { useShallow } from 'zustand/react/shallow';
import { useDragMove } from '../hooks/useDragMove';
import { rgbToCss } from '../lib/pdfEngine';
import { AddedTextBox } from './AddedTextBox';
import { requestTextEdit } from '../lib/pendingEdit';
import { AddedImageBox } from './AddedImageBox';
import type { PageFrame } from '../lib/pageFrame';
import type { Annotation, PageMeta } from '../types';
import './ObjectsLayer.css';

interface Props {
  pageMeta: PageMeta;
  frame: PageFrame;
  rotation: 0 | 90 | 180 | 270;
  zoom: number;
}

export function ObjectsLayer({ pageMeta, frame, rotation, zoom }: Props) {
  const tool = useDocStore((s) => s.tool);
  const addText = useDocStore((s) => s.addText);
  const addAnnotation = useDocStore((s) => s.addAnnotation);
  const draftText = useDocStore((s) => s.draftText);
  const draftAnnotation = useDocStore((s) => s.draftAnnotation);
  const setSelected = useDocStore((s) => s.setSelected);
  const setTool = useDocStore((s) => s.setTool);
  const addImage = useDocStore((s) => s.addImage);

  const layerRef = useRef<HTMLDivElement | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const pendingImagePos = useRef<{ x: number; y: number } | null>(null);
  const [drawing, setDrawing] = useState<{ x: number; y: number; w: number; h: number; points: { x: number; y: number }[] } | null>(null);

  // Only this page's objects, compared item by item, so other pages' edits don't re-render this one.
  const texts = useDocStore(useShallow((s) => Object.values(s.edits.addedTexts).filter((t) => t.pageId === pageMeta.id)));
  const images = useDocStore(useShallow((s) => Object.values(s.edits.addedImages).filter((i) => i.pageId === pageMeta.id)));
  const annotations = useDocStore(useShallow((s) => Object.values(s.edits.annotations).filter((a) => a.pageId === pageMeta.id)));

  const clientToPdf = (clientX: number, clientY: number) => {
    const rect = layerRef.current!.getBoundingClientRect();
    return frame.toPdf(clientX - rect.left, clientY - rect.top);
  };

  const handleLayerClick = (e: React.MouseEvent) => {
    if (e.target !== e.currentTarget) return;
    setSelected(null);
    if (tool === 'addText') {
      const { x, y } = clientToPdf(e.clientX, e.clientY);
      const id = crypto.randomUUID();
      addText({
        id,
        pageId: pageMeta.id,
        x,
        y: y - draftText.fontSize * 1.3,
        width: 220,
        height: draftText.fontSize * 1.6,
        fontSize: draftText.fontSize,
        fontFamily: draftText.fontFamily,
        bold: draftText.bold,
        italic: draftText.italic,
        color: draftText.color,
        text: 'Text',
      });
      // Straight into typing, then back to Select so the new box can be moved right away.
      requestTextEdit(id);
      setTool('select');
      setSelected(id);
    } else if (tool === 'addImage') {
      pendingImagePos.current = clientToPdf(e.clientX, e.clientY);
      imageInputRef.current?.click();
    }
  };

  const handlePointerDown = (e: React.PointerEvent) => {
    if (tool !== 'annotate' || e.target !== e.currentTarget) return;
    const start = clientToPdf(e.clientX, e.clientY);
    setDrawing({ x: start.x, y: start.y, w: 0, h: 0, points: [start] });
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!drawing) return;
    const p = clientToPdf(e.clientX, e.clientY);
    if (draftAnnotation.kind === 'freehand') {
      setDrawing({ ...drawing, points: [...drawing.points, p] });
    } else {
      setDrawing({ ...drawing, w: p.x - drawing.x, h: p.y - drawing.y });
    }
  };

  const handlePointerUp = () => {
    if (!drawing) return;
    if (draftAnnotation.kind === 'freehand') {
      if (drawing.points.length > 1) {
        const xs = drawing.points.map((p) => p.x);
        const ys = drawing.points.map((p) => p.y);
        addAnnotation({
          id: crypto.randomUUID(),
          pageId: pageMeta.id,
          kind: 'freehand',
          color: draftAnnotation.color,
          opacity: draftAnnotation.opacity,
          strokeWidth: draftAnnotation.strokeWidth,
          x: Math.min(...xs),
          y: Math.min(...ys),
          width: Math.max(...xs) - Math.min(...xs),
          height: Math.max(...ys) - Math.min(...ys),
          points: drawing.points,
        });
      }
    } else if (Math.abs(drawing.w) > 2 && Math.abs(drawing.h) > 2) {
      addAnnotation({
        id: crypto.randomUUID(),
        pageId: pageMeta.id,
        kind: draftAnnotation.kind,
        color: draftAnnotation.color,
        opacity: draftAnnotation.kind === 'highlight' ? draftAnnotation.opacity : 1,
        strokeWidth: draftAnnotation.strokeWidth,
        x: Math.min(drawing.x, drawing.x + drawing.w),
        y: Math.min(drawing.y, drawing.y + drawing.h),
        width: Math.abs(drawing.w),
        height: Math.abs(drawing.h),
      });
    }
    setDrawing(null);
  };

  const handleImageChosen = async (file: File) => {
    const pos = pendingImagePos.current;
    if (!pos) return;
    const bytes = new Uint8Array(await file.arrayBuffer());
    const mime = file.type === 'image/png' ? 'image/png' : 'image/jpeg';
    const dims = await new Promise<{ w: number; h: number }>((resolve) => {
      const img = new Image();
      img.onload = () => resolve({ w: img.naturalWidth, h: img.naturalHeight });
      img.src = URL.createObjectURL(file);
    });
    const maxW = 220;
    const scale = dims.w > maxW ? maxW / dims.w : 1;
    const id = crypto.randomUUID();
    addImage({
      id,
      pageId: pageMeta.id,
      x: pos.x,
      y: pos.y - dims.h * scale,
      width: dims.w * scale,
      height: dims.h * scale,
      bytes,
      mime,
    });
    setTool('select');
    setSelected(id);
  };

  return (
    <div
      ref={layerRef}
      className={`objects-layer objects-layer--${tool}`}
      onClick={handleLayerClick}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
    >
      <input
        ref={imageInputRef}
        type="file"
        accept="image/png,image/jpeg"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void handleImageChosen(file);
          e.target.value = '';
        }}
      />

      {annotations.map((a) => (
        <AnnotationShape key={a.id} annotation={a} frame={frame} />
      ))}

      {drawing &&
        (draftAnnotation.kind === 'freehand' ? (
          <FreehandPath points={drawing.points} frame={frame} color={draftAnnotation.color} strokeWidth={draftAnnotation.strokeWidth} />
        ) : (
          <div
            className="objects-layer__preview"
            style={{
              ...rectStyle(frame, Math.min(drawing.x, drawing.x + drawing.w), Math.min(drawing.y, drawing.y + drawing.h), Math.abs(drawing.w), Math.abs(drawing.h)),
              background: draftAnnotation.kind === 'highlight' ? rgbaCss(draftAnnotation.color, draftAnnotation.opacity) : 'transparent',
              border: draftAnnotation.kind === 'rect' ? `2px solid ${rgbToCss(draftAnnotation.color)}` : undefined,
            }}
          />
        ))}

      {texts.map((t) => (
        <AddedTextBox key={t.id} pageId={pageMeta.id} text={t} frame={frame} rotation={rotation} zoom={zoom} interactive={tool === 'select'} />
      ))}
      {images.map((img) => (
        <AddedImageBox key={img.id} pageId={pageMeta.id} image={img} frame={frame} rotation={rotation} interactive={tool === 'select'} />
      ))}
    </div>
  );
}

function rectStyle(frame: PageFrame, x: number, y: number, w: number, h: number) {
  const r = frame.toCssRect(x, y, w, h);
  return { position: 'absolute' as const, left: r.left, top: r.top, width: r.width, height: r.height };
}

function rgbaCss(c: { r: number; g: number; b: number }, a: number) {
  return `rgba(${c.r}, ${c.g}, ${c.b}, ${a})`;
}

function pathFor(points: { x: number; y: number }[], frame: PageFrame) {
  const css = points.map((p) => frame.toCss(p.x, p.y));
  return css.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x},${p.y}`).join(' ');
}

function FreehandPath({
  points,
  frame,
  color,
  strokeWidth,
}: {
  points: { x: number; y: number }[];
  frame: PageFrame;
  color: { r: number; g: number; b: number };
  strokeWidth: number;
}) {
  return (
    <svg className="objects-layer__svg">
      <path d={pathFor(points, frame)} stroke={rgbToCss(color)} strokeWidth={strokeWidth} fill="none" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function AnnotationShape({ annotation, frame }: { annotation: Annotation; frame: PageFrame }) {
  const updateAnnotation = useDocStore((s) => s.updateAnnotation);
  const removeAnnotation = useDocStore((s) => s.removeAnnotation);
  const selectedId = useDocStore((s) => s.selectedId);
  const setSelected = useDocStore((s) => s.setSelected);
  const tool = useDocStore((s) => s.tool);
  const selected = selectedId === annotation.id;
  const interactive = tool === 'select';

  const { style: dragStyle, onPointerDown, onPointerMove, onPointerUp, dragging } = useDragMove(frame, (dx, dy) => {
    updateAnnotation(annotation.id, { x: annotation.x + dx, y: annotation.y + dy });
  });

  if (annotation.kind === 'freehand' && annotation.points) {
    return (
      <svg
        className={`objects-layer__svg${selected ? ' objects-layer__svg--selected' : ''}`}
        onClick={(e) => {
          e.stopPropagation();
          setSelected(annotation.id);
        }}
      >
        <path
          d={pathFor(annotation.points, frame)}
          stroke={rgbToCss(annotation.color)}
          strokeWidth={annotation.strokeWidth ?? 2}
          fill="none"
          strokeLinecap="round"
          strokeLinejoin="round"
          style={{ pointerEvents: 'stroke' }}
        />
      </svg>
    );
  }

  return (
    <div
      className={`objects-layer__annotation${selected ? ' objects-layer__annotation--selected' : ''}`}
      style={{
        ...rectStyle(frame, annotation.x, annotation.y, annotation.width, annotation.height),
        background: annotation.kind === 'highlight' ? rgbaCss(annotation.color, annotation.opacity) : 'transparent',
        border: annotation.kind === 'rect' ? `2px solid ${rgbToCss(annotation.color)}` : undefined,
        cursor: interactive ? 'move' : 'default',
        ...dragStyle,
      }}
      onClick={(e) => {
        e.stopPropagation();
        setSelected(annotation.id);
      }}
      onPointerDown={interactive ? onPointerDown : undefined}
      onPointerMove={interactive ? onPointerMove : undefined}
      onPointerUp={interactive ? onPointerUp : undefined}
    >
      {selected && !dragging && (
        <button
          className="objects-layer__delete"
          onClick={(e) => {
            e.stopPropagation();
            removeAnnotation(annotation.id);
          }}
          title="Delete"
            aria-label="Delete"
          type="button"
        >
          ×
        </button>
      )}
    </div>
  );
}
