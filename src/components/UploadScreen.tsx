import { useCallback, useRef, useState } from 'react';
import { loadPdf } from '../lib/pdfEngine';
import { mergePdfFiles, isPdfFile } from '../lib/merge';
import { useDocStore } from '../store/documentStore';
import type { PageMeta } from '../types';
import './UploadScreen.css';

export function UploadScreen() {
  const loadDocument = useDocStore((s) => s.loadDocument);
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const openFiles = useCallback(
    async (files: File[]) => {
      const pdfFiles = files.filter(isPdfFile);
      if (pdfFiles.length === 0) {
        setError('That file is not a PDF.');
        return;
      }
      setBusy(true);
      setError(null);
      try {
        const [first, ...rest] = pdfFiles;
        const bytes = await first.arrayBuffer();
        const doc = await loadPdf(bytes.slice(0));
        const pages: PageMeta[] = [];
        for (let i = 1; i <= doc.numPages; i++) {
          const page = await doc.getPage(i);
          const view = page.getViewport({ scale: 1, rotation: 0 });
          pages.push({
            id: crypto.randomUUID(),
            sourceIndex: i - 1,
            rotation: (page.rotate % 360) as 0 | 90 | 180 | 270,
            width: view.width,
            height: view.height,
          });
        }
        loadDocument(bytes, first.name, pages);
        if (rest.length > 0) await mergePdfFiles(rest);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Could not open this PDF.');
      } finally {
        setBusy(false);
      }
    },
    [loadDocument],
  );

  return (
    <div className="upload-screen">
      <div className="upload-screen__grain" />
      <div
        className={`upload-screen__drop${dragging ? ' upload-screen__drop--active' : ''}`}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          const files = Array.from(e.dataTransfer.files);
          if (files.length) void openFiles(files);
        }}
        onClick={() => inputRef.current?.click()}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') inputRef.current?.click();
        }}
      >
        <div className="upload-screen__mark">PDF</div>
        <h1>
          Editor<span className="upload-screen__dot">.</span>
        </h1>
        <p className="upload-screen__lead">
          {busy ? 'Opening document…' : 'Drop PDFs here, or click to browse'}
        </p>
        <p className="upload-screen__hint">
          Drop more than one to merge them in order — everything runs locally, nothing is uploaded anywhere.
        </p>
        {error && <p className="upload-screen__error">{error}</p>}
        <input
          ref={inputRef}
          type="file"
          accept="application/pdf,.pdf"
          multiple
          hidden
          onChange={(e) => {
            const files = Array.from(e.target.files ?? []);
            if (files.length) void openFiles(files);
            e.target.value = '';
          }}
        />
      </div>
      <div className="upload-screen__features">
        <div className="upload-screen__feature">
          <span className="mono">01</span>
          <div>
            <strong>Edit text in place</strong>
            <p>Click any line to rewrite it, right where it sits.</p>
          </div>
        </div>
        <div className="upload-screen__feature">
          <span className="mono">02</span>
          <div>
            <strong>Rearrange pages</strong>
            <p>Reorder, rotate, duplicate, delete, insert blanks.</p>
          </div>
        </div>
        <div className="upload-screen__feature">
          <span className="mono">03</span>
          <div>
            <strong>Annotate &amp; place images</strong>
            <p>Highlights, shapes, freehand marks, dropped-in images.</p>
          </div>
        </div>
      </div>
    </div>
  );
}
