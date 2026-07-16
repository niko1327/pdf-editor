import { useState } from 'react';
import { useDocStore } from '../store/documentStore';
import { Icon } from './Icon';
import { exportPdfInWorker, downloadPdf } from '../lib/exportClient';
import type { AnnotationKind, ToolId } from '../types';
import './Toolbar.css';

const TOOLS: { id: ToolId; icon: string; label: string }[] = [
  { id: 'select', icon: 'cursor', label: 'Select' },
  { id: 'editText', icon: 'edit', label: 'Edit text' },
  { id: 'addText', icon: 'text', label: 'Add text' },
  { id: 'addImage', icon: 'image', label: 'Add image' },
  { id: 'annotate', icon: 'highlight', label: 'Annotate' },
];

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
  const setZoom = useDocStore((s) => s.setZoom);
  const theme = useDocStore((s) => s.theme);
  const toggleTheme = useDocStore((s) => s.toggleTheme);
  const undo = useDocStore((s) => s.undo);
  const redo = useDocStore((s) => s.redo);
  const canUndo = useDocStore((s) => s.past.length > 0);
  const canRedo = useDocStore((s) => s.future.length > 0);
  const closeDocument = useDocStore((s) => s.closeDocument);
  const draftAnnotation = useDocStore((s) => s.draftAnnotation);
  const setDraftAnnotation = useDocStore((s) => s.setDraftAnnotation);
  const setSaving = useDocStore((s) => s.setSaving);

  const [closeConfirm, setCloseConfirm] = useState(false);

  const handleSave = async () => {
    const { originalBytes, pages, edits } = useDocStore.getState();
    if (!originalBytes) return;
    setSaving(true);
    try {
      const bytes = await exportPdfInWorker({ originalBytes, pages, edits });
      const base = (fileName ?? 'document.pdf').replace(/\.pdf$/i, '');
      downloadPdf(bytes, `${base}-edited.pdf`);
    } catch (err) {
      console.error(err);
      window.alert('Export failed: ' + (err instanceof Error ? err.message : String(err)));
    } finally {
      setSaving(false);
    }
  };

  return (
    <header className="toolbar">
      <div className="toolbar__group toolbar__doc">
        <div className="toolbar__mark">PDF</div>
        <div className="toolbar__docinfo">
          <span className="toolbar__filename">{fileName}</span>
          <span className="toolbar__status">{isDirty ? 'Unsaved changes' : 'All changes saved'}</span>
        </div>
      </div>

      <div className="toolbar__group toolbar__tools">
        {TOOLS.map((t) => (
          <button
            key={t.id}
            className={`toolbar__btn${tool === t.id ? ' toolbar__btn--active' : ''}`}
            onClick={() => setTool(t.id)}
            title={t.label}
            type="button"
          >
            <Icon name={t.icon} />
          </button>
        ))}
        {tool === 'annotate' && (
          <div className="toolbar__subrow">
            {ANNOTATION_KINDS.map((k) => (
              <button
                key={k.id}
                className={`toolbar__chip${draftAnnotation.kind === k.id ? ' toolbar__chip--active' : ''}`}
                onClick={() => setDraftAnnotation({ kind: k.id })}
                type="button"
                title={k.label}
              >
                <Icon name={k.icon} size={14} />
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

      <div className="toolbar__group">
        <button className="toolbar__btn" onClick={undo} disabled={!canUndo} title="Undo (Ctrl+Z)" type="button">
          <Icon name="undo" />
        </button>
        <button className="toolbar__btn" onClick={redo} disabled={!canRedo} title="Redo (Ctrl+Y)" type="button">
          <Icon name="redo" />
        </button>
      </div>

      <div className="toolbar__group toolbar__zoom">
        <button className="toolbar__btn" onClick={() => setZoom(zoom - 0.1)} title="Zoom out" type="button">
          <Icon name="minus" size={16} />
        </button>
        <span className="toolbar__zoomlabel mono">{Math.round(zoom * 100)}%</span>
        <button className="toolbar__btn" onClick={() => setZoom(zoom + 0.1)} title="Zoom in" type="button">
          <Icon name="plus" size={16} />
        </button>
      </div>

      <div className="toolbar__group">
        <button className="toolbar__btn" onClick={toggleTheme} title="Toggle theme" type="button">
          <Icon name={theme === 'dark' ? 'sun' : 'moon'} size={16} />
        </button>
        <button
          className="toolbar__btn toolbar__save"
          onClick={handleSave}
          disabled={isSaving}
          title="Export edited PDF (Ctrl+S)"
          type="button"
        >
          <Icon name="save" size={16} />
          <span>{isSaving ? 'Exporting…' : 'Export PDF'}</span>
        </button>
        {closeConfirm ? (
          <div className="toolbar__confirm">
            <span>Close without exporting?</span>
            <button type="button" onClick={() => { setCloseConfirm(false); closeDocument(); }}>
              Close
            </button>
            <button type="button" onClick={() => setCloseConfirm(false)}>
              Cancel
            </button>
          </div>
        ) : (
          <button className="toolbar__btn" onClick={() => setCloseConfirm(true)} title="Close document" type="button">
            <Icon name="close" size={16} />
          </button>
        )}
      </div>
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
