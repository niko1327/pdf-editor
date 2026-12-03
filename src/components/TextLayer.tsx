import { useEffect, useRef, useState } from 'react';
import { useDocStore } from '../store/documentStore';
import { useShallow } from 'zustand/react/shallow';
import { sampleRunColors, getSourceFont, rgbToCss, type PDFPageProxy } from '../lib/pdfEngine';
import { coverRectForRun, editSegments, sourceCssFamily, textBoxFor } from '../lib/textBox';
import { CSS_FONT_STACK } from '../lib/fonts';
import { useDragMove } from '../hooks/useDragMove';
import type { PageFrame } from '../lib/pageFrame';
import type { PageMeta, SourceFont, TextEdit, TextRun } from '../types';
import './TextLayer.css';

interface Props {
  pageMeta: PageMeta;
  frame: PageFrame;
  rotation: 0 | 90 | 180 | 270;
  textRuns: TextRun[];
  page: PDFPageProxy | null;
  zoom: number;
  interactive: boolean;
}

const editIdFor = (pageId: string, runId: string) => `${pageId}:${runId}`;

export function TextLayer({ pageMeta, frame, rotation, textRuns, page, zoom, interactive }: Props) {
  // Only this page's edits: editing one page must not re-render every other page.
  const edits = useDocStore(
    useShallow((s) => {
      const out: Record<string, TextEdit> = {};
      for (const [k, e] of Object.entries(s.edits.textEdits)) if (e.pageId === pageMeta.id) out[k] = e;
      return out;
    }),
  );
  const tool = useDocStore((s) => s.tool);
  const upsertTextEdit = useDocStore((s) => s.upsertTextEdit);
  const setSelected = useDocStore((s) => s.setSelected);
  const sourceFonts = useDocStore((s) => s.sourceFonts);
  const registerSourceFont = useDocStore((s) => s.registerSourceFont);
  const [editingRunId, setEditingRunId] = useState<string | null>(null);
  const [draftValue, setDraftValue] = useState('');
  const [editingSrc, setEditingSrc] = useState<SourceFont | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  // Guards against the blur that follows Enter/Escape committing (or re-committing) the draft.
  const settledRef = useRef(false);
  const canDoubleClickEdit = tool === 'select' || tool === 'editText';

  useEffect(() => {
    if (editingRunId) {
      textareaRef.current?.focus();
      textareaRef.current?.select();
    }
  }, [editingRunId]);

  const startEdit = (run: TextRun) => {
    const existing = edits[editIdFor(pageMeta.id, run.id)];
    // Type in the document's own font from the first keystroke, so what you see is what exports.
    let src: SourceFont | null = null;
    if (existing) src = existing.useSourceFont && existing.sourceFontKey ? sourceFonts[existing.sourceFontKey] ?? null : null;
    else if (page) {
      src = getSourceFont(page, run.sourceFontId);
      if (src) registerSourceFont(src);
    }
    settledRef.current = false;
    setEditingSrc(src);
    setDraftValue(existing ? existing.text : run.str);
    setEditingRunId(run.id);
  };

  const cancelEdit = () => {
    settledRef.current = true;
    setEditingRunId(null);
  };

  const commitEdit = async (run: TextRun) => {
    if (settledRef.current) return;
    settledRef.current = true;
    const editId = editIdFor(pageMeta.id, run.id);
    const existing = edits[editId];
    setEditingRunId(null);
    if (existing) {
      if (draftValue !== existing.text) upsertTextEdit({ ...existing, text: draftValue });
      setSelected(editId);
      return;
    }
    if (draftValue === run.str) return;

    const cover = coverRectForRun(run);
    // Reuse the PDF's own font when possible: identical glyphs, spacing and weight.
    const src = page ? getSourceFont(page, run.sourceFontId) : null;
    if (src) registerSourceFont(src);
    const colors = page
      ? await sampleRunColors(page, cover)
      : { text: { r: 0, g: 0, b: 0 }, background: { r: 255, g: 255, b: 255 } };

    upsertTextEdit({
      id: editId,
      pageId: pageMeta.id,
      runId: run.id,
      x: run.x,
      y: run.y,
      cover,
      fontSize: run.fontSize,
      fontFamily: run.fontFamily,
      bold: run.bold,
      italic: run.italic,
      color: colors.text,
      coverColor: colors.background,
      text: draftValue,
      sourceFontKey: src?.key,
      useSourceFont: !!src,
    });
    setSelected(editId);
  };

  return (
    <div className="text-layer">
      {/* Covers hide the original glyphs; drawn first so moved text can sit over another cover. */}
      {textRuns.map((run) => {
        const edit = edits[editIdFor(pageMeta.id, run.id)];
        if (!edit) return null;
        const r = frame.toCssRect(edit.cover.x, edit.cover.y, edit.cover.width, edit.cover.height);
        return <div key={`cover-${run.id}`} className="text-layer__cover" style={{ ...r, background: rgbToCss(edit.coverColor) }} />;
      })}

      {/* Replacement text, drawn as SVG so the baseline lands exactly where the PDF puts it. */}
      <svg className="text-layer__svg" width={frame.cssWidth} height={frame.cssHeight}>
        {textRuns.map((run) => {
          const edit = edits[editIdFor(pageMeta.id, run.id)];
          if (!edit || edit.text.length === 0 || editingRunId === run.id) return null;
          const p = frame.toCss(edit.x, edit.y);
          return (
            <text
              key={`text-${run.id}`}
              x={p.x}
              y={p.y}
              transform={rotation ? `rotate(${rotation} ${p.x} ${p.y})` : undefined}
              fontSize={edit.fontSize * zoom}
              fill={rgbToCss(edit.color)}
              xmlSpace="preserve"
              style={{ whiteSpace: 'pre', fontKerning: 'normal' }}
            >
              {editSegments(edit, edit.sourceFontKey ? sourceFonts[edit.sourceFontKey] : undefined).map((seg, i) => (
                <tspan key={i} fontFamily={seg.css.fontFamily} fontWeight={seg.css.fontWeight} fontStyle={seg.css.fontStyle}>
                  {seg.text}
                </tspan>
              ))}
            </text>
          );
        })}
      </svg>

      {textRuns.map((run) => {
        const editId = editIdFor(pageMeta.id, run.id);
        const edit = edits[editId];

        if (editingRunId === run.id) {
          const base = edit ?? run;
          const src = editingSrc;
          const r = frame.toCssRect(base.x, base.y - base.fontSize * 0.3, Math.max(run.width, 40), base.fontSize * 1.4);
          return (
            <div key={run.id} className="text-layer__editbox-anchor" style={r}>
              <textarea
                ref={textareaRef}
                className="text-layer__editbox"
                style={{
                  minWidth: Math.max(r.width + 24, 160),
                  minHeight: Math.max(r.height, 24),
                  fontSize: base.fontSize * zoom,
                  fontFamily: src ? `${sourceCssFamily(src)}, ${CSS_FONT_STACK[base.fontFamily]}` : CSS_FONT_STACK[base.fontFamily],
                  fontWeight: !src && base.bold ? 700 : 400,
                  fontStyle: !src && base.italic ? 'italic' : 'normal',
                }}
                value={draftValue}
                onChange={(e) => setDraftValue(e.target.value)}
                onBlur={() => void commitEdit(run)}
                onKeyDown={(e) => {
                  e.stopPropagation();
                  if (e.key === 'Escape') {
                    e.preventDefault();
                    cancelEdit();
                  }
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void commitEdit(run);
                  }
                }}
              />
              <div className="text-layer__edithint" aria-hidden="true">
                <kbd>Enter</kbd> apply · <kbd>Shift</kbd>+<kbd>Enter</kbd> new line · <kbd>Esc</kbd> cancel
              </div>
            </div>
          );
        }

        if (edit) {
          return (
            <EditedRunHitbox
              key={run.id}
              edit={edit}
              frame={frame}
              draggable={tool === 'select' || tool === 'editText'}
              onEdit={() => startEdit(run)}
              editOnClick={interactive}
            />
          );
        }

        const cover = coverRectForRun(run);
        const r = frame.toCssRect(cover.x, cover.y, cover.width, cover.height);
        if (!canDoubleClickEdit) return null;
        return (
          <div
            key={run.id}
            className={`text-layer__run${interactive ? ' text-layer__run--interactive' : ' text-layer__run--dblclick'}`}
            style={r}
            onClick={(e) => {
              if (!interactive) return;
              e.stopPropagation();
              startEdit(run);
            }}
            onDoubleClick={(e) => {
              e.stopPropagation();
              startEdit(run);
            }}
            title={interactive ? 'Click to edit this line' : 'Double-click to edit this line'}
          />
        );
      })}
    </div>
  );
}

