import { useEffect } from 'react';
import { useDocStore } from '../store/documentStore';
import { saveDocument } from '../lib/exportClient';

function isTypingTarget(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false;
  return el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable;
}

export function useKeyboardShortcuts() {
  useEffect(() => {
    const onKeyDown = async (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      const store = useDocStore.getState();
      // Inside a text field, Ctrl+Z/Y must undo the typing, not the whole document.
      const typing = isTypingTarget(e.target);

      if (!typing && mod && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        e.preventDefault();
        store.undo();
        return;
      }
      if (!typing && ((mod && e.key.toLowerCase() === 'y') || (mod && e.shiftKey && e.key.toLowerCase() === 'z'))) {
        e.preventDefault();
        store.redo();
        return;
      }
      if (mod && e.key.toLowerCase() === 's') {
        e.preventDefault();
        await saveDocument();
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
      if (!typing && store.selectedId && e.key.startsWith('Arrow')) {
        // Illustrator-style nudge of the selected object, in PDF points.
        const step = e.shiftKey ? 5 : 0.5;
        const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
        const dy = e.key === 'ArrowDown' ? -step : e.key === 'ArrowUp' ? step : 0;
        const id = store.selectedId;
        const te = store.edits.textEdits[id];
        const at = store.edits.addedTexts[id];
        const ai = store.edits.addedImages[id];
        const an = store.edits.annotations[id];
        if (te) store.updateTextEdit(id, { x: te.x + dx, y: te.y + dy });
        else if (at) store.updateAddedText(id, { x: at.x + dx, y: at.y + dy });
        else if (ai) store.updateAddedImage(id, { x: ai.x + dx, y: ai.y + dy });
        else if (an && !an.points) store.updateAnnotation(id, { x: an.x + dx, y: an.y + dy });
        else return;
        e.preventDefault();
        return;
      }
      if ((e.key === 'Delete' || e.key === 'Backspace') && !typing) {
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
          if (store.edits.textEdits[id]) store.removeTextEdit(id);
          else if (store.edits.addedTexts[id]) store.removeAddedText(id);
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
