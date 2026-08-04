import { useEffect, useRef, useState } from 'react';
import { useDocStore } from '../store/documentStore';
import { mergeFiles, isSupportedFile } from '../lib/merge';
import { Icon } from './Icon';
import './MergeDropZone.css';

/** Lets the user drop PDF or image file(s) from their OS anywhere onto the open editor to
 * append them to the current document -- an alternative to the "Add PDF or image" file picker.
 * Distinguishes OS file drags from the app's own internal thumbnail-reorder drag (which never
 * carries a "Files" data-transfer type) so the two drag-and-drop systems never conflict. */
export function MergeDropZone() {
  const isMerging = useDocStore((s) => s.isMerging);
  const [isDragging, setIsDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dragCounter = useRef(0);

  useEffect(() => {
    const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes('Files');

    const onDragEnter = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      dragCounter.current++;
      setIsDragging(true);
    };
    const onDragOver = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
    };
    const onDragLeave = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      dragCounter.current = Math.max(0, dragCounter.current - 1);
      if (dragCounter.current === 0) setIsDragging(false);
    };
    const onDrop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      dragCounter.current = 0;
      setIsDragging(false);
      const files = Array.from(e.dataTransfer?.files ?? []);
      const supported = files.filter(isSupportedFile);
      if (supported.length === 0) {
        setError('That was not a PDF or image file.');
        setTimeout(() => setError(null), 2500);
        return;
      }
      mergeFiles(supported).catch((err) => {
        setError(err instanceof Error ? err.message : String(err));
        setTimeout(() => setError(null), 4000);
      });
    };

    window.addEventListener('dragenter', onDragEnter);
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('dragleave', onDragLeave);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('dragenter', onDragEnter);
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('dragleave', onDragLeave);
      window.removeEventListener('drop', onDrop);
    };
  }, []);

  if (!isDragging && !isMerging && !error) return null;

  return (
    <div className="merge-drop__overlay">
      <div className="merge-drop__card">
        {isMerging ? (
          <>
            <div className="merge-drop__spinner" />
            <p>Adding to document…</p>
          </>
        ) : error ? (
          <p className="merge-drop__error">{error}</p>
        ) : (
          <>
            <Icon name="layers" size={30} />
            <p>Drop PDF or image files here to add them in</p>
          </>
        )}
      </div>
    </div>
  );
}
