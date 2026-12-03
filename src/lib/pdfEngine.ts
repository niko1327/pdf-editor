import { pdfjsLib } from './pdfjsSetup';
import type { PDFDocumentProxy, PDFPageProxy, PageViewport } from 'pdfjs-dist';
import type { FontFamily, RGB, TextRun } from '../types';

export type { PDFDocumentProxy, PDFPageProxy };

export async function loadPdf(data: ArrayBuffer): Promise<PDFDocumentProxy> {
  const task = pdfjsLib.getDocument({ data, isEvalSupported: false });
  return task.promise;
}

/** Renders one page onto a canvas at the given zoom scale and ABSOLUTE display rotation
 * (the current PageMeta.rotation, not relative to the PDF's own /Rotate). Returns the viewport used. */
export async function renderPageToCanvas(
  page: PDFPageProxy,
  canvas: HTMLCanvasElement,
  scale: number,
  rotation: 0 | 90 | 180 | 270 = 0,
): Promise<PageViewport> {
  const viewport = page.getViewport({ scale, rotation });
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) throw new Error('Canvas 2D context unavailable');

  const outputScale = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.max(1, Math.floor(viewport.width * outputScale));
  canvas.height = Math.max(1, Math.floor(viewport.height * outputScale));
  canvas.style.width = `${Math.floor(viewport.width)}px`;
  canvas.style.height = `${Math.floor(viewport.height)}px`;

  const transform = outputScale !== 1 ? [outputScale, 0, 0, outputScale, 0, 0] : undefined;
  const renderTask = page.render({ canvasContext: ctx, viewport, transform });
  await renderTask.promise;
  return viewport;
}

function classifyFont(fontFamily: string): { family: FontFamily; bold: boolean; italic: boolean } {
  const f = (fontFamily || '').toLowerCase();
  const bold = /bold|black|heavy/.test(f);
  const italic = /italic|oblique/.test(f);
  let family: FontFamily = 'Helvetica';
  if (/courier|mono|consolas/.test(f)) family = 'Courier';
  else if (/times|georgia|garamond|cambria|minion|palatino/.test(f) || (/serif/.test(f) && !/sans/.test(f))) family = 'TimesRoman';
  return { family, bold, italic };
}

interface RunAccumulator {
  str: string;
  x: number;
  y: number;
  width: number;
  height: number;
  fontSize: number;
  fontFamily: FontFamily;
  bold: boolean;
  italic: boolean;
  endX: number;
}

/** Extracts editable text runs from a page, merging adjacent glyph fragments (words) that share
 * formatting and sit on the same baseline into single editable runs (roughly: sentences/phrases). */
export async function extractTextRuns(page: PDFPageProxy, pageIndex: number, pageId: string): Promise<TextRun[]> {
  const content = await page.getTextContent();
  const styles = content.styles as Record<string, { fontFamily: string }>;
  const runs: TextRun[] = [];
  let current: RunAccumulator | null = null;

  const flush = () => {
    if (current && current.str.trim().length > 0) {
      runs.push({
        id: `${pageId}-${runs.length}`,
        pageIndex,
        pageId,
        str: current.str,
        x: current.x,
        y: current.y,
        width: current.width,
        height: current.height,
        fontSize: current.fontSize,
        fontFamily: current.fontFamily,
        bold: current.bold,
        italic: current.italic,
        color: { r: 0, g: 0, b: 0 },
      });
    }
    current = null;
  };

  for (const raw of content.items as unknown[]) {
    const item = raw as {
      str?: string;
      transform: number[];
      width: number;
      height: number;
      fontName: string;
      hasEOL?: boolean;
    };
    if (typeof item.str !== 'string') continue;
    if (item.str.length === 0) {
      if (item.hasEOL) flush();
      continue;
    }

    const style = styles[item.fontName];
    const { family, bold, italic } = classifyFont(style?.fontFamily ?? '');
    const fontSize =
      Math.hypot(item.transform[2], item.transform[3]) ||
      Math.hypot(item.transform[0], item.transform[1]) ||
      1;
    const x = item.transform[4];
    const y = item.transform[5];

    const gap = current ? x - current.endX : 0;
    const sameRun =
      current !== null &&
      current.fontFamily === family &&
      current.bold === bold &&
      current.italic === italic &&
      Math.abs(current.fontSize - fontSize) < 0.5 &&
      Math.abs(current.y - y) < Math.max(1, fontSize * 0.35) &&
      gap < Math.max(2, fontSize * 0.6) &&
      gap > -Math.max(2, fontSize * 0.6);

    if (sameRun && current) {
      current.str += item.str;
      current.width = x + item.width - current.x;
      current.height = Math.max(current.height, item.height || fontSize);
      current.endX = x + item.width;
    } else {
      flush();
      current = {
        str: item.str,
        x,
        y,
        width: item.width,
        height: item.height || fontSize,
        fontSize,
        fontFamily: family,
        bold,
        italic,
        endX: x + item.width,
      };
    }
    if (item.hasEOL) flush();
  }
  flush();
  return runs;
}

