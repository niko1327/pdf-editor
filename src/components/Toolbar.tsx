import { useEffect, useRef, useState } from 'react';
import { useDocStore } from '../store/documentStore';
import { Icon } from './Icon';
import { saveDocument } from '../lib/exportClient';
import { CompressModal } from './CompressModal';
import { zoomTo, zoomToFit } from '../lib/zoomFit';
import { OPEN_SHORTCUTS_EVENT } from '../hooks/useKeyboardShortcuts';
import type { AnnotationKind, ToolId } from '../types';
import './Toolbar.css';

const TOOLS: { id: ToolId; icon: string; label: string; key: string; hint: string }[] = [
  { id: 'select', icon: 'cursor', label: 'Select', key: 'V', hint: 'Select and move objects; double-click a line to edit it' },
  { id: 'editText', icon: 'edit', label: 'Edit text', key: 'E', hint: 'Click any line of the PDF to retype it' },
  { id: 'addText', icon: 'text', label: 'Add text', key: 'T', hint: 'Click on a page to add a text box' },
  { id: 'addImage', icon: 'image', label: 'Add image', key: 'I', hint: 'Click on a page to place an image' },
  { id: 'annotate', icon: 'highlight', label: 'Annotate', key: 'A', hint: 'Highlight, box or draw on a page' },
];

const ZOOM_PRESETS = [0.5, 0.75, 1, 1.25, 1.5, 2, 3];

function useNow(intervalMs: number) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), intervalMs);
    return () => window.clearInterval(t);
  }, [intervalMs]);
  return now;
}

