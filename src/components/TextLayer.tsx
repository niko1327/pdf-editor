import { useEffect, useRef, useState } from 'react';
import { useDocStore } from '../store/documentStore';
import { sampleRunColors, rgbToCss, type PDFPageProxy } from '../lib/pdfEngine';
import { coverRectForRun, textBoxFor } from '../lib/textBox';
import { CSS_FONT_STACK } from '../lib/fonts';
import { useDragMove } from '../hooks/useDragMove';
import type { PageFrame } from '../lib/pageFrame';
import type { PageMeta, TextEdit, TextRun } from '../types';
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
  const edits = useDocStore((s) => s.edits.textEdits);
  const tool = useDocStore((s) => s.tool);
  const upsertTextEdit = useDocStore((s) => s.upsertTextEdit);
  const setSelected = useDocStore((s) => s.setSelected);
  const [editingRunId, setEditingRunId] = useState<string | null>(null);
  const [draftValue, setDraftValue] = useState('');
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    if (editingRunId) {
      textareaRef.current?.focus();
      textareaRef.current?.select();
    }
  }, [editingRunId]);

  const startEdit = (run: TextRun) => {
    const existing = edits[editIdFor(pageMeta.id, run.id)];
    setDraftValue(existing ? existing.text : run.str);
    setEditingRunId(run.id);
  };

  const commitEdit = async (run: TextRun) => {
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
              fontFamily={CSS_FONT_STACK[edit.fontFamily]}
              fontWeight={edit.bold ? 700 : 400}
              fontStyle={edit.italic ? 'italic' : 'normal'}
              fontSize={edit.fontSize * zoom}
              fill={rgbToCss(edit.color)}
              xmlSpace="preserve"
              style={{ whiteSpace: 'pre', fontKerning: 'normal' }}
            >
              {edit.text}
            </text>
          );
        })}
      </svg>

      {textRuns.map((run) => {
        const editId = editIdFor(pageMeta.id, run.id);
        const edit = edits[editId];

        if (editingRunId === run.id) {
          const base = edit ?? run;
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
                  fontFamily: CSS_FONT_STACK[base.fontFamily],
                  fontWeight: base.bold ? 700 : 400,
                  fontStyle: base.italic ? 'italic' : 'normal',
                }}
                value={draftValue}
                onChange={(e) => setDraftValue(e.target.value)}
                onBlur={() => void commitEdit(run)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') setEditingRunId(null);
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void commitEdit(run);
                  }
                }}
              />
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
        return (
          <div
            key={run.id}
            className={`text-layer__run${interactive ? ' text-layer__run--interactive' : ''}`}
            style={r}
            onClick={() => interactive && startEdit(run)}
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
  const isSelected = selectedId === edit.id;
  const { style: dragStyle, onPointerDown, onPointerMove, onPointerUp, dragging } = useDragMove(frame, (dx, dy) =>
    updateTextEdit(edit.id, { x: edit.x + dx, y: edit.y + dy }),
  );
  const box = textBoxFor(edit);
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
