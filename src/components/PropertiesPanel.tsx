import { useDocStore } from '../store/documentStore';
import { FONT_FAMILY_OPTIONS } from '../lib/fonts';
import type { FontFamily, RGB, TextEdit } from '../types';
import './PropertiesPanel.css';

function rgbToHex(c: RGB): string {
  const h = (n: number) => n.toString(16).padStart(2, '0');
  return `#${h(c.r)}${h(c.g)}${h(c.b)}`;
}
const round2 = (n: number) => Math.round(n * 100) / 100;
/** Ignores half-typed values like "" or "-" so the field doesn't snap back while typing. */
function num(raw: string, apply: (v: number) => void) {
  const v = parseFloat(raw);
  if (Number.isFinite(v)) apply(v);
}

function hexToRgb(hex: string): RGB {
  const n = parseInt(hex.slice(1), 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}

export function PropertiesPanel() {
  const selectedId = useDocStore((s) => s.selectedId);
  const tool = useDocStore((s) => s.tool);
  const edits = useDocStore((s) => s.edits);
  const pages = useDocStore((s) => s.pages);
  const activePageId = useDocStore((s) => s.activePageId);
  const draftText = useDocStore((s) => s.draftText);
  const setDraftText = useDocStore((s) => s.setDraftText);
  const draftAnnotation = useDocStore((s) => s.draftAnnotation);
  const setDraftAnnotation = useDocStore((s) => s.setDraftAnnotation);
  const updateAddedText = useDocStore((s) => s.updateAddedText);
  const removeAddedText = useDocStore((s) => s.removeAddedText);
  const removeAddedImage = useDocStore((s) => s.removeAddedImage);
  const updateAnnotation = useDocStore((s) => s.updateAnnotation);
  const removeAnnotation = useDocStore((s) => s.removeAnnotation);
  const removeTextEdit = useDocStore((s) => s.removeTextEdit);
  const updateTextEdit = useDocStore((s) => s.updateTextEdit);
  const sourceFonts = useDocStore((s) => s.sourceFonts);
  const rotatePage = useDocStore((s) => s.rotatePage);
  const deletePage = useDocStore((s) => s.deletePage);

  const selectedText = selectedId ? edits.addedTexts[selectedId] : undefined;
  const selectedImage = selectedId ? edits.addedImages[selectedId] : undefined;
  const selectedAnnotation = selectedId ? edits.annotations[selectedId] : undefined;
  const selectedTextEdit = selectedId ? edits.textEdits[selectedId] : undefined;
  const activePageIndex = pages.findIndex((p) => p.id === activePageId);

  if (selectedText) {
    return (
      <aside className="props">
        <h3>Text box</h3>
        <label>
          Font
          <select value={selectedText.fontFamily} onChange={(e) => updateAddedText(selectedText.id, { fontFamily: e.target.value as FontFamily })}>
            {FONT_FAMILY_OPTIONS.map((f) => (
              <option key={f.value} value={f.value}>
                {f.label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Size
          <input
            type="number"
            min={6}
            max={144}
            step={0.5}
            value={round2(selectedText.fontSize)}
            onChange={(e) => num(e.target.value, (v) => updateAddedText(selectedText.id, { fontSize: v }, `${selectedText.id}:size`))}
          />
        </label>
        <div className="props__row">
          <button type="button" title="Bold" aria-label="Bold" aria-pressed={selectedText.bold} className={selectedText.bold ? 'props__toggle props__toggle--on' : 'props__toggle'} onClick={() => updateAddedText(selectedText.id, { bold: !selectedText.bold })}>
            B
          </button>
          <button type="button" title="Italic" aria-label="Italic" aria-pressed={selectedText.italic} className={selectedText.italic ? 'props__toggle props__toggle--on' : 'props__toggle'} onClick={() => updateAddedText(selectedText.id, { italic: !selectedText.italic })}>
            I
          </button>
          <label className="props__swatch">
            <input type="color" value={rgbToHex(selectedText.color)} onChange={(e) => updateAddedText(selectedText.id, { color: hexToRgb(e.target.value) }, `${selectedText.id}:color`)} />
            Color
          </label>
        </div>
        <p className="props__hint">Double-click the box to type. Drag to move, arrows to nudge.</p>
        <button type="button" className="props__delete" onClick={() => removeAddedText(selectedText.id)}>
          Delete text box
        </button>
      </aside>
    );
  }

  if (selectedTextEdit) {
    const e = selectedTextEdit;
    const set = (patch: Partial<TextEdit>, field?: string) => updateTextEdit(e.id, patch, field ? `${e.id}:${field}` : undefined);
    const src = e.sourceFontKey ? sourceFonts[e.sourceFontKey] : undefined;
    const usingSource = e.useSourceFont && !!src;
    return (
      <aside className="props">
        <h3>Edited text</h3>
        <label>
          Text
          <input type="text" value={e.text} onChange={(ev) => set({ text: ev.target.value }, 'text')} />
        </label>
        <label>
          Font
          <select
            value={usingSource ? '__source__' : e.fontFamily}
            onChange={(ev) =>
              ev.target.value === '__source__'
                ? set({ useSourceFont: true })
                : set({ fontFamily: ev.target.value as FontFamily, useSourceFont: false })
            }
          >
            {src && <option value="__source__">Original: {src.name} (exact match)</option>}
            {FONT_FAMILY_OPTIONS.map((f) => (
              <option key={f.value} value={f.value}>
                {f.label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Size (pt)
          <input type="number" min={1} max={300} step={0.1} value={round2(e.fontSize)} onChange={(ev) => num(ev.target.value, (v) => v > 0 && set({ fontSize: v }, 'size'))} />
        </label>
        <div className="props__row">
          <button type="button" title="Bold" aria-label="Bold" aria-pressed={e.bold} className={e.bold ? 'props__toggle props__toggle--on' : 'props__toggle'} onClick={() => set({ bold: !e.bold, useSourceFont: false })}>
            B
          </button>
          <button type="button" title="Italic" aria-label="Italic" aria-pressed={e.italic} className={e.italic ? 'props__toggle props__toggle--on' : 'props__toggle'} onClick={() => set({ italic: !e.italic, useSourceFont: false })}>
            I
          </button>
        </div>
        <div className="props__row">
          <label className="props__swatch" title="Color of the new text">
            <input type="color" value={rgbToHex(e.color)} onChange={(ev) => set({ color: hexToRgb(ev.target.value) }, 'color')} />
            Text
          </label>
          <label className="props__swatch" title="Fills the area that hides the original text">
            <input type="color" value={rgbToHex(e.coverColor)} onChange={(ev) => set({ coverColor: hexToRgb(ev.target.value) }, 'cover')} />
            Background
          </label>
        </div>
        {usingSource && (
          <p className="props__hint">Using the document's own font. Letters it doesn't contain fall back to {FONT_FAMILY_OPTIONS.find((f) => f.value === e.fontFamily)?.label}. B / I switch to that font.</p>
        )}
        <div className="props__row">
          <label>
            X (pt)
            <input type="number" step={0.1} value={round2(e.x)} onChange={(ev) => num(ev.target.value, (v) => set({ x: v }, 'x'))} />
          </label>
          <label>
            Y (pt)
            <input type="number" step={0.1} value={round2(e.y)} onChange={(ev) => num(ev.target.value, (v) => set({ y: v }, 'y'))} />
          </label>
        </div>
        <p className="props__hint">Drag the text, or use arrow keys to nudge 0.5 pt (Shift: 5 pt). Double-click to retype.</p>
        <button type="button" className="props__secondary" onClick={() => removeTextEdit(e.id)} title="Bring back the original text (Delete)">
          Revert to original
        </button>
      </aside>
    );
  }

  if (selectedImage) {
    return (
      <aside className="props">
        <h3>Image</h3>
        <p className="props__hint mono">
          {Math.round(selectedImage.width)} × {Math.round(selectedImage.height)} pt
        </p>
        <button type="button" className="props__delete" onClick={() => removeAddedImage(selectedImage.id)}>
          Delete image
        </button>
      </aside>
    );
  }

  if (selectedAnnotation) {
    return (
      <aside className="props">
        <h3>{selectedAnnotation.kind === 'highlight' ? 'Highlight' : selectedAnnotation.kind === 'rect' ? 'Rectangle' : 'Drawing'}</h3>
        <label>
          Color
          <input type="color" value={rgbToHex(selectedAnnotation.color)} onChange={(e) => updateAnnotation(selectedAnnotation.id, { color: hexToRgb(e.target.value) }, `${selectedAnnotation.id}:color`)} />
        </label>
        {selectedAnnotation.kind === 'highlight' && (
          <label>
            Opacity
            <input
              type="range"
              min={0.1}
              max={0.9}
              step={0.05}
              value={selectedAnnotation.opacity}
              onChange={(e) => num(e.target.value, (v) => updateAnnotation(selectedAnnotation.id, { opacity: v }, `${selectedAnnotation.id}:opacity`))}
            />
          </label>
        )}
        {selectedAnnotation.kind !== 'highlight' && (
          <label>
            Stroke width
            <input
              type="number"
              min={1}
              max={12}
              value={selectedAnnotation.strokeWidth ?? 2}
              step={0.5}
              onChange={(e) => num(e.target.value, (v) => v > 0 && updateAnnotation(selectedAnnotation.id, { strokeWidth: v }, `${selectedAnnotation.id}:stroke`))}
            />
          </label>
        )}
        <button type="button" className="props__delete" onClick={() => removeAnnotation(selectedAnnotation.id)}>
          Delete
        </button>
      </aside>
    );
  }

  if (tool === 'addText') {
    return (
      <aside className="props">
        <h3>New text defaults</h3>
        <label>
          Font
          <select value={draftText.fontFamily} onChange={(e) => setDraftText({ fontFamily: e.target.value as FontFamily })}>
            {FONT_FAMILY_OPTIONS.map((f) => (
              <option key={f.value} value={f.value}>
                {f.label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Size
          <input type="number" min={6} max={144} value={draftText.fontSize} onChange={(e) => num(e.target.value, (v) => v > 0 && setDraftText({ fontSize: v }))} />
        </label>
        <div className="props__row">
          <button type="button" title="Bold" aria-label="Bold" aria-pressed={draftText.bold} className={draftText.bold ? 'props__toggle props__toggle--on' : 'props__toggle'} onClick={() => setDraftText({ bold: !draftText.bold })}>
            B
          </button>
          <button type="button" title="Italic" aria-label="Italic" aria-pressed={draftText.italic} className={draftText.italic ? 'props__toggle props__toggle--on' : 'props__toggle'} onClick={() => setDraftText({ italic: !draftText.italic })}>
            I
          </button>
          <label className="props__swatch">
            <input type="color" value={rgbToHex(draftText.color)} onChange={(e) => setDraftText({ color: hexToRgb(e.target.value) })} />
            Color
          </label>
        </div>
        <p className="props__hint">Click anywhere on a page to drop a text box, then start typing.</p>
      </aside>
    );
  }

  if (tool === 'annotate') {
    return (
      <aside className="props">
        <h3>New annotation defaults</h3>
        <label>
          Color
          <input type="color" value={rgbToHex(draftAnnotation.color)} onChange={(e) => setDraftAnnotation({ color: hexToRgb(e.target.value) })} />
        </label>
        {draftAnnotation.kind === 'highlight' ? (
          <label>
            Opacity
            <input type="range" min={0.1} max={0.9} step={0.05} value={draftAnnotation.opacity} onChange={(e) => num(e.target.value, (v) => setDraftAnnotation({ opacity: v }))} />
          </label>
        ) : (
          <label>
            Stroke width
            <input type="number" min={1} max={12} value={draftAnnotation.strokeWidth} onChange={(e) => num(e.target.value, (v) => v > 0 && setDraftAnnotation({ strokeWidth: v }))} />
          </label>
        )}
        <p className="props__hint">Drag on a page to draw.</p>
      </aside>
    );
  }

  const activePage = pages[activePageIndex];
  return (
    <aside className="props">
      <h3>Document</h3>
      <dl className="props__meta">
        <dt>Pages</dt>
        <dd className="mono">{pages.length}</dd>
        <dt>Current page</dt>
        <dd className="mono">{activePageIndex >= 0 ? activePageIndex + 1 : '—'}</dd>
      </dl>
      {activePage && (
        <div className="props__page-actions">
          <button type="button" onClick={() => rotatePage(activePage.id, 90)}>Rotate page {activePageIndex + 1}</button>
          <button type="button" onClick={() => deletePage(activePage.id)} disabled={pages.length <= 1} title={pages.length <= 1 ? 'A document needs at least one page' : undefined}>
            Delete page {activePageIndex + 1}
          </button>
        </div>
      )}
      <p className="props__hint">Select an object, or pick a tool, to see its properties here.</p>
    </aside>
  );
}
