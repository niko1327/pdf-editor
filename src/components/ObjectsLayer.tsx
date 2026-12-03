import { memo, useRef, useState } from 'react';
import { useDocStore } from '../store/documentStore';
import { useShallow } from 'zustand/react/shallow';
import { useDragMove } from '../hooks/useDragMove';
import { rgbToCss } from '../lib/pdfEngine';
import { AddedTextBox } from './AddedTextBox';
import { requestTextEdit } from '../lib/pendingEdit';
import { AddedImageBox } from './AddedImageBox';
import type { PageFrame } from '../lib/pageFrame';
import type { Annotation, AnnotationKind, PageMeta } from '../types';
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
  // Live drawing never goes through React state: a pointer move only touches one DOM node, once
  // per frame, so drawing stays smooth however many objects the page has. React renders the
  // preview element once at pointer-down and the finished shape once at pointer-up.
  const [drawingKind, setDrawingKind] = useState<AnnotationKind | null>(null);
  const drawRef = useRef<{
    origin: { left: number; top: number };
    start: { x: number; y: number };
    end: { x: number; y: number };
    points: { x: number; y: number }[];
    path: string;
    lastCss: { x: number; y: number };
    raf: number;
  } | null>(null);
  const previewPathRef = useRef<SVGPathElement | null>(null);
  const previewBoxRef = useRef<HTMLDivElement | null>(null);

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

  const flushPreview = () => {
    const d = drawRef.current;
    if (!d) return;
    d.raf = 0;
    if (previewPathRef.current) previewPathRef.current.setAttribute('d', d.path);
    const box = previewBoxRef.current;
    if (box) {
      const r = frame.toCssRect(Math.min(d.start.x, d.end.x), Math.min(d.start.y, d.end.y), Math.abs(d.end.x - d.start.x), Math.abs(d.end.y - d.start.y));
      box.style.transform = `translate(${r.left}px, ${r.top}px)`;
      box.style.width = `${r.width}px`;
      box.style.height = `${r.height}px`;
    }
  };

  const handlePointerDown = (e: React.PointerEvent) => {
    if (tool !== 'annotate' || e.target !== e.currentTarget || e.button !== 0) return;
    // Measure the layer once per stroke, not on every move (each read can force a layout).
    const rect = layerRef.current!.getBoundingClientRect();
    const cx = e.clientX - rect.left;
    const cy = e.clientY - rect.top;
    const start = frame.toPdf(cx, cy);
    drawRef.current = { origin: { left: rect.left, top: rect.top }, start, end: start, points: [start], path: `M${cx},${cy}`, lastCss: { x: cx, y: cy }, raf: 0 };
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    setDrawingKind(draftAnnotation.kind);
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    const d = drawRef.current;
    if (!d) return;
    if (draftAnnotation.kind === 'freehand') {
      // Coalesced events give every sample the mouse/pen produced since the last frame: smoother lines.
      const native = e.nativeEvent;
      const samples = typeof native.getCoalescedEvents === 'function' ? native.getCoalescedEvents() : [];
      for (const ev of samples.length ? samples : [native]) {
        const cx = ev.clientX - d.origin.left;
        const cy = ev.clientY - d.origin.top;
        // Skip sub-pixel jitter.
        if (Math.abs(cx - d.lastCss.x) + Math.abs(cy - d.lastCss.y) < 0.75) continue;
        d.lastCss = { x: cx, y: cy };
        d.points.push(frame.toPdf(cx, cy));
        d.path += ` L${cx},${cy}`;
      }
    } else {
      d.end = frame.toPdf(e.clientX - d.origin.left, e.clientY - d.origin.top);
    }
    if (!d.raf) d.raf = requestAnimationFrame(flushPreview);
  };

  const finishDrawing = (commit: boolean) => {
    const d = drawRef.current;
    if (!d) return;
    cancelAnimationFrame(d.raf);
    drawRef.current = null;
    setDrawingKind(null);
    if (!commit) return;
    if (draftAnnotation.kind === 'freehand') {
      // Drop points that don't change the shape (well under a screen pixel), so long strokes stay
      // light to store, redraw and export.
      const points = simplify(d.points, 0.35 / zoom);
      if (points.length < 2) return;
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      for (const p of points) {
        if (p.x < minX) minX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.x > maxX) maxX = p.x;
        if (p.y > maxY) maxY = p.y;
      }
      addAnnotation({
        id: crypto.randomUUID(),
        pageId: pageMeta.id,
        kind: 'freehand',
        color: draftAnnotation.color,
        // The opacity slider belongs to the highlighter; a pen line is solid, on screen and in the file.
        opacity: 1,
        strokeWidth: draftAnnotation.strokeWidth,
        x: minX,
        y: minY,
        width: maxX - minX,
        height: maxY - minY,
        points,
      });
      return;
    }
    const w = d.end.x - d.start.x;
    const h = d.end.y - d.start.y;
    if (Math.abs(w) > 2 && Math.abs(h) > 2) {
      addAnnotation({
        id: crypto.randomUUID(),
        pageId: pageMeta.id,
        kind: draftAnnotation.kind,
        color: draftAnnotation.color,
        opacity: draftAnnotation.kind === 'highlight' ? draftAnnotation.opacity : 1,
        strokeWidth: draftAnnotation.strokeWidth,
        x: Math.min(d.start.x, d.end.x),
        y: Math.min(d.start.y, d.end.y),
        width: Math.abs(w),
        height: Math.abs(h),
      });
    }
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
      onPointerUp={() => finishDrawing(true)}
      onPointerCancel={() => finishDrawing(false)}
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
        <AnnotationShape key={a.id} annotation={a} frame={frame} zoom={zoom} />
      ))}

      {drawingKind === 'freehand' && (
        <svg className="objects-layer__svg">
          <path
            ref={previewPathRef}
            d={drawRef.current?.path}
            stroke={rgbToCss(draftAnnotation.color)}
            strokeWidth={draftAnnotation.strokeWidth * zoom}
            fill="none"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      )}
      {drawingKind && drawingKind !== 'freehand' && (
        <div
          ref={previewBoxRef}
          className="objects-layer__preview"
          style={{
            position: 'absolute',
            left: 0,
            top: 0,
            width: 0,
            height: 0,
            background: drawingKind === 'highlight' ? rgbaCss(draftAnnotation.color, draftAnnotation.opacity) : 'transparent',
            border: drawingKind === 'rect' ? `${draftAnnotation.strokeWidth * zoom}px solid ${rgbToCss(draftAnnotation.color)}` : undefined,
          }}
        />
      )}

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

