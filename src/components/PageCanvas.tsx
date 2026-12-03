import { memo, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useDocStore } from '../store/documentStore';
import { usePdfDocument } from '../lib/PdfDocContext';
import { paintPage, extractTextRuns, type PDFPageProxy } from '../lib/pdfEngine';
import { useInView } from '../hooks/useInView';
import { makePageFrame } from '../lib/pageFrame';
import { TextLayer } from './TextLayer';
import { ObjectsLayer } from './ObjectsLayer';
import type { PageMeta, TextRun } from '../types';
import './PageCanvas.css';

/** How long the zoom must stay still before pages are re-rasterized at the new size. Until then
 * the existing bitmap is stretched, which is instant. */
const REPAINT_DELAY_MS = 160;

function priorityOf(el: HTMLElement | null): number {
  if (!el) return 1e5;
  const r = el.getBoundingClientRect();
  const visible = r.bottom > 0 && r.top < window.innerHeight;
  // Visible pages first, then by distance from the middle of the screen.
  return (visible ? 0 : 1e4) + Math.abs(r.top + r.height / 2 - window.innerHeight / 2) / 10;
}

export const PageCanvas = memo(function PageCanvas({ meta, index }: { meta: PageMeta; index: number }) {
  const { ref, inView } = useInView<HTMLDivElement>('900px 0px');
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const pdfDoc = usePdfDocument();
  const zoom = useDocStore((s) => s.zoom);
  const tool = useDocStore((s) => s.tool);

  const [textRuns, setTextRuns] = useState<TextRun[]>([]);
  const [rendered, setRendered] = useState(false);
  const [pdfPage, setPdfPage] = useState<PDFPageProxy | null>(null);
  const [paintZoom, setPaintZoom] = useState(zoom);

  const frame = makePageFrame(meta.width, meta.height, meta.rotation, zoom);

  // Load the pdf.js page once it's near the viewport.
  useEffect(() => {
    if (!inView || meta.sourceIndex < 0 || !pdfDoc) return;
    // The pdf.js document can briefly lag behind a just-updated `pages` array (e.g. right after
    // a merge, while the new document is still loading) -- skip until it catches up rather than
    // requesting a page index the current document doesn't have yet.
    if (meta.sourceIndex + 1 > pdfDoc.numPages) return;
    let cancelled = false;
    pdfDoc.getPage(meta.sourceIndex + 1).then((p) => {
      if (!cancelled) setPdfPage(p);
    });
    return () => {
      cancelled = true;
    };
  }, [inView, pdfDoc, meta.sourceIndex]);

  // While zooming, stretch the current bitmap instantly; repaint once the zoom settles.
  useLayoutEffect(() => {
    const c = canvasRef.current;
    if (c && c.width > 0) {
      c.style.width = `${frame.cssWidth}px`;
      c.style.height = `${frame.cssHeight}px`;
    }
    if (zoom === paintZoom) return;
    const t = window.setTimeout(() => setPaintZoom(zoom), REPAINT_DELAY_MS);
    return () => window.clearTimeout(t);
  }, [zoom, paintZoom, frame.cssWidth, frame.cssHeight]);

  // Paint (through the shared queue; cancelled if the page scrolls away or the zoom changes again).
  useEffect(() => {
    if (!inView || !pdfPage || !canvasRef.current) return;
    const job = paintPage(pdfPage, canvasRef.current, paintZoom, meta.rotation, priorityOf(ref.current));
    let cancelled = false;
    job.done.then((ok) => {
      if (ok && !cancelled) setRendered(true);
    });
    return () => {
      cancelled = true;
      job.cancel();
    };
  }, [inView, pdfPage, paintZoom, meta.rotation, ref]);

  // Text runs are in PDF units: extract once per page, never again on zoom.
  useEffect(() => {
    if (!rendered || !pdfPage) return;
    let cancelled = false;
    extractTextRuns(pdfPage, index, meta.id).then((runs) => {
      if (!cancelled) setTextRuns(runs);
    });
    return () => {
      cancelled = true;
    };
  }, [rendered, pdfPage, index, meta.id]);

  return (
    <div
      id={`page-${meta.id}`}
      data-page-id={meta.id}
      ref={ref}
      className="page-canvas"
      style={{ width: frame.cssWidth, height: frame.cssHeight, contentVisibility: 'auto', containIntrinsicSize: `${frame.cssWidth}px ${frame.cssHeight}px` }}
      onClick={(e) => {
        // Clicking bare page (not an object) clears the selection, like any design tool.
        const t = e.target as HTMLElement;
        if (t === e.currentTarget || t.matches('canvas, .page-canvas__blank, .text-layer__run--dblclick')) {
          useDocStore.getState().setSelected(null);
        }
      }}
    >
      {meta.sourceIndex < 0 ? (
        <div className="page-canvas__blank" />
      ) : (
        inView && <canvas ref={canvasRef} className="page-canvas__canvas" />
      )}
      {rendered && (
        <TextLayer pageMeta={meta} frame={frame} rotation={meta.rotation} textRuns={textRuns} page={pdfPage} zoom={zoom} interactive={tool === 'editText'} />
      )}
      <ObjectsLayer pageMeta={meta} frame={frame} rotation={meta.rotation} zoom={zoom} />
      <div className="page-canvas__number mono">{index + 1}</div>
    </div>
  );
});
