import { useRef, useState } from 'react';
import { useDocStore } from '../store/documentStore';
import { PageThumbnail } from './PageThumbnail';
import { toast } from '../lib/toast';
import { exportPdfInWorker, downloadPdf, reportReplacedChars } from '../lib/exportClient';
import { mergeFiles } from '../lib/merge';
import { Icon } from './Icon';
import './PageThumbnails.css';

const A4 = { width: 595.28, height: 841.89 };

/** "1,2,5,7,8" -> "1-2,5,7-8" for a friendly export filename. */
function formatPageRanges(positions: number[]): string {
  const sorted = [...positions].sort((a, b) => a - b);
  const parts: string[] = [];
  let start = sorted[0];
  let prev = sorted[0];
  for (let i = 1; i <= sorted.length; i++) {
    const cur = sorted[i];
    if (cur === prev + 1) {
      prev = cur;
      continue;
    }
    parts.push(start === prev ? `${start}` : `${start}-${prev}`);
    start = cur;
    prev = cur;
  }
  return parts.join(',');
}

export function PageThumbnails() {
  const pages = useDocStore((s) => s.pages);
  const activePageId = useDocStore((s) => s.activePageId);
  const setActivePage = useDocStore((s) => s.setActivePage);
  const rotatePage = useDocStore((s) => s.rotatePage);
  const duplicatePage = useDocStore((s) => s.duplicatePage);
  const deletePage = useDocStore((s) => s.deletePage);
  const insertBlankPage = useDocStore((s) => s.insertBlankPage);
  const reorderPages = useDocStore((s) => s.reorderPages);
  const isMerging = useDocStore((s) => s.isMerging);
  // A string key, so the list only re-renders when the SET of edited pages changes, not on every nudge.
  const editedKey = useDocStore((s) => {
    const ids = new Set<string>();
    for (const group of [s.edits.textEdits, s.edits.addedTexts, s.edits.addedImages, s.edits.annotations])
      for (const x of Object.values(group)) ids.add(x.pageId);
    return [...ids].sort().join('|');
  });
  const editedPages = new Set(editedKey.split('|'));

  const selectedPageIds = useDocStore((s) => s.selectedPageIds);
  const togglePageSelection = useDocStore((s) => s.togglePageSelection);
  const selectAllPages = useDocStore((s) => s.selectAllPages);
  const clearPageSelection = useDocStore((s) => s.clearPageSelection);
  const deleteSelectedPages = useDocStore((s) => s.deleteSelectedPages);
  const rotateSelectedPages = useDocStore((s) => s.rotateSelectedPages);
  const duplicateSelectedPages = useDocStore((s) => s.duplicateSelectedPages);

  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [overId, setOverId] = useState<string | null>(null);
  const [exportingSelection, setExportingSelection] = useState(false);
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

  const handleMergeFiles = async (files: File[]) => {
    try {
      await mergeFiles(files);
    } catch (err) {
      console.error(err);
      toast('Could not add that file: ' + (err instanceof Error ? err.message : String(err)), { kind: 'error' });
    }
  };

  const handleBulkDelete = () => deleteSelectedPages();

  const handleExportSelection = async () => {
    const { originalBytes, edits, sourceFonts, fileName } = useDocStore.getState();
    if (!originalBytes) return;
    const selectedSet = new Set(selectedPageIds);
    const subset = pages.filter((p) => selectedSet.has(p.id));
    if (subset.length === 0) return;
    const positions = pages.reduce<number[]>((acc, p, i) => {
      if (selectedSet.has(p.id)) acc.push(i + 1);
      return acc;
    }, []);
    setExportingSelection(true);
    try {
      const { bytes, replaced } = await exportPdfInWorker({ originalBytes, pages: subset, edits, sourceFonts });
      const base = (fileName ?? 'document.pdf').replace(/\.pdf$/i, '');
      const name = `${base}-p${formatPageRanges(positions)}.pdf`;
      downloadPdf(bytes, name);
      toast(`Downloaded ${name}`, { kind: 'success' });
      reportReplacedChars(replaced);
    } catch (err) {
      toast('Could not export the selected pages: ' + (err instanceof Error ? err.message : String(err)), { kind: 'error' });
    } finally {
      setExportingSelection(false);
    }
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
          <Icon name="insert" size={16} />
          Blank page
        </button>
        <button
          className="thumbs__action"
          type="button"
          onClick={() => mergeInputRef.current?.click()}
          title="Append pages from PDFs or images"
          disabled={isMerging}
        >
          <Icon name="layers" size={16} />
          {isMerging ? 'Merging…' : 'Add PDF or image'}
        </button>
        <input
          ref={mergeInputRef}
          type="file"
          accept="application/pdf,.pdf,image/png,image/jpeg,.png,.jpg,.jpeg"
          multiple
          hidden
          onChange={(e) => {
            const files = Array.from(e.target.files ?? []);
            if (files.length) void handleMergeFiles(files);
            e.target.value = '';
          }}
        />
        <p className="thumbs__drophint">or drag PDFs/images in from your desktop</p>
      </div>

      <div className={`thumbs__selectbar${selectedPageIds.length > 0 ? ' thumbs__selectbar--active' : ''}`}>
        {selectedPageIds.length > 0 ? (
          <>
            <div className="thumbs__selectrow">
              <span className="thumbs__selectcount">{selectedPageIds.length} selected</span>
              <button type="button" className="thumbs__selectclear" title="Clear selection" onClick={clearPageSelection}>
                <Icon name="close" size={13} />
              </button>
            </div>
            <p className="thumbs__selecthint">Split this into its own PDF, or edit all selected pages at once.</p>
            <div className="thumbs__selectactions">
              <button
                type="button"
                className="thumbs__selectactions-primary"
                title="Export these pages as a new PDF"
                onClick={handleExportSelection}
                disabled={exportingSelection}
              >
                <Icon name="save" size={17} />
                {exportingSelection ? 'Exporting…' : 'Export as PDF'}
              </button>
              <button type="button" title="Rotate selected" onClick={() => rotateSelectedPages(90)}>
                <Icon name="rotate" size={17} />
                Rotate
              </button>
              <button type="button" title="Duplicate selected" onClick={() => duplicateSelectedPages()}>
                <Icon name="duplicate" size={17} />
                Copy
              </button>
              <button type="button" className="thumbs__selectactions-danger" title="Delete selected" onClick={handleBulkDelete}>
                <Icon name="trash" size={17} />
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
            edited={editedPages.has(p.id)}
            onDragStart={() => setDraggingId(p.id)}
            onDragEnd={() => {
              setDraggingId(null);
              setOverId(null);
            }}
            onDragOver={() => setOverId(p.id)}
            onDrop={() => handleDrop(p.id)}
            onRotate={() => rotatePage(p.id, 90)}
            onDuplicate={() => duplicatePage(p.id)}
            onDelete={() => deletePage(p.id)}
            onInsertAfter={() => insertBlankPage(p.id, p.width, p.height)}
          />
        ))}
      </div>
    </aside>
  );
}
