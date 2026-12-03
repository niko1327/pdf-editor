import { useEffect, useRef, useState } from 'react';
import { useDocStore } from '../store/documentStore';
import { usePdfDocument } from '../lib/PdfDocContext';
import { renderPageToCanvas, extractTextRuns, type PDFPageProxy } from '../lib/pdfEngine';
import { useInView } from '../hooks/useInView';
import { makePageFrame } from '../lib/pageFrame';
import { TextLayer } from './TextLayer';
import { ObjectsLayer } from './ObjectsLayer';
import type { PageMeta, TextRun } from '../types';
import './PageCanvas.css';

export function PageCanvas({ meta, index }: { meta: PageMeta; index: number }) {
  const { ref, inView } = useInView<HTMLDivElement>('1200px 0px');
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const pdfDoc = usePdfDocument();
  const zoom = useDocStore((s) => s.zoom);
  const tool = useDocStore((s) => s.tool);

  const [textRuns, setTextRuns] = useState<TextRun[]>([]);
  const [rendered, setRendered] = useState(false);
  const [pdfPage, setPdfPage] = useState<PDFPageProxy | null>(null);

  const frame = makePageFrame(meta.width, meta.height, meta.rotation, zoom);

  useEffect(() => {
    if (!inView || meta.sourceIndex < 0 || !pdfDoc || !canvasRef.current) return;
    // The pdf.js document can briefly lag behind a just-updated `pages` array (e.g. right after
    // a merge, while the new document is still loading) -- skip until it catches up rather than
    // requesting a page index the current document doesn't have yet.
    if (meta.sourceIndex + 1 > pdfDoc.numPages) return;
    let cancelled = false;
    (async () => {
      const page = await pdfDoc.getPage(meta.sourceIndex + 1);
      if (cancelled || !canvasRef.current) return;
      await renderPageToCanvas(page, canvasRef.current, zoom, meta.rotation);
      if (cancelled) return;
      setRendered(true);
      setPdfPage(page);
      const runs = await extractTextRuns(page, index, meta.id);
      if (!cancelled) setTextRuns(runs);
    })();
    return () => {
      cancelled = true;
    };
  }, [inView, pdfDoc, meta.sourceIndex, meta.rotation, meta.id, zoom, index]);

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
}
