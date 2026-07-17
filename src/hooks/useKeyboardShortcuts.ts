import { useEffect } from 'react';
import { useDocStore } from '../store/documentStore';
import { exportPdfInWorker, downloadPdf } from '../lib/exportClient';

function isTypingTarget(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false;
  return el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable;
}

export function useKeyboardShortcuts() {
  useEffect(() => {
    const onKeyDown = async (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      const store = useDocStore.getState();

      if (mod && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        e.preventDefault();
        store.undo();
        return;
      }
      if ((mod && e.key.toLowerCase() === 'y') || (mod && e.shiftKey && e.key.toLowerCase() === 'z')) {
        e.preventDefault();
        store.redo();
        return;
      }
      if (mod && e.key.toLowerCase() === 's') {
        e.preventDefault();
        const { originalBytes, pages, edits, fileName, isSaving, setSaving } = useDocStore.getState();
        if (!originalBytes || isSaving) return;
        setSaving(true);
        try {
          const bytes = await exportPdfInWorker({ originalBytes, pages, edits });
          const base = (fileName ?? 'document.pdf').replace(/\.pdf$/i, '');
          downloadPdf(bytes, `${base}-edited.pdf`);
        } finally {
          setSaving(false);
        }
        return;
      }
      if (mod && (e.key === '=' || e.key === '+')) {
        e.preventDefault();
        store.setZoom(store.zoom + 0.1);
        return;
      }
      if (mod && e.key === '-') {
        e.preventDefault();
        store.setZoom(store.zoom - 0.1);
        return;
      }
      if (mod && e.key === '0') {
        e.preventDefault();
        store.setZoom(1);
        return;
      }
      if (e.key === 'Escape') {
        store.setSelected(null);
        store.setTool('select');
        if (store.selectedPageIds.length > 0) store.clearPageSelection();
        return;
      }
      if ((e.key === 'Delete' || e.key === 'Backspace') && !isTypingTarget(e.target)) {
        if (store.selectedPageIds.length > 0) {
          if (store.selectedPageIds.length >= store.pages.length) {
            window.alert('A document needs at least one page.');
          } else {
            store.deleteSelectedPages();
          }
          return;
        }
        if (store.selectedId) {
          const id = store.selectedId;
          if (store.edits.addedTexts[id]) store.removeAddedText(id);
          else if (store.edits.addedImages[id]) store.removeAddedImage(id);
          else if (store.edits.annotations[id]) store.removeAnnotation(id);
          store.setSelected(null);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
}