/** Click to select (shows its controls), drag to move, double-click (or click in Edit text mode)
 * to retype. Moving shifts only the new text; the cover stays over the original glyphs. */
function EditedRunHitbox({
  edit,
  frame,
  draggable,
  editOnClick,
  onEdit,
}: {
  edit: TextEdit;
  frame: PageFrame;
  draggable: boolean;
  editOnClick: boolean;
  onEdit: () => void;
}) {
  const selectedId = useDocStore((s) => s.selectedId);
  const setSelected = useDocStore((s) => s.setSelected);
  const updateTextEdit = useDocStore((s) => s.updateTextEdit);
  const src = useDocStore((s) => (edit.sourceFontKey ? s.sourceFonts[edit.sourceFontKey] : undefined));
  const isSelected = selectedId === edit.id;
  const { style: dragStyle, onPointerDown, onPointerMove, onPointerUp, dragging } = useDragMove(frame, (dx, dy) =>
    updateTextEdit(edit.id, { x: edit.x + dx, y: edit.y + dy }),
  );
  const box = textBoxFor(edit, src);
  const r = frame.toCssRect(box.x, box.y, box.width, box.height);
  const wasDragged = useRef(false);

  return (
    <div
      className={`text-layer__hit${isSelected ? ' text-layer__hit--selected' : ''}`}
      style={{ ...r, cursor: draggable ? 'move' : 'pointer', ...dragStyle }}
      onPointerDown={(e) => {
        wasDragged.current = false;
        if (draggable) onPointerDown(e);
      }}
      onPointerMove={(e) => {
        if (dragging) wasDragged.current = true;
        onPointerMove(e);
      }}
      onPointerUp={onPointerUp}
      onClick={(e) => {
        e.stopPropagation();
        setSelected(edit.id);
        if (editOnClick && !wasDragged.current) onEdit();
      }}
      onDoubleClick={(e) => {
        e.stopPropagation();
        onEdit();
      }}
      title="Click to select · drag to move · double-click to retype"
    />
  );
}
