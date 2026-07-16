import { useEffect, useRef, useState } from 'react';
import { useDocStore } from '../store/documentStore';
import { useDragMove } from '../hooks/useDragMove';
import { CSS_FONT_STACK } from '../lib/fonts';
import { rgbToCss } from '../lib/pdfEngine';
import { rotatedContentBox, type PageFrame } from '../lib/pageFrame';
import type { AddedText } from '../types';

export function AddedTextBox({
  text,
  frame,
  rotation,
  zoom,
  interactive,
}: {
  pageId: string;
  text: AddedText;
  frame: PageFrame;
  rotation: 0 | 90 | 180 | 270;
  zoom: number;
  interactive: boolean;
}) {
  const updateAddedText = useDocStore((s) => s.updateAddedText);
  const removeAddedText = useDocStore((s) => s.removeAddedText);
  const selectedId = useDocStore((s) => s.selectedId);
  const setSelected = useDocStore((s) => s.setSelected);
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(text.text);
  const areaRef = useRef<HTMLTextAreaElement | null>(null);
  const selected = selectedId === text.id;

  const { style: dragStyle, onPointerDown, onPointerMove, onPointerUp, dragging } = useDragMove(frame, (dx, dy) => {
    updateAddedText(text.id, { x: text.x + dx, y: text.y + dy });
  });

  useEffect(() => {
    if (editing) {
      areaRef.current?.focus();
      areaRef.current?.select();
    }
  }, [editing]);

  const rect = frame.toCssRect(text.x, text.y, text.width, text.height);
  const box = rotatedContentBox(rect, rotation);

  const commit = () => {
    setEditing(false);
    if (value !== text.text) updateAddedText(text.id, { text: value });
  };

  const fontStyle = {
    fontSize: text.fontSize * zoom,
    fontFamily: CSS_FONT_STACK[text.fontFamily],
    fontWeight: text.bold ? 700 : 400,
    fontStyle: text.italic ? 'italic' as const : 'normal' as const,
    color: rgbToCss(text.color),
  };

  if (editing) {
    return (
      <div className="objects-layer__anchor" style={{ left: rect.left, top: rect.top, width: rect.width, height: rect.height }}>
        <textarea
          ref={areaRef}
          className="objects-layer__textbox-edit"
          style={{ ...box.style, width: box.naturalWidth, height: box.naturalHeight, ...fontStyle }}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === 'Escape') setEditing(false);
          }}
        />
      </div>
    );
  }

  return (
    <div
      className="objects-layer__anchor"
      style={{ left: rect.left, top: rect.top, width: rect.width, height: rect.height, ...dragStyle }}
      onPointerDown={interactive ? onPointerDown : undefined}
      onPointerMove={interactive ? onPointerMove : undefined}
      onPointerUp={interactive ? onPointerUp : undefined}
    >
      <div
        className={`objects-layer__textbox${selected ? ' objects-layer__textbox--selected' : ''}`}
        style={{ ...box.style, width: box.naturalWidth, height: box.naturalHeight, ...fontStyle, cursor: interactive ? 'move' : 'text' }}
        onClick={(e) => {
          e.stopPropagation();
          setSelected(text.id);
        }}
        onDoubleClick={(e) => {
          e.stopPropagation();
          setEditing(true);
        }}
      >
        {text.text}
      </div>
      {selected && !dragging && (
        <button
          className="objects-layer__delete"
          onClick={(e) => {
            e.stopPropagation();
            removeAddedText(text.id);
          }}
          title="Delete"
          type="button"
        >
          ×
        </button>
      )}
    </div>
  );
}