/** Best-effort text color guess by sampling rendered pixels under a CSS-space rectangle
 * (as produced by `PageFrame.toCssRect`). */
export function sampleRunColor(
  canvas: HTMLCanvasElement,
  cssRect: { left: number; top: number; width: number; height: number },
): RGB {
  const ctx = canvas.getContext('2d');
  if (!ctx) return { r: 0, g: 0, b: 0 };

  const vx1 = cssRect.left;
  const vy1 = cssRect.top;
  const vx2 = cssRect.left + cssRect.width;
  const vy2 = cssRect.top + cssRect.height;
  const cssWidth = parseFloat(canvas.style.width || `${canvas.width}`) || canvas.width;
  const outputScale = canvas.width / cssWidth;

  const left = Math.max(0, Math.floor(Math.min(vx1, vx2) * outputScale));
  const top = Math.max(0, Math.floor(Math.min(vy1, vy2) * outputScale));
  const right = Math.min(canvas.width, Math.ceil(Math.max(vx1, vx2) * outputScale));
  const bottom = Math.min(canvas.height, Math.ceil(Math.max(vy1, vy2) * outputScale));
  const w = right - left;
  const h = bottom - top;
  if (w <= 0 || h <= 0) return { r: 0, g: 0, b: 0 };

  let data: ImageData;
  try {
    data = ctx.getImageData(left, top, w, h);
  } catch {
    return { r: 0, g: 0, b: 0 };
  }

  // Background = the brightest corner-ish colour; text = the pixels that differ from it MOST.
  // Averaging every non-background pixel (the old approach) pulled in the soft anti-aliased
  // edges of each glyph, so solid black text came back as a washed-out gray.
  const px = (x: number, y: number) => {
    const i = (y * w + x) * 4;
    return { r: data.data[i], g: data.data[i + 1], b: data.data[i + 2] };
  };
  const corners = [px(0, 0), px(w - 1, 0), px(0, h - 1), px(w - 1, h - 1)];
  const bg = corners.reduce((a, c) => (c.r + c.g + c.b > a.r + a.g + a.b ? c : a));
  const dist = (c: RGB) => Math.abs(c.r - bg.r) + Math.abs(c.g - bg.g) + Math.abs(c.b - bg.b);

  const ink: { c: RGB; d: number }[] = [];
  const stride = Math.max(1, Math.floor(Math.sqrt((w * h) / 6000)));
  for (let py = 0; py < h; py += stride) {
    for (let px2 = 0; px2 < w; px2 += stride) {
      const c = px(px2, py);
      const d = dist(c);
      if (d > 90) ink.push({ c, d });
    }
  }
  if (ink.length === 0) return { r: 0, g: 0, b: 0 };
  ink.sort((a, b) => b.d - a.d);
  const core = ink.slice(0, Math.max(1, Math.ceil(ink.length * 0.3)));
  const sum = core.reduce((a, { c }) => ({ r: a.r + c.r, g: a.g + c.g, b: a.b + c.b }), { r: 0, g: 0, b: 0 });
  return {
    r: Math.round(sum.r / core.length),
    g: Math.round(sum.g / core.length),
    b: Math.round(sum.b / core.length),
  };
}

export function rgbToCss(c: RGB): string {
  return `rgb(${c.r}, ${c.g}, ${c.b})`;
}
