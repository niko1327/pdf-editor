import { CSS_FONT_STACK } from './fonts';
import type { FontFamily, Rect, SourceFont, TextEdit, TextRun } from '../types';
import { splitBySourceFont } from './sourceText';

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

/** CSS font-family for the PDF's own font (registered with the browser by pdf.js). */
export const sourceCssFamily = (src: SourceFont) => `"${src.cssFamily}"`;

/** The part of an edit's text drawn in each font: the original where it has the glyph, else the look-alike. */
export function editSegments(edit: TextEdit, src: SourceFont | undefined) {
  const active = edit.useSourceFont && src ? src : undefined;
  return splitBySourceFont(edit.text, active?.chars).map((p) => ({
    text: p.text,
    css: p.source && active
      ? { fontFamily: `${sourceCssFamily(active)}, ${CSS_FONT_STACK[edit.fontFamily]}`, fontWeight: 400, fontStyle: 'normal' as const }
      : { fontFamily: CSS_FONT_STACK[edit.fontFamily], fontWeight: edit.bold ? 700 : 400, fontStyle: edit.italic ? ('italic' as const) : ('normal' as const) },
  }));
}

/** Bounding box of an edit's replacement text (PDF space), for selecting and dragging it. */
export function textBoxFor(edit: TextEdit, src?: SourceFont): Rect {
  if (!measureCtx) measureCtx = document.createElement('canvas').getContext('2d');
  let measured = 0;
  for (const seg of editSegments(edit, src)) {
    if (measureCtx) {
      measureCtx.font = `${seg.css.fontStyle} ${seg.css.fontWeight} ${edit.fontSize}px ${seg.css.fontFamily}`;
      measured += measureCtx.measureText(seg.text).width;
    } else measured += seg.text.length * edit.fontSize * 0.55;
  }
  const w = Math.max(measured, edit.fontSize);
  return { x: edit.x, y: edit.y - edit.fontSize * 0.23, width: w, height: edit.fontSize * 1.16 };
}
