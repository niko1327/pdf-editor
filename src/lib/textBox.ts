import { CSS_FONT_STACK } from './fonts';
import type { FontFamily, Rect, TextEdit, TextRun } from '../types';

/** Area that hides an original line: from just below the descenders to just above the
 * ascenders, so the line above/below isn't clipped. PDF user space. */
export function coverRectForRun(run: Pick<TextRun, 'x' | 'y' | 'width' | 'fontSize'>): Rect {
  const fs = run.fontSize;
  return { x: run.x - 0.5, y: run.y - fs * 0.23, width: run.width + 1, height: fs * 1.16 };
}

let measureCtx: CanvasRenderingContext2D | null = null;

/** Advance width of text as the browser draws it with the same font file the export uses. */
export function estimateTextWidth(text: string, fontFamily: FontFamily, fontSize: number, bold: boolean, italic: boolean): number {
  if (!measureCtx) measureCtx = document.createElement('canvas').getContext('2d');
  if (!measureCtx) return text.length * fontSize * 0.55;
  const weight = bold ? '700' : '400';
  const style = italic ? 'italic' : 'normal';
  measureCtx.font = `${style} ${weight} ${fontSize}px ${CSS_FONT_STACK[fontFamily]}`;
  return measureCtx.measureText(text).width;
}

/** Bounding box of an edit's replacement text (PDF space), for selecting and dragging it. */
export function textBoxFor(edit: TextEdit): Rect {
  const w = Math.max(estimateTextWidth(edit.text, edit.fontFamily, edit.fontSize, edit.bold, edit.italic), edit.fontSize);
  return { x: edit.x, y: edit.y - edit.fontSize * 0.23, width: w, height: edit.fontSize * 1.16 };
}
