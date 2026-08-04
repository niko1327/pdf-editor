import { useCallback, useRef, useState } from 'react';
import { createDocumentFromFiles, isSupportedFile } from '../lib/merge';
import { useDocStore } from '../store/documentStore';
import './UploadScreen.css';

export function UploadScreen() {
  const loadDocument = useDocStore((s) => s.loadDocument);
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const openFiles = useCallback(
    async (files: File[]) => {
      if (!files.some(isSupportedFile)) {
        setError('That file is not a PDF, PNG, or JPEG.');
        return;
      }
      setBusy(true);
      setError(null);
      try {
        const { bytes, fileName, pages } = await createDocumentFromFiles(files);
        loadDocument(bytes, fileName, pages);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Could not open this file.');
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
          {busy ? 'Opening document…' : 'Drop PDFs or images here, or click to browse'}
        </p>
        <p className="upload-screen__hint">
          Images become PDF pages automatically. Drop more than one file to combine them in order — everything runs
          locally, nothing is uploaded anywhere.
        </p>
        {error && <p className="upload-screen__error">{error}</p>}
        <input
          ref={inputRef}
          type="file"
          accept="application/pdf,.pdf,image/png,image/jpeg,.png,.jpg,.jpeg"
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
            <strong>Images become pages</strong>
            <p>Drop a JPG or PNG and it's instantly a PDF, ready to edit.</p>
          </div>
        </div>
        <div className="upload-screen__feature">
          <span className="mono">03</span>
          <div>
            <strong>Rearrange &amp; combine</strong>
            <p>Reorder, rotate, split, merge multiple files into one.</p>
          </div>
        </div>
      </div>
    </div>
  );
}
