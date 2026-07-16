import { CSS_FONT_STACK } from './fonts';
import type { FontFamily } from '../types';

/** Shared geometry so the on-screen cover box and the exported cover rectangle line up exactly. */
export function coverRectFor(y: number, height: number): { y: number; height: number } {
  const pad = height * 0.3;
  return { y: y - pad * 0.6, height: height + pad };
}

let measureCtx: CanvasRenderingContext2D | null = null;

/** Measures replacement text at the same size pdf-lib will draw it, so a longer replacement
 * gets a cover box wide enough to actually hide the original glyphs underneath it. */
export function estimateTextWidth(text: string, fontFamily: FontFamily, fontSize: number, bold: boolean, italic: boolean): number {
  if (!measureCtx) measureCtx = document.createElement('canvas').getContext('2d');
  if (!measureCtx) return text.length * fontSize * 0.55;
  const weight = bold ? '700' : '400';
  const style = italic ? 'italic' : 'normal';
  measureCtx.font = `${style} ${weight} ${fontSize}px ${CSS_FONT_STACK[fontFamily]}`;
  return measureCtx.measureText(text).width;
}
