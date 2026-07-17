import { useRef, useState } from 'react';
import { useDocStore } from '../store/documentStore';
import { PageThumbnail } from './PageThumbnail';
import { buildExportedPdf } from '../lib/pdfExport';
import { loadPdf } from '../lib/pdfEngine';
import { PDFDocument } from 'pdf-lib';
import type { PageMeta } from '../types';
import { Icon } from './Icon';
import './PageThumbnails.css';

const A4 = { width: 595.28, height: 841.89 };

export function PageThumbnails() {
  const pages = useDocStore((s) => s.pages);
  const activePageId = useDocStore((s) => s.activePageId);
  const setActivePage = useDocStore((s) => s.setActivePage);
  const rotatePage = useDocStore((s) => s.rotatePage);
  const duplicatePage = useDocStore((s) => s.duplicatePage);
  const deletePage = useDocStore((s) => s.deletePage);
  const insertBlankPage = useDocStore((s) => s.insertBlankPage);
  const reorderPages = useDocStore((s) => s.reorderPages);
  const loadDocument = useDocStore((s) => s.loadDocument);

  const selectedPageIds = useDocStore((s) => s.selectedPageIds);
  const togglePageSelection = useDocStore((s) => s.togglePageSelection);
  const selectAllPages = useDocStore((s) => s.selectAllPages);
  const clearPageSelection = useDocStore((s) => s.clearPageSelection);
  const deleteSelectedPages = useDocStore((s) => s.deleteSelectedPages);
  const rotateSelectedPages = useDocStore((s) => s.rotateSelectedPages);
  const duplicateSelectedPages = useDocStore((s) => s.duplicateSelectedPages);

  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [overId, setOverId] = useState<string | null>(null);
  const [merging, setMerging] = useState(false);
  const mergeInputRef = useRef<HTMLInputElement | null>(null);

  const scrollToPage = (pageId: string) => {
    document.getElementById(`page-${pageId}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const handleDrop = (targetId: string) => {
    if (!draggingId || draggingId === targetId) {
      setDraggingId(null);
      setOverId(null);
      return;
    }
    const from = pages.findIndex((p) => p.id === draggingId);
    const to = pages.findIndex((p) => p.id === targetId);
    if (from !== -1 && to !== -1) reorderPages(from, to);
    setDraggingId(null);
    setOverId(null);
  };

  const handleMergeFile = async (file: File) => {
    setMerging(true);
    try {
      const { originalBytes, pages: currentPages, edits, fileName } = useDocStore.getState();
      if (!originalBytes) return;
      const bakedBytes = await buildExportedPdf({ originalBytes, pages: currentPages, edits });
      const otherBytes = await file.arrayBuffer();

      const combined = await PDFDocument.load(bakedBytes);
      const otherDoc = await PDFDocument.load(otherBytes);
      const copied = await combined.copyPages(otherDoc, otherDoc.getPageIndices());
      for (const p of copied) combined.addPage(p);
      const mergedBytes: ArrayBuffer = (await combined.save()).slice().buffer;

      const doc = await loadPdf(mergedBytes.slice(0));
      const newPages: PageMeta[] = [];
      for (let i = 1; i <= doc.numPages; i++) {
        const page = await doc.getPage(i);
        const view = page.getViewport({ scale: 1, rotation: 0 });
        newPages.push({
          id: crypto.randomUUID(),
          sourceIndex: i - 1,
          rotation: (page.rotate % 360) as 0 | 90 | 180 | 270,
          width: view.width,
          height: view.height,
        });
      }
      loadDocument(mergedBytes, fileName ?? 'document.pdf', newPages);
    } catch (err) {
      console.error(err);
      window.alert('Could not merge that PDF: ' + (err instanceof Error ? err.message : String(err)));
    } finally {
      setMerging(false);
    }
  };

  const handleBulkDelete = () => {
    if (selectedPageIds.length >= pages.length) {
      window.alert('A document needs at least one page.');
      return;
    }
    deleteSelectedPages();
  };

  return (
    <aside className="thumbs">
      <div className="thumbs__toolbar">
        <button
          className="thumbs__action"
          type="button"
          onClick={() => insertBlankPage(pages.length ? pages[pages.length - 1].id : null, A4.width, A4.height)}
          title="Insert blank page at end"
        >
          <Icon name="insert" size={14} />
          Blank page
        </button>
        <button
          className="thumbs__action"
          type="button"
          onClick={() => mergeInputRef.current?.click()}
          title="Append pages from another PDF"
          disabled={merging}
        >
          <Icon name="layers" size={14} />
          {merging ? 'Merging…' : 'Merge PDF'}
        </button>
        <input
          ref={mergeInputRef}
          type="file"
          accept="application/pdf,.pdf"
          hidden
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void handleMergeFile(file);
            e.target.value = '';
          }}
        />
      </div>

      <div className={`thumbs__selectbar${selectedPageIds.length > 0 ? ' thumbs__selectbar--active' : ''}`}>
        {selectedPageIds.length > 0 ? (
          <>
            <div className="thumbs__selectrow">
              <span className="thumbs__selectcount">{selectedPageIds.length} selected</span>
              <button type="button" className="thumbs__selectclear" title="Clear selection" onClick={clearPageSelection}>
                <Icon name="close" size={12} />
              </button>
            </div>
            <div className="thumbs__selectactions">
              <button type="button" title="Rotate selected" onClick={() => rotateSelectedPages(90)}>
                <Icon name="rotate" size={14} />
                Rotate
              </button>
              <button type="button" title="Duplicate selected" onClick={() => duplicateSelectedPages()}>
                <Icon name="duplicate" size={14} />
                Copy
              </button>
              <button type="button" className="thumbs__selectactions-danger" title="Delete selected" onClick={handleBulkDelete}>
                <Icon name="trash" size={14} />
                Delete
              </button>
            </div>
          </>
        ) : (
          <>
            <span className="thumbs__selectcount">
              {pages.length} page{pages.length === 1 ? '' : 's'}
            </span>
            <button type="button" className="thumbs__selectall" onClick={selectAllPages}>
              Select all
            </button>
          </>
        )}
      </div>

      <div className="thumbs__list">
        {pages.map((p, i) => (
          <PageThumbnail
            key={p.id}
            meta={p}
            index={i}
            active={activePageId === p.id}
            checked={selectedPageIds.includes(p.id)}
            isDragging={draggingId === p.id}
            isDropTarget={overId === p.id && draggingId !== null && draggingId !== p.id}
            onSelect={() => {
              setActivePage(p.id);
              scrollToPage(p.id);
            }}
            onToggleCheck={(shiftKey) => togglePageSelection(p.id, shiftKey)}
            onDragStart={() => setDraggingId(p.id)}
            onDragOver={() => setOverId(p.id)}
            onDrop={() => handleDrop(p.id)}
            onRotate={() => rotatePage(p.id, 90)}
            onDuplicate={() => duplicatePage(p.id)}
            onDelete={() => {
              if (pages.length > 1) deletePage(p.id);
              else window.alert('A document needs at least one page.');
            }}
            onInsertAfter={() => insertBlankPage(p.id, p.width, p.height)}
          />
        ))}
      </div>
    </aside>
  );
}
