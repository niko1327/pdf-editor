import { useEffect } from 'react';
import { useDocStore } from '../store/documentStore';
import { saveDocument } from '../lib/exportClient';
import { zoomTo, zoomToFit } from '../lib/zoomFit';
import type { ToolId } from '../types';

function isTypingTarget(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false;
  return el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable;
}

/** Single-key tool shortcuts (shown in the toolbar tooltips). */
export const TOOL_KEYS: Record<string, ToolId> = { v: 'select', e: 'editText', t: 'addText', i: 'addImage', a: 'annotate' };

export const OPEN_SHORTCUTS_EVENT = 'pdf-editor:shortcuts';

export function useKeyboardShortcuts() {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      const store = useDocStore.getState();
      // Inside a text field, keys belong to the field (Ctrl+Z undoes typing, Delete deletes letters).
      const typing = isTypingTarget(e.target);
      const key = e.key.toLowerCase();

      if (mod && key === 's') {
        e.preventDefault();
        void saveDocument();
        return;
      }
      if (mod && (e.key === '=' || e.key === '+')) {
        e.preventDefault();
        zoomTo(store.zoom * 1.2);
        return;
      }
      if (mod && e.key === '-') {
        e.preventDefault();
        zoomTo(store.zoom / 1.2);
        return;
      }
      if (mod && e.key === '0') {
        e.preventDefault();
        zoomToFit('width');
        return;
      }
      if (mod && e.key === '1') {
        e.preventDefault();
        zoomTo(1);
        return;
      }
      if (typing) return;

      if (mod && key === 'z' && !e.shiftKey) {
        e.preventDefault();
        store.undo();
        return;
      }
      if ((mod && key === 'y') || (mod && e.shiftKey && key === 'z')) {
        e.preventDefault();
        store.redo();
        return;
      }

      if (e.key === 'Escape') {
        // Peel back one layer at a time: selection, then checked pages, then the tool.
        if (store.selectedId) store.setSelected(null);
        else if (store.selectedPageIds.length > 0) store.clearPageSelection();
        else if (store.tool !== 'select') store.setTool('select');
        return;
      }

      if (!mod && !e.altKey && TOOL_KEYS[key] && !e.repeat) {
        e.preventDefault();
        store.setTool(TOOL_KEYS[key]);
        return;
      }
      if (e.key === '?') {
        e.preventDefault();
        window.dispatchEvent(new Event(OPEN_SHORTCUTS_EVENT));
        return;
      }

      if (store.selectedId && e.key.startsWith('Arrow')) {
        // Illustrator-style nudge of the selected object, in PDF points.
        const step = e.shiftKey ? 5 : 0.5;
        const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
        const dy = e.key === 'ArrowDown' ? -step : e.key === 'ArrowUp' ? step : 0;
        const id = store.selectedId;
        const ck = `${id}:nudge`;
        const te = store.edits.textEdits[id];
        const at = store.edits.addedTexts[id];
        const ai = store.edits.addedImages[id];
        const an = store.edits.annotations[id];
        if (te) store.updateTextEdit(id, { x: te.x + dx, y: te.y + dy }, ck);
        else if (at) store.updateAddedText(id, { x: at.x + dx, y: at.y + dy }, ck);
        else if (ai) store.updateAddedImage(id, { x: ai.x + dx, y: ai.y + dy }, ck);
        else if (an && !an.points) store.updateAnnotation(id, { x: an.x + dx, y: an.y + dy }, ck);
        else return;
        e.preventDefault();
        return;
      }

      if (e.key === 'Delete' || e.key === 'Backspace') {
        // The selected object wins over checked pages.
        if (store.selectedId) {
          const id = store.selectedId;
          if (store.edits.textEdits[id]) store.removeTextEdit(id);
          else if (store.edits.addedTexts[id]) store.removeAddedText(id);
          else if (store.edits.addedImages[id]) store.removeAddedImage(id);
          else if (store.edits.annotations[id]) store.removeAnnotation(id);
          store.setSelected(null);
          e.preventDefault();
        } else if (store.selectedPageIds.length > 0) {
          store.deleteSelectedPages();
          e.preventDefault();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
}