function exportStatus(isDirty: boolean, lastExportedAt: number | null, hasEdits: boolean, now: number): string {
  const time = lastExportedAt
    ? new Date(lastExportedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    : null;
  if (!isDirty) {
    if (time) return now - (lastExportedAt ?? 0) < 60_000 ? 'Exported just now' : `Exported at ${time}`;
    return hasEdits ? 'No changes' : 'No changes yet';
  }
  return time ? `Changed since export at ${time}` : 'Not exported yet';
}

const ANNOTATION_KINDS: { id: AnnotationKind; icon: string; label: string }[] = [
  { id: 'highlight', icon: 'highlight', label: 'Highlight' },
  { id: 'rect', icon: 'shapes', label: 'Rectangle' },
  { id: 'freehand', icon: 'draw', label: 'Draw' },
];

export function Toolbar() {
  const tool = useDocStore((s) => s.tool);
  const setTool = useDocStore((s) => s.setTool);
  const fileName = useDocStore((s) => s.fileName);
  const isDirty = useDocStore((s) => s.isDirty);
  const isSaving = useDocStore((s) => s.isSaving);
  const zoom = useDocStore((s) => s.zoom);
  const theme = useDocStore((s) => s.theme);
  const toggleTheme = useDocStore((s) => s.toggleTheme);
  const undo = useDocStore((s) => s.undo);
  const redo = useDocStore((s) => s.redo);
  const canUndo = useDocStore((s) => s.past.length > 0);
  const canRedo = useDocStore((s) => s.future.length > 0);
  const closeDocument = useDocStore((s) => s.closeDocument);
  const draftAnnotation = useDocStore((s) => s.draftAnnotation);
  const setDraftAnnotation = useDocStore((s) => s.setDraftAnnotation);

  const lastExportedAt = useDocStore((s) => s.lastExportedAt);
  const hasHistory = useDocStore((s) => s.past.length > 0);
  const now = useNow(30_000);

  const [closeConfirm, setCloseConfirm] = useState(false);
  const [compressOpen, setCompressOpen] = useState(false);
  const [zoomOpen, setZoomOpen] = useState(false);
  const zoomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!zoomOpen) return;
    const onDown = (e: PointerEvent) => {
      if (!zoomRef.current?.contains(e.target as Node)) setZoomOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopImmediatePropagation();
        setZoomOpen(false);
      }
    };
    window.addEventListener('pointerdown', onDown);
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('pointerdown', onDown);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [zoomOpen]);

  const handleSave = () => void saveDocument();
  // Nothing to lose: close straight away. Otherwise ask, offering to export first.
  const handleClose = () => (isDirty ? setCloseConfirm(true) : closeDocument());
  const exportAndClose = async () => {
    if (await saveDocument()) {
      setCloseConfirm(false);
      closeDocument();
    }
  };

  return (
    <header className="toolbar">
      <div className="toolbar__row">
        <div className="toolbar__group toolbar__doc">
          <div className="toolbar__mark">PDF</div>
          <div className="toolbar__docinfo">
            <span className="toolbar__filename">{fileName}</span>
            <span className={`toolbar__status${isDirty ? ' toolbar__status--dirty' : ''}`} aria-live="polite">
              {exportStatus(isDirty, lastExportedAt, hasHistory, now)}
            </span>
          </div>
        </div>

        <div className="toolbar__group">
          <button className="toolbar__iconbtn" onClick={undo} disabled={!canUndo} title="Undo (Ctrl+Z)" aria-label="Undo" type="button">
            <Icon name="undo" size={19} />
          </button>
          <button className="toolbar__iconbtn" onClick={redo} disabled={!canRedo} title="Redo (Ctrl+Y)" aria-label="Redo" type="button">
            <Icon name="redo" size={19} />
          </button>
        </div>

        <div className="toolbar__group toolbar__zoom">
          <button className="toolbar__iconbtn" onClick={() => zoomTo(zoom / 1.2)} title="Zoom out (Ctrl+−)" aria-label="Zoom out" type="button">
            <Icon name="minus" size={18} />
          </button>
          <div className="toolbar__zoommenu-wrap" ref={zoomRef}>
            <button
              className="toolbar__zoomlabel mono"
              type="button"
              onClick={() => setZoomOpen((o) => !o)}
              aria-haspopup="menu"
              aria-expanded={zoomOpen}
              title="Zoom options"
            >
              {Math.round(zoom * 100)}%
            </button>
            {zoomOpen && (
              <div className="toolbar__zoommenu" role="menu">
                <button type="button" role="menuitem" onClick={() => { zoomToFit('width'); setZoomOpen(false); }}>
                  Fit width <kbd>Ctrl+0</kbd>
                </button>
                <button type="button" role="menuitem" onClick={() => { zoomToFit('page'); setZoomOpen(false); }}>
                  Fit page
                </button>
                <hr />
                {ZOOM_PRESETS.map((z) => (
                  <button
                    key={z}
                    type="button"
                    role="menuitemradio"
                    aria-checked={Math.abs(zoom - z) < 0.005}
                    onClick={() => { zoomTo(z); setZoomOpen(false); }}
                  >
                    {Math.round(z * 100)}%{z === 1 && <kbd>Ctrl+1</kbd>}
                  </button>
                ))}
              </div>
            )}
          </div>
          <button className="toolbar__iconbtn" onClick={() => zoomTo(zoom * 1.2)} title="Zoom in (Ctrl++)" aria-label="Zoom in" type="button">
            <Icon name="plus" size={18} />
          </button>
        </div>

        <div className="toolbar__group">
          <button
            className="toolbar__iconbtn"
            onClick={() => window.dispatchEvent(new Event(OPEN_SHORTCUTS_EVENT))}
            title="Keyboard shortcuts (?)"
            aria-label="Keyboard shortcuts"
            type="button"
          >
            <span className="toolbar__qmark" aria-hidden="true">?</span>
          </button>
          <button
            className="toolbar__iconbtn"
            onClick={toggleTheme}
            title={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
            aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
            type="button"
          >
            <Icon name={theme === 'dark' ? 'sun' : 'moon'} size={18} />
          </button>
          <button className="toolbar__btn" onClick={() => setCompressOpen(true)} title="Reduce file size" type="button">
            <Icon name="compress" size={18} />
            <span>Compress</span>
          </button>
          <button
            className="toolbar__btn toolbar__save"
            onClick={handleSave}
            disabled={isSaving}
            title="Export edited PDF (Ctrl+S)"
            type="button"
          >
            <Icon name="save" size={18} />
            <span>{isSaving ? 'Exporting…' : 'Export PDF'}</span>
          </button>
          {closeConfirm ? (
            <div className="toolbar__confirm" role="alertdialog" aria-label="Close document">
              <span>Your changes aren't exported.</span>
              <button type="button" className="toolbar__confirm-primary" onClick={() => void exportAndClose()} disabled={isSaving} autoFocus>
                {isSaving ? 'Exporting…' : 'Export & close'}
              </button>
              <button type="button" className="toolbar__confirm-danger" onClick={() => { setCloseConfirm(false); closeDocument(); }}>
                Discard
              </button>
              <button type="button" onClick={() => setCloseConfirm(false)}>
                Cancel
              </button>
            </div>
          ) : (
            <button className="toolbar__iconbtn" onClick={handleClose} title="Close document" aria-label="Close document" type="button">
              <Icon name="close" size={18} />
            </button>
          )}
        </div>
      </div>

      <div className="toolbar__row toolbar__row--tools">
        <div className="toolbar__group toolbar__tools">
          {TOOLS.map((t) => (
            <button
              key={t.id}
              className={`toolbar__btn${tool === t.id ? ' toolbar__btn--active' : ''}`}
              onClick={() => setTool(t.id)}
              title={`${t.label} (${t.key}) — ${t.hint}`}
              aria-pressed={tool === t.id}
              aria-keyshortcuts={t.key}
              type="button"
            >
              <Icon name={t.icon} size={19} />
              <span>{t.label}</span>
            </button>
          ))}
        </div>
        {tool === 'annotate' && (
          <div className="toolbar__subrow">
            {ANNOTATION_KINDS.map((k) => (
              <button
                key={k.id}
                className={`toolbar__chip${draftAnnotation.kind === k.id ? ' toolbar__chip--active' : ''}`}
                onClick={() => setDraftAnnotation({ kind: k.id })}
                type="button"
                title={k.label}
                aria-pressed={draftAnnotation.kind === k.id}
              >
                <Icon name={k.icon} size={16} />
                <span>{k.label}</span>
              </button>
            ))}
            <input
              type="color"
              className="toolbar__color"
              value={rgbToHex(draftAnnotation.color)}
              onChange={(e) => setDraftAnnotation({ color: hexToRgb(e.target.value) })}
              title="Annotation color"
            />
          </div>
        )}
      </div>

      {compressOpen && <CompressModal onClose={() => setCompressOpen(false)} />}
    </header>
  );
}

function rgbToHex(c: { r: number; g: number; b: number }): string {
  const h = (n: number) => n.toString(16).padStart(2, '0');
  return `#${h(c.r)}${h(c.g)}${h(c.b)}`;
}
function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const n = parseInt(hex.slice(1), 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}
