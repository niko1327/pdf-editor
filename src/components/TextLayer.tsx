import { useEffect, useRef, useState } from 'react';
import { useDocStore } from '../store/documentStore';
import { sampleRunColor, rgbToCss } from '../lib/pdfEngine';
import { coverRectFor, estimateTextWidth } from '../lib/textBox';
import { CSS_FONT_STACK } from '../lib/fonts';
import { rotatedContentBox, type PageFrame } from '../lib/pageFrame';
import type { PageMeta, TextRun } from '../types';
import './TextLayer.css';

interface Props {
  pageMeta: PageMeta;
  frame: PageFrame;
  rotation: 0 | 90 | 180 | 270;
  textRuns: TextRun[];
  canvas: HTMLCanvasElement | null;
  zoom: number;
  interactive: boolean;
}

export function TextLayer({ pageMeta, frame, rotation, textRuns, canvas, zoom, interactive }: Props) {
  const edits = useDocStore((s) => s.edits.textEdits);
  const upsertTextEdit = useDocStore((s) => s.upsertTextEdit);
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
    const editId = `${pageMeta.id}:${run.id}`;
    const existing = edits[editId];
    setDraftValue(existing ? existing.text : run.str);
    setEditingRunId(run.id);
  };

  const commitEdit = (run: TextRun) => {
    const editId = `${pageMeta.id}:${run.id}`;
    const existing = edits[editId];
    setEditingRunId(null);
    if (draftValue === run.str && !existing) return;
    if (existing && draftValue === existing.text) return;

    const cover = coverRectFor(run.y, run.height);
    const color = existing?.color ?? (canvas ? sampleRunColor(canvas, frame.toCssRect(run.x, run.y, run.width, run.height)) : { r: 0, g: 0, b: 0 });
    const coverColor = existing?.coverColor ?? { r: 255, g: 255, b: 255 };
    const width = Math.max(run.width, estimateTextWidth(draftValue, run.fontFamily, run.fontSize, run.bold, run.italic) + 2);

    upsertTextEdit({
      id: editId,
      pageId: pageMeta.id,
      runId: run.id,
      x: run.x,
      y: cover.y,
      width,
      height: cover.height,
      fontSize: run.fontSize,
      fontFamily: run.fontFamily,
      bold: run.bold,
      italic: run.italic,
      color,
      coverColor,
      text: draftValue,
    });
  };

  return (
    <div className="text-layer">
      {textRuns.map((run) => {
        const editId = `${pageMeta.id}:${run.id}`;
        const edit = edits[editId];
        const cover = coverRectFor(run.y, run.height);
        const rect = frame.toCssRect(run.x, cover.y, run.width, cover.height);
        const isEditing = editingRunId === run.id;

        if (isEditing) {
          const box = rotatedContentBox(rect, rotation);
          return (
            <div key={run.id} className="text-layer__editbox-anchor" style={{ left: rect.left, top: rect.top, width: rect.width, height: rect.height }}>
              <textarea
                ref={textareaRef}
                className="text-layer__editbox"
                style={{
                  ...box.style,
                  minWidth: Math.max(box.naturalWidth, 140),
                  minHeight: Math.max(box.naturalHeight, 24),
                  fontSize: run.fontSize * zoom,
                  fontFamily: CSS_FONT_STACK[run.fontFamily],
                  fontWeight: run.bold ? 700 : 400,
                  fontStyle: run.italic ? 'italic' : 'normal',
                }}
                value={draftValue}
                onChange={(e) => setDraftValue(e.target.value)}
                onBlur={() => commitEdit(run)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') setEditingRunId(null);
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    commitEdit(run);
                  }
                }}
              />
            </div>
          );
        }

        const box = rotatedContentBox(rect, rotation);
        return (
          <div
            key={run.id}
            className={`text-layer__run${edit ? ' text-layer__run--edited' : ''}${interactive ? ' text-layer__run--interactive' : ''}`}
            style={{
              left: rect.left,
              top: rect.top,
              width: rect.width,
              height: rect.height,
              background: edit ? rgbToCss(edit.coverColor) : undefined,
            }}
            onClick={() => interactive && startEdit(run)}
          >
            {edit && edit.text.length > 0 && (
              <span
                className="text-layer__text"
                style={{
                  ...box.style,
                  width: box.naturalWidth,
                  fontFamily: CSS_FONT_STACK[edit.fontFamily],
                  fontWeight: edit.bold ? 700 : 400,
                  fontStyle: edit.italic ? 'italic' : 'normal',
                  fontSize: edit.fontSize * zoom,
                  color: rgbToCss(edit.color),
                }}
              >
                {edit.text}
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
}