const AnnotationShape = memo(function AnnotationShape({ annotation, frame, zoom }: { annotation: Annotation; frame: PageFrame; zoom: number }) {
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
          strokeOpacity={annotation.opacity}
          strokeWidth={(annotation.strokeWidth ?? 2) * zoom}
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
        border: annotation.kind === 'rect' ? `${(annotation.strokeWidth ?? 2) * zoom}px solid ${rgbToCss(annotation.color)}` : undefined,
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
});

/** Ramer-Douglas-Peucker: keeps only the points needed to stay within `tolerance` of the stroke. */
function simplify(points: { x: number; y: number }[], tolerance: number) {
  if (points.length < 3) return points;
  const keep = new Uint8Array(points.length);
  keep[0] = keep[points.length - 1] = 1;
  const stack: [number, number][] = [[0, points.length - 1]];
  const t2 = tolerance * tolerance;
  while (stack.length) {
    const [a, b] = stack.pop()!;
    const pa = points[a], pb = points[b];
    const dx = pb.x - pa.x, dy = pb.y - pa.y;
    const len2 = dx * dx + dy * dy;
    let maxD = -1, idx = -1;
    for (let i = a + 1; i < b; i++) {
      const p = points[i];
      let d2: number;
      if (len2 === 0) d2 = (p.x - pa.x) ** 2 + (p.y - pa.y) ** 2;
      else {
        const t = Math.max(0, Math.min(1, ((p.x - pa.x) * dx + (p.y - pa.y) * dy) / len2));
        d2 = (p.x - pa.x - t * dx) ** 2 + (p.y - pa.y - t * dy) ** 2;
      }
      if (d2 > maxD) { maxD = d2; idx = i; }
    }
    if (maxD > t2) {
      keep[idx] = 1;
      stack.push([a, idx], [idx, b]);
    }
  }
  return points.filter((_, i) => keep[i]);
}
